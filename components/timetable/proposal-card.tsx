"use client";

import React, { useMemo, useRef, useState } from "react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import WeekGrid from "@/components/timetable/week-grid";
import { Button } from "@/components/ui/button";
import { formatAcademicYear } from "@/lib/config/term-format";
import { toast } from "@/lib/notify";
import { sectionLabel } from "@/lib/timetable/analysis";
import {
  computeProposal,
  IMPORT_MODES,
  planVersion,
  type ImportMode,
  type ProposalSection,
  type ReadyProposal,
  type TimetableProposal,
  type UnresolvedReason,
} from "@/lib/timetable/proposal";
import { PLANNER_TERM_UNAVAILABLE } from "@/lib/timetable/store";

type CardStatus =
  | "loading"
  | "empty_import"
  | "pending"
  | "unchanged"
  | "stale"
  | "too_many"
  | "rejected"
  | "saving"
  | "saved_local"
  | "sync_conflict"
  | "discarded"
  | "saved";

const MODE_LABELS: Record<ImportMode, string> = {
  replace: "Replace plan",
  merge: "Merge",
  new_plan: "New plan",
};

const MODE_HELP: Record<ImportMode, string> = {
  replace: "Your plan becomes exactly this timetable.",
  merge: "Adds these sections and keeps your other courses. A course already in your plan switches to the imported section.",
  new_plan: "Creates a separate plan and leaves this one unchanged.",
};

const UNRESOLVED_TEXT: Record<UnresolvedReason, string> = {
  not_offered: "not offered this term",
  duplicate_course: "skipped, one section per course",
  not_found: "not found this term",
  not_in_plan: "not in your plan",
};

const STATUS_TEXT: Record<Exclude<CardStatus, "saved">, string> = {
  loading: "Loading your timetable…",
  empty_import: "None of these sections are offered this term.",
  pending: "Nothing changes until you approve.",
  unchanged: "Your timetable already matches this.",
  stale: "Your plan changed. Ask again.",
  too_many: "",
  rejected: "Not applied.",
  saving: "Saving…",
  saved_local: "Saved on this device. It will sync when the connection is back.",
  sync_conflict: "This plan was changed somewhere else. Choose which version to keep.",
  discarded: "Not applied. You kept the other version.",
};

function SectionGroup({
  heading,
  sections,
  unscheduled,
}: {
  heading: string;
  sections: ProposalSection[];
  unscheduled: string[];
}) {
  if (sections.length === 0) return null;
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-semibold">
        {heading} ({sections.length})
      </h4>
      <ul className="space-y-0.5 text-xs">
        {sections.map((section) => {
          const label = sectionLabel(section);
          return (
            <li key={section.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground">{section.courseTitle ?? section.prof}</span>
              {section.replaces && <span className="text-muted-foreground">replaces {section.replaces}</span>}
              {unscheduled.includes(label) && <span className="text-muted-foreground">no meeting times</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ProposalCard({
  proposal,
  title = "Proposed timetable change",
  variant = "full",
}: {
  proposal: TimetableProposal;
  title?: string;
  variant?: "full" | "actions";
}) {
  const { activePlan, store, loadState, currentTerm, createPlan, setPlanSections, resolveConflict } =
    useTimetablePlanner();
  const full = variant === "full";
  const [mode, setMode] = useState<ImportMode>("replace");
  const [approved, setApproved] = useState<{ clientRef: string; snapshot: ReadyProposal } | null>(null);
  const [rejected, setRejected] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const conflictChoiceRef = useRef(0);
  const conflictResolveInFlightRef = useRef(false);
  const [conflictResolveInFlight, setConflictResolveInFlight] = useState(false);

  const baseSections = useMemo(() => activePlan?.payload.sections ?? [], [activePlan]);
  const isImport = proposal.operations.some((operation) => operation.type === "import");
  const emptyImport =
    isImport &&
    proposal.operations.every((operation) => operation.type !== "import" || operation.sections.length === 0);
  const canChooseMode = isImport && !emptyImport && baseSections.length > 0;
  const effectiveMode: ImportMode = canChooseMode ? mode : "replace";
  const computed = useMemo(
    () => computeProposal(baseSections, proposal.operations, effectiveMode),
    [baseSections, proposal.operations, effectiveMode],
  );

  const targetPlan = approved ? store.plans[approved.clientRef] : undefined;
  const status: CardStatus = (() => {
    if (approved) {
      if (targetPlan?.syncState === "conflict") return "sync_conflict";
      if (discarded) return "discarded";
      if (targetPlan?.syncState === "offline" || targetPlan?.syncState === "error") return "saved_local";
      return store.outbox.some((mutation) => mutation.clientRef === approved.clientRef) ? "saving" : "saved";
    }
    if (rejected) return "rejected";
    if (emptyImport) return "empty_import";
    if (loadState !== "ready" || !currentTerm) return "loading";
    if (computed.status === "too_many_sections") return "too_many";
    if (!computed.changed) return "unchanged";
    if (planVersion(baseSections) !== proposal.baseVersion) return "stale";
    return "pending";
  })();

  const shown =
    status === "discarded"
      ? null
      : (approved?.snapshot ?? (!emptyImport && computed.status === "ready" ? computed : null));
  const addedKeys = useMemo(
    () => new Set(shown?.sections.filter((item) => item.change === "added").map((item) => item.key) ?? []),
    [shown],
  );

  const approve = () => {
    if (status !== "pending" || computed.status !== "ready") return;
    let clientRef = activePlan?.clientRef;
    if (!activePlan || effectiveMode === "new_plan") {
      const plan = createPlan(activePlan ? `${activePlan.name} (SI WEB)` : "我的课表");
      if (!plan) {
        toast.error(PLANNER_TERM_UNAVAILABLE);
        return;
      }
      clientRef = plan.clientRef;
    }
    if (!clientRef) return;
    const result = setPlanSections(clientRef, computed.result);
    if (!result.ok) {
      toast.error("This change could not be saved. Ask again.");
      return;
    }
    setApproved({ clientRef, snapshot: computed });
  };

  const planName = approved
    ? targetPlan?.name
    : activePlan && effectiveMode !== "new_plan"
      ? activePlan.name
      : "New plan";
  const term = currentTerm ? formatAcademicYear(currentTerm.year, currentTerm.sem) : null;

  return (
    <section
      aria-label={full ? title : undefined}
      className={full ? "min-w-0 space-y-3 rounded-lg border border-border p-3 text-sm" : "min-w-0 space-y-2 text-sm"}
    >
      {full && (
        <header className="space-y-0.5">
          <h3 className="text-base font-semibold leading-snug">{title}</h3>
          <p className="text-xs text-muted-foreground">{[planName, term].filter(Boolean).join(" · ")}</p>
        </header>
      )}

      {canChooseMode && !approved && !rejected && (
        <div className="space-y-1">
          <div role="radiogroup" aria-label="How to import" className="flex flex-wrap gap-1">
            {IMPORT_MODES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={mode === option}
                data-selected={mode === option}
                onClick={() => setMode(option)}
                className="rounded border border-border px-2 py-1 text-xs data-[selected=true]:border-brand data-[selected=true]:bg-surface-subtle"
              >
                {MODE_LABELS[option]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{MODE_HELP[mode]}</p>
        </div>
      )}

      {!approved && computed.status === "too_many_sections" && (
        <p className="text-xs text-destructive-strong">
          This would make {computed.count} sections; a plan holds at most {computed.limit}.
        </p>
      )}

      {shown && (
        <>
          {full && (
            <div className="overflow-hidden rounded border border-border-subtle p-1">
              <WeekGrid sections={shown.result} mini emphasizeKeys={addedKeys} />
            </div>
          )}
          {full && (
            <SectionGroup
              heading="Adding"
              sections={shown.sections.filter((item) => item.change === "added")}
              unscheduled={shown.unscheduled}
            />
          )}
          <SectionGroup
            heading="Leaving"
            sections={shown.sections.filter((item) => item.change === "leaving")}
            unscheduled={shown.unscheduled}
          />
          {full && shown.unchanged.length > 0 && (
            <p className="text-xs text-muted-foreground">Unchanged: {shown.unchanged.join(", ")}</p>
          )}
          {full && shown.conflicts.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-xs font-semibold text-destructive-strong">Clashes ({shown.conflicts.length})</h4>
              <ul className="space-y-0.5 text-xs text-destructive-strong">
                {shown.conflicts.map((conflict) => (
                  <li key={`${conflict.day}-${conflict.a}-${conflict.b}-${conflict.overlap}`}>
                    {conflict.day} {conflict.overlap}: {conflict.a} and {conflict.b}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {proposal.unresolved.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold">Not included</h4>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {proposal.unresolved.map((item) => (
              <li key={`${item.reason}-${item.label}`}>
                {item.label}: {UNRESOLVED_TEXT[item.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="space-y-2 border-t border-border pt-2">
        <p role="status" className="text-xs text-muted-foreground">
          {status === "saved" ? `Saved to ${targetPlan?.name ?? "your timetable"}.` : STATUS_TEXT[status]}
        </p>
        {status === "pending" && (
          <div className="flex gap-2">
            <Button size="sm" onClick={approve}>
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRejected(true)}>
              Reject
            </Button>
          </div>
        )}
        {status === "sync_conflict" && approved && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={conflictResolveInFlight}
              onClick={async () => {
                if (conflictResolveInFlightRef.current) return;
                conflictResolveInFlightRef.current = true;
                setConflictResolveInFlight(true);
                try {
                  conflictChoiceRef.current += 1;
                  setDiscarded(false);
                  await resolveConflict(approved.clientRef, "keepLocal");
                } finally {
                  conflictResolveInFlightRef.current = false;
                  setConflictResolveInFlight(false);
                }
              }}
            >
              Keep this version
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={conflictResolveInFlight}
              onClick={async () => {
                if (conflictResolveInFlightRef.current) return;
                conflictResolveInFlightRef.current = true;
                setConflictResolveInFlight(true);
                const choice = (conflictChoiceRef.current += 1);
                try {
                  try {
                    await resolveConflict(approved.clientRef, "useServer");
                    if (choice === conflictChoiceRef.current) {
                      setDiscarded(true);
                    }
                  } catch {
                    if (choice === conflictChoiceRef.current) {
                      toast.error("Couldn't load the other version. Try again.");
                    }
                  }
                } finally {
                  conflictResolveInFlightRef.current = false;
                  setConflictResolveInFlight(false);
                }
              }}
            >
              Use the other version
            </Button>
          </div>
        )}
      </footer>
    </section>
  );
}