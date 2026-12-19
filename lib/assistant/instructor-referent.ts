import type { PageContext } from "@/lib/assistant/page-context";

const THIS_INSTRUCTOR = /\bthis instructor\b|\bthis professor\b|这位老师|這位老師|这位教授|這位教授/i;

export function pageInstructorFromContext(page: PageContext): string | undefined {
  if (page.page === "instructor") return page.instructor;
  if (page.page === "course_reviews" || page.page === "review_form") return page.instructor;
  return undefined;
}

export function refersToPageInstructor(text: string): boolean {
  return THIS_INSTRUCTOR.test(text);
}

export function bindInstructorName(
  page: PageContext,
  latestUserText: string,
  argName: unknown,
): string | undefined {
  const pageInstructor = pageInstructorFromContext(page);
  if (!pageInstructor) return undefined;
  if (!refersToPageInstructor(latestUserText)) return undefined;
  if (typeof argName === "string" && argName.trim().length > 0) {
    return undefined;
  }
  return pageInstructor;
}