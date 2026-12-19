const MAX_MESSAGES = 30;
const MAX_TEXT_CHARS = 4_000;
const MAX_TOOL_RESULT_CHARS = 1_000;
const MAX_TOTAL_BYTES = 64 * 1024;

export const ASSISTANT_REPORT_REASONS = {
  wrong_info: "Wrong information",
  harmful: "Harmful or inappropriate",
  broken: "Something broke",
  other: "Other",
} as const;

export type AssistantReportReason = keyof typeof ASSISTANT_REPORT_REASONS;

export type AssistantReportSnapshotMessage = {
  role: string;
  text?: string;
  toolCalls?: string[];
  toolName?: string;
  toolResult?: string;
};

function cap(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}…`;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : "",
    )
    .join("");
}

function toolCallNames(message: Record<string, unknown>): string[] {
  const raw = message.toolCalls;
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const call of raw) {
    if (!call || typeof call !== "object") continue;
    const fn = (call as { function?: { name?: unknown } }).function;
    if (fn && typeof fn.name === "string" && fn.name.length > 0) {
      names.push(fn.name);
    }
  }
  return names;
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (content === undefined || content === null) return "";
  try {
    return JSON.stringify(content);
  } catch {
    return "";
  }
}

/** Builds a bounded transcript for consented assistant reports. No agent context fields. */
export function buildAssistantReportTranscript(messages: unknown[]): AssistantReportSnapshotMessage[] {
  const recent = messages.slice(-MAX_MESSAGES);
  const snapshot: AssistantReportSnapshotMessage[] = [];

  for (const item of recent) {
    if (!item || typeof item !== "object") continue;
    const message = item as Record<string, unknown>;
    const role = typeof message.role === "string" ? message.role : "";
    if (role === "system" || role === "developer" || role === "reasoning") continue;

    if (role === "user" || role === "assistant") {
      const text = cap(messageText(message.content), MAX_TEXT_CHARS);
      const toolCalls = toolCallNames(message);
      const entry: AssistantReportSnapshotMessage = { role };
      if (text) entry.text = text;
      if (toolCalls.length) entry.toolCalls = toolCalls;
      snapshot.push(entry);
      continue;
    }

    if (role === "tool") {
      const toolName =
        typeof message.name === "string"
          ? message.name
          : typeof message.toolName === "string"
            ? message.toolName
            : "tool";
      snapshot.push({
        role: "tool",
        toolName,
        toolResult: cap(toolResultText(message.content), MAX_TOOL_RESULT_CHARS),
      });
    }
  }

  let encoded = JSON.stringify(snapshot);
  while (encoded.length > MAX_TOTAL_BYTES && snapshot.length > 0) {
    snapshot.shift();
    encoded = JSON.stringify(snapshot);
  }

  return snapshot;
}