import {
  classifyToolOutcome,
  parseToolResultContent,
  type ToolOutcomeClass,
} from "@/lib/assistant/tool-outcome";
import type { RunTelemetry } from "@/lib/assistant/telemetry";

const MAX_TOOL_NAMES = 16;

export function recordToolName(telemetry: RunTelemetry, toolName: string): void {
  if (!toolName) return;
  if (telemetry.toolNames.includes(toolName)) return;
  if (telemetry.toolNames.length >= MAX_TOOL_NAMES) return;
  telemetry.toolNames.push(toolName);
}

export function recordToolOutcome(
  telemetry: RunTelemetry,
  toolName: string,
  outcome: ToolOutcomeClass,
): void {
  recordToolName(telemetry, toolName);
  const bucket = telemetry.toolOutcomes[toolName] ?? {};
  bucket[outcome] = (bucket[outcome] ?? 0) + 1;
  telemetry.toolOutcomes[toolName] = bucket;
}

export function recordFirstActivityMs(telemetry: RunTelemetry, ms: number): void {
  if (telemetry.firstActivityMs != null) return;
  telemetry.firstActivityMs = Math.max(0, ms);
}

export function recordFirstTextMs(telemetry: RunTelemetry, ms: number): void {
  if (telemetry.firstTextMs != null) return;
  telemetry.firstTextMs = Math.max(0, ms);
  telemetry.hadText = true;
}

export function markHadText(telemetry: RunTelemetry): void {
  telemetry.hadText = true;
}

export async function runWithToolTelemetry<T>(
  telemetry: RunTelemetry | undefined,
  toolName: string,
  run: () => Promise<T>,
): Promise<T> {
  const result = await run();
  if (telemetry) {
    recordToolOutcome(telemetry, toolName, classifyToolOutcome(toolName, result));
  }
  return result;
}

type LooseMessage = {
  role?: string;
  toolCalls?: Array<{ id?: string; function?: { name?: string } }>;
  toolCallId?: string;
  content?: unknown;
};

/** Records outcomes for frontend-tool results on continuation runs (client-supplied). */
export function recordContinuationToolOutcomes(
  telemetry: RunTelemetry | undefined,
  messages: readonly LooseMessage[],
): void {
  if (!telemetry || messages.at(-1)?.role !== "tool") return;

  const callNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of message.toolCalls ?? []) {
      if (typeof call.id === "string" && call.function?.name) {
        callNames.set(call.id, call.function.name);
      }
    }
  }

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "user") break;
    if (message.role !== "tool" || typeof message.toolCallId !== "string") continue;
    const toolName = callNames.get(message.toolCallId);
    if (!toolName) continue;
    const parsed = parseToolResultContent(message.content);
    if (parsed !== undefined) {
      recordToolOutcome(telemetry, toolName, classifyToolOutcome(toolName, parsed));
    }
  }
}