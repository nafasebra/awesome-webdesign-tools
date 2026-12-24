const { formatDetail } = require("./validation-summary");

const MARKER = "<!-- awesome-webdesign-tools-pr-validation -->";
const WELCOME_MARKER = "<!-- awesome-webdesign-tools-welcome -->";
const BOT_LOGIN = "github-actions[bot]";

async function request(token, repository, endpoint, options = {}) {
  const response = await fetch(
    `https://api.github.com/repos/${repository}${endpoint}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...options.headers,
      },
    }
  );

  if (!response.ok) {
    throw new Error(
      `GitHub API error: ${response.status} ${await response.text()}`
    );
  }

  if (response.status === 204) return null;

  return response.json();
}

async function getExistingComments(token, repository, prNumber, marker) {
  const comments = [];

  for (let page = 1; ; page++) {
    const data = await request(
      token,
      repository,
      `/issues/${prNumber}/comments?per_page=100&page=${page}`
    );

    comments.push(...data);

    if (data.length < 100) break;
  }

  return comments.filter(
    (comment) =>
      comment.user &&
      comment.user.login === BOT_LOGIN &&
      typeof comment.body === "string" &&
      comment.body.includes(marker)
  );
}

function formatDetails(details) {
  const items = Array.isArray(details) ? details : [details];

  return items
    .map((item) =>
      formatDetail(item)
        .replace(/\r?\n/g, " ")
        .replace(/`/g, "'")
        .trim()
    )
    .filter(Boolean);
}

function formatError(error) {
  const message =
    error && error.message ? error.message : String(error || "Unknown error");

  return formatDetails(message).join(" ") || "Unknown error";
}

function buildErrorComment(repository, error) {
  return [
    MARKER,
    "### ❌ Error",
    "",
    "PR validation could not complete.",
    "",
    `**What happened:** ${formatError(error)}`,
    "",
    `📖 See [CONTRIBUTING.md](https://github.com/${repository}/blob/HEAD/CONTRIBUTING.md) for the contribution rules.`,
  ].join("\n");
}

function buildFailureComment(repository, result) {
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const failedCount = checks.filter((check) => !check.passed).length;
  const lines = [
    MARKER,
    "### ❌ PR validation failed",
    "",
    `${failedCount} of ${checks.length} checks failed.`,
    "",
    "Thanks for contributing! Please fix the following issues and push again: 🛠️",
    "",
  ];

  for (const check of checks) {
    const status = check.passed ? "✅" : "❌";

    lines.push(`- ${status} **${check.name}** — ${check.message}`);

    if (!check.passed && check.details) {
      for (const detail of formatDetails(check.details)) {
        lines.push(`  - \`${detail}\``);
      }
    }
  }

  lines.push(
    "",
    `📖 See [CONTRIBUTING.md](https://github.com/${repository}/blob/HEAD/CONTRIBUTING.md) for the contribution rules.`
  );

  return lines.join("\n");
}

async function syncValidationComment({ token, repository, prNumber, result }) {
  if (!token || !repository || !prNumber) {
    return;
  }

  try {
    const existing = await getExistingComments(
      token,
      repository,
      prNumber,
      MARKER
    );

    if (result.passed) {
      for (const comment of existing) {
        await request(
          token,
          repository,
          `/issues/comments/${comment.id}`,
          { method: "DELETE" }
        );
      }

      return;
    }

    const body = result.error
      ? buildErrorComment(repository, result.error)
      : buildFailureComment(repository, result);

    if (existing.length > 0) {
      const [first, ...rest] = existing;

      await request(
        token,
        repository,
        `/issues/comments/${first.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ body }),
        }
      );

      for (const comment of rest) {
        await request(
          token,
          repository,
          `/issues/comments/${comment.id}`,
          { method: "DELETE" }
        );
      }

      return;
    }

    await request(token, repository, `/issues/${prNumber}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
  } catch (error) {
    console.error(`Warning: could not update PR comment: ${error.message}`);
  }
}

async function syncWelcomeComment({ token, repository, prNumber }) {
  if (!token || !repository || !prNumber) {
    return;
  }

  try {
    const existing = await getExistingComments(
      token,
      repository,
      prNumber,
      WELCOME_MARKER
    );

    if (existing.length > 0) {
      return;
    }

    const body = [
      WELCOME_MARKER,
      "Thanks for contributing! 🎉",
      "",
      `🔍 Your PR has been received and automated validation is running now. Please make sure your change follows [CONTRIBUTING.md](https://github.com/${repository}/blob/HEAD/CONTRIBUTING.md).`,
      "",
      "We'll review your PR soon. 🚀",
    ].join("\n");

    await request(token, repository, `/issues/${prNumber}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
  } catch (error) {
    console.error(`Warning: could not post welcome comment: ${error.message}`);
  }
}

module.exports = {
  syncValidationComment,
  syncWelcomeComment,
};
