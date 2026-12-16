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

const detectionMessage = (text: string, extraction: ReturnType<typeof extractImportPairs>) => {
  if (!text.trim()) return null;
  const count = extraction.pairs.length;
  if (count > TIMETABLE_LIMITS.maxSections) {
    return `Found ${count} sections; a plan holds at most ${TIMETABLE_LIMITS.maxSections}.`;
  }
  if (count > 0) return `${count} ${count === 1 ? "section" : "sections"} detected`;
  if (extraction.codesWithoutSection.length > 0) {
    return "Found course codes but no section numbers. Copy the Timetable page itself.";
  }
  return "No courses found — check that the whole page was copied.";
};

type Term = { year: number; sem: number };

const termMismatchMessage = (pasted: Term | null, current: Term | null) => {
  if (!pasted || !current) return null;
  if (pasted.year === current.year && pasted.sem === current.sem) return null;
  return `This paste is for ${formatAcademicYear(pasted.year, pasted.sem)}, but sections are matched against ${formatAcademicYear(current.year, current.sem)}.`;
};

export default function ImportDialog({ prominent = false }: { prominent?: boolean }) {
  const { activePlan, currentTerm } = useTimetablePlanner();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<TimetableProposal | null>(null);
  const [proposalWarning, setProposalWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const extraction = useMemo(() => extractImportPairs(text), [text]);
  const pastedTerm = useMemo(() => extractImportTerm(text), [text]);
  const termWarning = termMismatchMessage(pastedTerm, currentTerm ?? null);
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
      setError(
        failure instanceof TimetableApiError && failure.status === 429
          ? "Too many imports. Try again later."
          : "Course data is unavailable. Try again.",
      );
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
          <DialogTitle>Import from SI WEB</DialogTitle>
          <DialogDescription>
            Only course codes and section numbers are read. Nothing else leaves your browser.
          </DialogDescription>
        </DialogHeader>

        {proposal ? (
          <div className="space-y-3">
            {proposalWarning && <p className="text-xs text-warning">{proposalWarning}</p>}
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
              Paste again
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Open myUM or the UM App, then SI WEB → Timetable.</li>
              <li>Press Ctrl+A (⌘A on a Mac), then Ctrl+C (⌘C).</li>
              <li>Paste below.</li>
            </ol>
            <Textarea
              aria-label="SI WEB timetable text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={6}
              placeholder="Paste your SI WEB timetable here"
            />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {detectionMessage(text, extraction)}
            </p>
            {termWarning && <p className="text-xs text-warning">{termWarning}</p>}
            {error && <p className="text-xs text-destructive-strong">{error}</p>}
            <Button size="sm" disabled={!canPreview} onClick={() => void preview()}>
              {loading ? "Checking…" : "Preview"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}