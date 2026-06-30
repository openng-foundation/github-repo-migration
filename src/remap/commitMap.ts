const NULL_SHA = "0000000000000000000000000000000000000000";
const SHA_REGEX = /\b[0-9a-f]{40}\b/gi;

export function isNullSha(sha: string | null | undefined): boolean {
  if (!sha) {
    return true;
  }
  return sha.toLowerCase() === NULL_SHA;
}

export function parseCommitMap(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.toLowerCase() === "old new") {
      continue;
    }
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      map.set(parts[0].toLowerCase(), parts[1].toLowerCase());
    }
  }
  return map;
}

export function remapSha(sha: string | null | undefined, map: Map<string, string>): string | null {
  if (!sha) {
    return null;
  }
  const lower = sha.toLowerCase();
  return map.get(lower) ?? lower;
}

export function remapTextShas(text: string | null | undefined, map: Map<string, string>): string {
  if (!text) {
    return "";
  }
  return text.replace(SHA_REGEX, (match) => {
    const remapped = map.get(match.toLowerCase());
    return remapped ?? match;
  });
}

export function rewriteIssueReferences(
  text: string | null | undefined,
  issueMap: Record<string, number>,
  sourceFullName: string,
): string {
  if (!text) {
    return "";
  }

  const ownerRepo = sourceFullName.replace("/", "\\/");
  const patterns = [
    new RegExp(`https://github\\.com/${ownerRepo}/issues/(\\d+)`, "gi"),
    new RegExp(`https://github\\.com/${ownerRepo}/pull/(\\d+)`, "gi"),
    new RegExp(`(?<![\\w/#])#(\\d+)\\b`, "g"),
  ];

  let result = text;
  for (const pattern of patterns) {
    result = result.replace(pattern, (full, num: string) => {
      const mapped = issueMap[num];
      if (!mapped) {
        return full;
      }
      if (full.startsWith("http")) {
        return full.replace(/\/(\d+)$/, `/${mapped}`);
      }
      return `#${mapped}`;
    });
  }
  return result;
}

export function remapExportData<T extends Record<string, unknown>>(
  data: T,
  commitMap: Map<string, string>,
  fields: string[],
): T {
  const clone = structuredClone(data);
  for (const field of fields) {
    const value = clone[field];
    if (typeof value === "string") {
      (clone as Record<string, unknown>)[field] = remapTextShas(value, commitMap);
    }
  }
  return clone;
}
