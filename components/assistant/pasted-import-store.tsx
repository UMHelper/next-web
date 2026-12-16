"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { ImportPair } from "@/lib/timetable/import";

export type PastedImportStore = {
  pairs: readonly ImportPair[];
  attached: boolean;
  attach(pairs: ImportPair[]): void;
  markSent(): void;
  clear(): void;
};

const PastedImportContext = createContext<PastedImportStore | null>(null);

export function PastedImportProvider({ children }: { children: ReactNode }) {
  const [pairs, setPairs] = useState<readonly ImportPair[]>([]);
  const [attached, setAttached] = useState(false);

  const attach = useCallback((next: ImportPair[]) => {
    setPairs(next);
    setAttached(true);
  }, []);
  const markSent = useCallback(() => setAttached(false), []);
  const clear = useCallback(() => {
    setPairs([]);
    setAttached(false);
  }, []);

  const value = useMemo(
    () => ({ pairs, attached, attach, markSent, clear }),
    [pairs, attached, attach, markSent, clear],
  );

  return <PastedImportContext.Provider value={value}>{children}</PastedImportContext.Provider>;
}

export function usePastedImport(): PastedImportStore | null {
  return useContext(PastedImportContext);
}
