import { test } from "node:test";
import assert from "node:assert/strict";
import { ReplyText } from "../src/components/canvas/NodeReply";
import type { ConversationItem } from "../src/data/types";

function item(partial: Partial<ConversationItem>): ConversationItem {
  return { id: "x", agentId: "a", direction: "sent", kind: "message", counterpart: { kind: "user" }, text: "", attachments: [], at: 0, ...partial };
}

test("latest picks the last reply sent to the user or returned as a result", () => {
  assert.equal(ReplyText.latest(undefined), "");
  const items = [
    item({ text: "first answer" }),
    item({ text: "returned", kind: "returnResult", counterpart: { kind: "agent", id: "p" } }),
    item({ text: "to a peer", counterpart: { kind: "agent", id: "b" } }),
    item({ text: "question from the user", direction: "received" }),
    item({ text: "", kind: "message" }),
  ];
  assert.equal(ReplyText.latest(items), "returned");
  assert.equal(ReplyText.latest(items.slice(0, 1)), "first answer");
  assert.equal(ReplyText.latest(items.slice(2)), "");
});

test("plain strips Markdown markers and links and collapses blank lines", () => {
  const text = "# Title\n\n\n**Bold** and *soft* and ~~gone~~\n> quoted\n- item\n1. step\n\n[link](https://x.example) ![img](a.png) `code`";
  assert.equal(ReplyText.plain(text), "Title\nBold and soft and gone\nquoted\nitem\nstep\nlink img code");
});

test("plain drops closed code blocks and keeps the last 1200 characters", () => {
  assert.equal(ReplyText.plain("before\n```ts\nconst a = 1;\n```\nafter"), "before\nafter");
  const long = "a".repeat(1000) + "b".repeat(1000);
  const result = ReplyText.plain(long);
  assert.equal(result.length, 1200);
  assert.equal(result, "a".repeat(200) + "b".repeat(1000));
});

test("plain drops a code block that is still streaming", () => {
  assert.equal(ReplyText.plain("Here is the fix\n```ts\nconst value = compute(`x`);\nreturn val"), "Here is the fix");
});

test("plain keeps underscores inside identifiers", () => {
  assert.equal(ReplyText.plain("Edited my_file_name.ts and set MAX_RETRY_COUNT"), "Edited my_file_name.ts and set MAX_RETRY_COUNT");
  assert.equal(ReplyText.plain("an _emphasis_ word"), "an emphasis word");
});
