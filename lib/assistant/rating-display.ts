import { RATING_SCALES } from "@/lib/assistant/rating-semantics";

const SCALE_KEYS = new Set(RATING_SCALES.map((row) => row.key));

export type RatingRow = {
  result?: number | null;
  grade?: number | null;
  difficulty?: number | null;
  reward?: number | null;
  sampleSize?: number | null;
};

function formatScore(value: number): string {
  if (!Number.isFinite(value)) return "";
  return value.toFixed(1).replace(/\.0$/, "");
}

/** Compact site-aligned labels for chat cards (Overall, Grade, Difficulty, Useful). */
export function compactRatingFacts(row: RatingRow): string | null {
  const parts: string[] = [];
  const push = (key: keyof RatingRow, label: string) => {
    const value = row[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    parts.push(`${label} ${formatScore(value)}`);
  };
  push("result", "Overall");
  push("grade", "Grade");
  push("difficulty", "Difficulty");
  push("reward", "Useful");
  if (!parts.length) return null;
  if (typeof row.sampleSize === "number" && row.sampleSize > 0) {
    parts.push(`${row.sampleSize} reviews`);
  }
  return parts.join(" · ");
}

export function isRatingKey(key: string): key is keyof RatingRow {
  return SCALE_KEYS.has(key as (typeof RATING_SCALES)[number]["key"]);
}