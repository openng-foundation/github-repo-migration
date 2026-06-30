import { describe, expect, it } from "vitest";
import {
  isMirrorRefspecError,
  isWorkflowScopeError,
  prNumberFromMigrateHeadRef,
} from "../src/git/pushTarget.js";

describe("prNumberFromMigrateHeadRef", () => {
  it("parses PR number from migration head ref", () => {
    expect(prNumberFromMigrateHeadRef("refs/heads/migrate/pr-19638-head")).toBe(19638);
    expect(prNumberFromMigrateHeadRef("refs/heads/main")).toBeNull();
  });
});

describe("isWorkflowScopeError", () => {
  it("detects GitHub workflow scope errors", () => {
    expect(
      isWorkflowScopeError(
        "refusing to allow a Personal Access Token to create or update workflow `.github/workflows/ci.yml` without `workflow` scope",
      ),
    ).toBe(true);
    expect(isWorkflowScopeError("permission denied")).toBe(false);
  });
});

describe("isMirrorRefspecError", () => {
  it("detects mirror/refspec conflict", () => {
    expect(isMirrorRefspecError("fatal: --mirror can't be combined with refspecs")).toBe(true);
    expect(isMirrorRefspecError("permission denied")).toBe(false);
  });
});
