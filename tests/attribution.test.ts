import { describe, expect, it } from "vitest";
import {
  formatAttribution,
  prBaseBranchName,
  prHeadBranchName,
  withAttributionFooter,
  withCommentAttribution,
} from "../src/utils/attribution.js";

describe("attribution", () => {
  it("formats migration footer with backtick-wrapped author", () => {
    const footer = formatAttribution("old/repo", 12, "alice", "2024-01-15T10:00:00Z");
    expect(footer).toContain("old/repo#12");
    expect(footer).toContain("`@alice`");
    expect(footer).not.toMatch(/(?<!`)@alice(?!`)/);
  });

  it("appends footer to body", () => {
    const result = withAttributionFooter(
      "Original body",
      "old/repo",
      1,
      "bob",
      "2024-02-01T00:00:00Z",
    );
    expect(result).toContain("Original body");
    expect(result).toContain("Migrated from");
  });

  it("prefixes comment attribution with backtick-wrapped author", () => {
    const result = withCommentAttribution("Hello", "carol", "2024-03-01T00:00:00Z");
    expect(result).toContain("`@carol`");
    expect(result).toContain("Hello");
  });

  it("generates PR branch names", () => {
    expect(prHeadBranchName(42)).toBe("migrate/pr-42-head");
    expect(prBaseBranchName(42)).toBe("migrate/pr-42-base");
  });
});
