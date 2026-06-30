import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Config } from "../config.js";
import { loadConfig } from "../config.js";
import { createOctokit } from "../client/github.js";
import {
  checkTargetRepoForMirror,
  getAuthenticatedLogin,
  runGitAuthChecks,
  type CheckResult,
} from "../git/doctorChecks.js";
import { checkFilterRepoInstalled, checkGitInstalled } from "../git/index.js";

const execFileAsync = promisify(execFile);

async function getNodeVersion(): Promise<string> {
  const { stdout } = await execFileAsync("node", ["--version"]);
  return stdout.trim();
}

function printCheck(result: CheckResult): boolean {
  const required = result.required !== false;
  const icon = result.ok ? "✓" : required ? "✗" : "○";
  console.log(`${icon} ${result.message}`);
  if (result.hint) {
    console.log(`    ${result.hint}`);
  }
  return result.ok || !required;
}

export async function runDoctor(config?: Config): Promise<void> {
  const cfg = config ?? loadConfig();
  let ok = true;

  console.log("GitHub Repo Migration — Doctor\n");

  const nodeVersion = await getNodeVersion();
  const major = Number(nodeVersion.replace("v", "").split(".")[0]);
  if (major < 20) {
    console.error(`✗ Node.js ${nodeVersion} (requires >= 20)`);
    ok = false;
  } else {
    console.log(`✓ Node.js ${nodeVersion}`);
  }

  if (await checkGitInstalled()) {
    console.log("✓ git installed");
  } else {
    console.error("✗ git not found");
    ok = false;
  }

  if (await checkFilterRepoInstalled()) {
    console.log("✓ git-filter-repo installed (optional, needed for history rewrite)");
  } else {
    console.log("○ git-filter-repo not installed (optional — needed only for history rewrite)");
  }

  console.log(`\nConfiguration:`);
  console.log(`  Source: ${cfg.sourceFullName}`);
  console.log(`  Target: ${cfg.targetFullName}`);
  console.log(`  Migration dir: ${cfg.migrationDir}`);
  console.log(`  Dry run: ${cfg.dryRun}`);
  console.log(
    `  Tokens: ${cfg.sourceToken === cfg.targetToken ? "shared GITHUB_TOKEN" : "separate SOURCE_TOKEN / TARGET_TOKEN"}`,
  );

  const sourceOctokit = createOctokit(cfg.sourceToken);
  const targetOctokit = createOctokit(cfg.targetToken);

  console.log(`\nToken identity:`);
  try {
    const sourceLogin = await getAuthenticatedLogin(sourceOctokit);
    console.log(`  Source token: @${sourceLogin}`);
    if (cfg.sourceToken !== cfg.targetToken) {
      const targetLogin = await getAuthenticatedLogin(targetOctokit);
      console.log(`  Target token: @${targetLogin}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`✗ Cannot authenticate token: ${message}`);
    ok = false;
  }

  console.log(`\nAPI checks:`);
  try {
    const source = await sourceOctokit.rest.repos.get({
      owner: cfg.sourceOwner,
      repo: cfg.sourceRepo,
    });
    if (!printCheck({ ok: true, message: `Source repo reachable (archived: ${source.data.archived})` })) {
      ok = false;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!printCheck({ ok: false, message: `Cannot access source repo: ${message}` })) {
      ok = false;
    }
  }

  try {
    const mirrorChecks = await checkTargetRepoForMirror(targetOctokit, cfg);
    for (const check of mirrorChecks) {
      if (!printCheck(check)) {
        ok = false;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!printCheck({ ok: false, message: `Cannot access target repo: ${message}` })) {
      ok = false;
    }
  }

  console.log(`\nGit HTTPS checks (same auth as migrate:git):`);
  try {
    const gitChecks = await runGitAuthChecks(cfg);
    for (const check of gitChecks) {
      if (!printCheck(check)) {
        ok = false;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!printCheck({ ok: false, message: `Git checks failed: ${message}` })) {
      ok = false;
    }
  }

  if (!ok) {
    console.error("\nDoctor found problems. Fix them before migrating.");
    process.exitCode = 1;
    return;
  }

  console.log("\nAll checks passed. Ready to migrate.");
}
