import { describe, expect, it } from "vitest";
import { gitExecArgs, gitMigrationEnv } from "../src/git/urls.js";

describe("gitMigrationEnv", () => {
  it("uses a minimal allowlist without interactive shell variables", () => {
    const prev = {
      EDITOR: process.env.EDITOR,
      GIT_ASKPASS: process.env.GIT_ASKPASS,
      GIT_CONFIG_COUNT: process.env.GIT_CONFIG_COUNT,
    };
    process.env.EDITOR = "vim";
    process.env.GIT_ASKPASS = "/usr/bin/askpass";
    process.env.GIT_CONFIG_COUNT = "1";

    try {
      const env = gitMigrationEnv();
      expect(env.EDITOR).toBeUndefined();
      expect(env.GIT_ASKPASS).toBeUndefined();
      expect(env.GIT_CONFIG_COUNT).toBeUndefined();
      expect(env.GIT_TERMINAL_PROMPT).toBe("0");
      expect(env.PATH).toBeTruthy();
    } finally {
      if (prev.EDITOR === undefined) {
        delete process.env.EDITOR;
      } else {
        process.env.EDITOR = prev.EDITOR;
      }
      if (prev.GIT_ASKPASS === undefined) {
        delete process.env.GIT_ASKPASS;
      } else {
        process.env.GIT_ASKPASS = prev.GIT_ASKPASS;
      }
      if (prev.GIT_CONFIG_COUNT === undefined) {
        delete process.env.GIT_CONFIG_COUNT;
      } else {
        process.env.GIT_CONFIG_COUNT = prev.GIT_CONFIG_COUNT;
      }
    }
  });
});

describe("gitExecArgs", () => {
  it("prefixes credential helper override", () => {
    expect(gitExecArgs("ls-remote", "https://example.com/a.git")).toEqual([
      "-c",
      "credential.helper=",
      "ls-remote",
      "https://example.com/a.git",
    ]);
  });
});
