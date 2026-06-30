import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface LabelExport {
  name: string;
  color: string | null;
  description: string | null;
}

export interface MilestoneExport {
  id: number;
  number: number;
  title: string;
  description: string | null;
  state: string;
  due_on: string | null;
}

export interface UserRef {
  login: string;
}

export interface CommentExport {
  id: number;
  body: string | null;
  user: UserRef | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewCommentExport {
  id: number;
  body: string | null;
  user: UserRef | null;
  created_at: string;
  path: string;
  commit_id: string;
  original_commit_id?: string;
  line: number | null;
  side: string | null;
  start_line: number | null;
}

export interface ReviewExport {
  id: number;
  body: string | null;
  user: UserRef | null;
  state: string;
  submitted_at: string | null;
}

export interface IssueExport {
  number: number;
  title: string;
  body: string | null;
  state: string;
  user: UserRef | null;
  created_at: string;
  updated_at: string;
  labels: Array<{ name: string }>;
  milestone: { number: number; title: string } | null;
  assignees: UserRef[];
  comments: CommentExport[];
  isPullRequest: false;
}

export interface PullRequestExport {
  number: number;
  title: string;
  body: string | null;
  state: string;
  user: UserRef | null;
  created_at: string;
  updated_at: string;
  labels: Array<{ name: string }>;
  milestone: { number: number; title: string } | null;
  assignees: UserRef[];
  head: {
    ref: string;
    sha: string;
    repo: { full_name: string } | null;
  };
  base: {
    ref: string;
    sha: string;
  };
  comments: CommentExport[];
  reviewComments: ReviewCommentExport[];
  reviews: ReviewExport[];
  isPullRequest: true;
}

export type ItemExport = IssueExport | PullRequestExport;

export interface IssueMapping {
  sourceNumber: number;
  targetNumber: number;
  kind: "issue" | "pull_request";
  status: "completed" | "failed" | "blocked" | "pending";
  error?: string;
  commentsImported?: number;
  reviewCommentsImported?: number;
}

export interface MigrationState {
  version: 1;
  source: string;
  target: string;
  steps: {
    export: "pending" | "completed" | "failed";
    git: "pending" | "completed" | "failed";
    remap: "pending" | "completed" | "skipped" | "failed";
    import: "pending" | "completed" | "failed";
  };
  labelMap: Record<string, string>;
  milestoneMap: Record<string, number>;
  issues: Record<string, IssueMapping>;
  blockedPullRequests: Array<{ sourceNumber: number; reason: string }>;
  rejectedExports: Array<{
    sourceNumber: number;
    kind: "issue" | "pull_request";
    reason: string;
  }>;
}

export function createEmptyState(source: string, target: string): MigrationState {
  return {
    version: 1,
    source,
    target,
    steps: {
      export: "pending",
      git: "pending",
      remap: "pending",
      import: "pending",
    },
    labelMap: {},
    milestoneMap: {},
    issues: {},
    blockedPullRequests: [],
    rejectedExports: [],
  };
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

export async function readJson<T>(filePath: string): Promise<T> {
  const content = await readFile(filePath, "utf8");
  return JSON.parse(content) as T;
}

export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
