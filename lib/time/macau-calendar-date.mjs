export const MACAU_TIME_ZONE = "Asia/Macau";

/** Calendar date in Macau as YYYY-MM-DD (en-CA). */
export function macauCalendarDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MACAU_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}