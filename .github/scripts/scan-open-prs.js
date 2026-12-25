const { execFileSync } = require("child_process");
const { validatePR } = require("./lib/validator");
const { syncValidationComment } = require("./lib/pr-comment");
const {
  getErrorMessage,
  formatDetail,
  appendStepSummary,
} = require("./lib/validation-summary");
const { createGitHubClient } = require("./lib/github");
const { createConflictManager } = require("./lib/conflict-manager");

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;

if (!token || !repository) {
  console.error("Missing GitHub environment variables.");
  process.exit(1);
}

const client = createGitHubClient({ token, repository });
const conflictManager = createConflictManager({ token, repository });

function git(args) {
  execFileSync("git", args, {
    stdio: ["ignore", "ignore", "pipe"],
  });
}

function ensureCommit(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`]);
  } catch {
    git(["fetch", "--no-tags", "origin", sha]);
  }
}

function describeFailures(checks) {
  return checks
    .filter((check) => !check.passed)
    .map((check) => {
      let text = `${check.name}: ${check.message}`;

      if (check.details) {
        const details = Array.isArray(check.details)
          ? check.details
          : [check.details];
        const cleaned = details
          .map((detail) => formatDetail(detail).replace(/\r?\n/g, " ").trim())
          .filter(Boolean);

        if (cleaned.length > 0) {
          text += ` (${cleaned.join("; ")})`;
        }
      }

      return text;
    });
}

async function validateOpenPR(pr) {
  const number = pr.number;
  const base = pr.base.sha;
  const head = pr.head.sha;

  try {
    // Fetch the PR source branch.
    git([
      "fetch",
      "--no-tags",
      "origin",
      `+refs/pull/${number}/head:refs/remotes/pr/${number}`,
    ]);

    // Ensure the base commit is available locally.
    git([
      "fetch",
      "--no-tags",
      "origin",
      `+refs/heads/${pr.base.ref}:refs/remotes/base/${number}`,
    ]);

    ensureCommit(head);
    ensureCommit(base);

    const result = validatePR(base, head);
    const reasons = describeFailures(result.checks);

    if (reasons.length > 0) {
      console.log(`\nPR #${number} failed validation:`);

      for (const reason of reasons) {
        console.log(`  - ${reason}`);
      }
    }

    await syncValidationComment({
      token,
      repository,
      prNumber: number,
      result,
      author: pr.user && pr.user.login,
    });

    return {
      passed: result.passed,
      reasons,
    };
  } catch (error) {
    const message = getErrorMessage(error);

    console.error(`PR #${number} validation error: ${message}`);

    await syncValidationComment({
      token,
      repository,
      prNumber: number,
      result: {
        passed: false,
        checks: [],
        error: message,
      },
      author: pr.user && pr.user.login,
    });

    return {
      passed: false,
      error: message,
    };
  }
}

async function main() {
  console.log("Fetching open PRs...\n");

  const prs = await client.getOpenPRs();

  console.log(`Found ${prs.length} open PRs.\n`);

  const validationResults = [];
  const conflictSummary = {
    passed: 0,
    conflicted: 0,
    resolved: 0,
    closed: 0,
    unknown: 0,
    errors: 0,
  };

  for (const pr of prs) {
    const number = pr.number;

    console.log(`\n--- PR #${number} ---`);

    const validation = await validateOpenPR(pr);
    validationResults.push({ number, ...validation });

    try {
      const result = await conflictManager.checkPR(number);

      conflictSummary[result]++;
    } catch (error) {
      console.error(
        `PR #${number} conflict check error: ${getErrorMessage(error)}`
      );

      conflictSummary.errors++;
    }
  }

  const passed = validationResults.filter((r) => r.passed && !r.error);
  const failed = validationResults.filter((r) => !r.passed && !r.error);
  const errors = validationResults.filter((r) => r.error);

  console.log("\n================================");
  console.log("OPEN PR SCAN SUMMARY");
  console.log("================================");

  console.log(`Total: ${validationResults.length}`);
  console.log(`Validation passed: ${passed.length}`);
  console.log(`Validation failed: ${failed.length}`);
  console.log(`Validation errors: ${errors.length}`);
  console.log("Conflict results:");
  console.table(conflictSummary);

  if (failed.length > 0) {
    console.log("\nFailed PRs:");

    for (const pr of failed) {
      console.log(`#${pr.number}: ${pr.reasons.join(" | ")}`);
    }
  }

  if (errors.length > 0) {
    console.log("\nPRs with validation errors:");

    for (const pr of errors) {
      console.log(`#${pr.number}: ${pr.error}`);
    }
  }

  const summary = [
    "## Open PR Scan Summary",
    "",
    "### Validation",
    "",
    `- Total: ${validationResults.length}`,
    `- Passed: ${passed.length}`,
    `- Failed: ${failed.length}`,
    `- Errors: ${errors.length}`,
  ];

  if (failed.length > 0) {
    summary.push("", "### Failed PRs", "");

    for (const pr of failed) {
      summary.push(`- #${pr.number}: ${pr.reasons.join(" | ")}`);
    }
  }

  if (errors.length > 0) {
    summary.push("", "### Validation Errors", "");

    for (const pr of errors) {
      summary.push(`- #${pr.number}: ${pr.error}`);
    }
  }

  summary.push(
    "",
    "### Conflicts",
    "",
    `- Passed: ${conflictSummary.passed}`,
    `- Conflicted: ${conflictSummary.conflicted}`,
    `- Resolved: ${conflictSummary.resolved}`,
    `- Closed: ${conflictSummary.closed}`,
    `- Unknown: ${conflictSummary.unknown}`,
    `- Errors: ${conflictSummary.errors}`
  );

  appendStepSummary(summary.join("\n"));

  if (failed.length > 0 || errors.length > 0 || conflictSummary.errors > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
