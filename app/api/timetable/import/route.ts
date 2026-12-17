import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { rateLimitKey } from "@/lib/api-auth";
import { apiError, readJsonBody } from "@/lib/api-response";
import { getAppConfig } from "@/lib/config/app-config";
import { consumeRateLimit } from "@/lib/rate-limit";
import { importRequestSchema } from "@/lib/timetable/import";
import { resolveImportPairs } from "@/lib/timetable/import-resolve";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return apiError("unauthorized", "Sign in required", 401);

  const rate = await consumeRateLimit({
    key: rateLimitKey({ platform: "web", id: userId }, "timetable_import"),
    action: "timetable_import",
    limit: 30,
  });
  if (!rate.allowed) {
    return apiError("rate_limited", "Too many imports", 429, { retryAfter: rate.retryAfter });
  }

  const body = await readJsonBody(request, 8 * 1024);
  if (!body.ok) return body.response;
  const parsed = importRequestSchema.safeParse(body.data);
  if (!parsed.success) return apiError("invalid_request", "Invalid import request", 422);

  const config = await getAppConfig();
  try {
    const resolution = await resolveImportPairs(parsed.data.pairs, {
      year: config.currentYear,
      sem: config.currentSem,
    });
    return NextResponse.json(resolution);
  } catch (error) {
    console.error("[timetable/import] resolve failed:", error);
    return apiError("temporarily_unavailable", "Course data is unavailable", 503);
  }
}