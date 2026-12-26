/**
 * Text extraction from HTML that is not trusted.
 *
 * Every scan below moves forward with indexOf. A regular expression such as
 * /<[^>]+>/g takes quadratic time on a page of "<<<<..." and stops the server.
 */

interface Tag {
  start: number;
  end: number; // index after ">"
  text: string; // the tag itself, at most 1000 characters
}

const MAX_TAG_TEXT = 1000;

/** Opening tags with this name, in order. `lower` is the page in lower case. */
function findTag(html: string, lower: string, name: string, from: number): Tag | null {
  const open = `<${name}`;
  for (let start = lower.indexOf(open, from); start !== -1; start = lower.indexOf(open, start + 1)) {
    const next = lower[start + open.length];
    if (next !== undefined && !/[\s/>]/.test(next)) continue; // <nav is not <navbar
    const close = lower.indexOf(">", start);
    if (close === -1) return null;
    const end = close + 1;
    return { start, end, text: html.slice(start, Math.min(end, start + MAX_TAG_TEXT)) };
  }
  return null;
}

// Lower case for ASCII only, so that indexes stay the same as in the page
function lowerAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

function removeBlocks(html: string, name: string): string {
  const lower = lowerAscii(html);
  const close = `</${name}>`;
  const kept: string[] = [];
  let position = 0;
  for (;;) {
    const tag = findTag(html, lower, name, position);
    const end = tag ? lower.indexOf(close, tag.end) : -1;
    if (!tag || end === -1) break;
    kept.push(html.slice(position, tag.start));
    position = end + close.length;
  }
  kept.push(html.slice(position));
  return kept.join("");
}

function removeBetween(html: string, open: string, close: string, replacement: string): string {
  const kept: string[] = [];
  let position = 0;
  for (;;) {
    const start = html.indexOf(open, position);
    const end = start === -1 ? -1 : html.indexOf(close, start + open.length);
    if (end === -1) break;
    kept.push(html.slice(position, start), replacement);
    position = end + close.length;
  }
  kept.push(html.slice(position));
  return kept.join("");
}

/** Inner HTML of the first element with this name whose tag passes `accept`. */
function firstBlock(
  html: string,
  lower: string,
  name: string,
  accept: (tag: string) => boolean = () => true
): string | null {
  for (let tag = findTag(html, lower, name, 0); tag; tag = findTag(html, lower, name, tag.end)) {
    if (!accept(tag.text)) continue;
    const end = lower.indexOf(`</${name}>`, tag.end);
    return end === -1 ? null : html.slice(tag.end, end);
  }
  return null;
}

function metaDescription(html: string, lower: string): string {
  for (let tag = findTag(html, lower, "meta", 0); tag; tag = findTag(html, lower, "meta", tag.end)) {
    if (!/name=["']description["']/i.test(tag.text)) continue;
    const content = tag.text.match(/content=(?:"([^"]+)"|'([^']+)')/i);
    if (content) return (content[1] ?? content[2]).trim();
  }
  return "";
}

export function extractReadableContent(page: string, maxLength: number): string {
  let html = removeBetween(page, "<!--", "-->", "");

  // Remove non-content elements
  for (const name of [
    "script", "style", "nav", "footer", "header", "aside", "noscript", "iframe", "form",
  ]) {
    html = removeBlocks(html, name);
  }

  const lower = lowerAscii(html);
  const title = (firstBlock(html, lower, "title") ?? "").trim();
  const metaDesc = metaDescription(html, lower);

  let mainContent =
    firstBlock(html, lower, "article") ??
    firstBlock(html, lower, "main") ??
    firstBlock(html, lower, "div", (tag) =>
      /(?:class|id)=["'][^"']*(?:content|article|post|entry|text)/i.test(tag)
    ) ??
    firstBlock(html, lower, "body") ??
    html;

  mainContent = removeBetween(mainContent, "<", ">", " ");
  mainContent = mainContent
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&hellip;/g, "...")
    .replace(/&#(\d{1,7});/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
    .replace(/&[a-z]{1,40};/gi, " ");

  mainContent = mainContent.replace(/\s+/g, " ").trim();

  let result = "";
  if (title) result += `TITLE: ${title}\n\n`;
  if (metaDesc) result += `SUMMARY: ${metaDesc}\n\n`;
  result += `CONTENT:\n${mainContent}`;

  return result.slice(0, maxLength);
}
