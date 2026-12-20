export function normalizeInstructorToolName(name: string): string {
  return name.trim().toUpperCase();
}

export function instructorLookupKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}

/** Token pattern for instructor search RPCs that still match stored names literally. */
export function instructorSearchFallbackKeyword(keyword: string | null | undefined): string | null {
  if (!keyword) return null;
  const collapsed = instructorLookupKey(keyword);
  if (!collapsed.includes(" ")) return null;
  return collapsed.split(" ").join("%");
}
