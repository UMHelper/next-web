import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("AI sign-in modal contract", () => {
  it("does not redirect Ask AI flows to /sign-in", () => {
    for (const file of [
      "components/home-search.tsx",
      "components/command-palette.tsx",
      "components/assistant/assistant-launcher.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/router\.push\([^)]*\/sign-in/);
      expect(source, file).toContain("useOpenSignInModal");
    }
  });
});