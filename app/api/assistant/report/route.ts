import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, readJsonBody } from "@/lib/api-response";
import { rateLimitKey } from "@/lib/api-auth";
import {
  ASSISTANT_REPORT_REASONS,
  buildAssistantReportTranscript,
} from "@/lib/assistant/report-transcript";
import { hashThreadId } from "@/lib/assistant/turn-key";
import { consumeRateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";
import { isReadonlyPreview } from "@/lib/supabase/readonly-guard";
import supabaseAdmin from "@/lib/supabase/admin";
import { escapeTelegramHtml, sendTelegramMessage } from "@/lib/telegram";
import { hashUserId } from "@/lib/user-hash";

export const dynamic = "force-dynamic";

const FORBIDDEN_BODY_KEYS = new Set(["context", "agentContext", "timetable", "pastedImport"]);

const reportSchema = z.object({
  reason: z.enum(["wrong_info", "harmful", "broken", "other"]),
  note: z.string().max(1_000).optional(),
  includeTranscript: z.boolean().optional(),
  threadId: z.string().min(1).max(128),
  messages: z.array(z.unknown()).max(30).optional(),
  pagePath: z.string().max(500).optional(),
});

export async function POST(request: Request) {
  if (isReadonlyPreview()) {
    return apiError("assistant_preview", "Reports are disabled on preview.", 403);
  }

  const { userId } = await auth();
  if (!userId) {
    return apiError("unauthorized", "Sign in required", 401);
  }

  const bodyResult = await readJsonBody(request, 96 * 1024);
  if (!bodyResult.ok) return bodyResult.response;

  const raw = bodyResult.data;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return apiError("invalid_request", "Body must be a JSON object", 400);
  }

  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_BODY_KEYS.has(key)) {
      return apiError("invalid_request", "Context fields cannot be included in a report", 400);
    }
  }

  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError("invalid_request", "Invalid report payload", 400);
  }

  const includeTranscript = parsed.data.includeTranscript === true;
  if (includeTranscript && (!parsed.data.messages || parsed.data.messages.length === 0)) {
    return apiError("invalid_request", "Messages are required when attaching the chat", 400);
  }

  const limit = Number(process.env.RATE_LIMIT_ASSISTANT_REPORT_PER_HOUR ?? "5");
  const rate = await consumeRateLimit({
    key: rateLimitKey({ platform: "web", id: userId }, "assistant_report"),
    action: "assistant_report",
    limit,
  });
  if (!rate.allowed) {
    return apiError("rate_limited", "Too many reports", 429, { retryAfter: rate.retryAfter });
  }

  const note = parsed.data.note?.trim() || null;
  const transcript = includeTranscript ? buildAssistantReportTranscript(parsed.data.messages ?? []) : null;
  const userHash = hashUserId(userId);
  const threadHash = hashThreadId(parsed.data.threadId);
  const pagePath = parsed.data.pagePath?.trim() || null;

  const { data, error } = await supabaseAdmin
    .from("assistant_reports")
    .insert([
      {
        reporter_id: userId,
        user_hash: userHash,
        thread_hash: threadHash,
        reason: parsed.data.reason,
        note,
        transcript,
        page_path: pagePath,
      },
    ])
    .select("id")
    .single();

  if (error) {
    console.error("[api/assistant/report] insert failed:", error.message);
    return apiError("internal_error", "Could not save report", 500);
  }

  const reportId = data.id as number;
  const reasonLabel = ASSISTANT_REPORT_REASONS[parsed.data.reason];
  const adminUrl = `${SITE_URL}/admin/assistant/reports/${reportId}`;
  const telegram = [
    "🚩 <b>Assistant report</b>",
    "",
    `<b>ID:</b> <code>${reportId}</code>`,
    `<b>Reason:</b> ${escapeTelegramHtml(reasonLabel)}`,
    `<b>Transcript:</b> ${includeTranscript ? "yes" : "no"}`,
    `<b>Admin:</b> <a href="${escapeTelegramHtml(adminUrl)}">Open</a>`,
  ].join("\n");

  try {
    await sendTelegramMessage(telegram);
  } catch (telegramError) {
    if (telegramError instanceof Error && telegramError.message.startsWith("缺少环境变量")) {
      console.warn("[api/assistant/report] Telegram not configured");
    } else {
      console.error("[api/assistant/report] Telegram failed:", telegramError);
    }
    return NextResponse.json({ ok: true, id: reportId, telegram: "failed" });
  }

  return NextResponse.json({ ok: true, id: reportId });
}