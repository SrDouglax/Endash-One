export type ImportKind = "memory" | "skill" | "instructions" | "configuration" | "settings" | "theme" | "session" | "database" | "events" | "other";

export function importKind(kind: string): ImportKind {
  switch (kind) {
    case "memory":
    case "skill":
    case "instructions":
    case "configuration":
    case "settings":
    case "theme":
    case "session":
    case "database":
    case "events":
      return kind;
    default:
      return "other";
  }
}
