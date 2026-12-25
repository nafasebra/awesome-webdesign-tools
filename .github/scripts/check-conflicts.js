const { createGitHubClient } = require("./lib/github");
const { createConflictManager } = require("./lib/conflict-manager");

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const prNumber = process.env.PR_NUMBER;

async function main() {
  if (!token || !repository) {
    throw new Error("Missing GitHub environment variables.");
  }

  const client = createGitHubClient({ token, repository });
  const conflictManager = createConflictManager({ token, repository });

  let prs;

  if (prNumber) {
    prs = [{ number: Number(prNumber) }];
  } else {
    prs = await client.getOpenPRs();
  }

  console.log(`Found ${prs.length} PRs.\n`);

  const summary = {
    passed: 0,
    conflicted: 0,
    resolved: 0,
    closed: 0,
    unknown: 0,
    errors: 0,
  };

  for (const pr of prs) {
    try {
      const result = await conflictManager.checkPR(pr.number);

      summary[result]++;
    } catch (error) {
      console.error(`ERROR: PR #${pr.number}`);
      console.error(error.message);

      summary.errors++;
    }
  }

  console.log("\n========== SUMMARY ==========");
  console.table(summary);

  if (summary.errors > 0) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
