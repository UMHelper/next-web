"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ASSISTANT_REPORT_REASONS,
  type AssistantReportSnapshotMessage,
} from "@/lib/assistant/report-transcript";
import { ASSISTANT_USAGE_TIME_ZONE } from "@/lib/assistant/usage-shared";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type UsageEvent = {
  occurred_at: string;
  outcome: string;
  error_class: string | null;
  duration_ms: number | null;
  tool_names: string[] | null;
  charged: boolean;
  is_continuation: boolean;
  had_text: boolean | null;
  first_text_ms: number | null;
};

type ReportDetail = {
  id: number;
  created_at: string;
  reason: keyof typeof ASSISTANT_REPORT_REASONS;
  note: string | null;
  status: string;
  admin_note: string | null;
  page_path: string | null;
  thread_hash: string;
  transcript: unknown;
};

function formatMacauDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: ASSISTANT_USAGE_TIME_ZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function statusBadgeClass(status: string): string {
  if (status === "open") return "rounded bg-warning/10 px-2 py-0.5 text-xs text-warning";
  if (status === "resolved") return "rounded bg-success/20 px-2 py-0.5 text-xs text-success";
  return "rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground";
}

function isTranscriptMessage(value: unknown): value is AssistantReportSnapshotMessage {
  return Boolean(value && typeof value === "object" && "role" in value && typeof (value as { role: unknown }).role === "string");
}

function parseTranscript(raw: unknown): AssistantReportSnapshotMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isTranscriptMessage);
}

function TranscriptMessage({ message, index }: { message: AssistantReportSnapshotMessage; index: number }) {
  const roleLabel =
    message.role === "user"
      ? "Student"
      : message.role === "assistant"
        ? "Assistant"
        : message.role === "tool"
          ? message.toolName ?? "Tool"
          : message.role;

  return (
    <li className="rounded-md border bg-surface-subtle px-3 py-2">
      <div className="text-xs font-medium text-muted-foreground">
        {roleLabel}
        <span className="font-normal"> · message {index + 1}</span>
      </div>
      {message.text ? <p className="mt-1 whitespace-pre-wrap text-sm">{message.text}</p> : null}
      {message.toolCalls?.length ? (
        <p className="mt-1 text-xs text-muted-foreground">Tools called: {message.toolCalls.join(", ")}</p>
      ) : null}
      {message.toolResult ? (
        <pre className="mt-2 max-h-40 overflow-auto rounded border bg-muted/30 p-2 text-xs whitespace-pre-wrap">
          {message.toolResult}
        </pre>
      ) : null}
    </li>
  );
}

export default function AdminAssistantReportDetailClient({ reportId }: { reportId: number }) {
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [usageEvents, setUsageEvents] = useState<UsageEvent[]>([]);
  const [adminNote, setAdminNote] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/assistant/reports/${reportId}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
      setReport(body.report);
      setUsageEvents(body.usageEvents ?? []);
      setAdminNote(body.report?.admin_note ?? "");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateStatus = async (status: "open" | "resolved" | "dismissed") => {
    try {
      const response = await fetch(`/api/admin/assistant/reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, admin_note: adminNote || null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
      setReport(body.report);
      toast.success(`Marked ${status}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Update failed");
    }
  };

  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!report) return <p className="text-sm text-muted-foreground">Report not found.</p>;

  const transcriptMessages = parseTranscript(report.transcript);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/assistant/reports"
          className="text-sm text-brand hover:underline"
        >
          ← Back to assistant reports
        </Link>
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">
            Assistant report #{report.id} — {ASSISTANT_REPORT_REASONS[report.reason]}
          </h2>
          <span className={statusBadgeClass(report.status)}>{report.status}</span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Created {formatMacauDateTime(report.created_at)} (Macau)
          {report.page_path ? ` · ${report.page_path}` : null}
        </p>
        <p className="mt-1 font-mono text-xs text-muted-foreground">Thread {report.thread_hash}</p>
        {report.note ? (
          <p className="mt-3 whitespace-pre-wrap rounded-md border bg-surface-subtle p-3 text-sm">{report.note}</p>
        ) : null}
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Admin note</h3>
        <Textarea value={adminNote} onChange={(event) => setAdminNote(event.target.value)} rows={3} />
        <div className="flex flex-wrap gap-2">
          {report.status !== "resolved" ? (
            <Button type="button" variant="outline" onClick={() => void updateStatus("resolved")}>
              Resolve
            </Button>
          ) : null}
          {report.status !== "dismissed" ? (
            <Button type="button" variant="outline" onClick={() => void updateStatus("dismissed")}>
              Dismiss
            </Button>
          ) : null}
          {report.status !== "open" ? (
            <Button type="button" variant="ghost" onClick={() => void updateStatus("open")}>
              Reopen
            </Button>
          ) : null}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-medium">Server usage on thread</h3>
        {usageEvents.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">No usage events for this thread hash.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-xs">
            {usageEvents.map((event, index) => (
              <li key={`${event.occurred_at}-${index}`} className="rounded border px-2 py-1 tabular-nums">
                {formatMacauDateTime(event.occurred_at)} · {event.outcome}
                {event.error_class ? ` · ${event.error_class}` : ""}
                {event.duration_ms != null ? ` · ${event.duration_ms} ms` : ""}
                {event.tool_names?.length ? ` · tools: ${event.tool_names.join(", ")}` : ""}
                {event.had_text === false ? " · no answer text" : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      {transcriptMessages.length > 0 ? (
        <section>
          <h3 className="text-sm font-medium">Transcript (student consented)</h3>
          <ul className="mt-2 space-y-2">
            {transcriptMessages.map((message, index) => (
              <TranscriptMessage key={index} message={message} index={index} />
            ))}
          </ul>
        </section>
      ) : report.transcript ? (
        <p className="text-sm text-muted-foreground">Transcript could not be displayed.</p>
      ) : (
        <p className="text-sm text-muted-foreground">No transcript was attached.</p>
      )}
    </div>
  );
}