import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  useAssistantDesktopViewport,
} from "@/components/assistant/use-assistant-desktop-viewport";
import { installAssistantViewport, resizeAssistantViewport } from "@/tests/helpers/assistant-viewport";

function Probe() {
  return <span data-testid="desktop">{String(useAssistantDesktopViewport())}</span>;
}

describe("useAssistantDesktopViewport", () => {
  beforeEach(() => {
    installAssistantViewport(1280);
  });

  afterEach(() => {
    cleanup();
  });

  it("tracks the 1024px assistant breakpoint", () => {
    render(<Probe />);
    expect(screen.getByTestId("desktop").textContent).toBe("true");
    act(() => resizeAssistantViewport(1023));
    expect(screen.getByTestId("desktop").textContent).toBe("false");
    act(() => resizeAssistantViewport(1024));
    expect(screen.getByTestId("desktop").textContent).toBe("true");
  });
});