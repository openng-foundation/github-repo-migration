import { config as loadEnv } from "dotenv";
import path from "node:path";

loadEnv();

export interface Config {
  sourceOwner: string;
  sourceRepo: string;
  targetOwner: string;
  targetRepo: string;
  sourceFullName: string;
  targetFullName: string;
  migrationDir: string;
  exportDir: string;
  gitDir: string;
  statePath: string;
  commitMapPath: string;
  gitFilterRepoArgs: string;
  dryRun: boolean;
  apiWriteDelayMs: number;
  suppressMentions: boolean;
  sourceToken: string;
  targetToken: string;
}

function requireEnv(name: string, value: string | undefined): string {
  if (!value?.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === "") {
    return defaultValue;
  }
  return value.toLowerCase() === "true";
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const sourceOwner = overrides.sourceOwner ?? requireEnv("SOURCE_OWNER", process.env.SOURCE_OWNER);
  const sourceRepo = overrides.sourceRepo ?? requireEnv("SOURCE_REPO", process.env.SOURCE_REPO);
  const targetOwner = overrides.targetOwner ?? requireEnv("TARGET_OWNER", process.env.TARGET_OWNER);
  const targetRepo = overrides.targetRepo ?? requireEnv("TARGET_REPO", process.env.TARGET_REPO);

  const defaultToken = process.env.GITHUB_TOKEN?.trim();
  const sourceToken =
    overrides.sourceToken ??
    process.env.SOURCE_TOKEN?.trim() ??
    defaultToken ??
    "";
  const targetToken =
    overrides.targetToken ??
    process.env.TARGET_TOKEN?.trim() ??
    defaultToken ??
    "";

  if (!sourceToken) {
    throw new Error("Missing GITHUB_TOKEN or SOURCE_TOKEN");
  }
  if (!targetToken) {
    throw new Error("Missing GITHUB_TOKEN or TARGET_TOKEN");
  }

  const migrationDir = path.resolve(
    overrides.migrationDir ?? process.env.MIGRATION_DIR ?? ".migration",
  );

  return {
    sourceOwner,
    sourceRepo,
    targetOwner,
    targetRepo,
    sourceFullName: `${sourceOwner}/${sourceRepo}`,
    targetFullName: `${targetOwner}/${targetRepo}`,
    migrationDir,
    exportDir: path.join(migrationDir, "export"),
    gitDir: path.join(migrationDir, "git"),
    statePath: path.join(migrationDir, "state.json"),
    commitMapPath: path.join(migrationDir, "git", "commit-map"),
    gitFilterRepoArgs: overrides.gitFilterRepoArgs ?? process.env.GIT_FILTER_REPO_ARGS ?? "",
    dryRun: overrides.dryRun ?? parseBool(process.env.DRY_RUN, false),
    apiWriteDelayMs: Number(
      overrides.apiWriteDelayMs ?? process.env.API_WRITE_DELAY_MS ?? "1000",
    ),
    suppressMentions:
      overrides.suppressMentions ?? parseBool(process.env.SUPPRESS_MENTIONS, true),
    sourceToken,
    targetToken,
  };
}

export function sourceRepoSlug(config: Config): { owner: string; repo: string } {
  return { owner: config.sourceOwner, repo: config.sourceRepo };
}

export function targetRepoSlug(config: Config): { owner: string; repo: string } {
  return { owner: config.targetOwner, repo: config.targetRepo };
}
