import { vi } from "vitest";

const state = { width: 1280, listeners: new Set<() => void>() };

export function installAssistantViewport(width: number) {
  state.width = width;
  state.listeners.clear();
  window.matchMedia = vi.fn((query: string) => {
    const minWidth = /^\(min-width: (\d+)px\)$/.exec(query);
    if (!minWidth) throw new Error(`unexpected media query: ${query}`);
    return {
      media: query,
      get matches() {
        return state.width >= Number(minWidth[1]);
      },
      addEventListener: (_type: string, listener: () => void) => state.listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => state.listeners.delete(listener),
    };
  }) as unknown as typeof window.matchMedia;
}

export function resizeAssistantViewport(width: number) {
  state.width = width;
  state.listeners.forEach((listener) => listener());
}