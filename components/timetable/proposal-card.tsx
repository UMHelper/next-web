"use client";

import React, { useMemo, useRef, useState } from "react";

import { Bilingual, BilingualInline, type Copy } from "@/components/bilingual";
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

const MODE_LABELS: Record<ImportMode, Copy> = {
  replace: { en: "Replace plan", zh: "取代課表" },
  merge: { en: "Merge", zh: "合併" },
  new_plan: { en: "New plan", zh: "新課表" },
};

const MODE_HELP: Record<ImportMode, Copy> = {
  replace: { en: "Your plan becomes exactly this timetable.", zh: "你的課表會變成跟這份完全一樣。" },
  merge: {
    en: "Adds these sections and keeps your other courses. A course already in your plan switches to the imported section.",
    zh: "加入這些班別，並保留你的其他課程。課表裡已有的課程會改成匯入的班別。",
  },
  new_plan: {
    en: "Creates a separate plan and leaves this one unchanged.",
    zh: "另建一個課表，這份維持不變。",
  },
};

const UNRESOLVED_TEXT: Record<UnresolvedReason, Copy> = {
  not_offered: { en: "not offered this term", zh: "本學期未開課" },
  duplicate_course: { en: "skipped, one section per course", zh: "已略過，每科只留一個班別" },
  not_found: { en: "not found this term", zh: "本學期找不到" },
  not_in_plan: { en: "not in your plan", zh: "不在你的課表裡" },
};

const STATUS_TEXT: Record<Exclude<CardStatus, "saved" | "too_many">, Copy> = {
  loading: { en: "Loading your timetable…", zh: "正在載入你的課表…" },
  empty_import: { en: "None of these sections are offered this term.", zh: "這些班別本學期都沒有開課。" },
  pending: { en: "Nothing changes until you approve.", zh: "在你批准之前，不會有任何變更。" },
  unchanged: { en: "Your timetable already matches this.", zh: "你的課表已經跟這份一樣。" },
  stale: { en: "Your plan changed. Ask again.", zh: "你的課表已變更，請再問一次。" },
  rejected: { en: "Not applied.", zh: "未套用。" },
  saving: { en: "Saving…", zh: "儲存中…" },
  saved_local: {
    en: "Saved on this device. It will sync when the connection is back.",
    zh: "已存在這部裝置。連線恢復後會同步。",
  },
  sync_conflict: {
    en: "This plan was changed somewhere else. Choose which version to keep.",
    zh: "這份課表在別的地方被改過。請選擇要保留哪個版本。",
  },
  discarded: { en: "Not applied. You kept the other version.", zh: "未套用。你保留了另一個版本。" },
};

const GROUP_LABELS = {
  adding: { en: "Adding", zh: "新增" },
  leaving: { en: "Leaving", zh: "移除" },
  clashes: { en: "Clashes", zh: "衝堂" },
  excluded: { en: "Not included", zh: "未列入" },
} as const;

const TITLE_ZH: Record<string, string> = {
  "Proposed timetable change": "建議的課表變更",
  "Import from SI WEB": "從 SI WEB 匯入課表",
};

const APPROVE: Copy = { en: "Approve", zh: "批准" };
const REJECT: Copy = { en: "Reject", zh: "拒絕" };
const KEEP_VERSION: Copy = { en: "Keep this version", zh: "保留這個版本" };
const OTHER_VERSION: Copy = { en: "Use the other version", zh: "用另一個版本" };

function CountHeading({ copy, count }: { copy: Copy; count: number }) {
  return (
    <h4 className="text-xs font-semibold">
      <span>
        {copy.en} ({count})
      </span>{" "}
      <span lang="zh-Hant" className="mt-0.5 block font-normal text-muted-foreground">
        {copy.zh}（{count}）
      </span>
    </h4>
  );
}

function SectionGroup({
  heading,
  sections,
  unscheduled,
}: {
  heading: Copy;
  sections: ProposalSection[];
  unscheduled: string[];
}) {
  if (sections.length === 0) return null;
  return (
    <div className="space-y-1">
      <CountHeading copy={heading} count={sections.length} />
      <ul className="space-y-0.5 text-xs">
        {sections.map((section) => {
          const label = sectionLabel(section);
          return (
            <li key={section.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground">{section.courseTitle ?? section.prof}</span>
              {section.replaces && (
                <span className="text-muted-foreground">
                  replaces <span lang="zh-Hant">取代</span> {section.replaces}
                </span>
              )}
              {unscheduled.includes(label) && (
                <span className="text-muted-foreground">
                  <span>no meeting times</span> <span lang="zh-Hant">沒有上課時間</span>
                </span>
              )}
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
        toast.error("This change could not be saved. Ask again. 這個變更無法儲存，請再問一次。");
      return;
    }
    setApproved({ clientRef, snapshot: computed });
  };

  const planName = approved
    ? targetPlan?.name
    : activePlan && effectiveMode !== "new_plan"
      ? activePlan.name
      : "New plan 新課表";
  const term = currentTerm ? formatAcademicYear(currentTerm.year, currentTerm.sem) : null;

  return (
    <section
      aria-label={full ? title : undefined}
      className={full ? "min-w-0 space-y-3 rounded-lg border border-border p-3 text-sm" : "min-w-0 space-y-2 text-sm"}
    >
      {full && (
        <header className="space-y-0.5">
          <h3 className="text-base font-semibold leading-snug">
            {title}{" "}
            {TITLE_ZH[title] ? (
              <span lang="zh-Hant" className="mt-0.5 block text-sm font-medium text-muted-foreground">
                {TITLE_ZH[title]}
              </span>
            ) : null}
          </h3>
          <p className="text-xs text-muted-foreground">{[planName, term].filter(Boolean).join(" · ")}</p>
        </header>
      )}

      {canChooseMode && !approved && !rejected && (
        <div className="space-y-1">
          <div role="radiogroup" aria-label="How to import 匯入方式" className="flex flex-wrap gap-1">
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
                <BilingualInline copy={MODE_LABELS[option]} />
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            <Bilingual copy={MODE_HELP[mode]} />
          </p>
        </div>
      )}

      {!approved && computed.status === "too_many_sections" && (
        <p className="text-xs text-destructive-strong">
          <Bilingual
            copy={{
              en: `This would make ${computed.count} sections; a plan holds at most ${computed.limit}.`,
              zh: `這樣會有 ${computed.count} 個班別，但一個課表最多只能有 ${computed.limit} 個。`,
            }}
          />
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
              heading={GROUP_LABELS.adding}
              sections={shown.sections.filter((item) => item.change === "added")}
              unscheduled={shown.unscheduled}
            />
          )}
          <SectionGroup
            heading={GROUP_LABELS.leaving}
            sections={shown.sections.filter((item) => item.change === "leaving")}
            unscheduled={shown.unscheduled}
          />
          {full && shown.unchanged.length > 0 && (
            <p className="text-xs text-muted-foreground">
              <Bilingual
                copy={{
                  en: `Unchanged: ${shown.unchanged.join(", ")}`,
                  zh: `不變：${shown.unchanged.join(", ")}`,
                }}
              />
            </p>
          )}
          {full && shown.conflicts.length > 0 && (
            <div className="space-y-1">
              <div className="text-destructive-strong">
                <CountHeading copy={GROUP_LABELS.clashes} count={shown.conflicts.length} />
              </div>
              <ul className="space-y-0.5 text-xs text-destructive-strong">
                {shown.conflicts.map((conflict) => (
                  <li key={`${conflict.day}-${conflict.a}-${conflict.b}-${conflict.overlap}`}>
                    <Bilingual
                      copy={{
                        en: `${conflict.day} ${conflict.overlap}: ${conflict.a} and ${conflict.b}`,
                        zh: `${conflict.day} ${conflict.overlap}：${conflict.a} 與 ${conflict.b}`,
                      }}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {proposal.unresolved.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold">
            {GROUP_LABELS.excluded.en}
            <span lang="zh-Hant" className="mt-0.5 block font-normal text-muted-foreground">
              {GROUP_LABELS.excluded.zh}
            </span>
          </h4>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {proposal.unresolved.map((item) => {
              const reason = UNRESOLVED_TEXT[item.reason];
              return (
                <li key={`${item.reason}-${item.label}`}>
                  <Bilingual copy={{ en: `${item.label}: ${reason.en}`, zh: `${item.label}：${reason.zh}` }} />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <footer className="space-y-2 border-t border-border pt-2">
        {status !== "pending" && status !== "too_many" && (
          <p role="status" className="text-xs text-muted-foreground">
            {status === "saved" ? (
              <Bilingual
                copy={{
                  en: `Saved to ${targetPlan?.name ?? "your timetable"}.`,
                  zh: `已儲存到 ${targetPlan?.name ?? "你的課表"}。`,
                }}
              />
            ) : (
              <Bilingual copy={STATUS_TEXT[status]} />
            )}
          </p>
        )}
        {status === "pending" && (
          <div className="flex gap-2">
            <Button size="sm" onClick={approve}>
              <BilingualInline copy={APPROVE} />
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRejected(true)}>
              <BilingualInline copy={REJECT} />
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
              <BilingualInline copy={KEEP_VERSION} />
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
                      toast.error("Couldn't load the other version. Try again. 無法載入另一個版本，請再試一次。");
                    }
                  }
                } finally {
                  conflictResolveInFlightRef.current = false;
                  setConflictResolveInFlight(false);
                }
              }}
            >
              <BilingualInline copy={OTHER_VERSION} />
            </Button>
          </div>
        )}
      </footer>
    </section>
  );
}