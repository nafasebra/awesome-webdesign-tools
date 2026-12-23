const { validatePR } = require("./lib/validator");
const { syncValidationComment } = require("./lib/pr-comment");

const base = process.env.BASE_SHA;
const head = process.env.HEAD_SHA;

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

    await syncValidationComment({
      token: process.env.GITHUB_TOKEN,
      repository: process.env.GITHUB_REPOSITORY,
      prNumber: process.env.PR_NUMBER,
      result,
    });

    if (!result.passed) {
      console.error("PR validation failed.");
      process.exitCode = 1;
      return;
    }

    console.log("PR validation passed!");
  } catch (error) {
    console.error("Validation error:", error.message);
    process.exitCode = 1;
  }
}

main();
