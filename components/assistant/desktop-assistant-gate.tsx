"use client";

import { type ReactNode } from "react";

import { useAssistantDesktopViewport } from "./use-assistant-desktop-viewport";

export { ASSISTANT_DESKTOP_QUERY } from "./use-assistant-desktop-viewport";

export default function DesktopAssistantGate({ children }: { children: ReactNode }) {
  const desktop = useAssistantDesktopViewport();
  return desktop ? <>{children}</> : null;
}
