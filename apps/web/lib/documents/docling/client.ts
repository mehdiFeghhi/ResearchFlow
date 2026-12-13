import { z } from "zod";
import { isUsablePageText } from "@paper-viewer/core/page-extraction";
import { SafeFetchError, safeFetchUrl } from "@/lib/safe-fetch-url";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import {
  DOCLING_PROTOCOL_VERSION,
  DoclingError,
  type DoclingConvertInput,
  type DoclingFailureCode,
  type DoclingProvider,
  type DoclingResponse,
  type DoclingRuntimeConfig
} from "./types";

/**
 * T3-4a Docling extension — SSRF-safe HTTP adapter to the bounded Docling
 * sidecar.
 *
 * Request: JSON with base64 PDF bytes, the effective strategy and the optional
 * OCR backend description. The sidecar owns Docling invocation; this adapter
 * validates the bounded response contract and retries only transient failures.
 *
 * Privacy: the PDF body, OCR key and extracted text are never logged. Only
 * identifiers, counts, durations and sanitized error codes are emitted.
 */

const MAX_REQUEST_BYTES = 90 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_PAGES = 2_000;
const MAX_BLOCKS_PER_PAGE = 60_000;
const MAX_BLOCKS = 500_000;
const MAX_TEXT_CHARS = 2_000_000;
const MAX_LABEL = 300;

const bboxSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite(),
  h: z.number().finite()
});

const blockSchema = z.object({
  ord: z.number().int().min(0),
  kind: z.enum(["PARAGRAPH", "HEADING", "TABLE", "FIGURE", "LIST", "CODE"]),
  text: z.string().max(MAX_TEXT_CHARS),
  bbox: bboxSchema.nullable(),
  headingLevel: z.number().int().min(1).max(6).nullable(),
  sectionPath: z.string().max(MAX_LABEL).nullable(),
  tableMeta: z.record(z.string(), z.unknown()).nullable()
});

const pageSchema = z.object({
  pageNumber: z.number().int().positive(),
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  rotation: z.number().int(),
  textSource: z.enum(["DIRECT_TEXT", "OCR", "NO_TEXT", "OCR_FAILED"]),
  blocks: z.array(blockSchema).max(MAX_BLOCKS_PER_PAGE)
});

const responseSchema = z.object({
  protocolVersion: z.string().max(20),
  parser: z.object({
    name: z.string().max(MAX_LABEL),
    version: z.string().max(MAX_LABEL),
    pipeline: z.enum(["STANDARD", "VLM", "HYBRID"])
  }),
  ocr: z
    .object({
      enabled: z.boolean(),
      provider: z.string().max(MAX_LABEL).nullable(),
      providerVersion: z.string().max(MAX_LABEL).nullable(),
      model: z.string().max(MAX_LABEL).nullable(),
      modelVersion: z.string().max(MAX_LABEL).nullable()
    })
    .nullable(),
  pageCount: z.number().int().positive().max(MAX_PAGES),
  pages: z.array(pageSchema).max(MAX_PAGES),
  pageFailures: z
    .array(
      z.object({
        pageNumber: z.number().int().positive(),
        code: z.string().max(MAX_LABEL)
      })
    )
    .max(MAX_PAGES),
  warnings: z.array(z.string().max(MAX_LABEL)).max(1_000),
  timings: z.object({ convertMs: z.number().finite().min(0) })
});

type Fetch = typeof safeFetchUrl;
type Sleep = (milliseconds: number) => Promise<void>;

export type HttpDoclingProviderOptions = {
  fetch?: Fetch;
  sleep?: Sleep;
  service?: string;
};

const defaultSleep: Sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

function classifyFetchError(error: unknown): { code: DoclingFailureCode; retryable: boolean } {
  if (error instanceof SafeFetchError) {
    switch (error.code) {
      case "timeout":
        return { code: "TIMEOUT", retryable: true };
      case "blocked-address":
      case "disallowed-scheme":
      case "credentials-in-url":
      case "invalid-url":
      case "no-address":
      case "redirect-blocked":
      case "redirect-limit":
      case "redirect-loop":
        return { code: "ENDPOINT_REJECTED", retryable: false };
      case "response-too-large":
        return { code: "RESPONSE_TOO_LARGE", retryable: false };
      case "dns-error":
      case "request-failed":
      default:
        return { code: "CONNECTION_FAILED", retryable: true };
    }
  }
  return { code: "CONNECTION_FAILED", retryable: true };
}

function httpFailure(status: number): { code: DoclingFailureCode; retryable: boolean } {
  if (status === 401 || status === 403) return { code: "AUTH_FAILED", retryable: false };
  if (status === 408 || status === 425 || status === 429 || status >= 500) {
    return { code: "RETRY_EXHAUSTED", retryable: true };
  }
  if (status === 413) return { code: "INVALID_REQUEST", retryable: false };
  if (status === 422) return { code: "CONVERSION_FAILED", retryable: false };
  return { code: "INVALID_REQUEST", retryable: false };
}

function validateResponse(response: DoclingResponse): string | null {
  if (response.protocolVersion !== DOCLING_PROTOCOL_VERSION) return "protocol_version";
  if (response.pages.length !== response.pageCount) return "page_count_mismatch";

  const seenPages = new Set<number>();
  const seenOrd = new Set<number>();
  let totalBlocks = 0;
  for (const page of response.pages) {
    if (page.pageNumber < 1 || page.pageNumber > response.pageCount) return "page_number_range";
    if (seenPages.has(page.pageNumber)) return "duplicate_page";
    seenPages.add(page.pageNumber);
    totalBlocks += page.blocks.length;
    if (totalBlocks > MAX_BLOCKS) return "too_many_blocks";
    for (const block of page.blocks) {
      if (block.ord < 0 || seenOrd.has(block.ord)) return "invalid_ord";
      seenOrd.add(block.ord);
      if (block.kind === "HEADING" && block.headingLevel === null) return "missing_heading_level";
    }
    // Provenance must match the accepted content: DIRECT_TEXT/OCR require usable
    // text; NO_TEXT/OCR_FAILED must not carry any. Reject inconsistent responses.
    const usable = page.blocks.some((block) => isUsablePageText(block.text));
    const expectsUsable = page.textSource === "DIRECT_TEXT" || page.textSource === "OCR";
    if (usable !== expectsUsable) return "source_text_mismatch";
  }
  for (const failure of response.pageFailures) {
    if (failure.pageNumber < 1 || failure.pageNumber > response.pageCount) {
      return "failure_page_range";
    }
  }
  return null;
}

export class HttpDoclingProvider implements DoclingProvider {
  private readonly fetchImpl: Fetch;
  private readonly sleep: Sleep;
  private readonly log;

  constructor(
    private readonly config: DoclingRuntimeConfig,
    options: HttpDoclingProviderOptions = {}
  ) {
    this.fetchImpl = options.fetch ?? safeFetchUrl;
    this.sleep = options.sleep ?? defaultSleep;
    this.log = options.service
      ? createLogger({
          category: "DOCUMENT_EXTRACTION",
          subsystem: "EXTRACTION",
          service: options.service
        })
      : log;
  }

  async convert(input: DoclingConvertInput): Promise<DoclingResponse> {
    if (input.pdf.byteLength === 0 || input.pdf.byteLength > MAX_REQUEST_BYTES) {
      throw new DoclingError("INVALID_REQUEST", "PDF bytes are empty or over the request limit", false);
    }

    const body = JSON.stringify({
      protocolVersion: DOCLING_PROTOCOL_VERSION,
      strategy: input.strategy,
      pdf: Buffer.from(input.pdf).toString("base64"),
      ocr:
        input.ocr === null
          ? null
          : {
              serviceUrl: input.ocr.serviceUrl,
              apiKey: input.ocr.apiKey,
              model: input.ocr.model,
              modelRevision: input.ocr.modelRevision,
              preset: input.ocr.preset,
              provider: input.ocr.provider,
              timeoutMs: input.ocr.timeoutMs,
              maxRetries: input.ocr.maxRetries,
              allowPrivateNetwork: input.ocr.allowPrivateNetwork,
              trustedHosts: input.ocr.trustedHosts
            }
    });
    if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES) {
      throw new DoclingError("INVALID_REQUEST", "Docling request body is over the limit", false);
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json",
      "x-docling-protocol-version": DOCLING_PROTOCOL_VERSION
    };
    if (this.config.apiKey) {
      headers.authorization = `Bearer ${this.config.apiKey}`;
    }

    const startedAt = Date.now();
    let lastCode: DoclingFailureCode = "CONNECTION_FAILED";

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      this.log.info(LOG_EVENTS.DOCLING_REQUEST_STARTED, {
        message: "Docling request started",
        operation: "docling.convert",
        metadata: {
          strategy: input.strategy,
          byteLength: input.pdf.byteLength,
          attempt: attempt + 1,
          maxAttempts: this.config.maxRetries + 1
        }
      });

      try {
        const response = await this.fetchImpl(
          this.config.serviceUrl,
          { method: "POST", headers, body },
          {
            timeoutMs: this.config.timeoutMs,
            requireHttps: !this.config.allowPrivateNetwork,
            redirect: "error",
            maxResponseBytes: MAX_RESPONSE_BYTES,
            allowPrivateNetwork: this.config.allowPrivateNetwork,
            trustedPrivateHosts: this.config.trustedPrivateHosts
          }
        );

        if (!response.ok) {
          const failure = httpFailure(response.status);
          lastCode = failure.code;
          await response.body?.cancel();
          if (!failure.retryable) {
            this.log.warn(LOG_EVENTS.DOCLING_REQUEST_FAILED, {
              message: "Docling request failed without retry",
              outcome: "FAILURE",
              operation: "docling.convert",
              durationMs: Date.now() - startedAt,
              metadata: {
                strategy: input.strategy,
                attempt: attempt + 1,
                status: response.status,
                errorCode: failure.code
              }
            });
            throw new DoclingError(failure.code, "Docling request was rejected", false);
          }
        } else {
          const parsed = responseSchema.safeParse(await response.json().catch(() => null));
          if (!parsed.success) {
            this.log.warn(LOG_EVENTS.DOCLING_REQUEST_FAILED, {
              message: "Docling sidecar returned an invalid response",
              outcome: "FAILURE",
              operation: "docling.convert",
              durationMs: Date.now() - startedAt,
              metadata: {
                strategy: input.strategy,
                attempt: attempt + 1,
                errorCode: "INVALID_RESPONSE"
              }
            });
            throw new DoclingError("INVALID_RESPONSE", "Docling response is invalid", false);
          }

          const contractError = validateResponse(parsed.data);
          if (contractError) {
            this.log.warn(LOG_EVENTS.DOCLING_REQUEST_FAILED, {
              message: "Docling sidecar response violated the contract",
              outcome: "FAILURE",
              operation: "docling.convert",
              durationMs: Date.now() - startedAt,
              metadata: {
                strategy: input.strategy,
                attempt: attempt + 1,
                errorCode: "INVALID_RESPONSE",
                contractError
              }
            });
            throw new DoclingError("INVALID_RESPONSE", "Docling response contract violation", false);
          }

          const result = parsed.data;
          this.log.info(LOG_EVENTS.DOCLING_REQUEST_COMPLETED, {
            message: "Docling request completed",
            outcome: result.pageFailures.length > 0 ? "PARTIAL" : "SUCCESS",
            operation: "docling.convert",
            durationMs: Date.now() - startedAt,
            metadata: {
              strategy: input.strategy,
              pages: result.pageCount,
              blocks: result.pages.reduce((total, page) => total + page.blocks.length, 0),
              pageFailures: result.pageFailures.length,
              parser: result.parser.name,
              parserVersion: result.parser.version,
              ocrEnabled: result.ocr?.enabled ?? false,
              attempt: attempt + 1
            }
          });
          return result;
        }
      } catch (error) {
        if (error instanceof DoclingError) {
          if (!error.retryable) throw error;
          lastCode = error.failureCode;
        } else {
          const classification = classifyFetchError(error);
          lastCode = classification.code;
          this.log.warn(LOG_EVENTS.DOCLING_REQUEST_FAILED, {
            message: "Docling request failed",
            outcome: "FAILURE",
            operation: "docling.convert",
            durationMs: Date.now() - startedAt,
            error,
            metadata: {
              strategy: input.strategy,
              attempt: attempt + 1,
              errorCode: classification.code,
              retryable: classification.retryable
            }
          });
          if (!classification.retryable) {
            throw new DoclingError(classification.code, "Docling request failed", false);
          }
        }
      }

      if (attempt < this.config.maxRetries) {
        await this.sleep(Math.min(250 * 2 ** attempt, 2_000));
      }
    }

    this.log.error(LOG_EVENTS.DOCLING_REQUEST_FAILED, {
      message: "Docling request exhausted retries",
      outcome: "FAILURE",
      operation: "docling.convert",
      durationMs: Date.now() - startedAt,
      metadata: {
        strategy: input.strategy,
        attempts: this.config.maxRetries + 1,
        errorCode: "RETRY_EXHAUSTED",
        lastCode
      }
    });
    throw new DoclingError("RETRY_EXHAUSTED", "Docling request exhausted retries", true);
  }
}
