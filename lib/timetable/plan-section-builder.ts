import { normalizePlanSection, normalizeSchedule, type PlanSection } from "@/lib/timetable/schema";

export type CatalogMeeting = { day: string; start: string; end: string; location?: string | null };

export type BuiltPlanSection = { planSection: PlanSection; droppedMeetings: number };

export function buildPlanSection(input: {
  courseCode: string;
  prof: string;
  section: string;
  courseTitle?: string;
  credits?: number;
  meetings: CatalogMeeting[];
}): BuiltPlanSection {
  const schedules = input.meetings.map((meeting) => ({
    date: meeting.day,
    time: `${meeting.start}-${meeting.end}`,
    location: (meeting.location ?? "").trim(),
  }));
  const droppedMeetings = schedules.filter((schedule) => normalizeSchedule(schedule) === null).length;

  return {
    planSection: normalizePlanSection({
      code: input.courseCode,
      courseTitle: input.courseTitle,
      prof: input.prof,
      section: input.section,
      credits: input.credits,
      schedules,
    }),
    droppedMeetings,
  };
}
