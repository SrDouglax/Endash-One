import { withAgentNames } from "../../support/AgentNames";
import type { AgentId, ConversationItem } from "../../data/types";
import { useLayoutEffect, useRef } from "react";
import { useWorkspace } from "../../runtime/context";

export class ReplyText {
  static latest(items: readonly ConversationItem[] | undefined): string {
    if (!items) return "";
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index];
      if (item && item.direction === "sent" && item.text && ((item.kind === "message" && item.counterpart?.kind === "user") || item.kind === "returnResult")) {
        return ReplyText.plain(item.text);
      }
    }
    return "";
  }

  static plain(text: string): string {
    return text
      .replace(/```[\s\S]*?(?:```|$)/g, "")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
      .replace(/(\*\*|\*|~~)(\S[^*_~]*?)\1/g, "$2")
      .replace(/(?<!\w)(__|_)(\S[^*_~]*?)\1(?!\w)/g, "$2")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim()
      .slice(-1200);
  }
}

export function useLatestReply(agentId: AgentId): string {
  return useWorkspace((state) => {
    const live = state.streaming[agentId];
    return withAgentNames(live ? ReplyText.plain(live) : ReplyText.latest(state.conversation[agentId]), state.agents);
  });
}

export function NodeReply({ text, follow = false }: { readonly text: string; readonly follow?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!follow || !box) return;
    const smooth = box.dataset.seen === "true" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    box.dataset.seen = "true";
  }, [text, follow]);
  if (!text) return null;
  return (
    <p ref={ref} className={follow ? "ed-node__reply ed-node__reply--follow nowheel" : "ed-node__reply"} title={follow ? undefined : text}>
      {text}
    </p>
  );
}
