import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown, MarkdownParser } from "../src/components/common/Markdown";

function html(text: string): string {
  return renderToStaticMarkup(<Markdown text={text} />);
}

test("links with a scheme other than http(s) render as plain text", () => {
  const output = html("[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](data:text/html,x) [d](//evil.example) [e](vbscript:x)");
  assert.doesNotMatch(output, /<a\b/);
  assert.doesNotMatch(output, /href=/);
  assert.match(output, /<p>a\) b\) c d e<\/p>/);
});

test("http and https links open in a new tab without an opener", () => {
  const output = html("[docs](https://example.com/a?b=1&c=2) and http://example.org/path.");
  assert.match(output, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noreferrer noopener">docs<\/a>/);
  assert.match(output, /<a href="http:\/\/example\.org\/path" target="_blank" rel="noreferrer noopener">http:\/\/example\.org\/path<\/a>\./);
});

test("raw HTML is escaped in text, code, and link targets", () => {
  const output = html('<img src=x onerror=alert(1)>\n\n```\n<script>alert(1)</script>\n```\n\n[x](https://a.example/"onmouseover="alert(1))');
  assert.doesNotMatch(output, /<img|<script/);
  assert.match(output, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(output, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(output, /href="[^"]*"onmouseover/);
});

test("fences close only on a bare fence and an unclosed fence runs to the end", () => {
  assert.deepEqual(MarkdownParser.blocks("````md\n```js\nlet a = 1;\n```\n````\nafter"), [
    { kind: "code", language: "md", text: "```js\nlet a = 1;\n```" },
    { kind: "paragraph", lines: ["after"] },
  ]);
  assert.deepEqual(MarkdownParser.blocks("```\nfirst\n```python\nstill code"), [{ kind: "code", language: "", text: "first\n```python\nstill code" }]);
  assert.deepEqual(MarkdownParser.blocks("# Learning C#\n## Title ##"), [
    { kind: "heading", level: 1, text: "Learning C#" },
    { kind: "heading", level: 2, text: "Title" },
  ]);
});

test("underscores inside words stay literal and nested list text is kept", () => {
  assert.equal(html("call some_var_name and other_thing"), '<div class="ed-md"><p>call some_var_name and other_thing</p></div>');
  assert.match(html("an _emphasis_ here"), /<em>emphasis<\/em>/);
  const list = MarkdownParser.blocks("- one\n  - two\n    - three\n- four");
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], { kind: "list", ordered: false, start: 1, items: ["one", "two\n- three", "four"] });
});
