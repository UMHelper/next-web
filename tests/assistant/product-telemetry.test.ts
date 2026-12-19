import { describe, expect, it } from "vitest";

import {
  ASSISTANT_PRODUCT_META_HEADER,
  parseProductTelemetryContext,
} from "@/lib/assistant/product-telemetry";

describe("product telemetry wire contract", () => {
  it("uses a dedicated run header name", () => {
    expect(ASSISTANT_PRODUCT_META_HEADER).toBe("x-assistant-product-meta");
  });
});

describe("parseProductTelemetryContext", () => {
  it("parses bounded fields", () => {
    expect(
      parseProductTelemetryContext(
        JSON.stringify({
          pageKind: "course",
          entryPoint: "starter",
          starterId: "course_worth",
        }),
      ),
    ).toEqual({
      pageKind: "course",
      entryPoint: "starter",
      starterId: "course_worth",
    });
  });

  it("returns null for missing or invalid JSON", () => {
    expect(parseProductTelemetryContext(undefined)).toBeNull();
    expect(parseProductTelemetryContext("")).toBeNull();
    expect(parseProductTelemetryContext("not-json")).toBeNull();
  });

  it("defaults non-string fields but still returns an object", () => {
    expect(parseProductTelemetryContext(JSON.stringify({ pageKind: 1, entryPoint: null }))).toEqual({
      pageKind: "other",
      entryPoint: "unknown",
    });
  });

  it("truncates oversized values", () => {
    const long = "x".repeat(80);
    const parsed = parseProductTelemetryContext(
      JSON.stringify({ pageKind: long, entryPoint: long, starterId: long }),
    );
    expect(parsed?.pageKind.length).toBe(32);
    expect(parsed?.entryPoint.length).toBe(32);
    expect(parsed?.starterId?.length).toBe(48);
  });
});