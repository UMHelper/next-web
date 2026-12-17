import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { plannerMock, toastErrorMock } = vi.hoisted(() => ({
  plannerMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/timetable/planner-provider", () => ({ useTimetablePlanner: plannerMock }));
vi.mock("@/lib/notify", () => ({
  toast: { error: toastErrorMock, success: vi.fn(), info: vi.fn() },
}));

import ProposalCard from "@/components/timetable/proposal-card";
import type { PlannerContextValue } from "@/components/timetable/planner-provider";
import { planVersion, type ProposalOperation, type TimetableProposal } from "@/lib/timetable/proposal";
import { normalizePlanSection, type PlanSection, type Weekday } from "@/lib/timetable/schema";
import { createEmptyStore, PLANNER_TERM_UNAVAILABLE, type LocalPlan } from "@/lib/timetable/store";

const section = (code: string, sec: string, date: Weekday, time: string, prof = "CHAN"): PlanSection =>
  normalizePlanSection({ code, prof, section: sec, schedules: [{ date, time, location: "" }] });

const A = section("CISC3001", "001", "MON", "09:00-10:15");
const B = section("ECON1001", "003", "TUE", "14:00-15:15");
const C = section("GEST1000", "002", "SAT", "09:00-12:00");
const D = section("MATH1010", "001", "MON", "10:00-11:00");

const plan = (sections: PlanSection[], clientRef = "plan-1", name = "我的课表"): LocalPlan => ({
  clientRef,
  name,
  year: 2026,
  sem: 2,
  payload: { schemaVersion: 1, sections },
  revision: 1,
  syncState: "idle",
});

const planner = (overrides: Partial<PlannerContextValue> = {}) => {
  const activePlan = "activePlan" in overrides ? overrides.activePlan : plan([A]);
  const value = {
    store: {
      ...createEmptyStore(),
      plans: activePlan ? { [activePlan.clientRef]: activePlan } : {},
    },
    loadState: "ready",
    serverLoad: "ok",
    syncState: "idle",
    currentTerm: { year: 2026, sem: 2 },
    createPlan: vi.fn(() => plan([], "plan-2", "New")),
    setPlanSections: vi.fn(() => ({ ok: true as const })),
    resolveConflict: vi.fn(async () => undefined),
    ...overrides,
    activePlan,
  } as unknown as PlannerContextValue;
  plannerMock.mockReturnValue(value);
  return value;
};

const edit = (base: PlanSection[], operations: ProposalOperation[]): TimetableProposal => ({
  kind: "edit",
  baseVersion: planVersion(base),
  operations,
  unresolved: [],
});

const importOf = (base: PlanSection[], sections: PlanSection[]): TimetableProposal => ({
  kind: "import",
  baseVersion: planVersion(base),
  operations: [{ type: "import", sections }],
  unresolved: [],
});

const status = () => screen.getByRole("status").textContent;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ProposalCard", () => {
  it("shows the change and its clash, and approves into the active plan", () => {
    const value = planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);

    expect(screen.getByText("Adding (1)")).toBeTruthy();
    expect(screen.getByText("MATH1010-001")).toBeTruthy();
    expect(screen.getByText("Clashes (1)")).toBeTruthy();
    expect(status()).toContain("Nothing changes until you approve.");
    expect(status()).toContain("在你批准之前，不會有任何變更。");

    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-1", [A, D]);
    expect(status()).toContain("Saved to 我的课表.");
    expect(status()).toContain("已儲存到 我的课表。");
  });

  it("lets the student choose how an import applies", () => {
    planner({ activePlan: plan([A, B]) });
    const imported = [section("CISC3001", "001", "MON", "09:00-10:15", "LEE"), C];
    render(<ProposalCard proposal={importOf([A, B], imported)} />);

    expect(screen.getByRole("radio", { name: /^Replace plan/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Leaving (1)")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /^Merge/ }));
    expect(screen.queryByText(/^Leaving/)).toBeNull();
    expect(screen.getByText("Unchanged: CISC3001-001, ECON1001-003")).toBeTruthy();
  });

  it("creates a separate plan for New plan", () => {
    const value = planner({ activePlan: plan([A, B]) });
    render(<ProposalCard proposal={importOf([A, B], [A, C])} />);

    fireEvent.click(screen.getByRole("radio", { name: /^New plan/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(value.createPlan).toHaveBeenCalledWith("我的课表 (SI WEB)");
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-2", [A, C]);
  });

  it("creates the first plan when there is none", () => {
    const value = planner({ activePlan: undefined });
    render(<ProposalCard proposal={importOf([], [C])} />);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(value.createPlan).toHaveBeenCalledWith("我的课表");
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-2", [C]);
  });

  it("writes nothing when a plan cannot be created yet", () => {
    const value = planner({ activePlan: undefined, createPlan: vi.fn(() => null) });
    render(<ProposalCard proposal={importOf([], [C])} />);

    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(toastErrorMock).toHaveBeenCalledWith(PLANNER_TERM_UNAVAILABLE);
    expect(value.setPlanSections).not.toHaveBeenCalled();
  });

  it("marks a proposal built on an older plan as stale", () => {
    planner({ activePlan: plan([A, B]) });
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    expect(status()).toContain("Your plan changed. Ask again.");
    expect(status()).toContain("你的課表已變更，請再問一次。");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("says when the plan already matches", () => {
    planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: A }])} />);
    expect(status()).toContain("Your timetable already matches this.");
    expect(status()).toContain("你的課表已經跟這份一樣。");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("refuses a result over the plan limit", () => {
    planner({ activePlan: undefined });
    const many = Array.from({ length: 31 }, (_, index) =>
      section(`AAAA${1000 + index}`, "001", "MON", "08:00-08:30"),
    );
    render(<ProposalCard proposal={importOf([], many)} />);
    expect(screen.getByText(/a plan holds at most 30/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("rejects without writing", () => {
    const value = planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    fireEvent.click(screen.getByRole("button", { name: /^Reject/ }));
    expect(status()).toContain("Not applied.");
    expect(status()).toContain("未套用。");
    expect(value.setPlanSections).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("follows the save through the planner's sync state", () => {
    planner();
    const proposal = edit([A], [{ type: "add", section: D }]);
    const { rerender } = render(<ProposalCard proposal={proposal} />);
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));

    planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": plan([A, D]) },
        outbox: [
          { id: "m1", type: "update_plan", clientRef: "plan-1", baseRevision: 1, createdAt: 0, attempts: 0 },
        ],
      },
    });
    rerender(<ProposalCard proposal={proposal} />);
    expect(status()).toContain("Saving…");
    expect(status()).toContain("儲存中…");

    const conflicted = planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": { ...plan([A, D]), syncState: "conflict" } },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);
    expect(status()).toContain("This plan was changed somewhere else. Choose which version to keep.");
    expect(status()).toContain("這份課表在別的地方被改過。請選擇要保留哪個版本。");
    fireEvent.click(screen.getByRole("button", { name: /^Keep this version/ }));
    expect(conflicted.resolveConflict).toHaveBeenCalledWith("plan-1", "keepLocal");
  });

  it("keeps conflict UI and clears discarded when the student switches back to keep this version", async () => {
    planner();
    const proposal = edit([A], [{ type: "add", section: D }]);
    const { rerender } = render(<ProposalCard proposal={proposal} />);
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));

    const conflicted = planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": { ...plan([A, D]), syncState: "conflict" } },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);

    await fireEvent.click(screen.getByRole("button", { name: /^Use the other version/ }));
    expect(conflicted.resolveConflict).toHaveBeenCalledWith("plan-1", "useServer");

    rerender(<ProposalCard proposal={proposal} />);

    expect(status()).toContain("This plan was changed somewhere else. Choose which version to keep.");
    expect(status()).toContain("這份課表在別的地方被改過。請選擇要保留哪個版本。");
    expect(screen.getByText("Adding (1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Keep this version/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Use the other version/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Keep this version/ }));
    expect(conflicted.resolveConflict).toHaveBeenCalledWith("plan-1", "keepLocal");

    planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": plan([A, D]) },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);
    expect(status()).not.toContain("You kept the other version");
  });

  it("ignores keep while use-server is in flight", async () => {
    let settleUseServer: () => void = () => {};
    const useServerPromise = new Promise<void>((resolve) => {
      settleUseServer = () => resolve();
    });
    const resolveConflict = vi.fn((ref: string, mode: string) => {
      if (mode === "useServer") return useServerPromise;
      return Promise.resolve();
    });

    planner();
    const proposal = edit([A], [{ type: "add", section: D }]);
    const { rerender } = render(<ProposalCard proposal={proposal} />);
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));

    const conflicted = planner({
      resolveConflict,
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": { ...plan([A, D]), syncState: "conflict" } },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);

    fireEvent.click(screen.getByRole("button", { name: /^Use the other version/ }));
    expect(screen.getByRole("button", { name: /^Keep this version/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: /^Use the other version/ })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: /^Keep this version/ }));
    expect(resolveConflict).toHaveBeenCalledTimes(1);
    expect(resolveConflict).toHaveBeenCalledWith("plan-1", "useServer");

    settleUseServer();
    await useServerPromise;

    planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": plan([A, D]) },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);

    expect(status()).toContain("Not applied. You kept the other version.");
    expect(status()).toContain("未套用。你保留了另一個版本。");
    expect(conflicted.resolveConflict).not.toHaveBeenCalledWith("plan-1", "keepLocal");
  });

  it("shows discarded when the student uses the other version", async () => {
    planner();
    const proposal = edit([A], [{ type: "add", section: D }]);
    const { rerender } = render(<ProposalCard proposal={proposal} />);
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));

    const conflicted = planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": { ...plan([A, D]), syncState: "conflict" } },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);

    await fireEvent.click(screen.getByRole("button", { name: /^Use the other version/ }));
    expect(conflicted.resolveConflict).toHaveBeenCalledWith("plan-1", "useServer");

    planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": plan([A, D]) },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);

    expect(status()).toContain("Not applied. You kept the other version.");
    expect(status()).toContain("未套用。你保留了另一個版本。");
    expect(screen.queryByText(/^Saved to/)).toBeNull();
    expect(screen.queryByText(/^Adding/)).toBeNull();
  });

  it("waits for the planner before offering approval", () => {
    planner({ loadState: "loading" });
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    expect(status()).toContain("Loading your timetable…");
    expect(status()).toContain("正在載入你的課表…");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("never offers to empty the plan when nothing could be imported", () => {
    const value = planner({ activePlan: plan([A, B]) });
    render(
      <ProposalCard
        proposal={{ ...importOf([A, B], []), unresolved: [{ label: "ECON1001-003", reason: "not_offered" }] }}
      />,
    );
    expect(status()).toContain("None of these sections are offered this term.");
    expect(status()).toContain("這些班別本學期都沒有開課。");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.queryByText(/^Leaving/)).toBeNull();
    expect(value.setPlanSections).not.toHaveBeenCalled();
  });

  it("lists what could not be included and sections without meeting times", () => {
    planner({ activePlan: undefined });
    const noTimes = normalizePlanSection({ code: "GEND1001", prof: "WONG", section: "001", schedules: [] });
    render(
      <ProposalCard
        proposal={{
          ...importOf([], [noTimes]),
          unresolved: [{ label: "ECON1001-003", reason: "not_offered" }],
        }}
      />,
    );
    expect(screen.getByText("ECON1001-003: not offered this term")).toBeTruthy();
    expect(screen.getByText("no meeting times")).toBeTruthy();
  });

  it("shows only the decision in the actions variant", () => {
    const value = planner({ activePlan: plan([A, B]) });
    render(<ProposalCard proposal={edit([A, B], [{ type: "remove", courseCode: "ECON1001" }])} variant="actions" />);

    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByText(/^Adding/)).toBeNull();
    expect(screen.queryByText(/^Unchanged/)).toBeNull();
    expect(screen.getByText("Leaving (1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-1", [A]);
  });
});
