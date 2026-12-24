const { validatePR } = require("./lib/validator");
const { syncValidationComment } = require("./lib/pr-comment");
const {
  getErrorMessage,
  formatResult,
  appendStepSummary,
} = require("./lib/validation-summary");

const base = process.env.BASE_SHA;
const head = process.env.HEAD_SHA;
const author = process.env.PR_AUTHOR;

if (!base || !head) {
  console.error("Missing BASE_SHA or HEAD_SHA.");
  process.exit(1);
}

async function main() {
  console.log("Starting PR validation...\n");

  try {
    const result = validatePR(base, head);

    for (const check of result.checks) {
      const status = check.passed ? "PASS" : "FAIL";

      console.log(`[${status}] ${check.name}`);
      console.log(`  ${check.message}`);

      if (check.details) {
        console.log("  Details:", check.details);
      }

      console.log();
    }

    const passedCount = result.checks.filter((check) => check.passed).length;

    await syncValidationComment({
      token: process.env.GITHUB_TOKEN,
      repository: process.env.GITHUB_REPOSITORY,
      prNumber: process.env.PR_NUMBER,
      result,
      author,
    });

    appendStepSummary(formatResult(result, "## PR Validation"));

    if (!result.passed) {
      console.error(
        `PR validation failed: ${passedCount}/${result.checks.length} checks passed.`
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      `PR validation passed: ${passedCount}/${result.checks.length} checks passed.`
    );
  } catch (error) {
    const message = getErrorMessage(error);
    const result = {
      passed: false,
      checks: [],
      error: message,
    };

    console.error(`Error: ${message}`);

    await syncValidationComment({
      token: process.env.GITHUB_TOKEN,
      repository: process.env.GITHUB_REPOSITORY,
      prNumber: process.env.PR_NUMBER,
      result,
      author,
    });

    appendStepSummary(formatResult(result, "## PR Validation"));

    process.exitCode = 1;
  }
}

main();
