import type { PageContext } from "@/lib/assistant/page-context";

export type PageChip = {
  primaryEn: string;
  primaryZh: string;
};

export function pageKindFromContext(page: PageContext): string {
  return page.page;
}

/** Compact page label for the assistant context row (not shown on /timetable). */
export function assistantPageChip(page: PageContext): PageChip | null {
  if (page.page === "timetable") return null;

  switch (page.page) {
    case "course":
      return {
        primaryEn: `Course ${page.courseCode}`,
        primaryZh: `課程 ${page.courseCode}`,
      };
    case "course_reviews":
      return {
        primaryEn: `${page.courseCode} · ${page.instructor}`,
        primaryZh: `${page.courseCode} · ${page.instructor}`,
      };
    case "review_form":
      return {
        primaryEn: `Review · ${page.courseCode}`,
        primaryZh: `評價 · ${page.courseCode}`,
      };
    case "instructor":
      return {
        primaryEn: `Instructor ${page.instructor}`,
        primaryZh: `教授 ${page.instructor}`,
      };
    case "course_search":
      return {
        primaryEn: `Search: ${page.query}`,
        primaryZh: `搜尋：${page.query}`,
      };
    case "instructor_search":
      return {
        primaryEn: `Instructor search: ${page.query}`,
        primaryZh: `教授搜尋：${page.query}`,
      };
    case "catalog":
      if (page.department) {
        return {
          primaryEn: `Catalog ${page.faculty}/${page.department}`,
          primaryZh: `目錄 ${page.faculty}/${page.department}`,
        };
      }
      if (page.faculty) {
        return {
          primaryEn: `Catalog ${page.faculty}`,
          primaryZh: `目錄 ${page.faculty}`,
        };
      }
      return {
        primaryEn: "Course catalog",
        primaryZh: "課程目錄",
      };
    case "home":
      return {
        primaryEn: "What2Reg home",
        primaryZh: "What2Reg 首頁",
      };
    default:
      return {
        primaryEn: "What2Reg",
        primaryZh: "What2Reg",
      };
  }
}

export function planTooltipCopy(options: {
  planName?: string;
  otherPlansThisTerm: number;
}): { en: string; zh: string } {
  const { planName, otherPlansThisTerm } = options;
  if (!planName) {
    return {
      en: "No saved timetable yet. Create or import one on My Timetable.",
      zh: "尚未有已儲存課表。請在「我的課表」建立或匯入。",
    };
  }
  const othersEn =
    otherPlansThisTerm > 0
      ? ` ${otherPlansThisTerm} other timetable${otherPlansThisTerm === 1 ? "" : "s"} saved this term.`
      : "";
  const othersZh =
    otherPlansThisTerm > 0 ? ` 本學期還有 ${otherPlansThisTerm} 個其他課表方案。` : "";
  return {
    en: `Clash and fit answers use “${planName}”. Switching here also updates My Timetable.${othersEn}`,
    zh: `衝突與適合度回答會用「${planName}」。在此切換也會同步「我的課表」。${othersZh}`,
  };
}
