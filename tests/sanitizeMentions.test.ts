import { describe, expect, it } from "vitest";
import { sanitizeMentions } from "../src/utils/sanitizeMentions.js";

describe("sanitizeMentions", () => {
  it("wraps bare @mentions in backticks", () => {
    expect(sanitizeMentions("Thanks @alice for the help")).toBe(
      "Thanks `@alice` for the help",
    );
  });

  it("wraps multiple mentions", () => {
    expect(sanitizeMentions("@alice and @bob")).toBe("`@alice` and `@bob`");
  });

  it("does not double-wrap mentions already in backticks", () => {
    expect(sanitizeMentions("See `@alice` for details")).toBe("See `@alice` for details");
  });

  it("skips mentions inside fenced code blocks", () => {
    const input = "```\n@alice\n```\n@bob";
    expect(sanitizeMentions(input)).toBe("```\n@alice\n```\n`@bob`");
  });

  it("leaves text without mentions unchanged", () => {
    expect(sanitizeMentions("No mentions here")).toBe("No mentions here");
  });
});
