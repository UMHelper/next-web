"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AdminTableRowsSkeleton } from "@/components/loading-skeletons";
import { ASSISTANT_REPORT_REASONS } from "@/lib/assistant/report-transcript";
import { ASSISTANT_USAGE_TIME_ZONE } from "@/lib/assistant/usage-shared";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type AssistantReportRow = {
  id: number;
  created_at: string;
  reason: keyof typeof ASSISTANT_REPORT_REASONS;
  status: string;
  page_path: string | null;
  note: string | null;
  has_transcript: boolean;
};

const PAGE_SIZE = 50;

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

export default function AdminAssistantReportsClient() {
  const [status, setStatus] = useState("open");
  const [reports, setReports] = useState<AssistantReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  const loadPage = useCallback(async (targetPage: number) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const response = await fetch(
        `/api/admin/assistant/reports?status=${status}&page=${targetPage}&limit=${PAGE_SIZE}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
      if (requestId !== requestIdRef.current) return;
      setReports(body.reports ?? []);
      setTotal(body.total ?? 0);
      setPage(targetPage);
    } catch (error) {
      if (requestId === requestIdRef.current) {
        toast.error(error instanceof Error ? error.message : "Failed to load reports");
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void loadPage(1);
  }, [loadPage]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="text-lg font-semibold">Assistant reports</div>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-32 sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
            <SelectItem value="dismissed">Dismissed</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={() => void loadPage(page)} disabled={loading}>
          Refresh
        </Button>
        <span className="text-sm text-muted-foreground">{total.toLocaleString("en-US")} total</span>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead className="bg-surface-subtle">
            <tr className="border-b text-muted-foreground">
              <th className="p-3">ID</th>
              <th className="p-3">Reason</th>
              <th className="p-3">Note</th>
              <th className="p-3">Page</th>
              <th className="p-3">Transcript</th>
              <th className="p-3">Status</th>
              <th className="p-3">Created (Macau)</th>
            </tr>
          </thead>
          <tbody>
            {loading && reports.length === 0 ? <AdminTableRowsSkeleton columns={7} rows={6} /> : null}
            {reports.map((report) => (
              <tr key={report.id} className="border-b last:border-0">
                <td className="p-3">
                  <Link
                    className="text-brand hover:underline"
                    href={`/admin/assistant/reports/${report.id}`}
                  >
                    {report.id}
                  </Link>
                </td>
                <td className="p-3">{ASSISTANT_REPORT_REASONS[report.reason]}</td>
                <td className="p-3 max-w-[240px]">
                  {report.note ? (
                    <span className="line-clamp-2 text-xs text-muted-foreground">{report.note}</span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="p-3 max-w-[160px] truncate text-xs">{report.page_path ?? "—"}</td>
                <td className="p-3 text-xs">{report.has_transcript ? "Yes" : "No"}</td>
                <td className="p-3">
                  <span className={statusBadgeClass(report.status)}>{report.status}</span>
                </td>
                <td className="p-3 text-xs tabular-nums">{formatMacauDateTime(report.created_at)}</td>
              </tr>
            ))}
            {!loading && reports.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  No assistant reports in this status.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {total > PAGE_SIZE ? (
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={page <= 1 || loading} onClick={() => void loadPage(page - 1)}>
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={page * PAGE_SIZE >= total || loading}
            onClick={() => void loadPage(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}