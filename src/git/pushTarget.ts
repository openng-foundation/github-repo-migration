import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getErrorMessage } from "../utils/githubErrors.js";
import { stripHiddenRefs } from "./hiddenRefs.js";
import { gitExecArgs, gitMigrationEnv } from "./urls.js";

const execFileAsync = promisify(execFile);

const MIGRATE_PR_HEAD_PREFIX = "refs/heads/migrate/pr-";
const PUSH_CHUNK_SIZE = 100;

export interface PushResult {
  removedHiddenRefs: number;
  failedRequired: string[];
  failedOptional: string[];
  anyWorkflowScopeError: boolean;
}

export async function listMirrorRefs(
  mirrorPath: string,
  ...refPrefixes: string[]
): Promise<string[]> {
  const { stdout } = await execFileAsync(
    "git",
    gitExecArgs("for-each-ref", "--format=%(refname)", ...refPrefixes),
    {
      cwd: mirrorPath,
      env: gitMigrationEnv(),
      maxBuffer: 64 * 1024 * 1024,
    },
  );

  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export async function mirrorHasWorkflows(mirrorPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      gitExecArgs("rev-list", "--all", "--", ".github/workflows"),
      {
        cwd: mirrorPath,
        env: gitMigrationEnv(),
        maxBuffer: 1024 * 1024,
      },
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

export function isWorkflowScopeError(message: string): boolean {
  return /workflow[`' ]? scope/i.test(message) || /workflows permission/i.test(message);
}

export function isMirrorRefspecError(message: string): boolean {
  return /mirror can't be combined with refspecs/i.test(message);
}

/**
 * Bare mirror clones set remote.origin.mirror=true, which breaks refspec pushes.
 */
export async function disableRemoteMirror(mirrorPath: string): Promise<void> {
  await execFileAsync("git", gitExecArgs("config", "remote.origin.mirror", "false"), {
    cwd: mirrorPath,
    env: gitMigrationEnv(),
  });
}

function refLabel(ref: string): string {
  return ref.replace(/^refs\/(heads|tags)\//, "");
}

function gitExecErrorMessage(error: unknown): string {
  if (error instanceof Error && "stderr" in error) {
    return String((error as { stderr: string }).stderr);
  }
  return getErrorMessage(error);
}

async function pushRefs(
  mirrorPath: string,
  refs: string[],
  optional: boolean,
): Promise<{ failed: string[]; anyWorkflowScopeError: boolean }> {
  const failed: string[] = [];
  let anyWorkflowScopeError = false;

  for (let i = 0; i < refs.length; i += PUSH_CHUNK_SIZE) {
    const chunk = refs.slice(i, i + PUSH_CHUNK_SIZE);
    const specs = chunk.map((ref) => `+${ref}:${ref}`);

    try {
      await execFileAsync("git", gitExecArgs("push", "origin", ...specs), {
        cwd: mirrorPath,
        env: gitMigrationEnv(),
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch {
      for (const ref of chunk) {
        try {
          await execFileAsync("git", gitExecArgs("push", "origin", `+${ref}:${ref}`), {
            cwd: mirrorPath,
            env: gitMigrationEnv(),
            maxBuffer: 64 * 1024 * 1024,
          });
        } catch (error) {
          failed.push(ref);
          const message = gitExecErrorMessage(error);
          if (isWorkflowScopeError(message)) {
            anyWorkflowScopeError = true;
          }
          const summary = message.split("\n").find((line) => line.trim()) ?? "push failed";
          const label = refLabel(ref);
          if (optional) {
            console.warn(`  Skipped ${label}: ${summary.trim()}`);
          } else {
            console.error(`  Failed ${label}: ${summary.trim()}`);
          }
        }
      }
    }
  }

  return { failed, anyWorkflowScopeError };
}

export function prNumberFromMigrateHeadRef(ref: string): number | null {
  const match = ref.match(/refs\/heads\/migrate\/pr-(\d+)-head$/);
  return match ? Number(match[1]) : null;
}

/**
 * Push all branches and tags to the target without `git push --mirror`.
 * Hidden refs are stripped first. PR migration branches are pushed individually
 * so workflow-scope failures do not abort the entire migration.
 */
export async function pushMirrorToTarget(mirrorPath: string): Promise<PushResult> {
  const removedHiddenRefs = await stripHiddenRefs(mirrorPath);
  await disableRemoteMirror(mirrorPath);

  const heads = await listMirrorRefs(mirrorPath, "refs/heads");
  const tags = await listMirrorRefs(mirrorPath, "refs/tags");

  const prHeads = heads.filter((ref) => ref.startsWith(MIGRATE_PR_HEAD_PREFIX));
  const otherHeads = heads.filter((ref) => !ref.startsWith(MIGRATE_PR_HEAD_PREFIX));

  console.log(`  Pushing ${otherHeads.length} branch(es) and ${tags.length} tag(s)...`);
  const branchResult = await pushRefs(mirrorPath, otherHeads, false);
  const tagResult = await pushRefs(mirrorPath, tags, false);

  if (prHeads.length > 0) {
    console.log(`  Pushing ${prHeads.length} PR migration branch(es) (failures are non-fatal)...`);
  }
  const prResult = await pushRefs(mirrorPath, prHeads, true);

  return {
    removedHiddenRefs,
    failedRequired: [...branchResult.failed, ...tagResult.failed],
    failedOptional: prResult.failed,
    anyWorkflowScopeError:
      branchResult.anyWorkflowScopeError ||
      tagResult.anyWorkflowScopeError ||
      prResult.anyWorkflowScopeError,
  };
}

export function formatWorkflowScopeHint(): string {
  return "Add the workflow scope (classic PAT) or Workflows: Read and write (fine-grained PAT) to TARGET_TOKEN, then re-run migrate:git for skipped PR branches.";
}
