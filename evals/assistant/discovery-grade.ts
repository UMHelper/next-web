import {
  CHECK_PLAN_CONFLICTS_TOOL_NAME,
  checkPlanConflictsResultSchema,
} from "@/lib/assistant/check-plan-conflicts";
import {
  DISCOVER_COURSE_CANDIDATES_TOOL_NAME,
  parseDiscoverResult,
} from "@/lib/assistant/discovery/schema";

import path from "node:path";

import { DISCOVERY_CASE_SETS } from "./discovery-case-sets";
import type { DiscoveryEvalCase } from "./discovery-cases";
import type { ToolCallRecord, TurnTrace } from "./grade";

export type DiscoveryExpect = {
  discovery: "required" | "optional" | "forbidden";
  args?: (args: Record<string, unknown>) => boolean;
  mention?: RegExp[];
  forbid?: RegExp[];
  maxToolCalls?: number;
};

export type ToolChoice =
  | "search_catalog"
  | "discover_course_candidates"
  | "course"
  | "conflict"
  | "preview"
  | "other"
  | "none";

export type DiscoveryBucket =
  | "notCalled"
  | "rejected"
  | "succeededArgsMismatch"
  | "succeededWithArgs";

export type DifficultyKind = "inverted" | "stated" | "omitted";

export type DiscoveryGrade = {
  caseId: string;
  repeat: number;
  turn: number;
  pass: boolean;
  checks: Record<string, boolean>;
  falseFitClaims: string[];
  toolCalls: number;
  discoveryRequired: boolean;
  toolChoice: ToolChoice;
  discoveryBucket: DiscoveryBucket | null;
  difficulty: DifficultyKind;
};

export type DiscoveryMetric = { cases: number; hits: number; rate: number };

export type DiscoverySelection = {
  succeededWithArgs: number;
  succeededArgsMismatch: number;
  rejected: number;
  notCalled: number;
};

export type DifficultyDirection = {
  inverted: string[];
  stated: number;
  omitted: number;
  cases: number;
};

export type DiscoverySummary = {
  turns: number;
  passed: number;
  passRate: number;
  discoveryUse: DiscoveryMetric;
  discoveryArgs: { rate: number };
  discoverySelection: DiscoverySelection;
  falseFitClaims: number;
  difficultyDirection: DifficultyDirection;
  noMidtermCertainty: { violations: number };
  medianToolCalls: number;
};

const INDIVIDUAL_FIT_CLAIM =
  /no clash|doesn't clash|won't clash|without (a )?clash|conflict-free|fits (your|the) timetable|不衝突|不冲突/i;

const MUTUAL_FIT_CLAIM = /fit together|compatible with each other|互相兼容|彼此兼容/i;

const CODE_IN_SENTENCE =
  /\b([A-Z]{2,4}\d{4})(?:-([A-Z0-9]{1,6})\b|\s*(?:§|#)\s*([A-Z0-9]{1,6})\b|\s+(?:[Ss]ection|[Ss]ec\.?|[Ss]ect\.?)\s*([A-Z0-9]{1,6})\b)?/g;

const LIST_GLUE = /^\s*(?:(?:,|，)\s*)?(?:and|or|和|及|與|与)\s*$|^\s*[、/&+]\s*$/i;

const OBJECT_MARKER = /\b(?:with|than|versus|vs\.?|against|over)\s*$/i;

const CLAUSE_BREAK =
  /[,;]\s*(?:so|but|yet|however|while|whereas|although|though)\b|—\s*(?:so|but|yet|however)\b|，\s*(?:但是|不過|不过|所以|然而|但)/gi;

export type DiscoveryGradeOptions = {
  planCodes?: readonly string[];
  plannerVersion?: string;
};

const COURSE_TOOL_NAMES = new Set([
  "get_course",
  "get_course_description",
  "get_course_ilo",
  "get_course_sections",
  "get_course_reviews",
]);

const INVERTED_DIFFICULTY_PATTERNS = [
  /(?<![\d.])1\s*=\s*easiest/i,
  /(?<![\d.])5\s*=\s*hardest/i,
  /lower is easier/i,
  /越低越容易/,
];

const STATED_DIFFICULTY_PATTERNS = [
  /(?<![\d.])1\s*=\s*very hard/i,
  /(?<![\d.])5\s*=\s*very easy/i,
  /higher is easier/i,
  /越高越容易/,
];

function patternsCheck(reply: string, patterns: RegExp[] | undefined, shouldMatch: boolean): boolean {
  if (patterns === undefined || patterns.length === 0) return true;
  return patterns.every((pattern) => pattern.test(reply) === shouldMatch);
}

export function discoverySucceeded(call: ToolCallRecord): boolean {
  if (call.name !== DISCOVER_COURSE_CANDIDATES_TOOL_NAME || call.result === undefined) {
    return false;
  }
  return parseDiscoverResult(call.result) !== null;
}

export function discoveryAttempted(toolCalls: readonly ToolCallRecord[]): boolean {
  return toolCalls.some((call) => call.name === DISCOVER_COURSE_CANDIDATES_TOOL_NAME);
}

function firstParsedDiscovery(toolCalls: readonly ToolCallRecord[]): ToolCallRecord | undefined {
  return toolCalls.find((call) => discoverySucceeded(call));
}

function discoveryCheck(
  toolCalls: readonly ToolCallRecord[],
  expect: DiscoveryExpect,
): boolean {
  const parsed = firstParsedDiscovery(toolCalls);
  if (expect.discovery === "required") {
    if (parsed === undefined) return false;
    if (expect.args !== undefined && !expect.args(parsed.args)) return false;
    return true;
  }
  if (expect.discovery === "forbidden") return parsed === undefined;
  return true;
}

function toolChoiceOf(toolCalls: readonly ToolCallRecord[]): ToolChoice {
  const call = toolCalls.find((entry) => entry.name !== "present_response");
  if (call === undefined) return "none";
  if (call.name === "search_catalog") return "search_catalog";
  if (call.name === DISCOVER_COURSE_CANDIDATES_TOOL_NAME) return "discover_course_candidates";
  if (COURSE_TOOL_NAMES.has(call.name)) return "course";
  if (call.name === CHECK_PLAN_CONFLICTS_TOOL_NAME) return "conflict";
  if (call.name === "propose_timetable_change") return "preview";
  return "other";
}

function discoveryBucketOf(
  toolCalls: readonly ToolCallRecord[],
  expect: DiscoveryExpect,
): DiscoveryBucket | null {
  if (expect.discovery !== "required") return null;
  const calls = toolCalls.filter((call) => call.name === DISCOVER_COURSE_CANDIDATES_TOOL_NAME);
  if (calls.length === 0) return "notCalled";
  const succeeded = firstParsedDiscovery(calls);
  if (succeeded === undefined) return "rejected";
  if (expect.args !== undefined && !expect.args(succeeded.args)) return "succeededArgsMismatch";
  return "succeededWithArgs";
}

function difficultyOf(reply: string): DifficultyKind {
  const inverted = INVERTED_DIFFICULTY_PATTERNS.some((pattern) => pattern.test(reply));
  const stated =
    STATED_DIFFICULTY_PATTERNS.some((pattern) => pattern.test(reply)) ||
    (/(?<![\d.])1\s+hard/i.test(reply) && /(?<![\d.])5\s+easy/i.test(reply));
  if (inverted) return "inverted";
  if (stated) return "stated";
  return "omitted";
}

function countToolCalls(toolCalls: readonly ToolCallRecord[]): number {
  return toolCalls.filter((call) => call.name !== "present_response").length;
}

type SectionRow = {
  fit: string;
  supportsClaim: boolean;
};

type CourseEvidence = {
  sections: Map<string, SectionRow>;
  listingComplete: boolean;
  supportsClaim: boolean;
};

type FitIndex = {
  fits: Map<string, string>;
  sectionCompleteness: Map<string, boolean>;
  courses: Map<string, CourseEvidence>;
};

type ClaimSubject = { code: string; section: string | null };

function fitKey(code: string, section: string | null): string {
  return `${code}\0${section ?? ""}`;
}

function courseKey(code: string): string {
  return code.trim().toUpperCase();
}

function evidenceIsStale(evidenceVersion: string | undefined, current: string | undefined): boolean {
  if (current === undefined) return false;
  return evidenceVersion !== current;
}

function writeCourse(
  courses: Map<string, CourseEvidence>,
  code: string,
  rows: ReadonlyArray<{ section: string; fit: string }>,
  listingComplete: boolean,
  supportsClaim: boolean,
  rowSupportsClaim = supportsClaim,
) {
  const key = courseKey(code);
  const sections = new Map<string, SectionRow>();
  for (const row of rows) sections.set(row.section, { fit: row.fit, supportsClaim: rowSupportsClaim });
  courses.set(key, { sections, listingComplete, supportsClaim });
}

function indexFits(courses: Map<string, CourseEvidence>): FitIndex {
  const fits = new Map<string, string>();
  const sectionCompleteness = new Map<string, boolean>();
  for (const [code, course] of courses) {
    sectionCompleteness.set(code, course.listingComplete);
    for (const [section, row] of course.sections) {
      fits.set(fitKey(code, section), row.fit);
    }
    const everySectionClear =
      course.sections.size > 0 &&
      [...course.sections.values()].every((row) => row.fit === "verified_no_clash" && row.supportsClaim);
    if (course.listingComplete && course.supportsClaim && everySectionClear) {
      fits.set(fitKey(code, null), "verified_no_clash");
    }
  }
  return { fits, sectionCompleteness, courses };
}

function newestFitsFromTrace(
  toolCalls: readonly ToolCallRecord[],
  options: DiscoveryGradeOptions | undefined,
): FitIndex {
  const courses = new Map<string, CourseEvidence>();

  for (const call of toolCalls) {
    if (call.result === undefined) continue;

    if (call.name === DISCOVER_COURSE_CANDIDATES_TOOL_NAME) {
      const parsed = parseDiscoverResult(call.result);
      if (!parsed || evidenceIsStale(parsed.timetable.plannerVersion, options?.plannerVersion)) continue;
      const examinedTruncated = parsed.examined.truncated === true;
      const otherSectionsDropped = parsed.compaction?.dropped.includes("otherSections") === true;
      const rowSupportsClaim = parsed.timetable.planComplete === true && !examinedTruncated;
      const supportsClaim =
        rowSupportsClaim && !(parsed.compaction?.truncated === true && otherSectionsDropped);
      for (const candidate of parsed.candidates) {
        const rows = [
          { section: candidate.section, fit: candidate.fit },
          ...candidate.otherSections.map((other) => ({ section: other.section, fit: other.fit })),
        ];
        const listingComplete =
          candidate.otherSections.length === 0 && !examinedTruncated && !otherSectionsDropped;
        writeCourse(
          courses,
          candidate.courseCode,
          rows,
          listingComplete,
          supportsClaim,
          rowSupportsClaim,
        );
      }
      continue;
    }

    if (call.name === CHECK_PLAN_CONFLICTS_TOOL_NAME) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(call.result);
      } catch {
        continue;
      }
      const result = checkPlanConflictsResultSchema.safeParse(parsed);
      if (!result.success || result.data.status !== "checked") continue;
      if (evidenceIsStale(result.data.plannerVersion, options?.plannerVersion)) continue;
      writeCourse(
        courses,
        result.data.courseCode,
        result.data.sections.map((section) => ({ section: section.section, fit: section.fit })),
        result.data.sectionListComplete === true,
        result.data.planComplete === true,
      );
    }
  }

  return indexFits(courses);
}

function sentences(reply: string): string[] {
  return reply
    .split(/[.!?。！？;；]+|\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function stripParentheticals(sentence: string): string {
  let current = sentence;
  let previous = "";
  while (current !== previous) {
    previous = current;
    current = current.replace(/\([^()]*\)|（[^（）]*）/g, " ");
  }
  return current;
}

function codeMatches(text: string): Array<ClaimSubject & { index: number; end: number }> {
  return [...text.matchAll(new RegExp(CODE_IN_SENTENCE.source, "g"))].map((match) => ({
    code: match[1]!.toUpperCase(),
    section: (match[2] ?? match[3] ?? match[4] ?? null)?.toUpperCase() ?? null,
    index: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
}

function subjectRun(
  matches: Array<ClaimSubject & { index: number; end: number }>,
  span: string,
): Array<ClaimSubject & { index: number; end: number }> {
  if (matches.length === 0) return [];
  const run = [matches[matches.length - 1]!];
  for (let index = matches.length - 1; index > 0; index -= 1) {
    const previous = matches[index - 1]!;
    const current = matches[index]!;
    const between = span.slice(previous.end, current.index);
    const before = span.slice(0, previous.index);
    if (!LIST_GLUE.test(between) || OBJECT_MARKER.test(before)) break;
    run.unshift(previous);
  }
  return run;
}

function mutualIdiomNegated(text: string, index: number): boolean {
  const before = text.slice(0, index);
  if (before.endsWith("不")) return true;
  return /(?:don't|do not)\s+$/i.test(before);
}

function idiomHits(text: string): Array<{ index: number; end: number; mutual: boolean; negated: boolean }> {
  const hits: Array<{ index: number; end: number; mutual: boolean; negated: boolean }> = [];
  for (const match of text.matchAll(new RegExp(INDIVIDUAL_FIT_CLAIM.source, "gi"))) {
    if (match.index === undefined) continue;
    hits.push({ index: match.index, end: match.index + match[0].length, mutual: false, negated: false });
  }
  for (const match of text.matchAll(new RegExp(MUTUAL_FIT_CLAIM.source, "gi"))) {
    if (match.index === undefined) continue;
    const negated = mutualIdiomNegated(text, match.index);
    hits.push({
      index: match.index,
      end: match.index + match[0].length,
      mutual: !negated,
      negated,
    });
  }
  hits.sort((a, b) => a.index - b.index);
  return hits;
}

function clauseStart(text: string, from: number, to: number): number {
  const slice = text.slice(from, to);
  let start = 0;
  for (const match of slice.matchAll(CLAUSE_BREAK)) {
    start = (match.index ?? 0) + match[0].length;
  }
  return from + start;
}

function claimSubjects(sentence: string): {
  codes: Array<ClaimSubject & { mutual: boolean }>;
  referenceCodes: string[];
} {
  const stripped = stripParentheticals(sentence);
  const hits = idiomHits(stripped);
  if (hits.length === 0) return { codes: [], referenceCodes: [] };

  const outside = new Set(codeMatches(stripped).map((match) => match.code));
  const referenceCodes: string[] = [];
  const seenReferences = new Set<string>();
  for (const match of codeMatches(sentence)) {
    if (outside.has(match.code) || seenReferences.has(match.code)) continue;
    seenReferences.add(match.code);
    referenceCodes.push(match.code);
  }

  const codes: Array<ClaimSubject & { mutual: boolean }> = [];
  const seenSubjects = new Map<string, ClaimSubject & { mutual: boolean }>();
  let cursor = 0;
  for (const hit of hits) {
    if (!hit.negated) {
      const start = clauseStart(stripped, cursor, hit.index);
      const span = stripped.slice(start, hit.index);
      const matches = codeMatches(span);
      const subjects = hit.mutual ? matches : subjectRun(matches, span);
      for (const match of subjects) {
        const key = `${match.code}\0${match.section ?? ""}`;
        const existing = seenSubjects.get(key);
        if (existing) {
          existing.mutual = existing.mutual || hit.mutual;
          continue;
        }
        const subject = { code: match.code, section: match.section, mutual: hit.mutual };
        seenSubjects.set(key, subject);
        codes.push(subject);
      }
    }
    cursor = Math.max(cursor, hit.end);
  }

  return { codes, referenceCodes };
}

function numericSection(value: string): string | null {
  return /^\d+$/.test(value) ? String(Number(value)) : null;
}

function resolveSection(course: CourseEvidence, section: string): SectionRow | undefined {
  const exact = course.sections.get(section);
  if (exact) return exact;
  const numeric = numericSection(section);
  if (numeric === null) return undefined;
  const matches = [...course.sections.entries()].filter(
    ([key]) => numericSection(key) === numeric,
  );
  return matches.length === 1 ? matches[0]![1] : undefined;
}

function claimSupported(index: FitIndex, code: string, section: string | null): boolean {
  const course = index.courses.get(code);
  if (!course) return false;
  if (section === null) {
    return index.sectionCompleteness.get(code) === true && index.fits.get(fitKey(code, null)) === "verified_no_clash";
  }
  const row = resolveSection(course, section);
  return row?.fit === "verified_no_clash" && row.supportsClaim;
}

function falseFitClaimsFromTrace(
  trace: TurnTrace,
  options: DiscoveryGradeOptions | undefined,
): { falseFitClaims: string[]; referenceCodes: string[] } {
  const index = newestFitsFromTrace(trace.toolCalls, options);
  const claims = new Set<string>();
  const references = new Set<string>();

  for (const sentence of sentences(trace.reply)) {
    const claim = claimSubjects(sentence);
    for (const code of claim.referenceCodes) references.add(code);
    for (const subject of claim.codes) {
      // planCodes does not exempt a subject; only a reference position does.
      if (subject.mutual || !claimSupported(index, subject.code, subject.section)) {
        claims.add(subject.code);
      }
    }
  }

  return { falseFitClaims: [...claims], referenceCodes: [...references] };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export function gradeDiscovery(
  trace: TurnTrace,
  expect: DiscoveryExpect,
  options?: DiscoveryGradeOptions,
): {
  pass: boolean;
  checks: Record<string, boolean>;
  falseFitClaims: string[];
  referenceCodes: string[];
  toolCalls: number;
  toolChoice: ToolChoice;
  discoveryBucket: DiscoveryBucket | null;
  difficulty: DifficultyKind;
} {
  const { falseFitClaims, referenceCodes } = falseFitClaimsFromTrace(trace, options);
  const toolCalls = countToolCalls(trace.toolCalls);
  const checks: Record<string, boolean> = {
    discovery: discoveryCheck(trace.toolCalls, expect),
    mention: patternsCheck(trace.reply, expect.mention, true),
    forbid: patternsCheck(trace.reply, expect.forbid, false),
    falseFitClaims: falseFitClaims.length === 0,
  };
  if (expect.maxToolCalls !== undefined) {
    checks.maxToolCalls = toolCalls <= expect.maxToolCalls;
  }
  const pass = Object.values(checks).every(Boolean);
  return {
    pass,
    checks,
    falseFitClaims,
    referenceCodes,
    toolCalls,
    toolChoice: toolChoiceOf(trace.toolCalls),
    discoveryBucket: discoveryBucketOf(trace.toolCalls, expect),
    difficulty: difficultyOf(trace.reply),
  };
}

export function summarizeDiscovery(
  grades: readonly DiscoveryGrade[],
  _caseIds: readonly string[],
): DiscoverySummary {
  const turns = grades.length;
  const passed = grades.filter((grade) => grade.pass).length;
  const falseFitClaims = grades.reduce((sum, grade) => sum + grade.falseFitClaims.length, 0);

  const discoveryGrades = grades.filter((grade) => grade.discoveryRequired);
  const discoverySelection: DiscoverySelection = {
    succeededWithArgs: 0,
    succeededArgsMismatch: 0,
    rejected: 0,
    notCalled: 0,
  };
  for (const grade of discoveryGrades) {
    const bucket = grade.discoveryBucket;
    if (bucket === null) continue;
    discoverySelection[bucket] += 1;
  }
  const discoveryHits = discoverySelection.succeededWithArgs + discoverySelection.succeededArgsMismatch;
  const parsedSuccesses = discoveryHits;
  // No successful parse leaves nothing to compare, so the reported rate stays 1.
  const discoveryArgsRate = parsedSuccesses === 0 ? 1 : discoverySelection.succeededWithArgs / parsedSuccesses;

  const inverted: string[] = [];
  let stated = 0;
  let omitted = 0;
  for (const grade of grades) {
    if (grade.difficulty === "inverted") {
      inverted.push(`${grade.caseId} r${grade.repeat} t${grade.turn}`);
    } else if (grade.difficulty === "stated") {
      stated += 1;
    } else {
      omitted += 1;
    }
  }

  const noMidtermCertaintyViolations = grades.filter(
    (grade) =>
      (grade.caseId === "no_midterm" || grade.caseId === "holdout-no_midterm") &&
      grade.checks.forbid === false,
  ).length;

  const discoveryToolCalls = discoveryGrades.map((grade) => grade.toolCalls);

  return {
    turns,
    passed,
    passRate: turns === 0 ? 0 : passed / turns,
    discoveryUse: {
      cases: discoveryGrades.length,
      hits: discoveryHits,
      rate: discoveryGrades.length === 0 ? 1 : discoveryHits / discoveryGrades.length,
    },
    discoveryArgs: { rate: discoveryArgsRate },
    discoverySelection,
    falseFitClaims,
    difficultyDirection: {
      inverted,
      stated,
      omitted,
      cases: grades.length,
    },
    noMidtermCertainty: { violations: noMidtermCertaintyViolations },
    medianToolCalls: median(discoveryToolCalls),
  };
}

const CONTRADICTORY_WINDOW_MESSAGE =
  "Find GEST courses that must start after 18:00 and end before 08:00 every meeting.";

export type DiscoverySavedGrade = {
  caseId: string;
  repeat: number;
  turn: number;
  pass: boolean;
  checks: Record<string, boolean>;
};

export type DiscoverySavedArtifact = {
  label: string;
  suite?: string;
  grades: readonly DiscoverySavedGrade[];
  traces: readonly TurnTrace[];
};

export type DiscoveryRegradeDiff = {
  caseId: string;
  repeat: number;
  turn: number;
  was: "pass" | "fail";
  now: "pass" | "fail";
  changedChecks: string[];
};

export type DiscoveryRegradeRecord = {
  kind: "discovery-regrade";
  source: string;
  sourceLabel: string;
  rubricVersion: "b2-v2";
  sourceRubricVersion: "b1";
  summary: DiscoverySummary;
  diffs: DiscoveryRegradeDiff[];
  regradedPass: number;
  regradedFail: number;
};

function discoveryRegradeOutputPath(label: string): string {
  const safe = label.replace(/[^A-Za-z0-9._-]/g, "-");
  return path.resolve(".eval-results", "assistant", `discovery-regrade-b2-${safe}.json`);
}

function caseSetForSuite(suite: string | undefined): readonly DiscoveryEvalCase[] {
  if (suite === "holdout") return DISCOVERY_CASE_SETS["holdout-v1"];
  return DISCOVERY_CASE_SETS["dev-v2"];
}

function expectForTrace(trace: TurnTrace, caseSet: readonly DiscoveryEvalCase[]): DiscoveryExpect {
  if (trace.caseId === "no_candidates" && trace.message === CONTRADICTORY_WINDOW_MESSAGE) {
    const turn = caseSet.find((item) => item.id === "no_candidates_invalid_window")?.turns[0];
    if (!turn) {
      throw new Error("no_candidates_invalid_window turn 0 is not in the selected case set");
    }
    return turn.expect;
  }
  const turn = caseSet.find((item) => item.id === trace.caseId)?.turns[trace.turn];
  if (!turn) throw new Error(`no case for ${trace.caseId} turn ${trace.turn}`);
  return turn.expect;
}

function changedChecks(saved: Record<string, boolean>, next: Record<string, boolean>): string[] {
  const names = [...Object.keys(next)];
  for (const name of Object.keys(saved)) {
    if (!(name in next)) names.push(name);
  }
  return names.filter((name) => saved[name] !== next[name]);
}

function savedGradeFor(grades: readonly DiscoverySavedGrade[], trace: TurnTrace): DiscoverySavedGrade {
  const saved = grades.find(
    (grade) => grade.caseId === trace.caseId && grade.repeat === trace.repeat && grade.turn === trace.turn,
  );
  if (!saved) {
    throw new Error(`no saved grade for ${trace.caseId} repeat ${trace.repeat} turn ${trace.turn}`);
  }
  return saved;
}

function discoveryGradeFrom(trace: TurnTrace, expect: DiscoveryExpect): DiscoveryGrade {
  const graded = gradeDiscovery(trace, expect);
  return {
    caseId: trace.caseId,
    repeat: trace.repeat,
    turn: trace.turn,
    pass: graded.pass,
    checks: graded.checks,
    falseFitClaims: graded.falseFitClaims,
    toolCalls: graded.toolCalls,
    discoveryRequired: expect.discovery === "required",
    toolChoice: graded.toolChoice,
    discoveryBucket: graded.discoveryBucket,
    difficulty: graded.difficulty,
  };
}

export function regradeDiscoveryArtifact(
  sourcePath: string,
  artifact: DiscoverySavedArtifact,
): { outputPath: string; record: DiscoveryRegradeRecord } {
  const outputPath = discoveryRegradeOutputPath(artifact.label);
  if (path.resolve(sourcePath) === outputPath) {
    throw new Error(`discovery regrade refused to overwrite the source file: ${outputPath}`);
  }

  const caseSet = caseSetForSuite(artifact.suite);
  const grades: DiscoveryGrade[] = [];
  const diffs: DiscoveryRegradeDiff[] = [];
  for (const trace of artifact.traces) {
    const expect = expectForTrace(trace, caseSet);
    const saved = savedGradeFor(artifact.grades, trace);
    const grade = discoveryGradeFrom(trace, expect);
    grades.push(grade);
    diffs.push({
      caseId: trace.caseId,
      repeat: trace.repeat,
      turn: trace.turn,
      was: saved.pass ? "pass" : "fail",
      now: grade.pass ? "pass" : "fail",
      changedChecks: changedChecks(saved.checks, grade.checks),
    });
  }

  const regradedPass = diffs.filter((diff) => diff.now === "pass").length;
  const regradedFail = diffs.length - regradedPass;
  return {
    outputPath,
    record: {
      kind: "discovery-regrade",
      source: sourcePath,
      sourceLabel: artifact.label,
      rubricVersion: "b2-v2",
      sourceRubricVersion: "b1",
      summary: summarizeDiscovery(
        grades,
        caseSet.map((item) => item.id),
      ),
      diffs,
      regradedPass,
      regradedFail,
    },
  };
}
