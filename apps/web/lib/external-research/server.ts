/**
 * Internal HTTP surface for the external search service.
 *
 * The service binds to loopback by default and requires a bearer credential on
 * every data route. It has:
 *   - no database, storage, embedding, Hermes or LLM dependency;
 *   - no user/session identity, no chat persistence and no provider config API;
 *   - strict request-size, rate, concurrency, timeout and response-size limits;
 *   - sanitized errors and structured logs that never contain queries, page
 *     text, tokens or upstream bodies.
 */

import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createLogger, type Logger } from "../logging/logger";
import { type ExternalSearchServiceConfig } from "./config";
import {
  ExternalSearchError,
  asExternalSearchError,
  externalServiceErrorBody
} from "./errors";
import { ExternalSearchService, type ExternalSearchServiceDependencies } from "./service";
import { parseRequestIdHeader } from "./validation";

export type ExternalSearchServerOptions = {
  readonly logger?: Logger;
  readonly dependencies?: ExternalSearchServiceDependencies;
  /** Test seam: fixed clock is not needed, but injected metrics are. */
};

export type ExternalSearchServer = {
  readonly server: Server;
  readonly service: ExternalSearchService;
  listen(): Promise<{ host: string; port: number }>;
  /** Graceful by default; `force` is for tests and emergency teardown. */
  close(options?: { force?: boolean }): Promise<void>;
};

class WindowLimiter {
  private hits: number[] = [];
  private readonly limit: number;
  private readonly windowMs = 60_000;

  constructor(limit: number) {
    this.limit = limit;
  }

  allow(now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    while (this.hits.length > 0 && this.hits[0]! <= cutoff) this.hits.shift();
    if (this.hits.length >= this.limit) return false;
    this.hits.push(now);
    return true;
  }
}

function defaultLogger(): Logger {
  return createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });
}

function safeTokenEquals(supplied: string, expected: string): boolean {
  const a = Buffer.from(supplied, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function bearer(header: string | string[] | undefined): string {
  if (typeof header !== "string") return "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : "";
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  if (res.writableEnded || res.destroyed) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers
  });
  res.end(payload);
}

function contentTypeIsJson(value: string | undefined): boolean {
  if (!value) return false;
  return value.split(";")[0]!.trim().toLowerCase() === "application/json";
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number,
  signal: AbortSignal
): Promise<unknown> {
  const declared = req.headers["content-length"];
  if (typeof declared === "string") {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      throw new ExternalSearchError("too_large", "declared request body exceeds the cap");
    }
  }

  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of req) {
      if (signal.aborted) throw new ExternalSearchError("cancelled", "request aborted");
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += buffer.byteLength;
      if (total > maxBytes) {
        throw new ExternalSearchError("too_large", "request body exceeds the cap");
      }
      chunks.push(buffer);
    }
  } catch (error) {
    if (error instanceof ExternalSearchError) throw error;
    if (signal.aborted) throw new ExternalSearchError("cancelled", "request aborted");
    throw new ExternalSearchError("invalid_request", "request body could not be read");
  }

  if (total === 0) throw new ExternalSearchError("invalid_request", "request body is empty");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new ExternalSearchError("invalid_request", "request body is not valid JSON");
  }
}

export function createExternalSearchServer(
  config: ExternalSearchServiceConfig,
  options: ExternalSearchServerOptions = {}
): ExternalSearchServer {
  const logger = options.logger ?? defaultLogger();
  const service = new ExternalSearchService(config, options.dependencies);
  const limiter = new WindowLimiter(config.rateLimitPerMinute);
  let active = 0;

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      const mapped = asExternalSearchError(error);
      logger.error("INTEGRATION_REQUEST_FAILED", {
        operation: "external_search_request",
        message: "Unhandled external search request failure",
        error: mapped,
        metadata: { code: mapped.code }
      });
      sendJson(res, 500, externalServiceErrorBody(new ExternalSearchError("internal_error"), randomUUID()));
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const startedAt = Date.now();
    const requestId = parseRequestIdHeader(req.headers["x-request-id"]) ?? randomUUID();
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    req.once("aborted", abort);
    // A client can disconnect between the operation finishing and the response
    // being written. Never let a closed response surface as an unhandled error.
    res.on("error", () => undefined);
    res.once("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    const method = req.method ?? "GET";
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://internal").pathname;
    } catch {
      sendJson(res, 400, externalServiceErrorBody(new ExternalSearchError("invalid_request"), requestId));
      return;
    }

    if (pathname === "/healthz") {
      if (method !== "GET") return methodNotAllowed(res, "GET", requestId);
      sendJson(res, 200, service.health());
      return;
    }

    if (pathname === "/readyz") {
      if (method !== "GET") return methodNotAllowed(res, "GET", requestId);
      let readiness;
      try {
        readiness = await service.readiness(controller.signal);
      } catch {
        readiness = { status: "degraded" as const, provider: "searxng" as const, providerOk: false };
      }
      sendJson(res, readiness.status === "ready" ? 200 : 503, readiness);
      return;
    }

    if (pathname === "/metrics") {
      if (method !== "GET") return methodNotAllowed(res, "GET", requestId);
      if (!authorize(req, res, requestId, config.internalToken, logger)) return;
      sendJson(res, 200, service.metricsSnapshot());
      return;
    }

    if (pathname !== "/v1/search" && pathname !== "/v1/fetch") {
      sendJson(res, 404, externalServiceErrorBody(new ExternalSearchError("invalid_request"), requestId));
      return;
    }

    if (method !== "POST") return methodNotAllowed(res, "POST", requestId);

    if (!authorize(req, res, requestId, config.internalToken, logger)) return;

    if (!contentTypeIsJson(typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : undefined)) {
      sendJson(
        res,
        415,
        externalServiceErrorBody(new ExternalSearchError("unsupported_content", "content-type must be application/json"), requestId)
      );
      return;
    }

    if (!limiter.allow()) {
      logger.warn("INTEGRATION_RATE_LIMITED", {
        operation: pathname === "/v1/search" ? "external_search" : "external_fetch",
        message: "External search request rate limited",
        outcome: "DENIED",
        metadata: { requestId }
      });
      sendJson(res, 429, externalServiceErrorBody(new ExternalSearchError("rate_limited"), requestId));
      return;
    }

    if (active >= config.maxConcurrency) {
      sendJson(res, 429, externalServiceErrorBody(new ExternalSearchError("busy"), requestId));
      return;
    }

    active += 1;
    const operation = pathname === "/v1/search" ? "external_search" : "external_fetch";
    logger.debug("INTEGRATION_REQUEST_STARTED", {
      operation,
      message: "External search request started",
      metadata: { requestId }
    });

    try {
      const body = await readJsonBody(req, config.maxRequestBytes, controller.signal);
      if (pathname === "/v1/search") {
        const result = await service.search(body, { signal: controller.signal, requestId });
        logger.info("INTEGRATION_REQUEST_COMPLETED", {
          operation,
          message: "External search completed",
          durationMs: Date.now() - startedAt,
          outcome: "SUCCESS",
          metadata: {
            requestId,
            resultCount: result.resultCount,
            degradedEngines: result.degradedEngines.length,
            language: result.language,
            category: result.category
          }
        });
        sendJson(res, 200, result, { "x-request-id": requestId });
      } else {
        const result = await service.fetchPage(body, { signal: controller.signal, requestId });
        logger.info("INTEGRATION_REQUEST_COMPLETED", {
          operation,
          message: "External page fetch completed",
          durationMs: Date.now() - startedAt,
          outcome: "SUCCESS",
          metadata: {
            requestId,
            host: safeHost(result.source.finalUrl),
            documentKind: result.snapshot.documentKind,
            byteLength: result.snapshot.byteLength,
            truncated: result.snapshot.truncated
          }
        });
        sendJson(res, 200, result, { "x-request-id": requestId });
      }
    } catch (error) {
      const mapped = asExternalSearchError(error);
      const blocked = mapped.code === "blocked_url" || mapped.code === "redirect_blocked";
      logger[blocked ? "warn" : mapped.status >= 500 ? "error" : "info"](
        blocked ? "INTEGRATION_BLOCKED_REQUEST" : "INTEGRATION_REQUEST_FAILED",
        {
          operation,
          message: blocked ? "External destination rejected" : "External search request failed",
          durationMs: Date.now() - startedAt,
          error: mapped,
          metadata: { requestId, code: mapped.code, retryable: mapped.retryable }
        }
      );
      if (!res.writableEnded && !res.destroyed) {
        sendJson(res, mapped.status, externalServiceErrorBody(mapped, requestId), {
          "x-request-id": requestId
        });
      }
    } finally {
      active -= 1;
    }
  }

  function authorize(
    req: IncomingMessage,
    res: ServerResponse,
    requestId: string,
    token: string,
    log: Logger
  ): boolean {
    const supplied = bearer(req.headers.authorization);
    if (supplied && safeTokenEquals(supplied, token)) return true;
    log.warn("INTEGRATION_REQUEST_FAILED", {
      operation: "external_search_auth",
      message: "External search authentication failed",
      outcome: "DENIED",
      metadata: { requestId, code: "unauthorized" }
    });
    sendJson(res, 401, externalServiceErrorBody(new ExternalSearchError("unauthorized"), requestId), {
      "www-authenticate": "Bearer"
    });
    return false;
  }

  return {
    server,
    service,
    listen(): Promise<{ host: string; port: number }> {
      return new Promise((resolve, reject) => {
        const onError = (error: Error): void => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = (): void => {
          server.off("error", onError);
          const address = server.address();
          if (!address || typeof address === "string") {
            reject(new Error("external search server has no TCP address"));
            return;
          }
          resolve({ host: address.address, port: address.port });
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(config.port, config.host);
      });
    },
    async close(options: { force?: boolean } = {}): Promise<void> {
      server.closeIdleConnections?.();
      if (options.force) server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  };
}

function methodNotAllowed(res: ServerResponse, allow: string, requestId: string): void {
  sendJson(res, 405, externalServiceErrorBody(new ExternalSearchError("invalid_request"), requestId), {
    allow
  });
}

function safeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return "invalid-url";
  }
}
