import { test } from "node:test";
import assert from "node:assert/strict";
import { WorkspaceStore } from "../src/state/WorkspaceStore";
import type { WorkspaceEventDraft } from "../src/data/events";
import { NO_SPEND, type Agent } from "../src/data/types";

function agent(id: string, origin: Agent["origin"] = "canvas"): Agent {
  return {
    id,
    name: id,
    parentId: null,
    origin,
    model: { id: "p::m", name: "m", provider: "generic" },
    harness: null,
    folder: null,
    state: "idle",
    activity: null,
    spend: NO_SPEND,
    permissionMode: "readFreely",
    delegationDepth: 0,
    contextUsage: 0,
    createdAt: 0,
  };
}

function workspace(...ids: string[]) {
  const store = new WorkspaceStore();
  let sequence = 0;
  const apply = (draft: WorkspaceEventDraft) => {
    sequence += 1;
    return store.apply({ ...draft, sequence, at: sequence } as Parameters<WorkspaceStore["apply"]>[0]);
  };
  for (const id of ids) apply({ type: "agentCreated", agent: agent(id, id === "main" ? "main" : "canvas"), by: { kind: "user" } });
  return { store, apply };
}

test("replyStreamed sets the live text and an empty text removes it", () => {
  const { store, apply } = workspace("main");
  apply({ type: "replyStreamed", agentId: "main", text: "Hel" });
  apply({ type: "replyStreamed", agentId: "main", text: "Hello" });
  assert.deepEqual(store.state.streaming, { main: "Hello" });
  apply({ type: "replyStreamed", agentId: "main", text: null });
  assert.deepEqual(store.state.streaming, {});
  apply({ type: "replyStreamed", agentId: "main", text: "again" });
  apply({ type: "replyStreamed", agentId: "main", text: "" });
  assert.deepEqual(store.state.streaming, {});
});

test("replyStreamed for an unknown agent is ignored", () => {
  const { store, apply } = workspace("main");
  apply({ type: "replyStreamed", agentId: "ghost", text: "boo" });
  assert.deepEqual(store.state.streaming, {});
});

test("a message from the agent clears its live text and records the reply", () => {
  const { store, apply } = workspace("main", "other");
  apply({ type: "replyStreamed", agentId: "main", text: "Working" });
  apply({ type: "replyStreamed", agentId: "other", text: "Busy" });
  apply({ type: "messageSent", from: { kind: "user" }, to: { kind: "agent", id: "main" }, text: "hi", attachments: [] });
  assert.equal(store.state.streaming.main, "Working");
  apply({ type: "messageSent", from: { kind: "agent", id: "main" }, to: { kind: "user" }, text: "Working done", attachments: [] });
  assert.deepEqual(store.state.streaming, { other: "Busy" });
  const items = store.state.conversation.main ?? [];
  assert.deepEqual(
    items.map((item) => [item.direction, item.text]),
    [
      ["received", "hi"],
      ["sent", "Working done"],
    ],
  );
});

test("events at or below the current sequence are dropped", () => {
  const { store } = workspace("main");
  const sequence = store.state.sequence;
  assert.equal(store.apply({ type: "replyStreamed", agentId: "main", text: "late", sequence, at: 0 }), false);
  assert.deepEqual(store.state.streaming, {});
});

test("deleting an agent drops its live text", () => {
  const { store, apply } = workspace("main", "child");
  apply({ type: "replyStreamed", agentId: "child", text: "partial" });
  apply({ type: "replyStreamed", agentId: "main", text: "kept" });
  apply({ type: "agentDeleted", agentIds: ["child"] });
  assert.deepEqual(store.state.streaming, { main: "kept" });
});
