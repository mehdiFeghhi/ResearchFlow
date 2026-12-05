type UploadInput = {
  fileName: string;
  contentType: string;
  byteLength: number;
  maxBytes: number;
  /**
   * Actual uploaded bytes. When supplied, the PDF signature is verified here;
   * callers that only have metadata keep the legacy extension/MIME/size check.
   */
  bytes?: Uint8Array;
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
/** PDF readers tolerate a small amount of leading junk before the header. */
const PDF_SIGNATURE_SEARCH_LIMIT = 1024;

/** True when the byte stream contains a PDF header near its start. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_SIGNATURE.length) {
    return false;
  }
  const lastStart = Math.min(
    bytes.byteLength - PDF_SIGNATURE.length,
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
    if (matches) {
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

export function validatePdfUpload(input: UploadInput): UploadValidationResult {
  const lowerName = input.fileName.toLowerCase();
  if (!lowerName.endsWith(".pdf") || input.contentType !== "application/pdf") {
    return { ok: false, reason: "Only PDF files are supported." };
  }

  const byteLength = input.bytes?.byteLength ?? input.byteLength;
  if (byteLength > input.maxBytes) {
    return { ok: false, reason: "PDF exceeds the configured size limit." };
  }

  if (input.bytes) {
    return validatePdfBytes({ bytes: input.bytes, maxBytes: input.maxBytes });
  }

  return { ok: true };
}
