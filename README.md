# GitHub Repo Revival Migration Tool

Migrate an archived or inactive GitHub repository into a new organization or repository you control — including **git history**, **open issues**, **open pull requests**, and their **comments**. No write access to the source repo is required.

Forking does not copy issues or pull requests. Native GitHub issue transfer requires write access on the source. This tool uses read-only API access and a git mirror clone instead.

## Use case

Revive an open-source project that was archived or abandoned:

1. Mirror the git history to your new repo
2. Optionally rewrite history (remove large files, secrets) with `git-filter-repo`
3. Export and import open issues and PRs with comment threads
4. Recreate real open PRs on the target using migrated branch refs

## Prerequisites

- **Node.js 20+**
- **git**
- **git-filter-repo** (optional — only needed for history rewrite)
- **GitHub personal access token** on the **target** repository:
  - **Classic PAT**: `repo` scope; add **`workflow`** scope if the source repo has `.github/workflows` (required to push branches that touch Actions files)
  - **Fine-grained PAT**: **Contents: Read and write**; add **Workflows: Read and write** when migrating repos with GitHub Actions
  - Set as `TARGET_TOKEN` (or `GITHUB_TOKEN` if shared)
  - For public source repos, the same token is usually enough for read access
  - Generate with `gh auth token` if you use GitHub CLI

## Quick start

```bash
git clone https://github.com/openng-foundation/github-repo-migration.git
cd github-repo-migration
npm install
cp .env.example .env
# Edit .env with your source/target repos and token
npm run build
npm run doctor
```

## Configuration

Copy `.env.example` to `.env`:

```env
GITHUB_TOKEN=ghp_...
SOURCE_OWNER=original-org
SOURCE_REPO=archived-project
TARGET_OWNER=your-org
TARGET_REPO=revived-project
MIGRATION_DIR=.migration
GIT_FILTER_REPO_ARGS=          # e.g. --strip-blobs-bigger-than 99M
DRY_RUN=false
API_WRITE_DELAY_MS=1000
```

For a private source repo, you can set `SOURCE_TOKEN` separately.

Create an **empty target repository** on GitHub before migrating. Enable Issues and Pull Requests in the target repo settings.

## Migration steps

Run each step in order, or use the all-in-one command:

| Step | Command | What it does |
|------|---------|--------------|
| 0 | `npm run doctor` | Verify Node, git, token identity, API permissions, and git HTTPS auth |
| 1 | `npm run migrate:export` | Export open issues/PRs, labels, milestones, comments to `.migration/export/` |
| 2 | `npm run migrate:git` | Mirror clone source, optional rewrite, push to target, fetch PR head refs |
| 3 | `npm run migrate:remap` | Apply `commit-map` after history rewrite (auto-skipped if no rewrite) |
| 4 | `npm run migrate:import` | Create labels, issues, PRs, and comments on target |

**Full pipeline:**

```bash
npm run migrate:all
```

Each step is **resumable**. Progress is stored in `.migration/state.json`. Re-run a failed step to continue where you left off.

### History rewrite (optional)

Install [git-filter-repo](https://github.com/newren/git-filter-repo), then set args in `.env`:

```env
GIT_FILTER_REPO_ARGS=--strip-blobs-bigger-than 99M
```

Or pass `--rewrite` to force rewrite:

```bash
node dist/cli.js git --rewrite
```

After rewrite, `npm run migrate:remap` updates commit SHAs in exported metadata before import.

### Dry run

Preview without writing to GitHub:

```bash
DRY_RUN=true npm run migrate:import
# or
node dist/cli.js all --dry-run
```

### Single issue/PR

```bash
node dist/cli.js export --issue 42
node dist/cli.js import --issue 42
```

## Workspace layout

```
.migration/
  state.json           # Resume state and issue number mapping
  export/
    issues.json
    pull-requests.json
    labels.json
    milestones.json
  git/
    source.git/        # Bare mirror clone
    commit-map         # From git-filter-repo (if rewrite ran)
  logs/
    migration.log
```

## How open PRs are recreated

1. Export captures PR metadata (title, body, head/base SHAs, comments, reviews)
2. Git phase fetches `refs/pull/N/head` from source into `migrate/pr-N-head` branches (normal branches, not hidden `refs/pull/*`)
3. Before push, hidden `refs/pull/*` refs from the mirror clone are removed — GitHub rejects pushing them
4. Import creates `migrate/pr-N-base` at the remapped base SHA
5. A real pull request is opened on the target between these branches

PRs whose commits were removed by history rewrite are marked **blocked** in state and skipped.

## Limitations

| Area | Limitation |
|------|------------|
| Issue/PR numbers | Change on target; cross-references are rewritten where possible |
| Comment metadata | Original author and timestamp cannot be set via API; attribution is added to bodies |
| Scope | **Open** issues and PRs only (closed items are not migrated) |
| PR reviews / CI | Review summaries are imported as comments; inline review comments are best-effort |
| GitHub Actions / workflows | Pushing branches that touch `.github/workflows` requires `workflow` scope on `TARGET_TOKEN`; failed PR branches are skipped |
| Assignees | Not assigned on target if users are not org members |
| Projects, wiki, releases, Actions | Not included in v1 |
| Rate limits | Large repos may take hours; increase `API_WRITE_DELAY_MS` if needed |

## Legal and community notes

When reviving an open-source project:

- Respect the original project's **license**
- Credit the original project and authors in your README
- Link to the upstream repository for historical context
- Consider reaching out to original maintainers if possible

## Notifications

By default, **`SUPPRESS_MENTIONS=true`** wraps `@username` in backticks in imported bodies and comments so GitHub does **not** send mention notifications to those users. Migration attribution footers always use backtick-wrapped handles.

Set `SUPPRESS_MENTIONS=false` in `.env` if you intentionally want live `@mentions` to notify users.

Importing issues and comments will still notify **target repo watchers/subscribers**. Consider temporarily unsubscribing from the target repo during import.

Team mentions (`@org/team`) are best-effort; some may still notify.

## Development

```bash
npm install
npm run build
npm test
```

## CLI reference

```
github-repo-migration doctor
github-repo-migration export [--issue N]
github-repo-migration git [--rewrite] [--skip-rewrite]
github-repo-migration remap
github-repo-migration import [--issue N]
github-repo-migration all [--dry-run] [--skip-git] [--rewrite] [--skip-rewrite]
```

## Post-migration checklist

- [ ] Verify open issues and PRs on the target
- [ ] Update README with attribution and revival notice
- [ ] Set default branch if needed
- [ ] Configure branch protection and CI
- [ ] Announce the revival to the community

## License

MIT — see [LICENSE](LICENSE).
