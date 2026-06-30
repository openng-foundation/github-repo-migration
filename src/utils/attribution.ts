export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatAuthor(user: string | null | undefined): string {
  return user ? `\`@${user}\`` : "unknown";
}

export function formatAttribution(
  sourceFullName: string,
  sourceNumber: number,
  user: string | null | undefined,
  createdAt: string,
): string {
  const author = formatAuthor(user);
  const date = createdAt ? new Date(createdAt).toISOString().slice(0, 10) : "unknown date";
  return `> Migrated from \`${sourceFullName}#${sourceNumber}\` — originally by ${author} on ${date}`;
}

export function withAttributionFooter(
  body: string | null,
  sourceFullName: string,
  sourceNumber: number,
  user: string | null | undefined,
  createdAt: string,
): string {
  const base = body?.trim() ?? "";
  const footer = formatAttribution(sourceFullName, sourceNumber, user, createdAt);
  return base ? `${base}\n\n${footer}` : footer;
}

export function withCommentAttribution(
  body: string | null,
  user: string | null | undefined,
  createdAt: string,
): string {
  const author = formatAuthor(user);
  const date = createdAt ? new Date(createdAt).toISOString() : "unknown date";
  const prefix = `*[Originally posted by ${author} on ${date}]*\n\n`;
  return `${prefix}${body?.trim() ?? ""}`;
}

export function prHeadBranchName(prNumber: number): string {
  return `migrate/pr-${prNumber}-head`;
}

export function prBaseBranchName(prNumber: number): string {
  return `migrate/pr-${prNumber}-base`;
}
