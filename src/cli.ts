#!/usr/bin/env node
import { Command } from "commander";
import { loadConfig } from "./config.js";
import { runDoctor } from "./commands/doctor.js";
import { runExport } from "./export/index.js";
import { runGitMigration } from "./git/index.js";
import { runRemap } from "./remap/index.js";
import { runImport } from "./import/index.js";

const program = new Command();

program
  .name("github-repo-migration")
  .description("Migrate GitHub repos with open issues, PRs, and comments")
  .version("1.0.0");

program
  .command("doctor")
  .description("Verify prerequisites and configuration")
  .action(async () => {
    await runDoctor();
  });

program
  .command("export")
  .description("Export open issues, PRs, labels, and comments from source")
  .option("--issue <number>", "Export a single issue/PR number", (v) => Number(v))
  .action(async (options: { issue?: number }) => {
    const config = loadConfig();
    await runExport(config, { issue: options.issue });
  });

program
  .command("git")
  .description("Mirror clone, optional rewrite, push, and fetch PR head refs")
  .option("--rewrite", "Force git-filter-repo rewrite")
  .option("--skip-rewrite", "Skip history rewrite even if GIT_FILTER_REPO_ARGS is set")
  .action(async (options: { rewrite?: boolean; skipRewrite?: boolean }) => {
    const config = loadConfig();
    await runGitMigration(config, {
      rewrite: options.rewrite,
      skipRewrite: options.skipRewrite,
    });
  });

program
  .command("remap")
  .description("Apply commit-map to exported metadata after history rewrite")
  .action(async () => {
    const config = loadConfig();
    await runRemap(config);
  });

program
  .command("import")
  .description("Import labels, issues, PRs, and comments into target")
  .option("--issue <number>", "Import a single issue/PR number", (v) => Number(v))
  .action(async (options: { issue?: number }) => {
    const config = loadConfig();
    await runImport(config, { issue: options.issue });
  });

program
  .command("all")
  .description("Run the full migration pipeline")
  .option("--dry-run", "Preview without writing to GitHub")
  .option("--skip-git", "Skip git mirror/push step")
  .option("--rewrite", "Force git-filter-repo rewrite")
  .option("--skip-rewrite", "Skip history rewrite")
  .action(
    async (options: {
      dryRun?: boolean;
      skipGit?: boolean;
      rewrite?: boolean;
      skipRewrite?: boolean;
    }) => {
      const config = loadConfig({ dryRun: options.dryRun });
      await runDoctor(config);
      if (process.exitCode === 1) {
        return;
      }
      await runExport(config);
      if (!options.skipGit) {
        await runGitMigration(config, {
          rewrite: options.rewrite,
          skipRewrite: options.skipRewrite,
        });
      }
      await runRemap(config);
      await runImport(config);
      console.log("\nFull migration complete.");
    },
  );

program.parse();
