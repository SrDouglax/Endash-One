import { WorkspaceCommandError } from "../AgentWorkspaceSource";
import type { RevisionBook } from "./BackendConnection";

export const SETTINGS_CONFLICT = "backend.settings.conflict";

export function isSettingsConflict(error: unknown): boolean {
  return error instanceof WorkspaceCommandError && error.key === SETTINGS_CONFLICT;
}

export function noteNewer(book: RevisionBook, key: string, revision: number | undefined): void {
  if (revision === undefined || revision < book.get(key)) return;
  book.note(key, revision);
}
