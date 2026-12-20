import {
  instructorLookupKey,
  normalizeInstructorToolName,
} from "@/lib/database/instructor-name";
import supabaseServer from "@/lib/supabase/server";

export {
  instructorLookupKey,
  instructorSearchFallbackKeyword,
  normalizeInstructorToolName,
} from "@/lib/database/instructor-name";

function readProfId(value: unknown): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const name = (value as { prof_id?: unknown }).prof_id;
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function uniqueNames(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  return [...new Set(rows.map(readProfId).filter((name): name is string => name !== null))];
}

async function lookupExact(name: string, signal?: AbortSignal): Promise<string | null> {
  let query = supabaseServer.from("prof_with_course").select("prof_id").eq("prof_id", name);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw error;
  return uniqueNames(data).find((stored) => stored === name) ?? null;
}

/** Maps a tool/page instructor name onto the stored `prof_id`, including double spaces. */
export async function resolveStoredInstructorName(
  name: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const upper = normalizeInstructorToolName(trimmed);
  const exact = (await lookupExact(upper, signal)) ?? (trimmed !== upper ? await lookupExact(trimmed, signal) : null);

  if (exact) return exact;

  const key = instructorLookupKey(upper);
  const pattern = key.split(" ").filter(Boolean).join("%");
  if (!pattern) return null;

  let query = supabaseServer.from("prof_with_course").select("prof_id").ilike("prof_id", pattern);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw error;

  const matches = uniqueNames(data).filter((stored) => instructorLookupKey(stored) === key);
  const resolved = matches.length === 1 ? matches[0]! : matches.includes(upper) ? upper : null;

  return resolved;
}
