import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@copilotkit/runtime/v2", () => ({ defineTool: (config: unknown) => config }));
import type { ZodTypeAny } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

import { ASSISTANT_PROMPT } from "@/lib/assistant/prompt";
import { createAssistantTools } from "@/lib/assistant/tools";
import { modelText } from "./model-text";

/** Pre–Batch E working-tree sizes for regression reporting (not a hard token quota). */
export const BATCH_E_PRE_PROMPT_CHARS = 16_026;
export const BATCH_E_PRE_MODEL_TEXT_CHARS = 42_157;

function schemaChars() {
  const tools = createAssistantTools();
  return tools.reduce((sum, tool) => {
    const schema = tool.parameters;
    if (!schema) return sum;
    return sum + JSON.stringify(zodToJsonSchema(schema as ZodTypeAny)).length;
  }, 0);
}

describe("Batch E baseline sizes", () => {
  it("records post–E static prefix and expects shrink versus pre-batch snapshot", () => {
    const tools = createAssistantTools();
    const descChars = tools.reduce((sum, tool) => sum + (tool.description?.length ?? 0), 0);
    const promptChars = ASSISTANT_PROMPT.length;
    const aggregate = modelText().length;

    expect(promptChars).toBeLessThanOrEqual(16_400);
    expect(aggregate).toBeLessThan(BATCH_E_PRE_MODEL_TEXT_CHARS);
    expect(descChars).toBeLessThan(9_720);
    expect(schemaChars()).toBeGreaterThan(10_000);
    expect({ promptChars, descChars, aggregate: modelText().length }).toMatchInlineSnapshot(`
      {
        "aggregate": 40757,
        "descChars": 7966,
        "promptChars": 16380,
      }
    `);
  });
});