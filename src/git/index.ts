import { execFile } from "node:child_process";
import { access, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Config } from "../config.js";
import { readJson } from "../types.js";
import { appendLog, ensureMigrationDirs, getOrCreateState, saveState } from "../state/migrationState.js";
import { prHeadBranchName } from "../utils/attribution.js";
import type { PullRequestExport } from "../types.js";
import { createMigrationGit, sourceCloneUrl, targetPushUrl } from "./urls.js";
import {
  formatWorkflowScopeHint,
  prNumberFromMigrateHeadRef,
  pushMirrorToTarget,
} from "./pushTarget.js";

export {
  sourceCloneUrl,
  targetPushUrl,
  gitMigrationEnv,
  gitTokenAuthEnv,
  createMigrationGit,
  gitExecArgs,
} from "./urls.js";

const execFileAsync = promisify(execFile);

async function commandExists(command: string): Promise<boolean> {
  try {
    await execFileAsync("which", [command]);
    return true;
  } catch {
    return false;
  }
}

function pathExists(filePath: string): Promise<boolean> {
  return access(filePath).then(() => true).catch(() => false);
}

export async function runGitMigration(
  config: Config,
  options: { rewrite?: boolean; skipRewrite?: boolean } = {},
): Promise<void> {
  await ensureMigrationDirs(config.migrationDir);
  const state = await getOrCreateState(config.statePath, config.sourceFullName, config.targetFullName);
  const mirrorPath = path.join(config.gitDir, "source.git");

  console.log(`Mirroring git repository from ${config.sourceFullName}...`);

  if (!(await pathExists(mirrorPath))) {
    await mkdir(path.dirname(mirrorPath), { recursive: true });
    const git = createMigrationGit();
    await git.clone(sourceCloneUrl(config), mirrorPath, ["--mirror"]);
    console.log(`  Cloned mirror to ${mirrorPath}`);
  } else {
    console.log(`  Using existing mirror at ${mirrorPath}`);
    const git = createMigrationGit(mirrorPath);
    await git.fetch(["--all", "--prune"]);
    console.log("  Fetched latest from source");
  }

  const shouldRewrite =
    options.rewrite ||
    (!options.skipRewrite && config.gitFilterRepoArgs.trim().length > 0);

  if (shouldRewrite) {
    const hasFilterRepo = await commandExists("git-filter-repo");
    if (!hasFilterRepo) {
      throw new Error(
        "git-filter-repo is not installed. Install it (e.g. brew install git-filter-repo) or unset GIT_FILTER_REPO_ARGS.",
      );
    }

    const args = config.gitFilterRepoArgs.trim()
      ? config.gitFilterRepoArgs.trim().split(/\s+/)
      : ["--force"];

    if (!args.includes("--force")) {
      args.push("--force");
    }

    console.log(`  Running git filter-repo: ${args.join(" ")}`);
    await execFileAsync("git", ["filter-repo", ...args], { cwd: mirrorPath });

    const filterRepoCommitMap = path.join(mirrorPath, "filter-repo", "commit-map");
    if (await pathExists(filterRepoCommitMap)) {
      await copyFile(filterRepoCommitMap, config.commitMapPath);
      console.log(`  Saved commit-map to ${config.commitMapPath}`);
    } else {
      console.warn("  Warning: commit-map not found after filter-repo");
    }
  } else {
    state.steps.remap = "skipped";
    await saveState(config.statePath, state);
    console.log("  Skipping history rewrite");
  }

  const prExportPath = path.join(config.exportDir, "pull-requests.json");
  let prs: PullRequestExport[] = [];
  if (await pathExists(prExportPath)) {
    prs = await readJson<PullRequestExport[]>(prExportPath);
  }

  const git = createMigrationGit(mirrorPath);

  if (prs.length > 0) {
    console.log(`Fetching ${prs.length} open PR head refs from source...`);
    await git.remote(["set-url", "origin", sourceCloneUrl(config)]);

    for (const pr of prs) {
      const branch = prHeadBranchName(pr.number);
      try {
        await git.raw([
          "fetch",
          "origin",
          `pull/${pr.number}/head:refs/heads/${branch}`,
        ]);
        console.log(`  Fetched PR #${pr.number} -> ${branch}`);
      } catch (error) {
        console.warn(`  Failed to fetch PR #${pr.number} head ref:`, error);
      }
    }
  }

  console.log(`Pushing to ${config.targetFullName}...`);
  await git.remote(["set-url", "origin", targetPushUrl(config)]);

  const pushResult = await pushMirrorToTarget(mirrorPath);
  if (pushResult.removedHiddenRefs > 0) {
    console.log(
      `  Removed ${pushResult.removedHiddenRefs} unpublishable ref(s) (refs/pull/*, refs/review/*)`,
    );
  }

  for (const ref of pushResult.failedOptional) {
    const prNumber = prNumberFromMigrateHeadRef(ref);
    if (prNumber === null) {
      continue;
    }
    const reason = "PR head branch could not be pushed (often missing workflow scope on TARGET_TOKEN)";
    const existing = state.blockedPullRequests.find((b) => b.sourceNumber === prNumber);
    if (!existing) {
      state.blockedPullRequests.push({ sourceNumber: prNumber, reason });
    }
  }

  if (pushResult.failedRequired.length > 0) {
    const workflowHint =
      pushResult.anyWorkflowScopeError ? ` ${formatWorkflowScopeHint()}` : "";
    throw new Error(
      `Failed to push ${pushResult.failedRequired.length} required ref(s).${workflowHint}`,
    );
  }

  if (pushResult.failedOptional.length > 0) {
    const workflowFailures = pushResult.failedOptional.length;
    console.warn(
      `\n${workflowFailures} PR migration branch(es) were not pushed. Open PRs that depend on them will be skipped during import.`,
    );
    if (pushResult.anyWorkflowScopeError) {
      console.warn(formatWorkflowScopeHint());
    }
  }

  await saveState(config.statePath, state);
  console.log("  Push complete");

  state.steps.git = "completed";
  await saveState(config.statePath, state);
  await appendLog(config.migrationDir, "Git migration completed");
  console.log("Git migration complete.");
}

export async function checkGitInstalled(): Promise<boolean> {
  return commandExists("git");
}

export async function checkFilterRepoInstalled(): Promise<boolean> {
  return commandExists("git-filter-repo");
}
