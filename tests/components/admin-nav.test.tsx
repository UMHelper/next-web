import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", async () => {
  const ReactModule = await import("react");
  return {
    default: ({ href, children, ...props }: Record<string, unknown>) =>
      ReactModule.createElement("a", { href, ...props }, children as React.ReactNode),
  };
});
const mockPathname = vi.hoisted(() => ({ value: "/admin/update" }));
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname.value }));

import AdminNav from "@/components/admin/admin-nav";

afterEach(cleanup);

describe("AdminNav", () => {
  it("shows the Update entry for platform admins", () => {
    const view = render(<AdminNav isPlatformAdmin />);
    const link = view.getByText("Update");
    expect(link.getAttribute("href")).toBe("/admin/update");
  });

  it("shows assistant admin tabs after the other entries for platform admins", () => {
    const view = render(<AdminNav isPlatformAdmin />);
    const links = view.getAllByRole("link");
    const last = links[links.length - 1];
    expect(last.textContent).toBe("AI Reports");
    expect(links.some((link) => link.textContent === "AI Assistant")).toBe(true);
  });

  it("shows the AI Assistant tab to every admin and keeps platform tabs hidden", () => {
    const view = render(<AdminNav isPlatformAdmin={false} />);
    expect(view.getByText("AI Assistant").getAttribute("href")).toBe("/admin/assistant");
    expect(view.queryByText("Update")).toBeNull();
    expect(view.queryByText("Admins")).toBeNull();
  });

  it("highlights only AI Reports on /admin/assistant/reports", () => {
    mockPathname.value = "/admin/assistant/reports";
    const view = render(<AdminNav isPlatformAdmin />);
    const activeClass = "text-brand-strong";
    const assistant = view.getByText("AI Assistant");
    const aiReports = view.getByText("AI Reports");
    expect(assistant.className).not.toContain(activeClass);
    expect(aiReports.className).toContain(activeClass);
    mockPathname.value = "/admin/update";
  });

  it("highlights AI Assistant on /admin/assistant but not on reports", () => {
    mockPathname.value = "/admin/assistant";
    const view = render(<AdminNav isPlatformAdmin />);
    const activeClass = "text-brand-strong";
    expect(view.getByText("AI Assistant").className).toContain(activeClass);
    expect(view.getByText("AI Reports").className).not.toContain(activeClass);
    mockPathname.value = "/admin/update";
  });
});
