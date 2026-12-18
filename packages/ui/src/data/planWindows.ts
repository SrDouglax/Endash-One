import type { LocalizedText } from "./types";

export interface PlanWindowRef {
  readonly id: string;
  readonly minutes: number | null;
}

const DAY = 1440;
const WEEK = 7 * DAY;
const CODEX_SLOT = /^(?:(.+)\.)?(primary|secondary)$/;
const SPAN_WORDS = /(^|[\s._:/-])(5h|five[_-]?hours?|weekly|week|7d|seven[_-]?days?|daily|day|quota|bucket|window|limit)(?=$|[\s._:/-])/gi;
const SCOPE_LIMIT = 40;

function scopeName(raw: string): string {
  const words = raw.replace(/[_.:/-]+/g, " ").replace(/\s+/g, " ").trim();
  const clipped = words.length > SCOPE_LIMIT ? `${words.slice(0, SCOPE_LIMIT).trimEnd()}…` : words;
  return clipped ? clipped.charAt(0).toUpperCase() + clipped.slice(1) : raw;
}

function otherScope(id: string): string | null {
  const rest = id.replace(SPAN_WORDS, " ").replace(/[\s._:/-]+/g, " ").trim();
  return rest ? scopeName(rest) : null;
}

function parse(window: PlanWindowRef): { readonly minutes: number | null; readonly scope: string | null; readonly session: boolean } {
  if (window.id === "five_hour") return { minutes: window.minutes ?? 300, scope: null, session: true };
  if (window.id === "seven_day") return { minutes: window.minutes ?? WEEK, scope: null, session: false };
  if (window.id.startsWith("seven_day_")) return { minutes: window.minutes ?? WEEK, scope: scopeName(window.id.slice(10)), session: false };
  const slot = CODEX_SLOT.exec(window.id);
  if (slot) {
    const scope = slot[1] && slot[1] !== "codex" ? scopeName(slot[1]) : null;
    return { minutes: window.minutes, scope, session: slot[2] === "primary" };
  }
  return { minutes: window.minutes, scope: otherScope(window.id), session: window.minutes !== null && window.minutes < DAY };
}

function spanText(minutes: number): LocalizedText {
  if (minutes % DAY === 0) return { key: "usage.windows.days", params: { count: minutes / DAY } };
  if (minutes % 60 === 0) return { key: "usage.windows.hours", params: { count: minutes / 60 } };
  return { key: "usage.windows.minutes", params: { count: minutes } };
}

export function planWindowLabel(window: PlanWindowRef): LocalizedText {
  const { minutes, scope, session } = parse(window);
  if (minutes === WEEK) return scope ? { key: "usage.windows.weeklyScoped", params: { name: scope } } : { key: "usage.windows.weeklyAll" };
  const base: LocalizedText =
    minutes === null
      ? { key: "usage.windows.plan" }
      : session && minutes < DAY && minutes % 60 === 0
        ? { key: "usage.windows.session", params: { count: minutes / 60 } }
        : spanText(minutes);
  return scope ? { key: "usage.windows.scoped", params: { window: base, name: scope } } : base;
}
