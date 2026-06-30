import { describe, expect, it } from "vitest";
import {
  isNullSha,
  parseCommitMap,
  remapSha,
  remapTextShas,
  rewriteIssueReferences,
} from "../src/remap/commitMap.js";
import { createEmptyState } from "../src/types.js";
import {
  getIssueMapping,
  setIssueMapping,
} from "../src/state/migrationState.js";

describe("parseCommitMap", () => {
  it("parses old/new header and comment lines", () => {
    const content = `old new
abc0000000000000000000000000000000000001 def0000000000000000000000000000000000002
# comment line
`;
    const map = parseCommitMap(content);
    expect(map.get("abc0000000000000000000000000000000000001")).toBe(
      "def0000000000000000000000000000000000002",
    );
    expect(map.size).toBe(1);
  });
});

describe("remapSha", () => {
  it("returns remapped sha when present", () => {
    const map = new Map([
      ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
    ]);
    expect(remapSha("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", map)).toBe(
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    );
  });

  it("returns original sha when not in map", () => {
    const map = new Map<string, string>();
    const sha = "cccccccccccccccccccccccccccccccccccccccc";
    expect(remapSha(sha, map)).toBe(sha);
  });
});

describe("isNullSha", () => {
  it("detects null sha", () => {
    expect(isNullSha("0000000000000000000000000000000000000000")).toBe(true);
    expect(isNullSha("abc")).toBe(false);
    expect(isNullSha(null)).toBe(true);
  });
});

describe("remapTextShas", () => {
  it("replaces shas in text", () => {
    const oldSha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const newSha = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const map = new Map([[oldSha, newSha]]);
    const text = `See commit ${oldSha} for details`;
    expect(remapTextShas(text, map)).toBe(`See commit ${newSha} for details`);
  });
});

describe("rewriteIssueReferences", () => {
  it("rewrites hash references", () => {
    const result = rewriteIssueReferences("Fixes #12 and #99", { "12": 45 }, "old/repo");
    expect(result).toBe("Fixes #45 and #99");
  });

  it("rewrites github issue urls", () => {
    const result = rewriteIssueReferences(
      "See https://github.com/old/repo/issues/12",
      { "12": 45 },
      "old/repo",
    );
    expect(result).toBe("See https://github.com/old/repo/issues/45");
  });

  it("rewrites github pull urls", () => {
    const result = rewriteIssueReferences(
      "See https://github.com/old/repo/pull/7",
      { "7": 21 },
      "old/repo",
    );
    expect(result).toBe("See https://github.com/old/repo/pull/21");
  });
});

describe("migration state", () => {
  it("tracks issue mappings", () => {
    const state = createEmptyState("src/repo", "tgt/repo");
    setIssueMapping(state, {
      sourceNumber: 5,
      targetNumber: 10,
      kind: "issue",
      status: "completed",
    });
    const mapping = getIssueMapping(state, 5);
    expect(mapping?.targetNumber).toBe(10);
    expect(mapping?.status).toBe("completed");
  });
});
