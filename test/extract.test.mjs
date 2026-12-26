import assert from "node:assert/strict";
import { test } from "node:test";
import { extractReadableContent } from "../build/extract.js";

test("keeps the title, description and main text", () => {
  const html = `<HTML><head><title>A title</title>
    <meta name="description" content="It's a summary"></head>
    <body><nav>menu</nav><navbar>kept outside</navbar><script>x()</script><!-- note -->
    <Article class="a"><h1>Head</h1><p>One &amp; two</p></Article><footer>foot</footer></body></HTML>`;
  assert.equal(
    extractReadableContent(html, 1000),
    "TITLE: A title\n\nSUMMARY: It's a summary\n\nCONTENT:\nHead One & two"
  );
});

test("falls back to a content div, then to the body", () => {
  assert.match(extractReadableContent('<body>x<div id="b">no</div><div id="content">yes</div></body>', 99), /CONTENT:\nyes$/);
  assert.match(extractReadableContent("<body><p>all</p></body>", 99), /CONTENT:\nall$/);
});

test("hostile pages take linear time", () => {
  for (const part of ["<", "<script>", "<script", "<!--", "<div class='", "<meta ", "&a", "<article>", " \n"]) {
    const html = part.repeat((2 * 1024 * 1024) / part.length);
    const start = performance.now();
    extractReadableContent(html, 1000);
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 3000, `${JSON.stringify(part)} took ${elapsed} ms`);
  }
});
