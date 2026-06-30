import path from "node:path";
import type { Config } from "../config.js";
import { createOctokit, paginateAll } from "../client/github.js";
import { appendLog, ensureMigrationDirs, getOrCreateState, saveState } from "../state/migrationState.js";
import {
  writeJson,
  type CommentExport,
  type IssueExport,
  type LabelExport,
  type MilestoneExport,
  type PullRequestExport,
  type ReviewCommentExport,
  type ReviewExport,
} from "../types.js";
import { getErrorMessage } from "../utils/githubErrors.js";

type FetchResult<T> = { ok: true; data: T } | { ok: false; error: unknown };

async function safeFetch<T>(fn: () => Promise<T>): Promise<FetchResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

async function fetchIssueComments(
  octokit: ReturnType<typeof createOctokit>,
  owner: string,
  repo: string,
  issueNumber: number,
): Promise<CommentExport[]> {
  const comments = await paginateAll((page) =>
    octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
      page,
    }),
  );

  return comments.map((c) => ({
    id: c.id,
    body: c.body ?? null,
    user: c.user ? { login: c.user.login } : null,
    created_at: c.created_at,
    updated_at: c.updated_at,
  }));
}

async function fetchReviewComments(
  octokit: ReturnType<typeof createOctokit>,
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<ReviewCommentExport[]> {
  const comments = await paginateAll((page) =>
    octokit.rest.pulls.listReviewComments({
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100,
      page,
    }),
  );

  return comments.map((c) => ({
    id: c.id,
    body: c.body ?? null,
    user: c.user ? { login: c.user.login } : null,
    created_at: c.created_at,
    path: c.path,
    commit_id: c.commit_id,
    original_commit_id: c.original_commit_id,
    line: c.line ?? null,
    side: c.side ?? null,
    start_line: c.start_line ?? null,
  }));
}

async function fetchReviews(
  octokit: ReturnType<typeof createOctokit>,
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<ReviewExport[]> {
  const reviews = await paginateAll((page) =>
    octokit.rest.pulls.listReviews({
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100,
      page,
    }),
  );

  return reviews
    .filter((r) => r.state !== "PENDING")
    .map((r) => ({
      id: r.id,
      body: r.body ?? null,
      user: r.user ? { login: r.user.login } : null,
      state: r.state,
      submitted_at: r.submitted_at ?? null,
    }));
}

export async function runExport(config: Config, options: { issue?: number } = {}): Promise<void> {
  await ensureMigrationDirs(config.migrationDir);
  const state = await getOrCreateState(config.statePath, config.sourceFullName, config.targetFullName);
  const octokit = createOctokit(config.sourceToken);
  const { owner, repo } = { owner: config.sourceOwner, repo: config.sourceRepo };

  console.log(`Exporting metadata from ${config.sourceFullName}...`);

  const labels = await paginateAll((page) =>
    octokit.rest.issues.listLabelsForRepo({ owner, repo, per_page: 100, page }),
  );
  const labelExport: LabelExport[] = labels.map((l) => ({
    name: l.name,
    color: l.color ?? null,
    description: l.description ?? null,
  }));
  await writeJson(path.join(config.exportDir, "labels.json"), labelExport);
  console.log(`  Labels: ${labelExport.length}`);

  const milestones = await paginateAll((page) =>
    octokit.rest.issues.listMilestones({ owner, repo, state: "open", per_page: 100, page }),
  );
  const milestoneExport: MilestoneExport[] = milestones.map((m) => ({
    id: m.id,
    number: m.number,
    title: m.title,
    description: m.description ?? null,
    state: m.state,
    due_on: m.due_on ?? null,
  }));
  await writeJson(path.join(config.exportDir, "milestones.json"), milestoneExport);
  console.log(`  Milestones: ${milestoneExport.length}`);

  const allIssues = await paginateAll((page) =>
    octokit.rest.issues.listForRepo({
      owner,
      repo,
      state: "open",
      per_page: 100,
      page,
    }),
  );

  const openIssues = allIssues.filter((i) => !i.pull_request);
  const issueExports: IssueExport[] = [];
  const rejected: typeof state.rejectedExports = [];

  for (const issue of openIssues) {
    if (options.issue && issue.number !== options.issue) {
      continue;
    }
    console.log(`  Issue #${issue.number}: ${issue.title}`);

    const commentsResult = await safeFetch(() =>
      fetchIssueComments(octokit, owner, repo, issue.number),
    );
    if (!commentsResult.ok) {
      const reason = `Failed to fetch comments: ${getErrorMessage(commentsResult.error)}`;
      console.warn(`  Rejected issue #${issue.number}: ${reason}`);
      rejected.push({ sourceNumber: issue.number, kind: "issue", reason });
      continue;
    }

    issueExports.push({
      number: issue.number,
      title: issue.title,
      body: issue.body ?? null,
      state: issue.state,
      user: issue.user ? { login: issue.user.login } : null,
      created_at: issue.created_at,
      updated_at: issue.updated_at,
      labels: issue.labels
        .map((l) => (typeof l === "string" ? l : l.name))
        .filter((name): name is string => Boolean(name))
        .map((name) => ({ name })),
      milestone: issue.milestone
        ? { number: issue.milestone.number, title: issue.milestone.title }
        : null,
      assignees: (issue.assignees ?? []).map((a) => ({ login: a.login })),
      comments: commentsResult.data,
      isPullRequest: false,
    });
  }
  await writeJson(path.join(config.exportDir, "issues.json"), issueExports);
  console.log(`  Open issues: ${issueExports.length}`);

  const pulls = await paginateAll((page) =>
    octokit.rest.pulls.list({ owner, repo, state: "open", per_page: 100, page }),
  );

  const prExports: PullRequestExport[] = [];
  for (const pr of pulls) {
    if (options.issue && pr.number !== options.issue) {
      continue;
    }
    console.log(`  PR #${pr.number}: ${pr.title}`);

    const commentsResult = await safeFetch(() =>
      fetchIssueComments(octokit, owner, repo, pr.number),
    );
    if (!commentsResult.ok) {
      const reason = `Failed to fetch comments: ${getErrorMessage(commentsResult.error)}`;
      console.warn(`  Rejected PR #${pr.number}: ${reason}`);
      rejected.push({ sourceNumber: pr.number, kind: "pull_request", reason });
      continue;
    }

    const reviewCommentsResult = await safeFetch(() =>
      fetchReviewComments(octokit, owner, repo, pr.number),
    );
    if (!reviewCommentsResult.ok) {
      const reason = `Failed to fetch review comments: ${getErrorMessage(reviewCommentsResult.error)}`;
      console.warn(`  Rejected PR #${pr.number}: ${reason}`);
      rejected.push({ sourceNumber: pr.number, kind: "pull_request", reason });
      continue;
    }

    const reviewsResult = await safeFetch(() =>
      fetchReviews(octokit, owner, repo, pr.number),
    );
    if (!reviewsResult.ok) {
      const reason = `Failed to fetch reviews: ${getErrorMessage(reviewsResult.error)}`;
      console.warn(`  Rejected PR #${pr.number}: ${reason}`);
      rejected.push({ sourceNumber: pr.number, kind: "pull_request", reason });
      continue;
    }

    prExports.push({
      number: pr.number,
      title: pr.title,
      body: pr.body ?? null,
      state: pr.state,
      user: pr.user ? { login: pr.user.login } : null,
      created_at: pr.created_at,
      updated_at: pr.updated_at,
      labels: (pr.labels ?? [])
        .map((l) => (typeof l === "string" ? l : l.name))
        .filter((name): name is string => Boolean(name))
        .map((name) => ({ name })),
      milestone: pr.milestone
        ? { number: pr.milestone.number, title: pr.milestone.title }
        : null,
      assignees: (pr.assignees ?? []).map((a) => ({ login: a.login })),
      head: {
        ref: pr.head.ref,
        sha: pr.head.sha,
        repo: pr.head.repo ? { full_name: pr.head.repo.full_name } : null,
      },
      base: {
        ref: pr.base.ref,
        sha: pr.base.sha,
      },
      comments: commentsResult.data,
      reviewComments: reviewCommentsResult.data,
      reviews: reviewsResult.data,
      isPullRequest: true,
    });
  }
  await writeJson(path.join(config.exportDir, "pull-requests.json"), prExports);
  console.log(`  Open pull requests: ${prExports.length}`);

  if (rejected.length > 0) {
    await writeJson(path.join(config.exportDir, "rejected.json"), rejected);
    state.rejectedExports = rejected;
    console.warn(`\nExport rejected ${rejected.length} issue(s)/PR(s) due to comment fetch failures:`);
    for (const item of rejected) {
      console.warn(`  - ${item.kind} #${item.sourceNumber}: ${item.reason}`);
    }
  } else {
    state.rejectedExports = [];
  }

  state.steps.export = rejected.length > 0 ? "failed" : "completed";
  await saveState(config.statePath, state);
  await appendLog(
    config.migrationDir,
    `Export finished: ${issueExports.length} issues, ${prExports.length} PRs, ${rejected.length} rejected`,
  );

  if (rejected.length > 0) {
    console.error(
      `\nExport completed with rejections. Fix credentials or permissions and re-run export for skipped items.`,
    );
    process.exitCode = 1;
    return;
  }

  console.log("Export complete.");
}
