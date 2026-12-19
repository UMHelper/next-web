import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, consumeRateLimit, from, sendTelegramMessage, insertedRows } = vi.hoisted(() => ({
  auth: vi.fn(),
  consumeRateLimit: vi.fn(),
  from: vi.fn(),
  sendTelegramMessage: vi.fn(),
  insertedRows: { current: null as unknown },
}));

vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit }));
vi.mock("@/lib/telegram", () => ({
  escapeTelegramHtml: (value: string) => value,
  sendTelegramMessage,
}));
vi.mock("@/lib/supabase/readonly-guard", () => ({
  isReadonlyPreview: () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({
  default: {
    from,
  },
}));

import { POST } from "@/app/api/assistant/report/route";

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ userId: "user_abc" });
  consumeRateLimit.mockResolvedValue({ allowed: true, remaining: 4, retryAfter: 0 });
  sendTelegramMessage.mockResolvedValue(undefined);
  insertedRows.current = null;
  from.mockImplementation(() => ({
    insert: (rows: unknown) => {
      insertedRows.current = rows;
      return {
        select: () => ({
          single: async () => ({ data: { id: 42 }, error: null }),
        }),
      };
    },
  }));
});

describe("POST /api/assistant/report", () => {
  it("stores metadata-only reports and omits transcript from Telegram", async () => {
    const response = await POST(
      new Request("http://localhost/api/assistant/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: "wrong_info",
          note: "Wrong professor",
          threadId: "thread-1",
          includeTranscript: false,
        }),
      }),
    );

    expect(response.status).toBe(200);
    const rows = insertedRows.current as { transcript: unknown }[];
    expect(rows[0]?.transcript).toBeNull();
    expect(sendTelegramMessage).toHaveBeenCalledWith(expect.not.stringContaining("Wrong professor"));
    expect(sendTelegramMessage).toHaveBeenCalledWith(expect.stringContaining("Transcript:</b> no"));
  });

  it("rejects agent context fields", async () => {
    const response = await POST(
      new Request("http://localhost/api/assistant/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: "other",
          threadId: "t1",
          context: { timetable: "secret" },
        }),
      }),
    );
    expect(response.status).toBe(400);
  });
});