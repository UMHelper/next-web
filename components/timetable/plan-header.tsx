"use client";

import React, { useEffect, useState } from "react";
import { CopyPlus, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import ShareDialog from "@/components/timetable/share-dialog";
import type { LocalPlan } from "@/lib/timetable/store";

export const planHeaderControlClass = "h-9 px-2 text-sm";
export const planHeaderButtonClass = "h-9 shrink-0 gap-1 px-3";

const headerControlClass = planHeaderControlClass;
const headerButtonClass = planHeaderButtonClass;

export default function PlanHeader({
  plans,
  activePlan,
  onSelect,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
  actions,
}: {
  plans: LocalPlan[];
  activePlan: LocalPlan;
  onSelect: (clientRef: string) => void;
  onCreate: () => void;
  onDuplicate: () => void;
  onRename: (clientRef: string, name: string) => void;
  onDelete: (clientRef: string) => void;
  actions?: React.ReactNode;
}) {
  const [name, setName] = useState(activePlan.name);

  useEffect(() => {
    setName(activePlan.name);
  }, [activePlan.clientRef, activePlan.name]);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <select
          aria-label="Select timetable plan"
          value={activePlan.clientRef}
          onChange={(event) => onSelect(event.target.value)}
          className={`rounded-md border border-border ${headerControlClass}`}
        >
          {plans.map((plan) => (
            <option key={plan.clientRef} value={plan.clientRef}>
              {plan.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Plan name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => onRename(activePlan.clientRef, name.trim() || activePlan.name)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
          className={`rounded-md border border-border font-semibold ${headerControlClass}`}
        />
        <span className="flex h-9 items-center text-xs text-muted-foreground">
          {activePlan.year} Sem {activePlan.sem}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 md:gap-3 [&_button]:h-9 [&_button]:min-h-9">
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <ShareDialog plan={activePlan} triggerClassName={headerButtonClass} />
        </div>
        <div aria-hidden className="hidden h-9 w-px shrink-0 bg-border md:block" />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            type="button"
            className={headerButtonClass}
            onClick={onDuplicate}
          >
            <CopyPlus size={14} /> Duplicate
          </Button>
          <Button
            size="sm"
            type="button"
            onClick={onCreate}
            className={`${headerButtonClass} bg-brand font-semibold text-brand-foreground shadow-button hover:bg-brand/90`}
          >
            <Plus size={14} /> New plan
          </Button>
          <Button
            size="sm"
            variant="outline"
            type="button"
            aria-label="Delete plan"
            className={`${headerButtonClass} w-9 px-0 border-destructive/30 text-destructive-strong hover:bg-destructive/10 hover:text-destructive-strong`}
            onClick={() => {
              if (window.confirm(`Delete ${activePlan.name}?`)) {
                onDelete(activePlan.clientRef);
              }
            }}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}
