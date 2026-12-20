type UploadInput = {
  fileName: string;
  contentType: string;
  maxBytes: number;
  /**
   * Actual uploaded bytes. Required: metadata-only acceptance is not supported,
   * because extension/MIME/size alone cannot establish PDF content.
   */
  bytes: Uint8Array;
};

type PdfBytesInput = {
  bytes: Uint8Array;
  maxBytes: number;
};

type UploadValidationResult =
  | { ok: true }
  | {
      ok: false;
      reason: string;
    };

const PDF_SIGNATURE = "%PDF-";
/** `%PDF-` followed by a `digit.digit` version, e.g. `%PDF-1.7`. */
const PDF_HEADER_MIN_LENGTH = PDF_SIGNATURE.length + 3;
/** PDF readers tolerate a small amount of leading junk before the header. */
const PDF_SIGNATURE_SEARCH_LIMIT = 1024;
const DOT = ".".charCodeAt(0);

function isAsciiDigit(byte: number): boolean {
  return byte >= 0x30 && byte <= 0x39;
}

/**
 * True when the byte stream contains a syntactically valid PDF header near its
 * start: `%PDF-` followed by a version of the form `digit.digit` (for example
 * `%PDF-1.7` or `%PDF-2.0`). The header may start within the first KiB, which
 * matches the tolerance of common PDF readers and the existing upload path.
 *
 * This is a signature gate, not a full PDF parser: a file that merely embeds a
 * PDF header inside otherwise non-PDF content is not distinguished here.
 */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_HEADER_MIN_LENGTH) {
    return false;
  }
  const lastStart = Math.min(
    bytes.byteLength - PDF_HEADER_MIN_LENGTH,
    PDF_SIGNATURE_SEARCH_LIMIT
  );
  for (let start = 0; start <= lastStart; start += 1) {
    let matches = true;
    for (let offset = 0; offset < PDF_SIGNATURE.length; offset += 1) {
      if (bytes[start + offset] !== PDF_SIGNATURE.charCodeAt(offset)) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const versionStart = start + PDF_SIGNATURE.length;
    if (
      isAsciiDigit(bytes[versionStart]!) &&
      bytes[versionStart + 1] === DOT &&
      isAsciiDigit(bytes[versionStart + 2]!)
    ) {
      return true;
    }
  }
  return false;
}

/** Content-level validation shared by multipart uploads and URL imports. */
export function validatePdfBytes(input: PdfBytesInput): UploadValidationResult {
  if (input.bytes.byteLength === 0) {
    return { ok: false, reason: "The uploaded file is empty." };
  }
  if (input.bytes.byteLength > input.maxBytes) {
    return { ok: false, reason: "PDF exceeds the configured size limit." };
  }
  if (!hasPdfSignature(input.bytes)) {
    return { ok: false, reason: "The uploaded file is not a valid PDF." };
  }
  return { ok: true };
}

/**
 * Validate upload metadata (`.pdf` filename + `application/pdf` MIME type) and
 * the actual PDF header/version signature. Bytes are mandatory; there is no
 * metadata-only acceptance path.
 *
 * This is a signature gate, not a structural PDF parser (see `hasPdfSignature`).
 * All PDF ingestion paths (multipart upload/replacement, arXiv download, PDF
 * snapshot fetch and legacy migration) call this canonical validator.
 */
export function validatePdfUpload(input: UploadInput): UploadValidationResult {
  const lowerName = input.fileName.toLowerCase();
  if (!lowerName.endsWith(".pdf") || input.contentType !== "application/pdf") {
    return { ok: false, reason: "Only PDF files are supported." };
  }
  if (!(input.bytes instanceof Uint8Array)) {
    return { ok: false, reason: "PDF content is required." };
  }
  return validatePdfBytes({ bytes: input.bytes, maxBytes: input.maxBytes });
}
