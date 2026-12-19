"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import { Bilingual } from "@/components/bilingual";
import { useAssistantPlannerContext } from "@/components/assistant/use-assistant-planner-context";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { planTooltipCopy } from "@/lib/assistant/page-context-ui";
import { cn } from "@/lib/utils";

const CURRENT_TIMETABLE = {
  en: "Current timetable",
  zh: "目前使用的課表",
} as const;

const SELECT_ARIA_LABEL = "Current timetable for AI answers, 目前 AI 回答使用的課表";

const INFO_ARIA_LABEL = "How timetable context works, 課表上下文說明";

const TIMETABLE_LINK = {
  en: "My Timetable",
  zh: "我的課表",
} as const;

export function AssistantContextStrip() {
  const planner = useAssistantPlannerContext();
  const tooltip = planTooltipCopy({
    planName: planner.activePlanName,
    otherPlansThisTerm: planner.otherPlansThisTerm,
  });

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-w-0 items-center gap-2">
        {planner.plansThisTerm.length > 0 ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div
              id="assistant-plan-select-label"
              className="shrink-0 text-[10px] leading-tight text-muted-foreground"
            >
              <Bilingual copy={CURRENT_TIMETABLE} />
            </div>
            <select
              id="assistant-plan-select"
              aria-labelledby="assistant-plan-select-label"
              aria-label={SELECT_ARIA_LABEL}
              value={planner.activeClientRef ?? ""}
              onChange={(event) => planner.setActivePlan(event.target.value)}
              className="min-w-0 flex-1 truncate rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground"
            >
              {planner.plansThisTerm.map((plan) => (
                <option key={plan.clientRef} value={plan.clientRef}>
                  {plan.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="min-w-0 flex-1 text-[11px] leading-tight text-muted-foreground">
            <Bilingual
              copy={{
                en: "No saved timetable",
                zh: "尚未有已儲存課表",
              }}
            />
          </div>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={INFO_ARIA_LABEL}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="h-3.5 w-3.5" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipPrimitive.Portal>
            <TooltipPrimitive.Content
              side="bottom"
              align="end"
              sideOffset={6}
              avoidCollisions
              collisionPadding={12}
              className={cn(
                "z-[1300] max-w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-float border border-border bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md",
                "animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
                "data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2",
              )}
            >
              <Bilingual copy={{ en: tooltip.en, zh: tooltip.zh }} />
            </TooltipPrimitive.Content>
          </TooltipPrimitive.Portal>
        </Tooltip>

        <Link
          href="/timetable"
          className="shrink-0 text-[11px] font-medium leading-tight text-brand underline-offset-2 hover:underline"
        >
          <Bilingual copy={TIMETABLE_LINK} />
        </Link>
      </div>
    </TooltipProvider>
  );
}