import { z } from "zod";

import { ASSISTANT_ACCESS_MODES } from "@/lib/assistant/access-mode";
import {
  ASSISTANT_LIMIT_FIELDS,
  ASSISTANT_LIMIT_INTEGER_MAX,
  ASSISTANT_LIMIT_MIN,
} from "@/lib/assistant/limits";

const clerkUserIdPattern = /^user_[A-Za-z0-9_-]+$/;
const emailAddressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const adminGrantSchema = z.object({
  clerk_user_id: z
    .string()
    .trim()
    .min(1)
    .max(320)
    .refine((value) => clerkUserIdPattern.test(value) || emailAddressPattern.test(value), {
      message: "must be a Clerk user id or email address",
    }),
});

export const assistantReportUpdateSchema = z
  .object({
    status: z.enum(["open", "resolved", "dismissed"]).optional(),
    admin_note: z.string().max(4_000).nullable().optional(),
  })
  .refine((value) => value.status !== undefined || value.admin_note !== undefined, {
    message: "No fields to update",
  });

export const reportUpdateSchema = z
  .object({
    status: z.enum(["open", "resolved", "dismissed"]).optional(),
    admin_note: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((value) => value.status !== undefined || value.admin_note !== undefined, {
    message: "at least one field is required",
  });

export const commentUpdateSchema = z
  .object({
    content: z.string().trim().min(1).max(5000).optional(),
    content_en: z.string().trim().max(5000).nullable().optional(),
    img: z.string().trim().max(2000).nullable().optional(),
    hidden: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "no fields to update" });

export const courseUpdateSchema = z
  .object({
    courseTitleEng: z.string().trim().min(1).max(200).optional(),
    courseTitleChi: z.string().trim().max(200).nullable().optional(),
    Credits: z.string().trim().max(50).optional(),
    Course_Duration: z.string().trim().max(100).optional(),
    Medium_of_Instruction: z.string().trim().max(100).optional(),
    Is_Offered: z.union([z.literal(0), z.literal(1)]).optional(),
    offeringProgLevel: z.string().trim().max(100).nullable().optional(),
    courseType: z.string().trim().max(100).nullable().optional(),
    suggestedYearOfStudy: z.coerce.number().int().min(0).max(20).nullable().optional(),
    gradingSystem: z.string().trim().max(100).nullable().optional(),
    courseDescription: z.string().trim().max(10000).nullable().optional(),
    ilo: z.string().trim().max(10000).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "no fields to update" });

export const courseEquivalencesSchema = z.object({
  equivalent_codes: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(30)
        .transform((value) => value.toUpperCase()),
    )
    .max(20),
});

export const profWithCourseUpdateSchema = z
  .object({
    is_offered: z.union([z.literal(0), z.literal(1)]).optional(),
    admin_note: z.string().trim().max(5000).nullable().optional(),
    admin_note_en: z.string().trim().max(5000).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "no fields to update" });

export const syncUmSchema = z
  .object({
    mode: z.enum(["missing", "all", "code"]).default("missing"),
    code: z.string().trim().regex(/^[A-Z]{4}\d{4}$/).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "code" && !value.code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["code"],
        message: "code is required when mode is code",
      });
    }
  });

const nullableLimit = (min: number, max: number) =>
  z.union([z.null(), z.coerce.number().int().min(min).max(max)]).optional();

const assistantLimitShape = Object.fromEntries(
  ASSISTANT_LIMIT_FIELDS.map((field) => {
    const min = ASSISTANT_LIMIT_MIN[field.key];
    return [field.column, nullableLimit(min, ASSISTANT_LIMIT_INTEGER_MAX)];
  }),
);

export const appConfigUpdateSchema = z
  .object({
    current_year: z.coerce.number().int().min(2000).max(2100).optional(),
    current_sem: z.union([z.literal(1), z.literal(2)]).optional(),
    is_preenrollment_open: z.boolean().optional(),
    database_last_update: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    ai_assistant_access: z.enum(ASSISTANT_ACCESS_MODES).optional(),
    ...assistantLimitShape,
  })
  .refine((value) => Object.keys(value).length > 0, { message: "no fields to update" });

export const assistantTesterSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
});

