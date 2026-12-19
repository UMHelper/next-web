import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { Response } from "@/components/ai-elements/response";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} data-next-link="true" {...props}>
      {children}
    </a>
  ),
}));

afterEach(() => cleanup());

describe("Response markdown links", () => {
  it("renders relative site links for client navigation", () => {
    render(<Response>See [reviews](/reviews/ACCT1000).</Response>);
    const link = screen.getByRole("link", { name: "reviews" });
    expect(link.getAttribute("href")).toBe("/reviews/ACCT1000");
    expect(link.getAttribute("data-next-link")).toBe("true");
    expect(link.getAttribute("target")).toBeNull();
  });

  it("rewrites umeh.top markdown links to in-app paths", () => {
    render(<Response>[ACCT1000](https://umeh.top/course/ACCT1000)</Response>);
    const link = screen.getByRole("link", { name: "ACCT1000" });
    expect(link.getAttribute("href")).toBe("/course/ACCT1000");
    expect(link.getAttribute("data-next-link")).toBe("true");
    expect(link.getAttribute("target")).toBeNull();
  });

  it("keeps unrelated http links external", () => {
    render(<Response>[App Store](https://apps.apple.com/app/id6804686377)</Response>);
    const link = screen.getByRole("link", { name: "App Store" });
    expect(link.getAttribute("href")).toBe("https://apps.apple.com/app/id6804686377");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(link.getAttribute("data-next-link")).toBeNull();
  });
});