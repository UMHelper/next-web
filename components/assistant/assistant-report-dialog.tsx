"use client";

import type { Message } from "@copilotkit/react-core/v2";
import { Flag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { type AssistantReportReason } from "@/lib/assistant/report-transcript";

import { Bilingual, BilingualInline } from "@/components/bilingual";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const REPORT_REASON_COPY: Record<AssistantReportReason, { en: string; zh: string }> = {
  wrong_info: { en: "Wrong information", zh: "資料錯誤" },
  harmful: { en: "Harmful or inappropriate", zh: "有害或不當內容" },
  broken: { en: "Something broke", zh: "功能故障" },
  other: { en: "Other", zh: "其他" },
};

function ReasonLine({ copy }: { copy: { en: string; zh: string } }) {
  return (
    <span className="whitespace-nowrap">
      {copy.en}
      <span lang="zh-Hant" className="ml-1.5 font-normal text-muted-foreground">
        {copy.zh}
      </span>
    </span>
  );
}

export function AssistantReportDialog({
  open,
  onOpenChange,
  threadId,
  messages,
  pagePath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadId: string;
  messages: Message[];
  pagePath: string;
}) {
  const [reason, setReason] = useState<AssistantReportReason>("wrong_info");
  const [note, setNote] = useState("");
  const [includeTranscript, setIncludeTranscript] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setReason("wrong_info");
    setNote("");
    setIncludeTranscript(false);
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      const response = await fetch("/api/assistant/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason,
          note: note.trim() || undefined,
          includeTranscript,
          threadId,
          messages: includeTranscript ? messages.slice(-30) : undefined,
          pagePath,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (body?.error?.code === "assistant_preview") {
          toast.error("Reports are disabled on preview. 預覽環境無法送出回報。");
          return;
        }
        throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
      }
      toast.success("Report sent. Thank you for helping us improve the assistant. 已送出回報，謝謝你協助改進助手。");
      reset();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send report. 無法送出回報。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader className="space-y-2 pr-6">
          <DialogTitle>
            <BilingualInline copy={{ en: "Report a problem", zh: "回報問題" }} />
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="assistant-report-reason" className="text-sm font-medium">
              <BilingualInline copy={{ en: "Reason", zh: "原因" }} />
            </Label>
            <Select value={reason} onValueChange={(value) => setReason(value as AssistantReportReason)}>
              <SelectTrigger
                id="assistant-report-reason"
                className="min-w-0 overflow-hidden [&>span]:min-w-0 [&>span]:truncate [&>span]:whitespace-nowrap"
              >
                <SelectValue placeholder="Choose a reason 選擇原因">
                  <ReasonLine copy={REPORT_REASON_COPY[reason]} />
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="min-w-[var(--radix-select-trigger-width)]">
                {(Object.keys(REPORT_REASON_COPY) as AssistantReportReason[]).map((value) => (
                  <SelectItem key={value} value={value} className="py-2">
                    <ReasonLine copy={REPORT_REASON_COPY[value]} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="assistant-report-note">
              <BilingualInline copy={{ en: "Note (optional)", zh: "備註（選填）" }} />
            </Label>
            <Textarea
              id="assistant-report-note"
              value={note}
              onChange={(event) => setNote(event.target.value.slice(0, 1_000))}
              rows={4}
              placeholder="What was wrong or confusing? / 哪裡不對或令人困惑？"
            />
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border bg-surface-subtle p-3.5">
            <input
              id="assistant-report-transcript"
              type="checkbox"
              className="mt-1 h-4 w-4 rounded border border-border"
              checked={includeTranscript}
              onChange={(event) => setIncludeTranscript(event.target.checked)}
            />
            <label htmlFor="assistant-report-transcript" className="text-xs leading-relaxed text-muted-foreground">
              <Bilingual
                copy={{
                  en: "Optionally send the messages in this chat to the What2Reg team. They are kept for 90 days.",
                  zh: "可選擇將此對話訊息傳送給 What2Reg 團隊。資料會保留 90 天。",
                }}
              />
            </label>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:space-x-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            <BilingualInline copy={{ en: "Cancel", zh: "取消" }} />
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={submitting}>
            {submitting ? (
              <BilingualInline copy={{ en: "Sending…", zh: "送出中…" }} />
            ) : (
              <BilingualInline copy={{ en: "Send report", zh: "送出回報" }} />
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssistantReportButton({
  threadId,
  messages,
  pagePath,
}: {
  threadId: string;
  messages: Message[];
  pagePath: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label="Report a problem, 回報問題"
        title="Report a problem / 回報問題"
        onClick={() => setOpen(true)}
        className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Flag className="h-3.5 w-3.5" aria-hidden />
      </button>
      <AssistantReportDialog
        open={open}
        onOpenChange={setOpen}
        threadId={threadId}
        messages={messages}
        pagePath={pagePath}
      />
    </>
  );
}