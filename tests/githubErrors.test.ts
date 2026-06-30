import { describe, expect, it } from "vitest";
import { getErrorMessage, isCommentFetchFailure, isHttpError } from "../src/utils/githubErrors.js";

describe("githubErrors", () => {
  it("detects http errors", () => {
    expect(isHttpError({ status: 401, message: "Bad credentials" })).toBe(true);
    expect(isHttpError(new Error("nope"))).toBe(false);
  });

  it("treats auth and not-found as comment fetch failures", () => {
    expect(isCommentFetchFailure({ status: 401 })).toBe(true);
    expect(isCommentFetchFailure({ status: 403 })).toBe(true);
    expect(isCommentFetchFailure({ status: 500 })).toBe(false);
    expect(isCommentFetchFailure(new Error("network"))).toBe(true);
  });

  it("extracts error messages", () => {
    expect(getErrorMessage(new Error("Bad credentials"))).toBe("Bad credentials");
  });
});
