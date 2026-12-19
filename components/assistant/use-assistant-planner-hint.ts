"use client";

import { useMemo } from "react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import type { TimetablePlannerHint } from "@/lib/assistant/starter-prompts";

export function useAssistantPlannerHint(): TimetablePlannerHint {
  const { activePlan, store, currentTerm } = useTimetablePlanner();

  return useMemo(() => {
    if (!currentTerm || !activePlan) {
      return { hasActivePlan: false };
    }
    if (activePlan.year !== currentTerm.year || activePlan.sem !== currentTerm.sem) {
      return { hasActivePlan: false };
    }
    const otherPlansThisTerm = Object.values(store.plans).filter(
      (plan) =>
        plan.year === activePlan.year &&
        plan.sem === activePlan.sem &&
        plan.clientRef !== activePlan.clientRef,
    ).length;
    return {
      hasActivePlan: true,
      planName: activePlan.name,
      otherPlansThisTerm,
      planEmpty: activePlan.payload.sections.length === 0,
    };
  }, [activePlan, currentTerm, store.plans]);
}