import { getAppConfig } from "@/lib/config/app-config";
import { faculty, faculty_dept } from "@/lib/consant";
import { absoluteUrl, buildCatalogPath } from "@/lib/site";
import { parseMacauDateMidnight } from "@/lib/time/macau";

const FALLBACK_LAST_MODIFIED = new Date("2026-08-15T00:00:00+08:00");

function parseLastModified(value: string | null) {
  if (!value) return FALLBACK_LAST_MODIFIED;
  const parsed = parseMacauDateMidnight(value);
  return parsed ?? FALLBACK_LAST_MODIFIED;
}

export async function getSitemapLastModified() {
  const { databaseLastUpdate } = await getAppConfig();
  return parseLastModified(databaseLastUpdate);
}

export async function buildCatalogSitemap() {
  const entries: Array<{
    url: string;
    lastModified: Date;
    changeFrequency: "monthly";
    priority: number;
  }> = [];
  const lastModified = await getSitemapLastModified();

  for (const fac of faculty) {
    entries.push({
      url: absoluteUrl(buildCatalogPath([fac])),
      lastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    });

    for (const dept of faculty_dept[fac] ?? []) {
      entries.push({
        url: absoluteUrl(buildCatalogPath([fac, dept])),
        lastModified,
        changeFrequency: "monthly",
        priority: 0.7,
      });
    }
  }

  return entries;
}
