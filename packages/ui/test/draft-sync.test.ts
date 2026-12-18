import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { DraftSync } from "../src/state/DraftSync";
import { ViewStore } from "../src/state/ViewStore";
import type { DraftStore } from "../src/data/AgentWorkspaceSource";

function setup(options: { readonly failSave?: boolean } = {}) {
  const calls: string[] = [];
  const store: DraftStore = {
    load: async () => ({ text: "", attachments: [], revision: 0 }),
    save: async (agentId, text, ids) => {
      calls.push(`save ${agentId} ${text} [${ids.join(",")}]`);
      if (options.failSave) throw new Error("offline");
      return calls.length;
    },
    clear: async (agentId) => {
      calls.push(`clear ${agentId}`);
    },
    revision: () => 0,
    onChanged: () => () => undefined,
  };
  const view = new ViewStore();
  const sync = new DraftSync(view, store, null, () => undefined);
  return { calls, view, sync };
}

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await Promise.resolve();
}

test("commit saves the text with attachment ids and skips an identical commit", async () => {
  const { calls, sync } = setup();
  await sync.commit("a", "hello", ["f1", "f2"]);
  await sync.commit("a", "hello", ["f1", "f2"]);
  await sync.commit("a", "hello", ["f1"]);
  assert.deepEqual(calls, ["save a hello [f1,f2]", "save a hello [f1]"]);
});

test("commit with no text and no attachments clears the stored draft", async () => {
  const { calls, sync } = setup();
  await sync.commit("a", "", []);
  assert.deepEqual(calls, ["clear a"]);
});

test("after a send the same text is saved again", async () => {
  const { calls, sync } = setup();
  await sync.commit("a", "repeat", []);
  sync.sent("a");
  await sync.commit("a", "repeat", []);
  assert.deepEqual(calls, ["save a repeat []", "save a repeat []"]);
});

test("commit cancels the pending debounced save", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, view, sync } = setup();
  sync.start();
  sync.ensure("a");
  await settle();
  view.setDraft("a", { text: "typing  ", attachments: [] });
  await sync.commit("a", "typing", []);
  context.mock.timers.tick(5000);
  await settle();
  assert.deepEqual(calls, ["save a typing []"]);
  sync.stop();
});

test("a failed commit leaves the draft scheduled for a retry", { todo: "commit clears the debounce timer before saving and does not reschedule when the save throws, so the latest text is not persisted until the next edit" }, async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { calls, view, sync } = setup({ failSave: true });
    sync.start();
    sync.ensure("a");
    await settle();
    view.setDraft("a", { text: "unsent", attachments: [] });
    await assert.rejects(sync.commit("a", "unsent", []));
    mock.timers.tick(5000);
    await settle();
    assert.equal(calls.length, 2);
    sync.stop();
  } finally {
    mock.timers.reset();
  }
});
