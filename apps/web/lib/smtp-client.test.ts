import { createServer, type Server } from "node:net";
import { describe, expect, it } from "vitest";
import { sendSmtpMessage, SmtpError } from "./smtp-client";

type Captured = { commands: string[]; data: string; auth: string[] };

async function startSmtpServer(options: { startTls?: boolean; rejectRcpt?: boolean } = {}): Promise<{
  server: Server;
  port: number;
  captured: Captured;
}> {
  const captured: Captured = { commands: [], data: "", auth: [] };
  const server = createServer((socket) => {
    let buffer = "";
    let inData = false;
    let dataLines: string[] = [];
    socket.write("220 mock.smtp ESMTP ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index = buffer.indexOf("\r\n");
      while (index >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        index = buffer.indexOf("\r\n");
        if (inData) {
          if (line === ".") {
            inData = false;
            captured.data = dataLines.join("\r\n");
            socket.write("250 2.0.0 queued\r\n");
          } else {
            dataLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
          continue;
        }
        captured.commands.push(line);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) {
          socket.write(`250-mock.smtp\r\n${options.startTls ? "250-STARTTLS\r\n" : ""}250 AUTH PLAIN LOGIN\r\n`);
        } else if (upper === "STARTTLS") {
          // Plain test server does not actually upgrade; only auth-path tests are used here.
          socket.write("454 4.7.0 TLS not available in mock\r\n");
        } else if (upper.startsWith("AUTH PLAIN ")) {
          captured.auth.push(Buffer.from(line.slice(11), "base64").toString("utf8"));
          socket.write("235 2.7.0 authenticated\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          socket.write("250 2.1.0 sender ok\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          socket.write(options.rejectRcpt ? "550 5.1.1 mailbox unavailable\r\n" : "250 2.1.5 recipient ok\r\n");
        } else if (upper === "DATA") {
          inData = true;
          dataLines = [];
          socket.write("354 end with <CRLF>.<CRLF>\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 2.0.0 bye\r\n");
          socket.end();
        } else {
          socket.write("500 unknown\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { server, port, captured };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("SMTP submission client", () => {
  it("authenticates with AUTH PLAIN and submits a UTF-8 multipart message", async () => {
    const mock = await startSmtpServer();
    try {
      const result = await sendSmtpMessage(
        {
          host: "127.0.0.1",
          port: mock.port,
          secure: false,
          allowInsecure: true,
          user: "researcher",
          password: "s3cret"
        },
        {
          from: "ResearchFlow <no-reply@example.org>",
          to: "recipient@example.org",
          subject: "تأیید ایمیل ResearchFlow",
          html: "<p>Hello <b>there</b></p>",
          text: "Hello there"
        }
      );
      expect(result.messageId).toMatch(/^<[^@]+@example\.org>$/);
      expect(mock.captured.auth).toEqual(["\u0000researcher\u0000s3cret"]);
      expect(mock.captured.commands.some((line) => line.startsWith("MAIL FROM:<no-reply@example.org>"))).toBe(true);
      expect(mock.captured.commands.some((line) => line.startsWith("RCPT TO:<recipient@example.org>"))).toBe(true);
      expect(mock.captured.data).toContain("Subject: =?UTF-8?B?");
      expect(mock.captured.data).toContain("Content-Type: multipart/alternative");
      expect(mock.captured.data).toContain("Message-ID:");
      expect(mock.captured.data).toContain(Buffer.from("<p>Hello <b>there</b></p>").toString("base64"));
    } finally {
      await closeServer(mock.server);
    }
  });

  it("refuses plaintext submission when the server does not offer STARTTLS", async () => {
    const mock = await startSmtpServer();
    try {
      await expect(
        sendSmtpMessage(
          { host: "127.0.0.1", port: mock.port, secure: false },
          { from: "a@example.org", to: "b@example.org", subject: "Hi", html: "<p>Hi</p>" }
        )
      ).rejects.toMatchObject({ code: "smtp_tls_required" });
    } finally {
      await closeServer(mock.server);
    }
  });

  it("refuses insecure mode for non-loopback hosts", async () => {
    await expect(
      sendSmtpMessage(
        { host: "smtp.example.org", port: 25, secure: false, allowInsecure: true },
        { from: "a@example.org", to: "b@example.org", subject: "Hi", html: "<p>Hi</p>" }
      )
    ).rejects.toBeInstanceOf(SmtpError);
  });

  it("maps a rejected recipient to a safe error code", async () => {
    const mock = await startSmtpServer({ rejectRcpt: true });
    try {
      await expect(
        sendSmtpMessage(
          { host: "127.0.0.1", port: mock.port, secure: false, allowInsecure: true },
          { from: "a@example.org", to: "missing@example.org", subject: "Hi", html: "<p>Hi</p>" }
        )
      ).rejects.toMatchObject({ code: "smtp_rejected" });
    } finally {
      await closeServer(mock.server);
    }
  });
});
