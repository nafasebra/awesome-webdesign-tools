const { syncWelcomeComment } = require("./lib/pr-comment");

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const prNumber = process.env.PR_NUMBER;
const author = process.env.PR_AUTHOR;

async function main() {
  if (!token || !repository || !prNumber) {
    console.error("Missing GITHUB_TOKEN, GITHUB_REPOSITORY, or PR_NUMBER.");
    process.exit(1);
  }

  await syncWelcomeComment({
    token,
    repository,
    prNumber,
    author,
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
