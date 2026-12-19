import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const setActivePlan = vi.fn();

vi.mock("@/components/assistant/use-assistant-planner-context", () => ({
  useAssistantPlannerContext: () => ({
    hasActivePlan: true,
    activeClientRef: "plan-a",
    activePlanName: "Plan A",
    planEmpty: false,
    plansThisTerm: [
      { clientRef: "plan-a", name: "Plan A" },
      { clientRef: "plan-b", name: "Plan B" },
    ],
    otherPlansThisTerm: 1,
    setActivePlan,
  }),
}));

import { AssistantContextStrip } from "@/components/assistant/assistant-context-strip";

describe("AssistantContextStrip", () => {
  it("shows the current timetable control without the page chip", () => {
    render(<AssistantContextStrip />);

    expect(screen.queryByText("Course CISC3014")).toBeNull();
    expect(screen.getByText("Current timetable")).toBeTruthy();
    expect(screen.getByText("目前使用的課表")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: /Current timetable/ })).toBeTruthy();
    expect(screen.getByText("My Timetable")).toBeTruthy();
    expect(screen.getByText("我的課表")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Plan B" })).toBeTruthy();
  });

  it("calls setActivePlan when the student picks another plan", () => {
    render(<AssistantContextStrip />);

    const select = screen.getByRole("combobox", { name: /Current timetable/ });
    fireEvent.change(select, { target: { value: "plan-b" } });
    expect(setActivePlan).toHaveBeenCalledWith("plan-b");
  });
});