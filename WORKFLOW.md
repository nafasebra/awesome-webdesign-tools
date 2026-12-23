# Workflow Documentation

This document summarizes the automated PR validation, contributor communication, and conflict management added to this repository.

## Workflow files

### `.github/workflows/pr-validation.yml`

Triggers:

- `pull_request_target` on `main` for `opened`, `synchronize`, and `reopened`
- Daily schedule at `0 7 * * *`
- Manual `workflow_dispatch`

Permissions:

- `contents: read`
- `pull-requests: read`
- `issues: write`

Jobs:

| Job | When it runs | Purpose |
| --- | --- | --- |
| `welcome-contributor` | Newly opened PRs | Posts a welcome comment for the contributor |
| `validate-incoming` | PR opened, updated, or reopened | Validates the incoming PR and comments on failures |
| `validate-existing` | Schedule or manual dispatch | Revalidates all currently open PRs |

### `.github/workflows/conflict-check.yml`

Triggers:

- `pull_request_target` for `opened`, `synchronize`, and `reopened`
- Daily schedule at `0 8 * * *`
- Manual `workflow_dispatch`

Permissions:

- `contents: read`
- `pull-requests: write`
- `issues: write`

Behavior:

- Detects PRs with merge conflicts (`mergeable_state === "dirty"`).
- Adds the `conflicts` label.
- Comments to notify the contributor.
- Removes the label when conflicts are resolved.
- Closes PRs that remain conflicted for 7 days and posts a closure notice.

## Scripts

### `.github/scripts/lib/validator.js`

Shared validation logic. Checks:

1. **Modified files** — only `README.md` may be changed.
2. **Entry format** — entries must match `- [Name](URL) - Description`.
3. **New tool count** — exactly one new tool entry per PR.
4. **No removals** — existing entries cannot be removed or replaced.
5. **Duplicate entries** — tool name and URL must not already exist.
6. **Category placement** — entry must be under a valid category section.
7. **Alphabetical order** — entry must be alphabetically placed within its section.
8. **Link quality** — no URL shorteners, tracking parameters, or affiliate parameters.

### `.github/scripts/lib/pr-comment.js`

GitHub comment helpers:

- `syncValidationComment()` — posts/updates the validation failure comment using a hidden marker; deletes the old failure comment when validation passes.
- `syncWelcomeComment()` — posts a welcome comment once when a PR is opened.
- Paginates through comments to find existing bot comments without duplicating them.
- Matches only comments from `github-actions[bot]` containing the relevant hidden marker.

### `.github/scripts/validate-pr.js`

- Runs the validator against `BASE_SHA` and `HEAD_SHA`.
- Prints each check result.
- Updates the PR comment with failure details.
- Exits with code `1` when validation fails.

### `.github/scripts/validate-all-prs.js`

- Fetches all open PRs from the GitHub API.
- Fetches each PR's head and base commits locally.
- Validates every PR using the shared validator.
- Updates or clears validation comments on each PR.
- Prints a summary and exits non-zero if any PR fails.

### `.github/scripts/welcome-pr.js`

- Posts the welcome comment for newly opened PRs.

### `.github/scripts/check-conflicts.js`

- Checks PR mergeability with retries for unknown states.
- Labels conflicted PRs and notifies contributors.
- Reads the label timestamp from the PR timeline to determine conflict age.
- Auto-closes conflicted PRs after 7 days and notifies the contributor.
- Removes the conflict label once conflicts are resolved.

## Bot comment messages

### Welcome comment

- Includes a link to `CONTRIBUTING.md`.
- Notes that automated validation is running.
- Uses light emojis (`🎉`, `🔍`, `🚀`).

### Validation failure comment

- Lists failed checks and details.
- Links to `CONTRIBUTING.md`.
- Uses light emojis (`❌`, `🛠️`, `📖`).

### Conflict comments

- Notifies contributors about unresolved merge conflicts.
- States the 7-day auto-close policy.
- Posts a closure message when auto-closed.
- Uses light emojis (`👋`, `⚠️`, `🔧`, `⏳`, `🙌`, `⏰`, `✅`).

## Documentation updates

- `CONTRIBUTING.md` now documents:
  - Valid category placement
  - Alphabetical ordering
  - Clean official links without shorteners or tracking parameters
  - Automatic PR comments when checks fail

## Commit history

| Commit | Description |
| --- | --- |
| `30a0695` | Add PR validation and conflict management workflows |
| `89a0cbd` | Welcome contributors on new pull requests |

## Uncommitted changes at time of writing

- Emoji additions to bot comment descriptions in `.github/scripts/lib/pr-comment.js` and `.github/scripts/check-conflicts.js`.
- This `WORKFLOW.md` file.
