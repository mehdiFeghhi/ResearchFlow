import { describe, expect, it } from "vitest";
import {
  hasPdfSignature,
  validatePdfBytes,
  validatePdfUpload
} from "../src/upload-validation";

const encoder = new TextEncoder();
const validPdf = encoder.encode("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n%%EOF");
const html = encoder.encode("<!doctype html><html><body>Error</body></html>");

describe("validatePdfUpload", () => {
  it("accepts PDF uploads with a valid signature under the size limit", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 10_000,
        bytes: validPdf
      })
    ).toEqual({ ok: true });
  });

  it("rejects arbitrary bytes renamed as a PDF", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 10_000,
        bytes: encoder.encode("not a pdf at all")
      })
    ).toEqual({ ok: false, reason: "The uploaded file is not a valid PDF." });
  });

  it("rejects an HTML error page renamed to .pdf", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 10_000,
        bytes: html
      })
    ).toEqual({ ok: false, reason: "The uploaded file is not a valid PDF." });
  });

  it("does not let a claimed PDF MIME type bypass byte validation", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 10_000,
        bytes: html
      }).ok
    ).toBe(false);
  });

  it("rejects a valid PDF when the declared MIME type is not PDF", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "text/html",
        maxBytes: 10_000,
        bytes: validPdf
      })
    ).toEqual({ ok: false, reason: "Only PDF files are supported." });
  });

  it("rejects non-PDF filenames", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.txt",
        contentType: "text/plain",
        maxBytes: 10_000,
        bytes: validPdf
      })
    ).toEqual({ ok: false, reason: "Only PDF files are supported." });
  });

  it("rejects missing byte content (no metadata-only acceptance path)", () => {
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 10_000,
        bytes: undefined as unknown as Uint8Array
      })
    ).toEqual({ ok: false, reason: "PDF content is required." });
  });

  it("rejects oversized PDFs by actual byte length", () => {
    const oversized = encoder.encode(`%PDF-1.7\n${"x".repeat(64)}`);
    expect(
      validatePdfUpload({
        fileName: "paper.pdf",
        contentType: "application/pdf",
        maxBytes: 32,
        bytes: oversized
      })
    ).toEqual({ ok: false, reason: "PDF exceeds the configured size limit." });
  });
});

describe("validatePdfBytes", () => {
  it("accepts the PDF header within the first KiB", () => {
    const leadingJunk = encoder.encode(`\n\nxxx\n${"%PDF-1.7\n..."}`);
    expect(hasPdfSignature(leadingJunk)).toBe(true);
    expect(validatePdfBytes({ bytes: leadingJunk, maxBytes: 10_000 })).toEqual({ ok: true });
  });

  it("accepts a header-only file by design (signature gate, not structural parser)", () => {
    const headerOnly = encoder.encode("%PDF-1.7");
    expect(hasPdfSignature(headerOnly)).toBe(true);
    expect(validatePdfBytes({ bytes: headerOnly, maxBytes: 10_000 })).toEqual({ ok: true });
  });

  it("accepts an embedded header by design (documented signature-gate limitation)", () => {
    const embedded = encoder.encode("not really a pdf %PDF-1.7 trailing");
    expect(hasPdfSignature(embedded)).toBe(true);
    expect(validatePdfBytes({ bytes: embedded, maxBytes: 10_000 })).toEqual({ ok: true });
  });

  it("rejects empty content", () => {
    expect(validatePdfBytes({ bytes: new Uint8Array(), maxBytes: 10_000 })).toEqual({
      ok: false,
      reason: "The uploaded file is empty."
    });
  });

  it("rejects HTML content", () => {
    expect(validatePdfBytes({ bytes: html, maxBytes: 10_000 })).toEqual({
      ok: false,
      reason: "The uploaded file is not a valid PDF."
    });
  });

  it("enforces the size limit", () => {
    expect(validatePdfBytes({ bytes: validPdf, maxBytes: 5 })).toEqual({
      ok: false,
      reason: "PDF exceeds the configured size limit."
    });
  });

  it("rejects a truncated header with no version", () => {
    expect(hasPdfSignature(encoder.encode("%PDF-"))).toBe(false);
    expect(hasPdfSignature(encoder.encode("%PDF-1"))).toBe(false);
    expect(validatePdfBytes({ bytes: encoder.encode("%PDF-"), maxBytes: 10_000 })).toEqual({
      ok: false,
      reason: "The uploaded file is not a valid PDF."
    });
  });

  it("rejects malformed PDF headers", () => {
    expect(hasPdfSignature(encoder.encode("%PDF-x.y\nbody"))).toBe(false);
    expect(hasPdfSignature(encoder.encode("%PDF-1x7\nbody"))).toBe(false);
    expect(hasPdfSignature(encoder.encode("%PDF1.7\nbody"))).toBe(false);
    expect(validatePdfBytes({ bytes: encoder.encode("%PDF-abc\nbody"), maxBytes: 10_000 })).toEqual({
      ok: false,
      reason: "The uploaded file is not a valid PDF."
    });
  });

  it("accepts a PDF 2.0 header", () => {
    const pdf20 = encoder.encode("%PDF-2.0\n%\xE2\xE3\xCF\xD3\n");
    expect(hasPdfSignature(pdf20)).toBe(true);
    expect(validatePdfBytes({ bytes: pdf20, maxBytes: 10_000 })).toEqual({ ok: true });
  });
});
