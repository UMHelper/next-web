"use client";

import { useAgentContext } from "@copilotkit/react-core/v2";
import { useMemo } from "react";

import { PASTED_IMPORT_CONTEXT_DESCRIPTION, serializePastedImport } from "@/lib/assistant/pasted-import";

import { usePastedImport } from "./pasted-import-store";

export function usePastedImportContext() {
  const pairs = usePastedImport()?.pairs;
  const value = useMemo(() => serializePastedImport(pairs ?? []), [pairs]);
  useAgentContext({ description: PASTED_IMPORT_CONTEXT_DESCRIPTION, value });
}
