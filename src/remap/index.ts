import { access, readFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.js";
import {
  isNullSha,
  parseCommitMap,
  remapSha,
  remapTextShas,
} from "../remap/commitMap.js";
import { appendLog, getOrCreateState, saveState } from "../state/migrationState.js";
import {
  readJson,
  writeJson,
  type CommentExport,
  type IssueExport,
  type PullRequestExport,
  type ReviewCommentExport,
} from "../types.js";

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function remapComments(comments: CommentExport[], map: Map<string, string>): CommentExport[] {
  return comments.map((c) => ({
    ...c,
    body: remapTextShas(c.body, map),
  }));
}

function remapReviewComments(
  comments: ReviewCommentExport[],
  map: Map<string, string>,
): ReviewCommentExport[] {
  return comments.map((c) => ({
    ...c,
    body: remapTextShas(c.body, map),
    commit_id: remapSha(c.commit_id, map) ?? c.commit_id,
    original_commit_id: c.original_commit_id
      ? (remapSha(c.original_commit_id, map) ?? c.original_commit_id)
      : undefined,
  }));
}

export async function runRemap(config: Config): Promise<void> {
  const state = await getOrCreateState(config.statePath, config.sourceFullName, config.targetFullName);

  if (!(await fileExists(config.commitMapPath))) {
    console.log("No commit-map found; skipping remap.");
    state.steps.remap = "skipped";
    await saveState(config.statePath, state);
    return;
  }

  const mapContent = await readFile(config.commitMapPath, "utf8");
  const commitMap = parseCommitMap(mapContent);
  console.log(`Loaded commit-map with ${commitMap.size} entries`);

  const issuesPath = path.join(config.exportDir, "issues.json");
  const prsPath = path.join(config.exportDir, "pull-requests.json");

  if (await fileExists(issuesPath)) {
    const issues = await readJson<IssueExport[]>(issuesPath);
    const remapped = issues.map((issue) => ({
      ...issue,
      body: remapTextShas(issue.body, commitMap),
      comments: remapComments(issue.comments, commitMap),
    }));
    await writeJson(issuesPath, remapped);
    console.log(`  Remapped ${remapped.length} issues`);
  }

  if (await fileExists(prsPath)) {
    const prs = await readJson<PullRequestExport[]>(prsPath);
    const remapped = prs.map((pr) => {
      const headSha = remapSha(pr.head.sha, commitMap) ?? pr.head.sha;
      const baseSha = remapSha(pr.base.sha, commitMap) ?? pr.base.sha;

      if (isNullSha(headSha) || isNullSha(baseSha)) {
        state.blockedPullRequests.push({
          sourceNumber: pr.number,
          reason: isNullSha(headSha)
            ? "Head commit was removed by history rewrite"
            : "Base commit was removed by history rewrite",
        });
      }

      return {
        ...pr,
        body: remapTextShas(pr.body, commitMap),
        head: { ...pr.head, sha: headSha },
        base: { ...pr.base, sha: baseSha },
        comments: remapComments(pr.comments, commitMap),
        reviewComments: remapReviewComments(pr.reviewComments, commitMap),
        reviews: pr.reviews.map((r) => ({
          ...r,
          body: remapTextShas(r.body, commitMap),
        })),
      };
    });
    await writeJson(prsPath, remapped);
    console.log(`  Remapped ${remapped.length} pull requests`);
    if (state.blockedPullRequests.length > 0) {
      console.warn(
        `  ${state.blockedPullRequests.length} PR(s) blocked due to removed commits`,
      );
    }
  }

  state.steps.remap = "completed";
  await saveState(config.statePath, state);
  await appendLog(config.migrationDir, "Remap completed");
  console.log("Remap complete.");
}
