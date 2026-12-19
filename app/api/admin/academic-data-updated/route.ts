import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { apiError } from "@/lib/api-response";
import { markAcademicDataUpdated } from "@/lib/config/mark-academic-data-updated";
import { isReadonlyPreview } from "@/lib/supabase/readonly-guard";

export const dynamic = "force-dynamic";

export async function POST() {
  const admin = await requireAdmin({ platformOnly: true });
  if (!admin.ok) return admin.response;

  if (isReadonlyPreview()) {
    return apiError("forbidden", "Preview database is read-only", 403);
  }

  try {
    const config = await markAcademicDataUpdated(admin.session.userId);
    return NextResponse.json({ config });
  } catch (error) {
    console.error(
      "[academic-data-updated] failed:",
      error instanceof Error ? error.message : String(error),
    );
    return apiError("internal_error", "Unable to record academic data update", 500);
  }
}