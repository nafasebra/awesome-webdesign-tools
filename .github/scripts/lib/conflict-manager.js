const { createGitHubClient } = require("./github");

const LABEL = "conflicts";
const CONFLICT_AUTO_CLOSE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function createConflictManager({ token, repository }) {
  const { request } = createGitHubClient({ token, repository });

  async function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function getPR(number) {
    return request(`/pulls/${number}`);
  }

  async function getIssue(number) {
    return request(`/issues/${number}`);
  }

  async function ensureLabelExists() {
    const labels = await request("/labels?per_page=100");

    if (labels.some(label => label.name === LABEL)) {
      return;
    }

    await request("/labels", {
      method: "POST",
      body: JSON.stringify({
        name: LABEL,
        color: "D93F0B",
        description: "Pull request has merge conflicts",
      }),
    });
  }

  async function addLabel(number) {
    await ensureLabelExists();

    await request(`/issues/${number}/labels`, {
      method: "POST",
      body: JSON.stringify({
        labels: [LABEL],
      }),
    });
  }

  async function removeLabel(number) {
    await request(
      `/issues/${number}/labels/${encodeURIComponent(LABEL)}`,
      {
        method: "DELETE",
      }
    );
  }

  async function hasLabel(number) {
    const issue = await getIssue(number);

    return issue.labels.some(label => label.name === LABEL);
  }

  async function notifyContributor(number) {
    const message = `
👋 Hi! Thanks for contributing to Awesome Web Design Tools.

⚠️ Your PR currently has merge conflicts with the main branch.

🔧 Please resolve the conflicts and update your PR.

⏳ We'll automatically close PRs that remain conflicted for 7 days. You can reopen your PR after resolving the conflicts.

Thanks for contributing! 🙌
`;

    await request(`/issues/${number}/comments`, {
      method: "POST",
      body: JSON.stringify({
        body: message,
      }),
    });
  }

  async function getLabeledAt(number) {
    let latest = null;

    for (let page = 1; ; page++) {
      const events = await request(
        `/issues/${number}/timeline?per_page=100&page=${page}`
      );

      for (const event of events) {
        if (
          event.event === "labeled" &&
          event.label &&
          event.label.name === LABEL &&
          event.created_at
        ) {
          const timestamp = Date.parse(event.created_at);

          if (latest === null || timestamp > latest) {
            latest = timestamp;
          }
        }
      }

      if (events.length < 100) break;
    }

    return latest;
  }

  async function closePR(number) {
    await request(`/pulls/${number}`, {
      method: "PATCH",
      body: JSON.stringify({
        state: "closed",
      }),
    });
  }

  async function notifyAutoClosed(number) {
    const message = `
⏰ This PR has had merge conflicts for ${CONFLICT_AUTO_CLOSE_DAYS} days, so it has been closed automatically.

✅ If you'd still like to contribute, resolve the conflicts and reopen the PR, or open a new PR with your change.

Thanks for contributing! 🙌
`;

    await request(`/issues/${number}/comments`, {
      method: "POST",
      body: JSON.stringify({
        body: message,
      }),
    });
  }

  async function checkPR(number) {
    console.log(`Checking PR #${number} for conflicts...`);

    let pr;

    // GitHub sometimes needs time to calculate mergeability.
    for (let attempt = 0; attempt < 5; attempt++) {
      pr = await getPR(number);

      if (
        pr.mergeable !== null &&
        pr.mergeable_state !== "unknown"
      ) {
        break;
      }

      console.log("Mergeability unknown. Retrying...");

      await sleep(3000);
    }

    if (
      pr.mergeable === null ||
      pr.mergeable_state === "unknown"
    ) {
      console.log(`SKIPPED: PR #${number} - Unknown status`);
      return "unknown";
    }

    const alreadyLabeled = await hasLabel(number);

    if (pr.mergeable_state === "dirty") {
      if (!alreadyLabeled) {
        await addLabel(number);
        await notifyContributor(number);

        console.log(`CONFLICT: PR #${number}`);
        console.log("Label added and contributor notified.");

        return "conflicted";
      }

      const labeledAt = await getLabeledAt(number);

      if (!labeledAt) {
        console.log(
          `CONFLICT: PR #${number} - Already labeled (no label timestamp found)`
        );

        return "conflicted";
      }

      const conflictAge = Date.now() - labeledAt;
      const autoCloseAfter = CONFLICT_AUTO_CLOSE_DAYS * DAY_MS;

      if (conflictAge >= autoCloseAfter) {
        await closePR(number);
        await notifyAutoClosed(number);

        console.log(`CLOSED: PR #${number}`);
        console.log(
          `PR closed after remaining conflicted for ${CONFLICT_AUTO_CLOSE_DAYS} days.`
        );

        return "closed";
      }

      const daysLeft = Math.ceil((autoCloseAfter - conflictAge) / DAY_MS);

      console.log(
        `CONFLICT: PR #${number} - Already labeled (auto-close in ${daysLeft} day(s))`
      );

      return "conflicted";
    }

    if (alreadyLabeled) {
      await removeLabel(number);

      console.log(`RESOLVED: PR #${number}`);
      console.log("Conflict label removed.");

      return "resolved";
    }

    console.log(`PASSED: PR #${number}`);
    return "passed";
  }

  return {
    checkPR,
  };
}

module.exports = {
  LABEL,
  CONFLICT_AUTO_CLOSE_DAYS,
  createConflictManager,
};
