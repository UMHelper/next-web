"use client";

import { useCallback, useMemo } from "react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";

export type PlannerPlanOption = {
  clientRef: string;
  name: string;
};

export function useAssistantPlannerContext() {
  const { activePlan, store, currentTerm, setActivePlan } = useTimetablePlanner();

  const plansThisTerm = useMemo((): PlannerPlanOption[] => {
    if (!currentTerm) return [];
    return Object.values(store.plans)
      .filter((plan) => plan.year === currentTerm.year && plan.sem === currentTerm.sem)
      .map((plan) => ({ clientRef: plan.clientRef, name: plan.name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [currentTerm, store.plans]);

  const hasCurrentTermPlan = useMemo(() => {
    if (!currentTerm || !activePlan) return false;
    return activePlan.year === currentTerm.year && activePlan.sem === currentTerm.sem;
  }, [activePlan, currentTerm]);

  const otherPlansThisTerm = useMemo(() => {
    if (!hasCurrentTermPlan) return 0;
    return Math.max(0, plansThisTerm.length - 1);
  }, [hasCurrentTermPlan, plansThisTerm.length]);

  const onSelectPlan = useCallback(
    (clientRef: string) => {
      setActivePlan(clientRef);
    },
    [setActivePlan],
  );

  return {
    hasActivePlan: hasCurrentTermPlan,
    activeClientRef: hasCurrentTermPlan ? activePlan?.clientRef : undefined,
    activePlanName: hasCurrentTermPlan ? activePlan?.name : undefined,
    planEmpty: hasCurrentTermPlan ? activePlan?.payload.sections.length === 0 : undefined,
    plansThisTerm,
    otherPlansThisTerm,
    setActivePlan: onSelectPlan,
  };
}