import { describe, expect, it } from "vitest";
import { decodeEntities, decodeHtmlBytes, extractHtmlText } from "./html-text";

describe("HTML text extraction", () => {
  it("extracts a title and readable block text", () => {
    const result = extractHtmlText(
      "<html><head><title> A &amp; B </title><style>.x{display:none}</style></head>" +
        "<body><h1>Heading</h1><p>First&nbsp;paragraph.</p><div>Second <b>bold</b> line.</div></body></html>"
    );
    expect(result.title).toBe("A & B");
    expect(result.text).toBe("Heading\nFirst paragraph.\nSecond bold line.");
    expect(result.truncated).toBe(false);
  });

  it("never returns script, style, noscript, svg or iframe content", () => {
    const result = extractHtmlText(
      "<body><script>alert('secret')</script><style>.secret{}</style>" +
        "<noscript>noscript secret</noscript><svg><text>svg secret</text></svg>" +
        "<iframe src='https://evil.test'>iframe secret</iframe><p>visible</p></body>"
    );
    expect(result.text).toBe("visible");
    expect(result.text).not.toContain("secret");
  });

  it("decodes named, decimal and hexadecimal entities", () => {
    expect(decodeEntities("&amp; &lt; &gt; &quot; &#65; &#x42; &unknown;")).toBe(
      "& < > \" A B &unknown;"
    );
  });

  it("ignores comments, declarations and malformed tags", () => {
    const result = extractHtmlText("<!-- comment --><!doctype html><?xml x?><p>a < b and c > d</p>");
    expect(result.text).toBe("a < b and c > d");
  });

  it("respects quoted attribute values when finding the end of a tag", () => {
    const result = extractHtmlText('<p title="a > b" data-x=\'c > d\'>text</p>');
    expect(result.text).toBe("text");
  });

  it("truncates at the configured character cap", () => {
    const result = extractHtmlText(`<p>${"a ".repeat(100)}</p>`, 20);
    expect(result.text.length).toBeLessThanOrEqual(20);
    expect(result.truncated).toBe(true);
  });

  it("returns empty text for markup with no readable content", () => {
    const result = extractHtmlText("<html><script>x</script></html>");
    expect(result.text).toBe("");
  });

  it("decodes bytes using a declared charset", () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9]); // "café" in latin1
    expect(decodeHtmlBytes(bytes, "text/html; charset=iso-8859-1")).toBe("café");
  });

  it("falls back to UTF-8 for an unknown charset", () => {
    const bytes = new TextEncoder().encode("hello");
    expect(decodeHtmlBytes(bytes, "text/html; charset=not-a-real-charset")).toBe("hello");
  });
});
