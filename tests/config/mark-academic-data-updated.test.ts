import { beforeEach, describe, expect, it, vi } from "vitest";

const { writeAuditLog, revalidateTag, single, update, readAppConfig } = vi.hoisted(() => ({
  writeAuditLog: vi.fn(),
  revalidateTag: vi.fn(),
  single: vi.fn(),
  update: vi.fn(),
  readAppConfig: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin-audit", () => ({ writeAuditLog }));
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/lib/config/app-config-core", () => ({
  readAppConfig,
  mapAppConfigRow: (row: Record<string, unknown>) => ({
    currentYear: row.current_year,
    currentSem: row.current_sem,
    isPreenrollmentOpen: row.is_preenrollment_open,
    databaseLastUpdate: row.database_last_update,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }),
}));
vi.mock("@/lib/supabase/admin", () => {
  const builder: Record<string, unknown> = {
    update: (value: unknown) => {
      update(value);
      return builder;
    },
    eq: () => builder,
    select: () => builder,
    single,
  };
  return { default: { from: () => builder } };
});

vi.mock("@/lib/time/macau", () => ({ macauCalendarDate: () => "2026-12-18" }));

import { markAcademicDataUpdated } from "@/lib/config/mark-academic-data-updated";

describe("markAcademicDataUpdated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readAppConfig.mockResolvedValue({
      databaseLastUpdate: "2026-08-08",
    });
    single.mockResolvedValue({
      data: {
        current_year: 2026,
        current_sem: 1,
        is_preenrollment_open: true,
        database_last_update: "2026-12-18",
        updated_at: "2026-12-18T00:00:00.000Z",
        updated_by: "user_platform",
      },
      error: null,
    });
  });

  it("writes the Macau date, revalidates caches, and audits", async () => {
    await markAcademicDataUpdated("user_platform");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        database_last_update: "2026-12-18",
        updated_by: "user_platform",
      }),
    );
    expect(revalidateTag).toHaveBeenCalledWith("app-config");
    expect(revalidateTag).toHaveBeenCalledWith("course");
    expect(revalidateTag).toHaveBeenCalledWith("catalog");
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "config.update",
        before: { database_last_update: "2026-08-08" },
        after: { database_last_update: "2026-12-18" },
      }),
    );
  });
});