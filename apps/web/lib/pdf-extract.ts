import { extractText, getDocumentProxy } from "unpdf";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

export type PdfExtractionContext = {
  paperId?: string;
  workspaceId?: string;
  operation?: string;
};

/**
 * Extract text with `unpdf`. The document text is never logged: only counts,
 * parser identity, duration and failure classification.
 */
export async function extractPdfText(bytes: Uint8Array, context: PdfExtractionContext = {}): Promise<string> {
  const startedAt = Date.now();
  const base = {
    ...(context.paperId
      ? { resourceType: "Paper", resourceId: context.paperId }
      : {}),
    ...(context.workspaceId ? { workspaceId: context.workspaceId } : {}),
    operation: context.operation ?? "extractPdfText"
  };

  log.info(LOG_EVENTS.EXTRACTION_STARTED, {
    ...base,
    message: "PDF text extraction started",
    metadata: { byteLength: bytes.byteLength }
  });
  log.debug(LOG_EVENTS.EXTRACTION_PARSER_SELECTED, {
    ...base,
    message: "PDF parser selected",
    metadata: { parser: "unpdf", mergePages: true }
  });

  try {
    // copy buffer — getDocumentProxy detaches the original ArrayBuffer
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    const characters = text.length;

    log.info(LOG_EVENTS.EXTRACTION_COMPLETED, {
      ...base,
      message: "PDF text extraction completed",
      durationMs: Date.now() - startedAt,
      metadata: { parser: "unpdf", pages: totalPages, characters }
    });

    if (text.trim().length === 0) {
      log.warn(LOG_EVENTS.EXTRACTION_OCR_REQUIRED, {
        ...base,
        message: "PDF contains no extractable text; OCR may be required",
        durationMs: Date.now() - startedAt,
        metadata: { parser: "unpdf", pages: totalPages, ocrRequired: true }
      });
    }

    return text;
  } catch (error) {
    log.error(LOG_EVENTS.EXTRACTION_FAILED, {
      ...base,
      message: "PDF text extraction failed",
      durationMs: Date.now() - startedAt,
      error,
      metadata: { parser: "unpdf", byteLength: bytes.byteLength }
    });
    throw error;
  }
}
