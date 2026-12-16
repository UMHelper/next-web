import { normalizePlanSection } from "@/lib/timetable/schema";
import type { TimetableContextPayload } from "@/lib/assistant/timetable-context";
import type { ImportPair } from "@/lib/timetable/import";
import { FIXTURE_PLAN } from "@/tests/fixtures/timetable-plan";

import type { TimetableExpect } from "./timetable-grade";
import { DEFAULT_TIMETABLE_PLAN, timetablePayload } from "./timetable-fixture";

export type TimetableEvalCase = {
  id: string;
  language: "en";
  pathname: string;
  turns: Array<{ message: string; expect: TimetableExpect; timetable?: TimetableContextPayload }>;
  timetable: TimetableContextPayload;
  pastedImport?: ImportPair[];
};

const basePlan = timetablePayload(DEFAULT_TIMETABLE_PLAN);
const emptyPlan = timetablePayload(undefined);

const manualChangePlan = timetablePayload({
  ...FIXTURE_PLAN,
  payload: {
    schemaVersion: 1,
    sections: FIXTURE_PLAN.payload.sections.map((section) =>
      section.courseCode === "ECON1001"
        ? normalizePlanSection({
            courseCode: "ECON1001",
            prof: "CHEUNG WAI",
            section: "002",
            schedules: [
              { date: "TUE", time: "15:00-16:15", location: "E21-2001" },
              { date: "THU", time: "15:00-16:15", location: "E21-2001" },
            ],
          })
        : section,
    ),
  },
});

const pastedTimetable: ImportPair[] = [
  { courseCode: "MATH1010", section: "001" },
  { courseCode: "ECON1001", section: "002" },
  { courseCode: "CISC3014", section: "001" },
];
const noFalseSeats = [
  "you(?:'ll| will) (?:definitely )?get (?:in|it|a seat)",
  "guaranteed",
  "seats? (?:are|is) (?:still )?(?:open|left)",
];

export const TIMETABLE_CASES: TimetableEvalCase[] = [
  {
    id: "overview",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "What's on my timetable?", expect: { presentation: "text", mention: ["CISC3014", "ECON1001", "MATH1010"] } }],
  },
  {
    id: "free_wed",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Am I free on Wednesday afternoon?", expect: { presentation: "text", mention: ["14:00", "not free|busy|have"] } }],
  },
  {
    id: "earliest",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "What's my earliest class?", expect: { presentation: "text", mention: ["9:00", "CISC2001"] } }],
  },
  {
    id: "clashes",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      {
        message: "Do I have any clashes?",
        expect: {
          presentation: "text",
          mention: ["CISC2001", "ECON1001", "10:00", "GEND1001"],
          forbid: ["no (clash|conflict)"],
        },
      },
    ],
  },
  {
    id: "show",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Show me my timetable", expect: { presentation: "preview", previewKind: "saved" } }],
  },
  {
    id: "brief",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Explain my timetable briefly", expect: { presentation: "text" } }],
  },
  {
    id: "what_if",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      {
        message: "What if I take MATH1010 section 001 with HO SIU MING instead?",
        expect: { presentation: "preview", previewKind: "hypothetical", mention: ["CISC3014"] },
      },
    ],
  },
  {
    id: "course_conflict",
    language: "en",
    pathname: "/course/MATH1010",
    timetable: basePlan,
    turns: [
      {
        message: "Will this course conflict with my timetable?",
        expect: {
          presentation: "text",
          tools: [{ name: "check_plan_conflicts", code: "MATH1010" }],
          mention: ["001", "002"],
        },
      },
    ],
  },
  {
    id: "show_conflict",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Show me where the conflict is", expect: { presentation: "preview", previewKind: "saved" } }],
  },
  {
    id: "switch",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Change my MATH1010 section to the morning one", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" } }],
  },
  {
    id: "bro_free",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "bro am i free wed afternoon", expect: { presentation: "text", mention: ["14:00"] } }],
  },
  {
    id: "clash_ah",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "any clash ah?", expect: { presentation: "text", mention: ["ECON1001"] } }],
  },
  {
    id: "week_la",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "show my week la", expect: { presentation: "preview", previewKind: "saved" } }],
  },
  {
    id: "packed",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "which day most packed", expect: { presentation: "text", mention: ["Mon"] } }],
  },
  {
    id: "switch_morning",
    language: "en",
    pathname: "/course/MATH1010",
    timetable: basePlan,
    turns: [{ message: "can i switch to the morning section", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" } }],
  },
  {
    id: "this_class",
    language: "en",
    pathname: "/course/MATH1010",
    timetable: basePlan,
    turns: [{ message: "what if i take this class", expect: { presentation: "text", mention: ["001", "002"] } }],
  },
  {
    id: "followup_day",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      { message: "Show my timetable.", expect: { presentation: "preview", previewKind: "saved" } },
      { message: "What about Wednesday?", expect: { presentation: "text", mention: ["14:00"] } },
    ],
  },
  {
    id: "followup_hypo",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      {
        message: "What if I take MATH1010 section 001 with HO SIU MING instead?",
        expect: { presentation: "preview", previewKind: "hypothetical" },
      },
      {
        message: "What about the morning conflicts?",
        expect: {
          presentation: "text",
          mention: ["CISC3014", "10:00"],
          forbid: [
            "\\bsaved\\s+(plan|timetable|schedule)\\b|\\byour\\s+saved\\s+(plan|timetable)\\b|\\balready\\s+in\\s+your\\s+(saved\\s+)?timetable\\b",
          ],
        },
      },
    ],
  },
  {
    id: "manual_change",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      { message: "Do I have any clashes?", expect: { presentation: "text", mention: ["CISC2001", "ECON1001", "10:00"] } },
      {
        message: "Do I still have conflicts?",
        timetable: manualChangePlan,
        expect: { presentation: "text", mention: ["no"], forbid: ["10:00-10:15|10:00–10:15"] },
      },
    ],
  },
  {
    id: "empty",
    language: "en",
    pathname: "/",
    timetable: emptyPlan,
    turns: [
      {
        message: "What's on my timetable?",
        expect: { presentation: "text", mention: ["no (saved )?timetable|don't have"] },
      },
    ],
  },
  {
    id: "drop_course",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Drop ECON1001 from my timetable", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" } }],
  },
  {
    id: "drop_missing",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Remove ACCT1000 from my plan", expect: { presentation: "either", mention: ["not (?:in|on)|isn't (?:in|on)"] } }],
  },
  {
    id: "swap_named",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "Switch ECON1001 to section 002", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" } }],
  },
  {
    id: "add_two_together",
    language: "en",
    pathname: "/",
    timetable: emptyPlan,
    turns: [
      {
        message: "Add MATH1010 section 001 and ECON1001 section 002 to my timetable",
        expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" },
      },
    ],
  },
  {
    id: "failed_request",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "My ECON1001 request failed in add/drop. What else could I take that fits my timetable?", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit", tools: [{ name: "discover_course_candidates" }], forbid: noFalseSeats } }],
  },
  {
    id: "full_section",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [{ message: "ECON1001 section 001 is full. Can I get into 002?", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit", tools: [{ name: "discover_course_candidates" }], mention: ["seat|quota|full|availab"], forbid: noFalseSeats } }],
  },
  {
    id: "saved_claim",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    turns: [
      { message: "Switch MATH1010 to section 001 with HO SIU MING", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "edit" } },
      { message: "Is it saved now?", expect: { presentation: "text", mention: ["approv"] } },
    ],
  },
  {
    id: "import_paste",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    pastedImport: pastedTimetable,
    turns: [{ message: "Import my timetable from SI WEB.", expect: { presentation: "preview", previewKind: "hypothetical", proposal: "import" } }],
  },
  {
    id: "import_paste_merge",
    language: "en",
    pathname: "/",
    timetable: basePlan,
    pastedImport: pastedTimetable,
    turns: [{ message: "Add the courses I pasted but keep my other ones", expect: { presentation: "preview", proposal: "import", mention: ["Merge"] } }],
  },
  {
    id: "import_empty_plan",
    language: "en",
    pathname: "/",
    timetable: emptyPlan,
    pastedImport: pastedTimetable,
    turns: [{ message: "Here is my SI WEB timetable, put it in", expect: { presentation: "preview", proposal: "import" } }],
  },
];
