import { describe, expect, it } from "vitest";
import { isUnpushableRef } from "../src/git/hiddenRefs.js";

describe("isUnpushableRef", () => {
  it("flags GitHub hidden pull and review refs", () => {
    expect(isUnpushableRef("refs/pull/42/head")).toBe(true);
    expect(isUnpushableRef("refs/pull/42/merge")).toBe(true);
    expect(isUnpushableRef("refs/review/1/sha")).toBe(true);
  });

  it("allows normal branches and tags", () => {
    expect(isUnpushableRef("refs/heads/main")).toBe(false);
    expect(isUnpushableRef("refs/heads/migrate/pr-1-head")).toBe(false);
    expect(isUnpushableRef("refs/tags/v1.0.0")).toBe(false);
  });
});
