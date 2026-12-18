import { test } from "node:test";
import assert from "node:assert/strict";
import type { BackendEvent } from "@endash/protocol";
import { ProtocolWorkspaceSource } from "../src/data/protocol/ProtocolWorkspaceSource";
import { ModelDirectory } from "../src/data/protocol/ModelDirectory";
import { RevisionBook, type BackendConnection, type BackendListener } from "../src/data/protocol/BackendConnection";
import type { WorkspaceEvent } from "../src/data/events";

const TIME = "2026-01-01T00:00:00.000Z";

const BACKEND_AGENT = {
  id: "main",
  parent: null,
  kind: "main",
  status: "idle",
  provider: "endash.providers.openai",
  model: "gpt",
  folder: "/work",
  mode: "read",
  depth: 0,
  revision: 1,
};

const USAGE = {
  paused: false,
  pendingDecisions: [],
  limits: { revision: 1, presets: [], usd: { day: null, month: null }, plans: [] },
  providers: [],
  agents: [],
  tasks: [],
};

async function connect() {
  let listener: BackendListener = () => undefined;
  let sequence = 0;
  const connection = {
    revisions: new RevisionBook(),
    listen: (next: BackendListener) => {
      listener = next;
      return () => undefined;
    },
    seedWith: () => undefined,
    onFault: () => () => undefined,
    open: async () => undefined,
    caughtUp: async () => undefined,
    call: async (method: string) => {
      if (method === "workspace.snapshot") return { agents: [BACKEND_AGENT], links: [], approvals: [], approvalHistory: [], usage: USAGE };
      throw new Error(`unexpected ${method}`);
    },
  } as unknown as BackendConnection;
  const directory = new ModelDirectory(connection);
  directory.load = async () => undefined;
  const source = new ProtocolWorkspaceSource(connection, directory);
  await source.loadSnapshot();
  const events: WorkspaceEvent[] = [];
  source.subscribe((event) => events.push(event));
  const send = (type: string, payload: Record<string, unknown>, live = true) => {
    sequence += 1;
    listener({ event: { type, sequence, timestamp: TIME, payload } as unknown as BackendEvent, live });
  };
  const streamed = () => events.flatMap((event) => (event.type === "replyStreamed" ? [event.text] : []));
  const start = (taskId: string) => send("task.started", { agentId: "main", taskId, parentTask: null, provider: "endash.providers.openai", unit: null, budget: null });
  return { source, send, start, streamed };
}

test("deltas accumulate into the live reply and completing the task clears it", async () => {
  const { source, send, start, streamed } = await connect();
  try {
  start("t1");
  send("agent.delta", { agentId: "main", taskId: "t1", text: "Hel" });
  send("agent.delta", { agentId: "main", taskId: "t1", text: "lo" });
  send("task.completed", { agentId: "main", taskId: "t1", answer: "Hello" });
  assert.deepEqual(streamed(), ["Hel", "Hello", null]);
  } finally {
    source.dispose();
  }
});

test("replayed deltas and deltas for unknown tasks are not streamed", async () => {
  const { source, send, start, streamed } = await connect();
  try {
  start("t1");
  send("agent.delta", { agentId: "main", taskId: "t1", text: "old" }, false);
  send("agent.delta", { agentId: "main", taskId: "missing", text: "nope" });
  assert.deepEqual(streamed(), []);
  } finally {
    source.dispose();
  }
});

test("a recorded assistant message starts the next live reply from empty", async () => {
  const { source, send, start, streamed } = await connect();
  try {
  start("t1");
  send("agent.delta", { agentId: "main", taskId: "t1", text: "Let me check." });
  send("agent.message", { agentId: "main", taskId: "t1", role: "assistant", content: "Let me check." });
  send("tool.started", { agentId: "main", taskId: "t1", tool: "read", callId: "c1" });
  send("agent.delta", { agentId: "main", taskId: "t1", text: "Found it." });
  assert.deepEqual(streamed(), ["Let me check.", "Found it."]);
  } finally {
    source.dispose();
  }
});

test("stopping a task clears the live reply", async () => {
  const { source, send, start, streamed } = await connect();
  try {
  start("t1");
  send("agent.delta", { agentId: "main", taskId: "t1", text: "partial" });
  send("task.stopped", { agentId: "main", taskId: "t1", actor: "user" });
  assert.deepEqual(streamed(), ["partial", null]);
  } finally {
    source.dispose();
  }
});
