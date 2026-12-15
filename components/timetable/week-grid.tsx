"use client";

import React, { useMemo } from "react";
import { useRouter } from "next/navigation";

import { buildReviewPath } from "@/lib/site";
import { detectScheduleConflicts, timeToMinutes } from "@/lib/timetable/conflicts";
import { visibleWeekdays, type PlanSection } from "@/lib/timetable/schema";

const DEFAULT_START_MINUTES = 8 * 60;
const DEFAULT_END_MINUTES = 20 * 60;

export const weekGridHours = (sections: PlanSection[]) => {
  let start = DEFAULT_START_MINUTES;
  let end = DEFAULT_END_MINUTES;
  for (const section of sections) {
    for (const schedule of section.schedules) {
      const [from, to] = schedule.time.split("-").map(timeToMinutes);
      start = Math.min(start, Math.floor(from / 60) * 60);
      end = Math.max(end, Math.ceil(to / 60) * 60);
    }
  }
  return { start, end };
};

export default function WeekGrid({
  sections,
  compact = false,
  mini = false,
  emphasizeKeys,
}: {
  sections: PlanSection[];
  compact?: boolean;
  mini?: boolean;
  emphasizeKeys?: ReadonlySet<string>;
}) {
  const router = useRouter();
  const conflictKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const conflict of detectScheduleConflicts(sections)) {
      keys.add(conflict.a.key);
      keys.add(conflict.b.key);
    }
    return keys;
  }, [sections]);
  const days = useMemo(() => visibleWeekdays(sections), [sections]);
  const hours = useMemo(() => weekGridHours(sections), [sections]);

  const pixelsPerHour = mini ? 12 : compact ? 40 : 60;
  const gridHeight = ((hours.end - hours.start) / 60) * pixelsPerHour;
  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

  const openReviews = (courseCode: string, prof: string) => {
    router.push(buildReviewPath(courseCode, prof));
  };

  return (
    <div
      className={mini ? "w-full min-w-0" : compact ? "min-w-[560px]" : "min-w-[720px]"}
      aria-hidden={mini ? true : undefined}
    >
      <div
        className="grid border-b border-border text-center text-xs font-semibold text-muted-foreground"
        style={columns}
      >
        {days.map((day) => (
          <div key={day} className={mini ? "overflow-hidden py-1" : "py-2"}>
            {day}
          </div>
        ))}
      </div>
      <div className="grid" style={{ ...columns, height: gridHeight }}>
        {days.map((day) => (
          <div
            key={day}
            className={[
              "relative border-l border-border-subtle",
              mini ? "overflow-hidden" : "",
            ].join(" ")}
          >
            {sections.flatMap((section) =>
              section.schedules
                .filter((schedule) => schedule.date === day)
                .map((schedule, index) => {
                  const [start, end] = schedule.time.split("-");
                  const startMinutes = timeToMinutes(start) - hours.start;
                  const endMinutes = timeToMinutes(end) - hours.start;
                  const top = (startMinutes / 60) * pixelsPerHour;
                  const height = Math.max(
                    ((endMinutes - startMinutes) / 60) * pixelsPerHour,
                    mini ? 6 : compact ? 18 : 28,
                  );
                  const conflict = conflictKeys.has(section.key);
                  const emphasized = emphasizeKeys?.has(section.key) ?? false;

                  if (mini) {
                    return (
                      <div
                        key={`${section.key}-${schedule.date}-${schedule.time}-${index}`}
                        aria-hidden
                        className={[
                          "absolute left-0.5 right-0.5 rounded",
                          conflict ? "border border-destructive-strong" : "",
                          emphasized ? "border border-dashed border-foreground/70" : "",
                        ].join(" ")}
                        style={{
                          top,
                          height,
                          backgroundColor: section.color,
                        }}
                      />
                    );
                  }

                  return (
                    <div
                      key={`${section.key}-${schedule.date}-${schedule.time}-${index}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => openReviews(section.courseCode, section.prof)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openReviews(section.courseCode, section.prof);
                        }
                      }}
                      className={[
                        "absolute left-1 right-1 overflow-hidden rounded px-1 py-0.5 text-left text-white shadow-sm",
                        conflict ? "border-2 border-destructive-strong" : "",
                        emphasized ? "border border-dashed border-foreground/70" : "",
                      ].join(" ")}
                      style={{
                        top,
                        height,
                        backgroundColor: section.color,
                      }}
                    >
                      <div className="truncate text-[10px] font-semibold">
                        {section.courseCode}-{section.section}
                      </div>
                      {!compact && (
                        <div className="truncate text-[9px]">
                          {schedule.time}
                          {schedule.location ? ` · ${schedule.location}` : ""}
                        </div>
                      )}
                    </div>
                  );
                }),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
