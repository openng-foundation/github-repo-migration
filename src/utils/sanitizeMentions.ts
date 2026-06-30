/** GitHub username without leading @ */
const GITHUB_USERNAME = /[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?/;

const BARE_MENTION_RE = new RegExp(`@${GITHUB_USERNAME.source}`, "g");

function sanitizeLine(line: string): string {
  const parts = line.split(/(`[^`]*`)/g);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) {
        return part;
      }
      return part.replace(BARE_MENTION_RE, (match) => `\`${match}\``);
    })
    .join("");
}

/**
 * Wrap bare @mentions in inline backticks so GitHub does not send notifications.
 * Skips content inside inline backticks and fenced code blocks (best-effort).
 */
export function sanitizeMentions(text: string): string {
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (line.trimStart().startsWith("```")) {
        inFence = !inFence;
        return line;
      }
      if (inFence) {
        return line;
      }
      return sanitizeLine(line);
    })
    .join("\n");
}
