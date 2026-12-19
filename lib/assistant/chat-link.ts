import { SITE_URL } from "@/lib/site";

const SITE_HOST = new URL(SITE_URL).hostname;

export type ChatLinkResolveOptions = {
  /** Defaults to `window.location.origin` in the browser. */
  currentOrigin?: string;
};

/**
 * When a markdown href should stay in-app beside the assistant panel, returns the path
 * for `next/link` (pathname + search + hash). Otherwise null.
 */
export function resolveChatLinkHref(
  href: string | undefined,
  options: ChatLinkResolveOptions = {},
): string | null {
  if (!href?.trim()) return null;

  const trimmed = href.trim();

  if (trimmed.startsWith("//")) return null;

  if (trimmed.startsWith("/")) {
    try {
      const url = new URL(trimmed, "http://local.invalid");
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return trimmed;
    }
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const currentOrigin =
    options.currentOrigin ??
    (typeof window !== "undefined" ? window.location.origin : undefined);

  if (currentOrigin && parsed.origin === currentOrigin) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }

  if (parsed.hostname === SITE_HOST) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }

  return null;
}