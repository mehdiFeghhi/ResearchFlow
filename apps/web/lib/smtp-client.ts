/**
 * Minimal SMTP submission client (RFC 5321/6409) for transactional account
 * mail. It intentionally supports only what ResearchFlow needs:
 *
 *   - implicit TLS (usually port 465) or STARTTLS (usually port 587);
 *   - AUTH PLAIN / LOGIN when credentials are configured;
 *   - one UTF-8 multipart/alternative (text + HTML) message;
 *   - bounded socket/command timeouts and no retry loop (the email service
 *     owns bounded retry policy).
 *
 * It never logs credentials, message bodies or raw server replies. Plaintext
 * submission is refused unless the caller explicitly allows it for an isolated
 * local test server.
 */
import { randomUUID } from "node:crypto";
import net from "node:net";
import tls from "node:tls";

export type SmtpConfig = {
  host: string;
  port: number;
  /** Implicit TLS from connect (port 465). Otherwise STARTTLS is required. */
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
  /** Only for an isolated local test SMTP server; refused for public hosts. */
  allowInsecure?: boolean | undefined;
  timeoutMs?: number | undefined;
};

export type SmtpMessage = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string | undefined;
};

export type SmtpResult = {
  messageId: string;
};

export class SmtpError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "SmtpError";
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function safeAddress(value: string): string {
  if (/[\r\n]/.test(value)) throw new SmtpError("smtp_invalid_address", "Invalid mail address");
  const match = /<([^<>]+)>/.exec(value);
  const address = (match?.[1] ?? value).trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) {
    throw new SmtpError("smtp_invalid_address", "Invalid mail address");
  }
  return address;
}

function safeHeaderText(value: string): string {
  if (/[\r\n]/.test(value)) throw new SmtpError("smtp_invalid_header", "Invalid mail header");
  return value;
}

function encodeHeader(value: string): string {
  safeHeaderText(value);
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function formatFrom(value: string): string {
  safeHeaderText(value);
  const match = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(value);
  if (!match) return `<${safeAddress(value)}>`;
  const name = match[1]!.replace(/^"|"$/g, "");
  const address = safeAddress(match[2]!);
  return name ? `${encodeHeader(name)} <${address}>` : `<${address}>`;
}

function base64Lines(value: string): string {
  const encoded = Buffer.from(value, "utf8").toString("base64");
  return encoded.replace(/.{1,76}/g, "$&\r\n").replace(/\r\n$/, "");
}

function buildMimeMessage(message: SmtpMessage, boundary: string, messageId: string): string {
  const from = formatFrom(message.from);
  const to = `<${safeAddress(message.to)}>`;
  const subject = encodeHeader(message.subject);
  const date = new Date().toUTCString();
  const textPart = message.text ?? message.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${date}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(textPart),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.html),
    `--${boundary}--`,
    ""
  ];
  return lines.join("\r\n");
}

type SocketLike = net.Socket | tls.TLSSocket;

class SmtpSession {
  private buffer = "";
  private pendingLines: string[] = [];
  private waiter: { resolve: (lines: string[]) => void; reject: (error: Error) => void } | null = null;
  private failure: SmtpError | null = null;

  constructor(
    private socket: SocketLike,
    private readonly timeoutMs: number
  ) {
    this.attach(socket);
  }

  private attach(socket: SocketLike): void {
    socket.setTimeout(this.timeoutMs);
    socket.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      this.flushLines();
    });
    socket.on("timeout", () => {
      this.fail(new SmtpError("smtp_timeout", "SMTP server timed out"));
    });
    socket.on("error", () => {
      this.fail(new SmtpError("smtp_connect_failed", "SMTP connection failed"));
    });
    socket.on("close", () => {
      if (!this.failure && this.waiter) {
        this.fail(new SmtpError("smtp_connection_closed", "SMTP connection closed unexpectedly"));
      }
    });
  }

  private flushLines(): void {
    let newline = this.buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, "");
      this.buffer = this.buffer.slice(newline + 1);
      this.pendingLines.push(line);
      newline = this.buffer.indexOf("\n");
    }
    this.tryResolve();
  }

  private isCompleteReply(): boolean {
    // SMTP responses can be multiline: 250-first ... 250 last.
    const lines = this.pendingLines;
    if (lines.length === 0) return false;
    const last = lines[lines.length - 1]!;
    return /^\d{3} /.test(last) || /^\d{3}$/.test(last);
  }

  private tryResolve(): void {
    if (!this.waiter || !this.isCompleteReply()) return;
    const resolve = this.waiter.resolve;
    this.waiter = null;
    const lines = this.pendingLines;
    this.pendingLines = [];
    resolve(lines);
  }

  private fail(error: SmtpError): void {
    if (this.failure) return;
    this.failure = error;
    const waiter = this.waiter;
    this.waiter = null;
    this.socket.destroy();
    waiter?.reject(error);
  }

  readReply(): Promise<string[]> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<string[]>((resolve, reject) => {
      this.waiter = { resolve, reject };
      this.tryResolve();
    });
  }

  write(data: string): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<void>((resolve, reject) => {
      this.socket.write(data, "utf8", (error?: Error | null) => {
        if (error) reject(new SmtpError("smtp_write_failed", "SMTP write failed"));
        else resolve();
      });
    });
  }

  async command(line: string, expected: number[] = [250]): Promise<string[]> {
    await this.write(`${line}\r\n`);
    const reply = await this.readReply();
    const code = Number(reply[reply.length - 1]!.slice(0, 3));
    if (!expected.includes(code)) {
      throw new SmtpError(
        code === 535 || code === 530 ? "smtp_auth_failed" : "smtp_rejected",
        `SMTP server rejected the command with ${code}`
      );
    }
    return reply;
  }

  async upgradeTls(host: string, allowInsecure: boolean): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("timeout");
    plain.removeAllListeners("error");
    plain.removeAllListeners("close");
    plain.setTimeout(0);
    const upgraded = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const tlsSocket = tls.connect(
        {
          socket: plain,
          servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: !allowInsecure
        },
        () => resolve(tlsSocket)
      );
      tlsSocket.once("error", () => reject(new SmtpError("smtp_tls_failed", "SMTP TLS handshake failed")));
    });
    this.socket = upgraded;
    this.attach(upgraded);
  }

  destroy(): void {
    this.socket.destroy();
  }
}

function connectSocket(config: SmtpConfig, timeoutMs: number): Promise<SocketLike> {
  return new Promise((resolve, reject) => {
    const onError = () => {
      socket.destroy();
      reject(new SmtpError("smtp_connect_failed", "SMTP connection failed"));
    };
    const socket: SocketLike = config.secure
      ? tls.connect(
          {
            host: config.host,
            port: config.port,
            servername: net.isIP(config.host) ? undefined : config.host,
            rejectUnauthorized: !config.allowInsecure
          },
          () => resolve(socket)
        )
      : net.connect({ host: config.host, port: config.port }, () => resolve(socket));
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new SmtpError("smtp_timeout", "SMTP connection timed out"));
    });
    socket.once("error", onError);
  });
}

function parseCapabilities(reply: string[]): { startTls: boolean; auth: Set<string> } {
  const auth = new Set<string>();
  let startTls = false;
  for (const line of reply.slice(1)) {
    const clean = line.slice(4).trim().toUpperCase();
    if (clean === "STARTTLS") startTls = true;
    if (clean.startsWith("AUTH ")) {
      for (const method of clean.slice(5).split(/\s+/)) auth.add(method);
    } else if (clean === "AUTH") {
      // Some servers advertise AUTH on its own line followed by mechanisms; flexible handling below.
      auth.add("UNKNOWN");
    }
  }
  return { startTls, auth };
}

export async function sendSmtpMessage(config: SmtpConfig, message: SmtpMessage): Promise<SmtpResult> {
  const host = config.host.trim().toLowerCase();
  const timeoutMs = config.timeoutMs ?? 15_000;
  if (!host || !Number.isInteger(config.port) || config.port < 1 || config.port > 65_535) {
    throw new SmtpError("smtp_invalid_config", "SMTP host or port is invalid");
  }
  const loopback = LOOPBACK_HOSTS.has(host);
  if (!config.secure && !loopback && !config.allowInsecure) {
    // STARTTLS may still work; checked after EHLO. allowInsecure is only for
    // loopback test servers.
  }
  if (config.allowInsecure && !loopback) {
    throw new SmtpError("smtp_insecure_refused", "Insecure SMTP is only allowed for loopback test servers");
  }

  const fromAddress = safeAddress(message.from);
  const toAddress = safeAddress(message.to);
  const socket = await connectSocket(config, timeoutMs);
  let session = new SmtpSession(socket, timeoutMs);
  try {
    let greeting = await session.readReply();
    if (Number(greeting[greeting.length - 1]!.slice(0, 3)) !== 220) {
      throw new SmtpError("smtp_protocol_error", "SMTP server did not greet");
    }
    const ehloName = "researchflow.local";
    let ehlo = await session.command(`EHLO ${ehloName}`, [250]);
    let capabilities = parseCapabilities(ehlo);

    // Track the negotiated state explicitly. After STARTTLS the server's
    // second EHLO advertises the encrypted session and normally stops
    // advertising STARTTLS itself; re-deriving TLS from the new capabilities
    // would falsely reject every real STARTTLS submission.
    let usingTls = config.secure;
    if (!config.secure && capabilities.startTls) {
      await session.command("STARTTLS", [220]);
      await session.upgradeTls(config.host, config.allowInsecure === true);
      usingTls = true;
      ehlo = await session.command(`EHLO ${ehloName}`, [250]);
      capabilities = parseCapabilities(ehlo);
    }

    if (!usingTls && !config.allowInsecure) {
      throw new SmtpError("smtp_tls_required", "SMTP server does not offer STARTTLS");
    }

    if (config.user) {
      const password = config.password ?? "";
      const methods = capabilities.auth;
      if (methods.has("PLAIN") || methods.has("UNKNOWN")) {
        const token = Buffer.from(`\u0000${config.user}\u0000${password}`, "utf8").toString("base64");
        await session.command(`AUTH PLAIN ${token}`, [235]);
      } else if (methods.has("LOGIN")) {
        await session.command("AUTH LOGIN", [334]);
        await session.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
        await session.command(Buffer.from(password, "utf8").toString("base64"), [235]);
      } else {
        throw new SmtpError("smtp_auth_failed", "SMTP server does not offer a supported authentication method");
      }
    }

    await session.command(`MAIL FROM:<${fromAddress}>`, [250]);
    await session.command(`RCPT TO:<${toAddress}>`, [250, 251]);
    await session.command("DATA", [354]);
    const domain = fromAddress.split("@")[1] ?? "researchflow.local";
    const messageId = `<${randomUUID()}@${domain}>`;
    const boundary = `rf_${randomUUID().replaceAll("-", "")}`;
    const mime = buildMimeMessage(message, boundary, messageId);
    const dotStuffed = mime
      .split("\r\n")
      .map((line) => (line.startsWith(".") ? `.${line}` : line))
      .join("\r\n");
    await session.write(`${dotStuffed}\r\n.\r\n`);
    const afterData = await session.readReply();
    const code = Number(afterData[afterData.length - 1]!.slice(0, 3));
    if (code !== 250) {
      throw new SmtpError("smtp_rejected", `SMTP server rejected the message with ${code}`);
    }
    await session.command("QUIT", [221]).catch(() => undefined);
    return { messageId };
  } catch (error) {
    if (error instanceof SmtpError) throw error;
    throw new SmtpError("smtp_protocol_error", "SMTP submission failed");
  } finally {
    session.destroy();
  }
}
