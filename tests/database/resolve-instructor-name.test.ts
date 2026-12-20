import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const response: { data: unknown; error: unknown } = { data: [], error: null };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "ilike", "abortSignal"]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(response).then(resolve);
  return { response, builder, from: vi.fn(() => builder) };
});

vi.mock("@/lib/supabase/server", () => ({ default: { from: db.from } }));

import {
  instructorLookupKey,
  instructorSearchFallbackKeyword,
  normalizeInstructorToolName,
  resolveStoredInstructorName,
} from "@/lib/database/resolve-instructor-name";

describe("instructor name lookup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.response.data = [];
    db.response.error = null;
  });

  it("trims and upper-cases without collapsing stored double spaces", () => {
    expect(normalizeInstructorToolName("  Kuok  Weng Mui  ")).toBe("KUOK  WENG MUI");
    expect(instructorLookupKey("KUOK  WENG MUI")).toBe("KUOK WENG MUI");
    expect(instructorSearchFallbackKeyword("KUOK WENG MUI")).toBe("KUOK%WENG%MUI");
    expect(instructorSearchFallbackKeyword("Chan")).toBeNull();
  });

  it("resolves a single-space query to the unique stored double-space name", async () => {
    db.response.data = [{ prof_id: "KUOK  WENG MUI" }];

    await expect(resolveStoredInstructorName("KUOK WENG MUI")).resolves.toBe("KUOK  WENG MUI");
  });

  it("keeps an exact stored double-space name", async () => {
    db.response.data = [{ prof_id: "KUOK  WENG MUI" }];

    await expect(resolveStoredInstructorName("KUOK  WENG MUI")).resolves.toBe("KUOK  WENG MUI");
    expect(db.builder.eq).toHaveBeenCalledWith("prof_id", "KUOK  WENG MUI");
  });

  it("does not guess when collapsed lookup matches more than one stored name", async () => {
    db.response.data = [{ prof_id: "LOU CHAN HOU" }, { prof_id: "LOU  CHAN HOU" }];

    await expect(resolveStoredInstructorName("LOU CHAN HOU")).resolves.toBe("LOU CHAN HOU");
    await expect(resolveStoredInstructorName("LOU CHAN  HOU")).resolves.toBeNull();
  });
});
