import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin-audit";
import { requireAdmin } from "@/lib/admin-auth";
import { apiError, readJsonBody } from "@/lib/api-response";
import supabaseAdmin from "@/lib/supabase/admin";
import { assistantReportUpdateSchema } from "@/lib/validation/admin";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const reportId = Number((await params).id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return apiError("invalid_request", "Invalid report id", 400);
  }

  const { data: report, error } = await supabaseAdmin
    .from("assistant_reports")
    .select("*")
    .eq("id", reportId)
    .maybeSingle();

  if (error) {
    console.error("[admin/assistant/reports] load failed:", error.message);
    return apiError("internal_error", "Unable to load report", 500);
  }
  if (!report) return apiError("not_found", "Report not found", 404);

  const { data: usageEvents, error: usageError } = await supabaseAdmin
    .from("assistant_usage_events")
    .select(
      "occurred_at, outcome, error_class, duration_ms, tool_names, charged, is_continuation, had_text, first_text_ms",
    )
    .eq("thread_hash", report.thread_hash)
    .order("occurred_at", { ascending: false })
    .limit(50);

  if (usageError) {
    console.error("[admin/assistant/reports] usage join failed:", usageError.message);
  }

  await writeAuditLog({
    actorId: admin.session.userId,
    action: "assistant_report.view",
    targetType: "assistant_report",
    targetId: reportId,
  });

  return NextResponse.json({
    report,
    usageEvents: usageEvents ?? [],
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const reportId = Number((await params).id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return apiError("invalid_request", "Invalid report id", 400);
  }

  const bodyResult = await readJsonBody(request, 8_192);
  if (!bodyResult.ok) return bodyResult.response;
  const parsed = assistantReportUpdateSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("invalid_request", "Invalid report update", 400);
  }

  const { data: before, error: beforeError } = await supabaseAdmin
    .from("assistant_reports")
    .select("*")
    .eq("id", reportId)
    .maybeSingle();

  if (beforeError) {
    console.error("[admin/assistant/reports] failed to load report:", beforeError.message);
    return apiError("internal_error", "Unable to load report", 500);
  }
  if (!before) return apiError("not_found", "Report not found", 404);

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) {
    patch.status = parsed.data.status;
    if (parsed.data.status === "open") {
      patch.resolved_by = null;
      patch.resolved_at = null;
    } else {
      patch.resolved_by = admin.session.userId;
      patch.resolved_at = new Date().toISOString();
    }
  }
  if (parsed.data.admin_note !== undefined) patch.admin_note = parsed.data.admin_note;

  const { data: after, error: updateError } = await supabaseAdmin
    .from("assistant_reports")
    .update(patch)
    .eq("id", reportId)
    .select("*")
    .single();

  if (updateError || !after) {
    console.error("[admin/assistant/reports] update failed:", updateError?.message ?? "no data");
    return apiError("internal_error", "Unable to update report", 500);
  }

  await writeAuditLog({
    actorId: admin.session.userId,
    action: "assistant_report.update",
    targetType: "assistant_report",
    targetId: reportId,
    before,
    after,
  });

  return NextResponse.json({ report: after });
}