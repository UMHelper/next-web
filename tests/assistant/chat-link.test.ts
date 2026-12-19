import { describe, expect, it } from "vitest";

import { resolveChatLinkHref } from "@/lib/assistant/chat-link";

describe("resolveChatLinkHref", () => {
  it("maps root-relative paths", () => {
    expect(resolveChatLinkHref("/reviews/ACCT1000")).toBe("/reviews/ACCT1000");
    expect(resolveChatLinkHref("/course/ACCT1000?q=1#top")).toBe("/course/ACCT1000?q=1#top");
  });

  it("does not treat protocol-relative URLs as in-app", () => {
    expect(resolveChatLinkHref("//evil.example/phish")).toBeNull();
  });

  it("maps production site URLs to paths", () => {
    expect(resolveChatLinkHref("https://umeh.top/course/ACCT1000")).toBe("/course/ACCT1000");
    expect(resolveChatLinkHref("http://umeh.top/professor/CHAN%20TAI%20MAN")).toBe(
      "/professor/CHAN%20TAI%20MAN",
    );
  });

  it("maps current-origin absolute URLs to paths", () => {
    expect(
      resolveChatLinkHref("http://localhost:3000/catalog/FST", {
        currentOrigin: "http://localhost:3000",
      }),
    ).toBe("/catalog/FST");
  });

  it("leaves unrelated http(s) URLs external", () => {
    expect(resolveChatLinkHref("https://apps.apple.com/app/id123")).toBeNull();
    expect(resolveChatLinkHref("https://example.com/course/X")).toBeNull();
  });

  it("leaves non-http schemes unset", () => {
    expect(resolveChatLinkHref("mailto:test@example.com")).toBeNull();
  });
});