import { MACAU_TIME_ZONE, macauCalendarDate } from "./macau-calendar-date.mjs";

export { MACAU_TIME_ZONE, macauCalendarDate };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Homepage label for a stored academic refresh date (already a Macau calendar day). */
export function formatDatabaseLastUpdateLabel(value: string | null): string {
  if (!value || !DATE_RE.test(value)) return "Unknown";
  return value;
}

/** Start of the Macau calendar day containing `now`, as a UTC instant. */
export function macauStartOfDay(now = new Date()): Date {
  const midnight = parseMacauDateMidnight(macauCalendarDate(now));
  if (!midnight) throw new Error("Invalid Macau calendar date");
  return midnight;
}

/** Parse a stored YYYY-MM-DD as midnight in Macau for sitemap metadata. */
export function parseMacauDateMidnight(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const utc = new Date(`${year}-${month}-${day}T00:00:00+08:00`);
  return Number.isNaN(utc.getTime()) ? null : utc;
}