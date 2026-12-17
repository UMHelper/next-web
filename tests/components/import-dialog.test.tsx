import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { plannerMock, resolveImportMock } = vi.hoisted(() => ({
  plannerMock: vi.fn(),
  resolveImportMock: vi.fn(),
}));

vi.mock("@/components/timetable/planner-provider", () => ({ useTimetablePlanner: plannerMock }));
vi.mock("@/lib/timetable/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/timetable/client")>();
  return { ...actual, resolveImport: resolveImportMock };
});
vi.mock("@/components/timetable/proposal-card", () => ({
  default: ({ proposal }: { proposal: unknown }) => <pre data-testid="proposal">{JSON.stringify(proposal)}</pre>,
}));

import ImportDialog from "@/components/timetable/import-dialog";
import { SIWEB_SAMPLE_PAIRS, SIWEB_TIMETABLE_SAMPLE } from "@/tests/fixtures/siweb-timetable";

const open = () => {
  render(<ImportDialog />);
  fireEvent.click(screen.getByRole("button", { name: "Import from SI WEB" }));
};

const paste = (value: string) =>
  fireEvent.change(screen.getByLabelText("SI WEB timetable text"), { target: { value } });

beforeEach(() => {
  plannerMock.mockReturnValue({ activePlan: undefined });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ImportDialog", () => {
  it("detects sections and sends only code-section pairs", async () => {
    resolveImportMock.mockResolvedValue({
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [{ courseCode: "ECOM1001", section: "003" }],
      duplicates: [],
      noMeetingTimes: [],
    });
    open();
    paste(SIWEB_TIMETABLE_SAMPLE);
    expect(screen.getByText("3 sections detected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Preview 預覽" }));
    await waitFor(() => expect(screen.getByTestId("proposal")).toBeTruthy());
    expect(resolveImportMock).toHaveBeenCalledWith(SIWEB_SAMPLE_PAIRS);
    const shown = screen.getByTestId("proposal").textContent ?? "";
    expect(shown).toContain('"reason":"not_offered"');
    expect(shown).not.toContain("LEONG KIT YEE");
  });

  it("explains when nothing is found", () => {
    open();
    paste("hello world");
    expect(screen.getByText("No courses found — check that the whole page was copied.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview 預覽" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("explains codes without sections", () => {
    open();
    paste("MATH1010\nCISC3001");
    expect(
      screen.getByText("Found course codes but no section numbers. Copy the Timetable page itself."),
    ).toBeTruthy();
  });

  it("explains a failed lookup", async () => {
    resolveImportMock.mockRejectedValue(new Error("down"));
    open();
    paste(SIWEB_TIMETABLE_SAMPLE);
    fireEvent.click(screen.getByRole("button", { name: "Preview 預覽" }));
    await waitFor(() => expect(screen.getByText("Course data is unavailable. Try again.")).toBeTruthy());
  });

  it("warns when the paste is from a different semester and keeps the warning after preview", async () => {
    plannerMock.mockReturnValue({ activePlan: undefined, currentTerm: { year: 2026, sem: 1 } });
    resolveImportMock.mockResolvedValue({
      term: { year: 2026, sem: 1 },
      resolved: [],
      notOffered: [{ courseCode: "CSCI2005", section: "001" }],
      duplicates: [],
      noMeetingTimes: [],
    });
    const warning =
      "This paste is for 2026/2027 AY Sem 2, but sections are matched against 2026/2027 AY Sem 1.";
    open();
    paste("Class Timetable (2nd Semester of Academic Year 2026/2027)\n08:30-09:45 CSCI2005(001) E22-G010");
    expect(screen.getByText(warning)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview 預覽" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Preview 預覽" }));
    await waitFor(() => expect(screen.getByTestId("proposal")).toBeTruthy());
    expect(screen.getByText(warning)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Paste again 重新貼上" }));
    expect(screen.queryByText(warning)).toBeNull();
  });

  it("does not warn when the paste matches the current semester", () => {
    plannerMock.mockReturnValue({ activePlan: undefined, currentTerm: { year: 2026, sem: 2 } });
    open();
    paste("Class Timetable (2nd Semester of Academic Year 2026/2027)\n08:30-09:45 CSCI2005(001) E22-G010");
    expect(screen.getByText("1 section detected")).toBeTruthy();
    expect(screen.queryByText(/This paste is for/)).toBeNull();
  });

  it("ignores a stale preview after closing and starting a new import", async () => {
    const firstResolution = {
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [{ courseCode: "ECOM1001", section: "003" }],
      duplicates: [],
      noMeetingTimes: [],
    };
    const secondResolution = {
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [{ courseCode: "GEST1000", section: "009" }],
      duplicates: [],
      noMeetingTimes: [],
    };

    let settleFirst!: (value: typeof firstResolution) => void;
    const firstDeferred = new Promise<typeof firstResolution>((resolve) => {
      settleFirst = resolve;
    });

    resolveImportMock.mockImplementationOnce(() => firstDeferred).mockResolvedValueOnce(secondResolution);

    open();
    paste(SIWEB_TIMETABLE_SAMPLE);
    fireEvent.click(screen.getByRole("button", { name: "Preview 預覽" }));

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Import from SI WEB" }));

    paste("GEST1000 (009)");
    expect(screen.getByText("1 section detected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview 預覽" }));

    await waitFor(() => {
      const shown = screen.getByTestId("proposal").textContent ?? "";
      expect(shown).toContain("GEST1000-009");
    });

    const beforeStale = screen.getByTestId("proposal").textContent ?? "";
    await act(async () => {
      settleFirst(firstResolution);
    });

    const afterStale = screen.getByTestId("proposal").textContent ?? "";
    expect(afterStale).toBe(beforeStale);
    expect(afterStale).not.toContain("ECOM1001-003");
    expect(afterStale).toContain("GEST1000-009");
  });
});