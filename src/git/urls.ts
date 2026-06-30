import { simpleGit, type SimpleGit, type SimpleGitOptions } from "simple-git";
import type { Config } from "../config.js";

/** Prefix git CLI args to ignore OS credential helpers (Keychain, etc.). */
export const GIT_CREDENTIAL_CONFIG = ["-c", "credential.helper="] as const;

/**
 * Allow all simple-git unsafe overrides for this trusted, non-interactive migration CLI.
 * Avoids failures when the developer shell has EDITOR, GIT_ASKPASS, etc. set.
 */
export const GIT_MIGRATION_UNSAFE: NonNullable<SimpleGitOptions["unsafe"]> = {
  allowUnsafeAlias: true,
  allowUnsafeAskPass: true,
  allowUnsafeConfigPaths: true,
  allowUnsafeConfigEnvCount: true,
  allowUnsafeCredentialHelper: true,
  allowUnsafeEditor: true,
  allowUnsafeMergeDriver: true,
  allowUnsafePager: true,
  allowUnsafeProtocolOverride: true,
  allowUnsafePack: true,
  allowUnsafeSshCommand: true,
  allowUnsafeGitProxy: true,
  allowUnsafeHooksPath: true,
  allowUnsafeDiffExternal: true,
  allowUnsafeDiffTextConv: true,
  allowUnsafeFilter: true,
  allowUnsafeFsMonitor: true,
  allowUnsafeGpgProgram: true,
  allowUnsafeTemplateDir: true,
};

const GIT_MIGRATION_CONFIG = ["credential.helper="];

export function sourceCloneUrl(config: Config): string {
  const token = config.sourceToken;
  if (token) {
    return `https://x-access-token:${token}@github.com/${config.sourceFullName}.git`;
  }
  return `https://github.com/${config.sourceFullName}.git`;
}

export function targetPushUrl(config: Config): string {
  return `https://x-access-token:${config.targetToken}@github.com/${config.targetFullName}.git`;
}

/**
 * Minimal git subprocess environment for non-interactive migration.
 * Does not inherit shell variables that simple-git blocks (EDITOR, GIT_ASKPASS, …).
 */
export function gitMigrationEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    GIT_TERMINAL_PROMPT: "0",
  };

  if (process.env.HOME) {
    env.HOME = process.env.HOME;
  }
  if (process.env.USERPROFILE) {
    env.USERPROFILE = process.env.USERPROFILE;
  }
  if (process.env.LANG) {
    env.LANG = process.env.LANG;
  }
  if (process.env.LC_ALL) {
    env.LC_ALL = process.env.LC_ALL;
  }

  return env;
}

/** @deprecated Use gitMigrationEnv */
export const gitTokenAuthEnv = gitMigrationEnv;

export function gitExecArgs(...args: string[]): string[] {
  return [...GIT_CREDENTIAL_CONFIG, ...args];
}

function migrationGitOptions(baseDir?: string): Partial<SimpleGitOptions> {
  return {
    ...(baseDir ? { baseDir } : {}),
    config: GIT_MIGRATION_CONFIG,
    unsafe: GIT_MIGRATION_UNSAFE,
  };
}

/** simple-git instance configured for non-interactive migration commands. */
export function createMigrationGit(baseDir?: string): SimpleGit {
  const git = baseDir ? simpleGit(baseDir, migrationGitOptions()) : simpleGit(migrationGitOptions());
  return git.env(gitMigrationEnv());
}
