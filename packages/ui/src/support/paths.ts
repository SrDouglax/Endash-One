export function shortFolder(folder: string, segments = 2): string {
  const parts = folder.split("/").filter(Boolean);
  if (parts.length <= segments) return folder;
  return parts.slice(-segments).join("/");
}
