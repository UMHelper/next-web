import type { PageContext } from "@/lib/assistant/page-context";

export type StarterPrompt = {
  id: string;
  titleEn: string;
  titleZh: string;
  message: string;
};

export type TimetablePlannerHint = {
  hasActivePlan: boolean;
  planName?: string;
  otherPlansThisTerm?: number;
  planEmpty?: boolean;
};

const HOME_STARTERS: StarterPrompt[] = [
  {
    id: "home_timetable_fit",
    titleEn: "Find courses that fit my timetable",
    titleZh: "找能排進我的課表的課",
    message: "Find courses that fit my saved timetable without clashes.",
  },
  {
    id: "home_clashes",
    titleEn: "Check my timetable for clashes",
    titleZh: "檢查我的課表有沒有衝突",
    message: "Does my saved timetable have any clashes?",
  },
  {
    id: "home_compare_instructors",
    titleEn: "Compare instructors for a course",
    titleZh: "比較某門課的教授",
    message: "How do I compare instructors for one course on What2Reg?",
  },
];

function courseStarters(code: string): StarterPrompt[] {
  return [
    {
      id: "course_worth",
      titleEn: "Is this course worth taking?",
      titleZh: "這門課值得修嗎？",
      message: "Is this course worth taking?",
    },
    {
      id: "course_compare_instructors",
      titleEn: "Compare instructors teaching it",
      titleZh: "比較這門課的教授",
      message: "Compare the instructors teaching this course this term.",
    },
    {
      id: "course_meets",
      titleEn: "When does it meet?",
      titleZh: "什麼時候上課？",
      message: "When does this course meet?",
    },
    {
      id: "course_clash",
      titleEn: "Would it clash with my timetable?",
      titleZh: "會不會跟我的課表衝突？",
      message: "Would this course clash with my saved timetable?",
    },
  ];
}

function reviewStarters(code: string, instructor: string): StarterPrompt[] {
  return [
    {
      id: "review_summarize",
      titleEn: "Summarise these reviews",
      titleZh: "總結這些評價",
      message: `Summarise student reviews for ${code} taught by ${instructor}.`,
    },
    {
      id: "review_compare_others",
      titleEn: "Compare with other instructors",
      titleZh: "跟其他教授比較",
      message: `How does ${instructor} compare with the other instructors for ${code}?`,
    },
    {
      id: "review_fit",
      titleEn: "Would this section fit my plan?",
      titleZh: "這個班別適合我的課表嗎？",
      message: `Would ${instructor}'s section of ${code} fit my saved timetable?`,
    },
  ];
}

function instructorStarters(name: string): StarterPrompt[] {
  return [
    {
      id: "instructor_offered",
      titleEn: "Which courses are offered this term?",
      titleZh: "這學期教哪些課？",
      message: `Which of ${name}'s courses are offered this term?`,
    },
    {
      id: "instructor_ratings",
      titleEn: "How do students rate this instructor?",
      titleZh: "學生怎麼評價這位教授？",
      message: `How do students rate ${name}?`,
    },
    {
      id: "instructor_compare_courses",
      titleEn: "Which course looks easier?",
      titleZh: "哪門課比較容易？",
      message: `Among ${name}'s courses this term, which tends to be easier according to reviews?`,
    },
  ];
}

function timetableStarters(hint: TimetablePlannerHint): StarterPrompt[] {
  if (!hint.hasActivePlan || hint.planEmpty) {
    return [
      {
        id: "timetable_preview_course",
        titleEn: "Preview a course on my week",
        titleZh: "預覽一門課加進課表",
        message: "I have no saved timetable yet. How can I preview whether a course would fit?",
      },
    ];
  }
  return [
    {
      id: "timetable_clashes",
      titleEn: "Any clashes in my plan?",
      titleZh: "我的課表有衝突嗎？",
      message: "Does my saved timetable have any clashes?",
    },
    {
      id: "timetable_mornings",
      titleEn: "When are my mornings free?",
      titleZh: "我早上什麼時候有空？",
      message: "When are my mornings free on my saved timetable?",
    },
    {
      id: "timetable_drop_alternatives",
      titleEn: "I need to drop a course",
      titleZh: "我要退一門課",
      message: "I need to drop a course from my timetable. What alternatives fit without clashes?",
    },
  ];
}

function searchStarters(query: string): StarterPrompt[] {
  return [
    {
      id: "search_choose",
      titleEn: "Help me choose from these results",
      titleZh: "幫我從這些結果裡選課",
      message: `Help me choose among courses matching "${query}".`,
    },
    {
      id: "search_fit",
      titleEn: "Which results fit my timetable?",
      titleZh: "哪些結果能排進我的課表？",
      message: `Among courses matching "${query}", which fit my saved timetable?`,
    },
  ];
}

function catalogStarters(page: Extract<PageContext, { page: "catalog" }>): StarterPrompt[] {
  const scope = page.department
    ? `${page.faculty} ${page.department}`
    : page.faculty
      ? page.faculty
      : "the catalog";
  return [
    {
      id: "catalog_browse",
      titleEn: "What should I look at here?",
      titleZh: "這裡有什麼值得看？",
      message: `What courses in ${scope} are worth a closer look this term?`,
    },
    {
      id: "catalog_fit",
      titleEn: "What fits my timetable?",
      titleZh: "哪些適合我的課表？",
      message: `Which courses in ${scope} fit my saved timetable?`,
    },
  ];
}

export function starterPromptsForPage(
  page: PageContext,
  planner: TimetablePlannerHint = { hasActivePlan: false },
): StarterPrompt[] {
  switch (page.page) {
    case "course":
      return courseStarters(page.courseCode);
    case "course_reviews":
    case "review_form":
      return reviewStarters(page.courseCode, page.instructor);
    case "instructor":
      return instructorStarters(page.instructor);
    case "timetable":
      return timetableStarters(planner);
    case "course_search":
      return searchStarters(page.query);
    case "instructor_search":
      return [
        {
          id: "instructor_search_pick",
          titleEn: "Help me pick an instructor",
          titleZh: "幫我選教授",
          message: `Help me choose among instructors matching "${page.query}".`,
        },
      ];
    case "catalog":
      return catalogStarters(page);
    default:
      return HOME_STARTERS;
  }
}

export function starterSuggestionsForPage(
  page: PageContext,
  planner?: TimetablePlannerHint,
): Array<{ id: string; title: string; titleZh: string; message: string }> {
  return starterPromptsForPage(page, planner).slice(0, 4).map((starter) => ({
    id: starter.id,
    title: starter.titleEn,
    titleZh: starter.titleZh,
    message: starter.message,
  }));
}

/** @deprecated Use starterPromptsForPage; kept for tests that import the old list shape. */
export const EXAMPLE_QUESTIONS = HOME_STARTERS.map((starter) => starter.message);