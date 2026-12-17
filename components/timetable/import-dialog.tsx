"use client";

import React, { useMemo, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import ProposalCard from "@/components/timetable/proposal-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatAcademicYear } from "@/lib/config/term-format";
import { resolveImport, TimetableApiError } from "@/lib/timetable/client";
import { extractImportPairs, extractImportTerm } from "@/lib/timetable/import";
import { importProposal, planVersion, type TimetableProposal } from "@/lib/timetable/proposal";
import { TIMETABLE_LIMITS } from "@/lib/timetable/schema";

type Copy = { en: string; zh: string };

function Bilingual({ copy }: { copy: Copy }) {
  return (
    <>
      <span className="block">{copy.en}</span>
      <span lang="zh-Hant" className="block">
        {copy.zh}
      </span>
    </>
  );
}

const detectionMessage = (
  text: string,
  extraction: ReturnType<typeof extractImportPairs>,
): Copy | null => {
  if (!text.trim()) return null;
  const count = extraction.pairs.length;
  const max = TIMETABLE_LIMITS.maxSections;
  if (count > max) {
    return {
      en: `Found ${count} sections; a plan holds at most ${max}.`,
      zh: `找到 ${count} 個班別，但一個課表最多只能有 ${max} 個。`,
    };
  }
  if (count > 0) {
    return { en: `${count} ${count === 1 ? "section" : "sections"} detected`, zh: `偵測到 ${count} 個班別` };
  }
  if (extraction.codesWithoutSection.length > 0) {
    return {
      en: "Found course codes but no section numbers. Copy the Timetable page itself.",
      zh: "找到課程編號，但沒有班別編號。請複製 Timetable 頁面本身。",
    };
  }
  return {
    en: "No courses found — check that the whole page was copied.",
    zh: "找不到任何課程，請確認已複製整個頁面。",
  };
};

type Term = { year: number; sem: number };

const termMismatchMessage = (pasted: Term | null, current: Term | null): Copy | null => {
  if (!pasted || !current) return null;
  if (pasted.year === current.year && pasted.sem === current.sem) return null;
  const pastedTerm = formatAcademicYear(pasted.year, pasted.sem);
  const currentTerm = formatAcademicYear(current.year, current.sem);
  return {
    en: `This paste is for ${pastedTerm}, but sections are matched against ${currentTerm}.`,
    zh: `這份課表屬於 ${pastedTerm}，但班別會按 ${currentTerm} 的資料配對。`,
  };
};

const RATE_LIMITED: Copy = { en: "Too many imports. Try again later.", zh: "匯入次數太多，請稍後再試。" };
const UNAVAILABLE: Copy = { en: "Course data is unavailable. Try again.", zh: "暫時無法讀取課程資料，請再試一次。" };

const STEPS: Copy[] = [
  { en: "Open myUM or the UM App, then SI WEB → Timetable.", zh: "打開 myUM 或 UM App，進入 SI WEB → Timetable。" },
  { en: "Press Ctrl+A (⌘A on a Mac), then Ctrl+C (⌘C).", zh: "按 Ctrl+A（Mac 按 ⌘A）全選，再按 Ctrl+C（⌘C）複製。" },
  { en: "Paste below.", zh: "貼到下面。" },
];

export default function ImportDialog({ prominent = false }: { prominent?: boolean }) {
  const { activePlan, currentTerm } = useTimetablePlanner();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<TimetableProposal | null>(null);
  const [proposalWarning, setProposalWarning] = useState<Copy | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Copy | null>(null);
  const requestRef = useRef(0);

  const extraction = useMemo(() => extractImportPairs(text), [text]);
  const pastedTerm = useMemo(() => extractImportTerm(text), [text]);
  const termWarning = termMismatchMessage(pastedTerm, currentTerm ?? null);
  const detection = detectionMessage(text, extraction);
  const count = extraction.pairs.length;
  const canPreview = count > 0 && count <= TIMETABLE_LIMITS.maxSections && !loading;

  const reset = () => {
    requestRef.current += 1;
    setText("");
    setProposal(null);
    setProposalWarning(null);
    setError(null);
    setLoading(false);
  };

  const preview = async () => {
    const id = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const resolution = await resolveImport(extraction.pairs);
      if (id !== requestRef.current) return;
      setProposal(importProposal(resolution, planVersion(activePlan?.payload.sections ?? [])));
      setProposalWarning(termMismatchMessage(pastedTerm, resolution.term));
      setText("");
    } catch (failure) {
      if (id !== requestRef.current) return;
      setError(failure instanceof TimetableApiError && failure.status === 429 ? RATE_LIMITED : UNAVAILABLE);
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={prominent ? "default" : "outline"} className="gap-1">
          <ClipboardPaste size={14} aria-hidden />
          Import from SI WEB
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Import from SI WEB
            <span lang="zh-Hant" className="mt-0.5 block text-base font-medium text-muted-foreground">
              從 SI WEB 匯入課表
            </span>
          </DialogTitle>
          <DialogDescription>
            <Bilingual
              copy={{
                en: "Only course codes and section numbers are read. Nothing else leaves your browser.",
                zh: "只會讀取課程編號和班別編號，其他內容都不會離開你的瀏覽器。",
              }}
            />
          </DialogDescription>
        </DialogHeader>

        {proposal ? (
          <div className="space-y-3">
            {proposalWarning && (
              <p className="text-xs text-warning">
                <Bilingual copy={proposalWarning} />
              </p>
            )}
            <ProposalCard proposal={proposal} title="Import from SI WEB" />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                requestRef.current += 1;
                setProposal(null);
                setProposalWarning(null);
              }}
            >
              Paste again 重新貼上
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
              {STEPS.map((step) => (
                <li key={step.en}>
                  <Bilingual copy={step} />
                </li>
              ))}
            </ol>
            <Textarea
              aria-label="SI WEB timetable text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={6}
              placeholder={"Paste your SI WEB timetable here\n在這裡貼上 SI WEB 課表"}
            />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {detection && <Bilingual copy={detection} />}
            </p>
            {termWarning && (
              <p className="text-xs text-warning">
                <Bilingual copy={termWarning} />
              </p>
            )}
            {error && (
              <p className="text-xs text-destructive-strong">
                <Bilingual copy={error} />
              </p>
            )}
            <Button size="sm" disabled={!canPreview} onClick={() => void preview()}>
              {loading ? "Checking… 檢查中…" : "Preview 預覽"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}