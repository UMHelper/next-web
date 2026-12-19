import { McpToolError } from "@/lib/mcp/errors";
import supabaseServer from "@/lib/supabase/server";

export type SupabaseLike = Pick<typeof supabaseServer, "from">;

function toRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is Record<string, unknown> =>
      entry !== null && typeof entry === "object" && !Array.isArray(entry),
  );
}

function readText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

export async function readEquivalentPrefixPrimaries(
  prefix: string,
  signal: AbortSignal,
  client: SupabaseLike = supabaseServer,
): Promise<string[]> {
  const builder = await client
    .from("course_equivalences")
    .select("primary_code")
    .ilike("equivalent_code", `${prefix}%`)
    .abortSignal(signal);

  if (builder.error) throw new McpToolError("temporarily_unavailable");

  const primaries = new Set<string>();
  for (const row of toRows(builder.data)) {
    const primary = readText(row.primary_code)?.toUpperCase();
    if (primary) primaries.add(primary);
  }
  return [...primaries];
}

export async function resolveExcludeCodesToPrimaries(
  codes: string[],
  signal: AbortSignal,
  client: SupabaseLike = supabaseServer,
): Promise<string[]> {
  const normalized = [...new Set(codes.map((code) => code.trim().toUpperCase()).filter(Boolean))];
  if (normalized.length === 0) return [];

  const builder = await client
    .from("course_equivalences")
    .select("primary_code,equivalent_code")
    .in("equivalent_code", normalized)
    .abortSignal(signal);

  if (builder.error) throw new McpToolError("temporarily_unavailable");

  const primaries = new Set<string>(normalized);
  for (const row of toRows(builder.data)) {
    const primary = readText(row.primary_code)?.toUpperCase();
    if (primary) primaries.add(primary);
  }
  return [...primaries];
}