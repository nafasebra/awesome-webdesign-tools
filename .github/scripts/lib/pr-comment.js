const { formatDetail } = require("./validation-summary");

const MARKER = "<!-- awesome-webdesign-tools-pr-validation -->";
const PASSED_MARKER = "<!-- awesome-webdesign-tools-pr-passed -->";
const WELCOME_MARKER = "<!-- awesome-webdesign-tools-welcome -->";
const PASSED_LABEL = "passed";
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

function authorMention(author) {
  if (!author) return "";
  const login = String(author).replace(/^@+/, "").trim();
  return login ? `@${login}` : "";
}

function buildErrorComment(repository, error, author) {
  const mention = authorMention(author);

  return [
    MARKER,
    "### ❌ Error",
    "",
    `${mention ? `${mention} ` : ""}PR validation could not complete.`,
    "",
    `**What happened:** ${formatError(error)}`,
    "",
    `📖 See [CONTRIBUTING.md](https://github.com/${repository}/blob/HEAD/CONTRIBUTING.md) for the contribution rules.`,
  ].join("\n");
}

function buildFailureComment(repository, result, author) {
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const failedCount = checks.filter((check) => !check.passed).length;
  const mention = authorMention(author);
  const lines = [
    MARKER,
    "### ❌ PR validation failed",
    "",
    `${failedCount} of ${checks.length} checks failed.`,
    "",
    `Thanks for contributing${mention ? `, ${mention}` : ""}! Please fix the following issues and push again: 🛠️`,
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

async function addPassedLabel(token, repository, prNumber) {
  const addLabel = () =>
    request(token, repository, `/issues/${prNumber}/labels`, {
      method: "POST",
      body: JSON.stringify({ labels: [PASSED_LABEL] }),
    });

  try {
    await addLabel();
  } catch {
    try {
      await request(token, repository, "/labels", {
        method: "POST",
        body: JSON.stringify({
          name: PASSED_LABEL,
          color: "0e8a16",
          description: "All PR validation checks passed",
        }),
      });
    } catch {
      // Label already exists.
    }

    await addLabel();
  }
}

async function removePassedLabel(token, repository, prNumber) {
  try {
    await request(
      token,
      repository,
      `/issues/${prNumber}/labels/${encodeURIComponent(PASSED_LABEL)}`,
      { method: "DELETE" }
    );
  } catch {
    // Label is not present.
  }
}

async function syncPassedComment({ token, repository, prNumber, author }) {
  const existing = await getExistingComments(
    token,
    repository,
    prNumber,
    PASSED_MARKER
  );

  if (existing.length > 0) {
    return;
  }

  const mention = authorMention(author);
  const body = [
    PASSED_MARKER,
    "### ✅ PR validation passed",
    "",
    `Congratulations${mention ? `, ${mention}` : ""}! 🎉 All validation checks passed. A maintainer will review your PR soon.`,
  ].join("\n");

  await request(token, repository, `/issues/${prNumber}/comments`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

async function syncValidationComment({
  token,
  repository,
  prNumber,
  result,
  author,
}) {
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

      try {
        await addPassedLabel(token, repository, prNumber);
      } catch (error) {
        console.error(`Warning: could not add passed label: ${error.message}`);
      }

      await syncPassedComment({ token, repository, prNumber, author });

      return;
    }

    await removePassedLabel(token, repository, prNumber);

    const body = result.error
      ? buildErrorComment(repository, result.error, author)
      : buildFailureComment(repository, result, author);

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

async function syncWelcomeComment({
  token,
  repository,
  prNumber,
  author,
}) {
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

    const mention = authorMention(author);
    const body = [
      WELCOME_MARKER,
      `Thanks for contributing${mention ? `, ${mention}` : ""}! 🎉`,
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
