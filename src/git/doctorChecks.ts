import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Config } from "../config.js";
import type { GitHubClient } from "../client/github.js";
import { gitExecArgs, gitMigrationEnv, sourceCloneUrl, targetPushUrl } from "./urls.js";
import { stripHiddenRefs } from "./hiddenRefs.js";
import { formatWorkflowScopeHint, mirrorHasWorkflows, disableRemoteMirror } from "./pushTarget.js";

const execFileAsync = promisify(execFile);

export interface CheckResult {
  ok: boolean;
  message: string;
  hint?: string;
  required?: boolean;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function getAuthenticatedLogin(octokit: GitHubClient): Promise<string> {
  const { data } = await octokit.rest.users.getAuthenticated();
  return data.login;
}

export async function getCredentialHelper(): Promise<string | null> {
  for (const scope of [["--global"], ["--system"], []] as const) {
    try {
      const { stdout } = await execFileAsync("git", ["config", ...scope, "--get", "credential.helper"]);
      const value = stdout.trim();
      if (value) {
        return value;
      }
    } catch {
      // not configured at this scope
    }
  }
  return null;
}

export async function testGitLsRemote(url: string, label: string): Promise<CheckResult> {
  try {
    await execFileAsync("git", gitExecArgs("ls-remote", "--heads", url), {
      env: gitMigrationEnv(),
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, message: `${label} git read access OK (token in URL)` };
  } catch (error) {
    const stderr =
      error instanceof Error && "stderr" in error
        ? String((error as { stderr: string }).stderr)
        : error instanceof Error
          ? error.message
          : String(error);

    const deniedMatch = stderr.match(/denied to ([^\n.]+)/i);
    const hint = deniedMatch
      ? `Git authenticated as "${deniedMatch[1]}". Use TARGET_TOKEN for an account with write access, and authorize org SSO if required.`
      : "Verify TARGET_TOKEN has repo access and org SSO is authorized.";

    return {
      ok: false,
      message: `git ls-remote failed: ${stderr.trim().split("\n")[0]}`,
      hint,
    };
  }
}

export async function testGitMirrorPushDryRun(
  config: Config,
): Promise<CheckResult | null> {
  const mirrorPath = path.join(config.gitDir, "source.git");
  if (!(await pathExists(mirrorPath))) {
    return null;
  }

  const targetUrl = targetPushUrl(config);
  try {
    await stripHiddenRefs(mirrorPath);
    await disableRemoteMirror(mirrorPath);
    if (await mirrorHasWorkflows(mirrorPath)) {
      return {
        ok: true,
        required: false,
        message: "Mirror contains GitHub Actions workflows (.github/workflows)",
        hint: formatWorkflowScopeHint(),
      };
    }
    await execFileAsync(
      "git",
      gitExecArgs("push", "--dry-run", "--all", targetUrl),
      {
        cwd: mirrorPath,
        env: gitMigrationEnv(),
        maxBuffer: 10 * 1024 * 1024,
      },
    );
    return {
      ok: true,
      message: "git push --dry-run --all succeeded (using local mirror)",
    };
  } catch (error) {
    const stderr =
      error instanceof Error && "stderr" in error
        ? String((error as { stderr: string }).stderr)
        : error instanceof Error
          ? error.message
          : String(error);

    const deniedMatch = stderr.match(/denied to ([^\n.]+)/i);
    return {
      ok: false,
      message: `git push --dry-run --all failed: ${stderr.trim().split("\n")[0]}`,
      hint: deniedMatch
        ? `Mirror push denied for "${deniedMatch[1]}". Admin access on an empty target repo is recommended.`
        : "Use an empty target repo and a token with admin/write access.",
    };
  }
}

export async function checkTargetRepoForMirror(
  octokit: GitHubClient,
  config: Config,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const { data: target } = await octokit.rest.repos.get({
    owner: config.targetOwner,
    repo: config.targetRepo,
  });

  const permissions = target.permissions;
  if (permissions?.admin) {
    results.push({ ok: true, message: "API permissions: admin" });
  } else if (permissions?.push) {
    results.push({
      ok: true,
      required: false,
      message: "API permissions: push (admin recommended for mirror push)",
      hint: "Mirror push may still fail without admin on a non-empty repo.",
    });
  } else {
    results.push({
      ok: false,
      message: "API permissions: read-only",
      hint: "TARGET_TOKEN needs Contents write access on the target repository.",
    });
  }

  if (target.size === 0) {
    results.push({ ok: true, message: "Target repo is empty (ideal for mirror push)" });
  } else {
    results.push({
      ok: true,
      required: false,
      message: `Target repo is not empty (${target.size} KB)`,
      hint: "Mirror push overwrites refs. Prefer an empty target repo or ensure you have admin access.",
    });
  }

  if (!target.has_issues) {
    results.push({
      ok: true,
      required: false,
      message: "Issues are disabled on target repo",
      hint: "Enable Issues in repository settings before import.",
    });
  }

  return results;
}

export async function runGitAuthChecks(config: Config): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  results.push(await testGitLsRemote(sourceCloneUrl(config), "Source"));
  results.push(await testGitLsRemote(targetPushUrl(config), "Target"));

  const mirrorDryRun = await testGitMirrorPushDryRun(config);
  if (mirrorDryRun) {
    results.push(mirrorDryRun);
  } else {
    results.push({
      ok: true,
      required: false,
      message: "Mirror push dry-run skipped (no local mirror yet; run after migrate:export)",
    });
  }

  const credentialHelper = await getCredentialHelper();
  if (credentialHelper) {
    results.push({
      ok: true,
      required: false,
      message: `Git credential helper configured: ${credentialHelper}`,
      hint: "migrate:git disables the credential helper so TARGET_TOKEN in .env is used. If git checks fail, fix TARGET_TOKEN rather than Keychain credentials.",
    });
  }

  return results;
}
