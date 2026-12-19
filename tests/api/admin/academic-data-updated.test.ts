import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const { requireAdmin, markAcademicDataUpdated, isReadonlyPreview } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  markAcademicDataUpdated: vi.fn(),
  isReadonlyPreview: vi.fn(),
}));

vi.mock("@/lib/admin-auth", () => ({ requireAdmin }));
vi.mock("@/lib/config/mark-academic-data-updated", () => ({ markAcademicDataUpdated }));
vi.mock("@/lib/supabase/readonly-guard", () => ({ isReadonlyPreview }));

import { POST } from "@/app/api/admin/academic-data-updated/route";

describe("POST /api/admin/academic-data-updated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({
      ok: true,
      session: { userId: "user_platform", isPlatformAdmin: true },
    });
    isReadonlyPreview.mockReturnValue(false);
    markAcademicDataUpdated.mockResolvedValue({
      currentYear: 2026,
      currentSem: 1,
      isPreenrollmentOpen: true,
      databaseLastUpdate: "2026-12-18",
      updatedAt: "2026-12-18T00:00:00.000Z",
      updatedBy: "user_platform",
    });
  });

  it("requires platform admin", async () => {
    requireAdmin.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: { code: "forbidden", message: "x" } }, { status: 403 }),
    });
    const response = await POST();
    expect(response.status).toBe(403);
    expect(requireAdmin).toHaveBeenCalledWith({ platformOnly: true });
  });

  it("rejects preview readonly workers", async () => {
    isReadonlyPreview.mockReturnValue(true);
    const response = await POST();
    expect(response.status).toBe(403);
    expect(markAcademicDataUpdated).not.toHaveBeenCalled();
  });

  it("stamps the Macau date through the shared helper", async () => {
    const response = await POST();
    expect(response.status).toBe(200);
    expect(markAcademicDataUpdated).toHaveBeenCalledWith("user_platform");
    await expect(response.json()).resolves.toEqual({
      config: expect.objectContaining({ databaseLastUpdate: "2026-12-18" }),
    });
  });
});