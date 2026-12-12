/**
 * Bounded, non-executing HTML to text extraction.
 *
 * This is deliberately not a browser and not a general document-intelligence
 * pipeline. It is a linear scanner that:
 *   - never evaluates scripts, styles, SVG, iframes or embedded objects;
 *   - never returns markup;
 *   - ignores comments, declarations and processing instructions;
 *   - extracts only `<title>` and readable text;
 *   - caps the input and the output.
 *
 * It exists so M10-B can create a traceable text snapshot without importing a
 * second HTML engine into ResearchFlow. Richer extraction (if ever needed) is a
 * later milestone decision.
 */

const SKIP_CONTENT = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "object",
  "embed"
]);

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul"
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  laquo: "\u00ab",
  raquo: "\u00bb",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  middot: "\u00b7",
  bull: "\u2022",
  deg: "\u00b0",
  plusmn: "\u00b1",
  times: "\u00d7",
  divide: "\u00f7",
  shy: ""
};

const ENTITY = /&(?:#([0-9]{1,7})|#x([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/g;

export function decodeEntities(input: string): string {
  return input.replace(ENTITY, (match, decimal: string | undefined, hex: string | undefined, named: string | undefined) => {
    if (decimal !== undefined) {
      const code = Number(decimal);
      return validCodePoint(code) ? String.fromCodePoint(code) : match;
    }
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16);
      return validCodePoint(code) ? String.fromCodePoint(code) : match;
    }
    if (named !== undefined) {
      const key = named.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key]! : match;
    }
    return match;
  });
}

function validCodePoint(code: number): boolean {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
}

/** Find the `>` that closes a tag, respecting quoted attribute values. */
function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  const limit = Math.min(html.length, start + 8_192);
  for (let i = start; i < limit; i += 1) {
    const char = html[i]!;
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return i;
    }
  }
  return -1;
}

function tagName(raw: string): string {
  const match = /^\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(raw);
  return match ? match[1]!.toLowerCase() : "";
}

function skipClosingTag(lowerHtml: string, name: string, from: number): number {
  const close = lowerHtml.indexOf(`</${name}`, from);
  if (close === -1) return lowerHtml.length;
  const end = lowerHtml.indexOf(">", close + 2 + name.length);
  return end === -1 ? lowerHtml.length : end + 1;
}

export type HtmlTextResult = {
  title: string | null;
  text: string;
  truncated: boolean;
};

/**
 * Extract bounded readable text from an HTML string. The scanner is O(n) and
 * never uses nested quantifier regular expressions on attacker-controlled
 * markup.
 */
export function extractHtmlText(html: string, maxChars = 200_000): HtmlTextResult {
  const lower = html.toLowerCase();
  const parts: string[] = [];
  let title: string | null = null;
  let cursor = 0;
  let truncated = false;
  let emitted = 0;

  const append = (value: string): void => {
    if (!value) return;
    const decoded = decodeEntities(value);
    emitted += decoded.length;
    parts.push(decoded);
  };

  while (cursor < html.length) {
    if (emitted > maxChars * 2) {
      truncated = true;
      break;
    }
    const lt = html.indexOf("<", cursor);
    if (lt === -1) {
      append(html.slice(cursor));
      cursor = html.length;
      break;
    }
    if (lt > cursor) append(html.slice(cursor, lt));

    // A `<` that cannot start a tag (for example "a < b") is literal text.
    const next = html[lt + 1];
    if (!next || !/[a-zA-Z/!?]/.test(next)) {
      append("<");
      cursor = lt + 1;
      continue;
    }

    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      cursor = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt + 2);
      cursor = end === -1 ? html.length : end + 1;
      continue;
    }

    const end = findTagEnd(html, lt + 1);
    if (end === -1) break;
    const raw = html.slice(lt + 1, end);
    const closing = raw.startsWith("/");
    const name = tagName(raw);
    cursor = end + 1;

    if (!name) continue;

    if (name === "title" && !closing) {
      const close = lower.indexOf("</title", cursor);
      if (close === -1) {
        cursor = html.length;
        break;
      }
      const closeEnd = html.indexOf(">", close);
      const value = normalizeInline(html.slice(cursor, close));
      title = value.length > 0 ? value.slice(0, 500) : null;
      cursor = closeEnd === -1 ? html.length : closeEnd + 1;
      continue;
    }

    if (!closing && SKIP_CONTENT.has(name)) {
      cursor = skipClosingTag(lower, name, cursor);
      continue;
    }

    if (name === "br" || BLOCK_TAGS.has(name)) {
      parts.push("\n");
    }
  }

  const normalized = normalizeBlock(parts.join(""));
  const clipped = normalized.length > maxChars ? normalized.slice(0, maxChars) : normalized;
  if (clipped.length < normalized.length) {
    truncated = true;
  }
  return { title, text: clipped.trim(), truncated };
}

function normalizeInline(value: string): string {
  return decodeEntities(value).replace(/[\s\u00a0]+/g, " ").trim();
}

function normalizeBlock(value: string): string {
  const lines = value
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Decode bytes using an explicit charset, a meta charset, or UTF-8. */
export function decodeHtmlBytes(bytes: Uint8Array, contentType: string | null): string {
  const declared = charsetFrom(contentType) ?? charsetFromHead(bytes);
  if (declared) {
    try {
      return new TextDecoder(declared, { fatal: false }).decode(bytes);
    } catch {
      // Unknown label: fall through to UTF-8 rather than failing the page.
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function charsetFrom(contentType: string | null): string | null {
  if (!contentType) return null;
  const match = /charset\s*=\s*"?([a-zA-Z0-9._:-]+)"?/i.exec(contentType);
  return match ? match[1]!.toLowerCase() : null;
}

function charsetFromHead(bytes: Uint8Array): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4_096));
  const meta =
    /<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9._:-]+)/i.exec(head) ??
    /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([a-zA-Z0-9._:-]+)/i.exec(head);
  return meta ? meta[1]!.toLowerCase() : null;
}
