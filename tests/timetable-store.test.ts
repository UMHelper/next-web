import { describe, expect, it } from "vitest";
import {
  applyAddSection,
  applyRemoveSection,
  applyReplaceSection,
  applySetSections,
  coalesceOutbox,
  createEmptyStore,
  duplicatePlanCopyName,
  queueMutation,
  upsertPlanLocal,
  type LocalPlan,
} from "@/lib/timetable/store";
import type { PlanSection } from "@/lib/timetable/schema";

const plan = (): LocalPlan => ({
  clientRef: "plan-1",
  name: "我的课表",
  year: 2026,
  sem: 1,
  payload: { schemaVersion: 1, sections: [] },
  revision: 1,
  syncState: "idle",
});

const section = (key: string, code: string): PlanSection => ({
  key,
  courseCode: code,
  prof: "P",
  section: key,
  color: "#2563eb",
  schedules: [{ date: "MON", time: "09:00-10:00", location: "E4" }],
});

describe("duplicatePlanCopyName", () => {
  it("uses (copy) and increments when names collide", () => {
    expect(duplicatePlanCopyName("我的课表", [])).toBe("我的课表 (copy)");
    expect(duplicatePlanCopyName("我的课表", ["我的课表 (copy)"])).toBe("我的课表 (copy 2)");
    expect(
      duplicatePlanCopyName("我的课表", ["我的课表 (copy)", "我的课表 (copy 2)"]),
    ).toBe("我的课表 (copy 3)");
  });

  it("truncates long names to stay within 80 characters", () => {
    const long = "A".repeat(80);
    const name = duplicatePlanCopyName(long, []);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.endsWith(" (copy)")).toBe(true);
  });
});

describe("timetable store", () => {
  it("adds and removes sections", () => {
    const added = applyAddSection(createEmptyStoreAndPlan(), "plan-1", section("A|P|01", "A"));
    expect(added.error).toBeUndefined();
    expect(added.store.plans["plan-1"].payload.sections).toHaveLength(1);

    const removed = applyRemoveSection(added.store, "plan-1", "A|P|01");
    expect(removed.plans["plan-1"].payload.sections).toHaveLength(0);
  });

  it("rejects duplicate and same-course sections", () => {
    const base = applyAddSection(
      createEmptyStoreAndPlan(),
      "plan-1",
      section("A|P|01", "A"),
    ).store;
    expect(applyAddSection(base, "plan-1", section("A|P|01", "A")).error).toBe(
      "duplicate",
    );
    expect(applyAddSection(base, "plan-1", section("A|P|02", "A")).error).toBe(
      "same-course",
    );
  });

  it("replaces the same course section explicitly", () => {
    const base = applyAddSection(
      createEmptyStoreAndPlan(),
      "plan-1",
      section("A|P|01", "A"),
    ).store;
    const replaced = applyReplaceSection(
      base,
      "plan-1",
      "A|P|01",
      section("A|P|02", "A"),
    );
    expect(replaced.plans["plan-1"].payload.sections.map((item) => item.key)).toEqual([
      "A|P|02",
    ]);
  });

describe("applySetSections", () => {
  it("replaces a plan's sections in one write", () => {
    const store = upsertPlanLocal(createEmptyStore(), plan());
    const result = applySetSections(store, "plan-1", [section("A", "ACCT1000"), section("B", "BIOL1000")]);
    expect(result.error).toBeUndefined();
    expect(result.store.plans["plan-1"].payload.sections.map((item) => item.key)).toEqual(["A", "B"]);
  });

  it("refuses two sections of one course and unknown plans", () => {
    const store = upsertPlanLocal(createEmptyStore(), plan());
    expect(applySetSections(store, "plan-1", [section("A", "ACCT1000"), section("B", "ACCT1000")]).error).toBe(
      "invalid",
    );
    expect(applySetSections(store, "missing", []).error).toBe("missing");
  });
});

  it("coalesces pending updates for the same plan", () => {
    const withFirst = queueMutation(createEmptyStoreAndPlan(), {
      type: "update_plan",
      clientRef: "plan-1",
      baseRevision: 1,
    });
    const withSecond = coalesceOutbox(withFirst, {
      type: "update_plan",
      clientRef: "plan-1",
      baseRevision: 1,
    });
    expect(withSecond.outbox).toHaveLength(1);
  });
});

function createEmptyStoreAndPlan() {
  return upsertPlanLocal(createEmptyStore(), plan());
}
