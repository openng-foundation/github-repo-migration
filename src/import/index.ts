import path from "node:path";
import type { Config } from "../config.js";
import { createOctokit } from "../client/github.js";
import {
  getIssueMapping,
  getOrCreateState,
  saveState,
  setIssueMapping,
  appendLog,
  ensureMigrationDirs,
} from "../state/migrationState.js";
import {
  readJson,
  type IssueExport,
  type LabelExport,
  type MilestoneExport,
  type PullRequestExport,
} from "../types.js";
import {
  prBaseBranchName,
  prHeadBranchName,
  withAttributionFooter,
  withCommentAttribution,
} from "../utils/attribution.js";
import { rewriteIssueReferences } from "../remap/commitMap.js";
import { sleep } from "../utils/delay.js";
import { isNullSha } from "../remap/commitMap.js";
import { sanitizeMentions } from "../utils/sanitizeMentions.js";

async function importLabels(
  config: Config,
  labels: LabelExport[],
  state: Awaited<ReturnType<typeof getOrCreateState>>,
): Promise<void> {
  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  const existing = await octokit.rest.issues.listLabelsForRepo({ owner, repo, per_page: 100 });
  const existingNames = new Set(existing.data.map((l) => l.name));

  for (const label of labels) {
    if (existingNames.has(label.name)) {
      state.labelMap[label.name] = label.name;
      continue;
    }
    if (config.dryRun) {
      console.log(`  [dry-run] Would create label: ${label.name}`);
      state.labelMap[label.name] = label.name;
      continue;
    }
    await octokit.rest.issues.createLabel({
      owner,
      repo,
      name: label.name,
      color: label.color ?? "ededed",
      description: label.description ?? undefined,
    });
    state.labelMap[label.name] = label.name;
    console.log(`  Created label: ${label.name}`);
    await sleep(config.apiWriteDelayMs);
  }
}

async function importMilestones(
  config: Config,
  milestones: MilestoneExport[],
  state: Awaited<ReturnType<typeof getOrCreateState>>,
): Promise<void> {
  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  const existing = await octokit.rest.issues.listMilestones({
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const byTitle = new Map(existing.data.map((m) => [m.title, m.number]));

  for (const milestone of milestones) {
    const existingNumber = byTitle.get(milestone.title);
    if (existingNumber) {
      state.milestoneMap[String(milestone.number)] = existingNumber;
      continue;
    }
    if (config.dryRun) {
      console.log(`  [dry-run] Would create milestone: ${milestone.title}`);
      state.milestoneMap[String(milestone.number)] = milestone.number;
      continue;
    }
    const created = await octokit.rest.issues.createMilestone({
      owner,
      repo,
      title: milestone.title,
      description: milestone.description ?? undefined,
      due_on: milestone.due_on ?? undefined,
    });
    state.milestoneMap[String(milestone.number)] = created.data.number;
    console.log(`  Created milestone: ${milestone.title}`);
    await sleep(config.apiWriteDelayMs);
  }
}

function buildIssueNumberMap(state: Awaited<ReturnType<typeof getOrCreateState>>): Record<string, number> {
  const map: Record<string, number> = {};
  for (const mapping of Object.values(state.issues)) {
    if (mapping.status === "completed") {
      map[String(mapping.sourceNumber)] = mapping.targetNumber;
    }
  }
  return map;
}

function rewriteBody(
  body: string | null,
  config: Config,
  state: Awaited<ReturnType<typeof getOrCreateState>>,
): string {
  const issueMap = buildIssueNumberMap(state);
  return rewriteIssueReferences(body, issueMap, config.sourceFullName);
}

function prepareImportedText(
  body: string | null,
  config: Config,
  state: Awaited<ReturnType<typeof getOrCreateState>>,
): string {
  let text = rewriteBody(body, config, state);
  if (config.suppressMentions) {
    text = sanitizeMentions(text);
  }
  return text;
}

async function createRef(
  config: Config,
  ref: string,
  sha: string,
): Promise<void> {
  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  try {
    await octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${ref}`,
      sha,
    });
    console.log(`  Created branch ${ref} at ${sha.slice(0, 7)}`);
  } catch (error: unknown) {
    const err = error as { status?: number };
    if (err.status === 422) {
      console.log(`  Branch ${ref} already exists, skipping create`);
      return;
    }
    throw error;
  }
}

async function importIssues(
  config: Config,
  issues: IssueExport[],
  state: Awaited<ReturnType<typeof getOrCreateState>>,
  options: { issue?: number } = {},
): Promise<void> {
  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  for (const issue of issues) {
    if (options.issue && issue.number !== options.issue) {
      continue;
    }

    const existing = getIssueMapping(state, issue.number);
    if (existing?.status === "completed") {
      console.log(`  Skipping issue #${issue.number} (already imported as #${existing.targetNumber})`);
      continue;
    }

    const body = withAttributionFooter(
      prepareImportedText(issue.body, config, state),
      config.sourceFullName,
      issue.number,
      issue.user?.login,
      issue.created_at,
    );

    const milestoneNumber = issue.milestone
      ? state.milestoneMap[String(issue.milestone.number)]
      : undefined;

    if (config.dryRun) {
      console.log(`  [dry-run] Would create issue: ${issue.title}`);
      setIssueMapping(state, {
        sourceNumber: issue.number,
        targetNumber: issue.number + 10000,
        kind: "issue",
        status: "completed",
      });
      continue;
    }

    try {
      const created = await octokit.rest.issues.create({
        owner,
        repo,
        title: issue.title,
        body,
        labels: issue.labels.map((l) => l.name),
        milestone: milestoneNumber,
      });

      setIssueMapping(state, {
        sourceNumber: issue.number,
        targetNumber: created.data.number,
        kind: "issue",
        status: "completed",
        commentsImported: 0,
      });
      console.log(`  Created issue #${created.data.number} (from source #${issue.number})`);
      await saveState(config.statePath, state);
      await sleep(config.apiWriteDelayMs);

      let commentsImported = 0;
      for (const comment of issue.comments) {
        const commentBody = withCommentAttribution(
          prepareImportedText(comment.body, config, state),
          comment.user?.login,
          comment.created_at,
        );
        await octokit.rest.issues.createComment({
          owner,
          repo,
          issue_number: created.data.number,
          body: commentBody,
        });
        commentsImported += 1;
        await sleep(config.apiWriteDelayMs);
      }

      const mapping = getIssueMapping(state, issue.number);
      if (mapping) {
        mapping.commentsImported = commentsImported;
        setIssueMapping(state, mapping);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setIssueMapping(state, {
        sourceNumber: issue.number,
        targetNumber: 0,
        kind: "issue",
        status: "failed",
        error: message,
      });
      console.error(`  Failed to import issue #${issue.number}: ${message}`);
    }
  }
}

async function importPullRequests(
  config: Config,
  prs: PullRequestExport[],
  state: Awaited<ReturnType<typeof getOrCreateState>>,
  options: { issue?: number } = {},
): Promise<void> {
  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  const blocked = new Set(state.blockedPullRequests.map((b) => b.sourceNumber));

  for (const pr of prs) {
    if (options.issue && pr.number !== options.issue) {
      continue;
    }

    const existing = getIssueMapping(state, pr.number);
    if (existing?.status === "completed") {
      console.log(`  Skipping PR #${pr.number} (already imported as #${existing.targetNumber})`);
      continue;
    }

    if (blocked.has(pr.number) || isNullSha(pr.head.sha) || isNullSha(pr.base.sha)) {
      const reason =
        state.blockedPullRequests.find((b) => b.sourceNumber === pr.number)?.reason ??
        "Commit SHA unavailable after rewrite";
      setIssueMapping(state, {
        sourceNumber: pr.number,
        targetNumber: 0,
        kind: "pull_request",
        status: "blocked",
        error: reason,
      });
      console.warn(`  Blocked PR #${pr.number}: ${reason}`);
      continue;
    }

    const headBranch = prHeadBranchName(pr.number);
    const baseBranch = prBaseBranchName(pr.number);

    if (!config.dryRun) {
      await createRef(config, baseBranch, pr.base.sha);
      await sleep(config.apiWriteDelayMs);

      try {
        await createRef(config, headBranch, pr.head.sha);
      } catch {
        console.log(`  Head branch ${headBranch} may already exist from git phase`);
      }
      await sleep(config.apiWriteDelayMs);
    }

    const body = withAttributionFooter(
      prepareImportedText(pr.body, config, state),
      config.sourceFullName,
      pr.number,
      pr.user?.login,
      pr.created_at,
    );

    const milestoneNumber = pr.milestone
      ? state.milestoneMap[String(pr.milestone.number)]
      : undefined;

    if (config.dryRun) {
      console.log(`  [dry-run] Would create PR: ${pr.title}`);
      setIssueMapping(state, {
        sourceNumber: pr.number,
        targetNumber: pr.number + 20000,
        kind: "pull_request",
        status: "completed",
      });
      continue;
    }

    try {
      const created = await octokit.rest.pulls.create({
        owner,
        repo,
        title: pr.title,
        head: headBranch,
        base: baseBranch,
        body: `${body}\n\n---\n*Original base: \`${pr.base.ref}\` @ \`${pr.base.sha.slice(0, 7)}\`, head: \`${pr.head.ref}\` @ \`${pr.head.sha.slice(0, 7)}\`*`,
      });

      if (pr.labels.length > 0 || milestoneNumber) {
        await octokit.rest.issues.update({
          owner,
          repo,
          issue_number: created.data.number,
          labels: pr.labels.map((l) => l.name),
          milestone: milestoneNumber ?? undefined,
        });
      }

      setIssueMapping(state, {
        sourceNumber: pr.number,
        targetNumber: created.data.number,
        kind: "pull_request",
        status: "completed",
        commentsImported: 0,
        reviewCommentsImported: 0,
      });
      console.log(`  Created PR #${created.data.number} (from source #${pr.number})`);
      await saveState(config.statePath, state);
      await sleep(config.apiWriteDelayMs);

      let commentsImported = 0;
      for (const comment of pr.comments) {
        const commentBody = withCommentAttribution(
          prepareImportedText(comment.body, config, state),
          comment.user?.login,
          comment.created_at,
        );
        await octokit.rest.issues.createComment({
          owner,
          repo,
          issue_number: created.data.number,
          body: commentBody,
        });
        commentsImported += 1;
        await sleep(config.apiWriteDelayMs);
      }

      for (const review of pr.reviews) {
        if (!review.body?.trim()) {
          continue;
        }
        const reviewBody = withCommentAttribution(
          `**Review (${review.state})**\n\n${prepareImportedText(review.body, config, state)}`,
          review.user?.login,
          review.submitted_at ?? "",
        );
        await octokit.rest.issues.createComment({
          owner,
          repo,
          issue_number: created.data.number,
          body: reviewBody,
        });
        commentsImported += 1;
        await sleep(config.apiWriteDelayMs);
      }

      let reviewCommentsImported = 0;
      for (const rc of pr.reviewComments) {
        try {
          const rcBody = withCommentAttribution(
            prepareImportedText(rc.body, config, state),
            rc.user?.login,
            rc.created_at,
          );
          await octokit.rest.pulls.createReviewComment({
            owner,
            repo,
            pull_number: created.data.number,
            body: rcBody,
            commit_id: rc.commit_id,
            path: rc.path,
            line: rc.line ?? undefined,
            side: (rc.side as "LEFT" | "RIGHT") ?? "RIGHT",
            start_line: rc.start_line ?? undefined,
          });
          reviewCommentsImported += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`  Review comment import failed for PR #${pr.number}: ${message}`);
          await octokit.rest.issues.createComment({
            owner,
            repo,
            issue_number: created.data.number,
            body: withCommentAttribution(
              `*[Inline review on \`${rc.path}\` could not be recreated]*\n\n${prepareImportedText(rc.body, config, state)}`,
              rc.user?.login,
              rc.created_at,
            ),
          });
          commentsImported += 1;
        }
        await sleep(config.apiWriteDelayMs);
      }

      const mapping = getIssueMapping(state, pr.number);
      if (mapping) {
        mapping.commentsImported = commentsImported;
        mapping.reviewCommentsImported = reviewCommentsImported;
        setIssueMapping(state, mapping);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setIssueMapping(state, {
        sourceNumber: pr.number,
        targetNumber: 0,
        kind: "pull_request",
        status: "failed",
        error: message,
      });
      console.error(`  Failed to import PR #${pr.number}: ${message}`);
    }
  }
}

async function rewriteCrossReferences(
  config: Config,
  state: Awaited<ReturnType<typeof getOrCreateState>>,
): Promise<void> {
  const issueMap = buildIssueNumberMap(state);
  if (Object.keys(issueMap).length === 0) {
    return;
  }

  const octokit = createOctokit(config.targetToken);
  const { owner, repo } = { owner: config.targetOwner, repo: config.targetRepo };

  console.log("Rewriting cross-references in imported issues/PRs...");

  for (const mapping of Object.values(state.issues)) {
    if (mapping.status !== "completed" || mapping.targetNumber <= 0) {
      continue;
    }

    try {
      const item = await octokit.rest.issues.get({
        owner,
        repo,
        issue_number: mapping.targetNumber,
      });

      let rewritten = rewriteIssueReferences(
        item.data.body ?? "",
        issueMap,
        config.sourceFullName,
      );
      if (config.suppressMentions) {
        rewritten = sanitizeMentions(rewritten);
      }

      if (rewritten !== (item.data.body ?? "")) {
        if (!config.dryRun) {
          await octokit.rest.issues.update({
            owner,
            repo,
            issue_number: mapping.targetNumber,
            body: rewritten,
          });
          await sleep(config.apiWriteDelayMs);
        }
        console.log(`  Updated cross-refs in #${mapping.targetNumber}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`  Could not rewrite cross-refs for #${mapping.targetNumber}: ${message}`);
    }
  }
}

export async function runImport(
  config: Config,
  options: { issue?: number } = {},
): Promise<void> {
  await ensureMigrationDirs(config.migrationDir);
  const state = await getOrCreateState(config.statePath, config.sourceFullName, config.targetFullName);

  const labelsPath = path.join(config.exportDir, "labels.json");
  const milestonesPath = path.join(config.exportDir, "milestones.json");
  const issuesPath = path.join(config.exportDir, "issues.json");
  const prsPath = path.join(config.exportDir, "pull-requests.json");

  console.log(`Importing into ${config.targetFullName}...`);

  const labels = await readJson<LabelExport[]>(labelsPath).catch(() => []);
  const milestones = await readJson<MilestoneExport[]>(milestonesPath).catch(() => []);
  const issues = await readJson<IssueExport[]>(issuesPath).catch(() => []);
  const prs = await readJson<PullRequestExport[]>(prsPath).catch(() => []);

  console.log("Importing labels...");
  await importLabels(config, labels, state);
  await saveState(config.statePath, state);

  console.log("Importing milestones...");
  await importMilestones(config, milestones, state);
  await saveState(config.statePath, state);

  console.log("Importing issues...");
  await importIssues(config, issues, state, options);
  await saveState(config.statePath, state);

  console.log("Importing pull requests...");
  await importPullRequests(config, prs, state, options);
  await saveState(config.statePath, state);

  console.log("Rewriting cross-references...");
  await rewriteCrossReferences(config, state);

  state.steps.import = "completed";
  await saveState(config.statePath, state);
  await appendLog(config.migrationDir, "Import completed");
  console.log("Import complete.");
}
