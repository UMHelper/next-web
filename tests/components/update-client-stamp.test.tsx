import React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runTasks, parseScheduleWorkbook } = vi.hoisted(() => ({
  runTasks: vi.fn(),
  parseScheduleWorkbook: vi.fn(),
}));

vi.mock("@/lib/update/runner", () => ({ runTasks }));
vi.mock("@/lib/update/excel", () => ({ parseScheduleWorkbook }));
vi.mock("@/lib/update/relay-client", () => ({ createRelayClient: () => ({}) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import UpdateClient from "@/app/admin/update/update-client";

afterEach(cleanup);

describe("UpdateClient academic freshness stamp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(File.prototype, "arrayBuffer").mockResolvedValue(new ArrayBuffer(8));
    parseScheduleWorkbook.mockReturnValue([{ courseCode: "ACCT1000" } as never]);
    runTasks.mockResolvedValue(["ok"]);
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/api/admin/academic-data-updated")) {
        return new Response(JSON.stringify({ config: { databaseLastUpdate: "2026-12-18" } }), {
          status: 200,
        });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("stamps the freshness date only after all tasks succeed", async () => {
    const view = render(<UpdateClient />);
    const fileInput = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "schedule.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(view.getByText(/解析完成：1 行/)).toBeTruthy());

    fireEvent.click(view.getByRole("button", { name: "开始执行" }));

    await waitFor(() => expect(runTasks).toHaveBeenCalled());
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith("/api/admin/academic-data-updated", { method: "POST" }),
    );
    expect(view.getByText(/已更新首页数据新鲜度日期/)).toBeTruthy();
  });
});