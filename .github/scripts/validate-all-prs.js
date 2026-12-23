const { execFileSync } = require("child_process");
const { validatePR } = require("./lib/validator");
const { syncValidationComment } = require("./lib/pr-comment");
const {
  getErrorMessage,
  appendStepSummary,
} = require("./lib/validation-summary");

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;

if (!token || !repository) {
  console.error("Missing GitHub environment variables.");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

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

async function getOpenPRs() {
  const prs = [];

  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/pulls?state=open&per_page=100&page=${page}`,
      { headers }
    );

    if (!response.ok) {
      throw new Error(
        `GitHub API error: ${response.status}`
      );
    }

    const data = await response.json();

    prs.push(...data);

    if (data.length < 100) break;
  }

  return prs;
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
          .map((detail) => String(detail).replace(/\r?\n/g, " ").trim())
          .filter(Boolean);

        if (cleaned.length > 0) {
          text += ` (${cleaned.join("; ")})`;
        }
      }

      return text;
    });
}

async function main() {
  console.log("Fetching open PRs...\n");

  const prs = await getOpenPRs();

  console.log(`Found ${prs.length} open PRs.\n`);

  const results = [];

  for (const pr of prs) {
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
        console.log(`\nPR #${number} failed:`);

        for (const reason of reasons) {
          console.log(`  - ${reason}`);
        }
      }

      await syncValidationComment({
        token,
        repository,
        prNumber: number,
        result,
      });

      results.push({
        number,
        passed: result.passed,
        reasons,
      });

    } catch (error) {
      const message = getErrorMessage(error);

      console.error(`PR #${number} error: ${message}`);

      await syncValidationComment({
        token,
        repository,
        prNumber: number,
        result: {
          passed: false,
          checks: [],
          error: message,
        },
      });

      results.push({
        number,
        passed: false,
        error: message,
      });
    }
  }

  const passed = results.filter((r) => r.passed && !r.error);
  const failed = results.filter((r) => !r.passed && !r.error);
  const errors = results.filter((r) => r.error);

  console.log("\n================================");
  console.log("VALIDATION SUMMARY");
  console.log("================================");

  console.log(`Total: ${results.length}`);
  console.log(`Passed: ${passed.length}`);
  console.log(`Failed: ${failed.length}`);
  console.log(`Errors: ${errors.length}`);

  if (failed.length > 0) {
    console.log("\nFailed PRs:");

    for (const pr of failed) {
      console.log(`#${pr.number}: ${pr.reasons.join(" | ")}`);
    }
  }

  if (errors.length > 0) {
    console.log("\nPRs with errors:");

    for (const pr of errors) {
      console.log(`#${pr.number}: ${pr.error}`);
    }
  }

  const summary = [
    "## PR Validation Summary",
    "",
    `- Total: ${results.length}`,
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
    summary.push("", "### Errors", "");

    for (const pr of errors) {
      summary.push(`- #${pr.number}: ${pr.error}`);
    }
  }

  appendStepSummary(summary.join("\n"));

  if (failed.length > 0 || errors.length > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});