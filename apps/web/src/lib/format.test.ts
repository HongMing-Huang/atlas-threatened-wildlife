import { describe, expect, it } from "vitest";
import {
  categoryName,
  formatDelta,
  formatNumber,
  percent,
  timeAgo,
} from "./format";

describe("format helpers", () => {
  it("formats counts and deltas for data tables", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(null)).toBe("—");
    expect(formatDelta(12)).toBe("+12");
    expect(formatDelta(-3)).toBe("-3");
    expect(formatDelta(0)).toBe("0");
  });

  it("maps categories to readable labels", () => {
    expect(categoryName("CR")).toBe("Critically Endangered");
    expect(categoryName("EW")).toBe("Extinct in the Wild");
    expect(categoryName("UNKNOWN")).toBe("UNKNOWN");
  });

  it("computes percentage shares and relative time", () => {
    expect(percent(2, 8)).toBe(25);
    expect(percent(1, 0)).toBe(0);
    expect(timeAgo(null)).toBe("never");
    expect(timeAgo(new Date(Date.now() - 5 * 60_000).toISOString())).toBe("5m ago");
  });
});
