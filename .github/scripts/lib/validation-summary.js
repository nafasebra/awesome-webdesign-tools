const fs = require("fs");

function getErrorMessage(error) {
  if (error && error.message) return String(error.message);
  if (typeof error === "string") return error;
  return "Unknown error";
}

function formatDetail(detail) {
  if (detail && typeof detail === "object") {
    if (typeof detail.name === "string" && typeof detail.url === "string") {
      return `${detail.name} (${detail.url})`;
    }

    try {
      return JSON.stringify(detail);
    } catch {
      return String(detail);
    }
  }

  return String(detail);
}

function formatResult(result, heading = "###") {
  if (result.error) {
    return [
      `${heading} Error`,
      "",
      `Validation could not complete: ${getErrorMessage(result.error)}`,
    ].join("\n");
  }

  const checks = Array.isArray(result.checks) ? result.checks : [];
  const passedCount = checks.filter((check) => check.passed).length;
  const status = result.passed ? "Passed" : "Failed";
  const lines = [
    `${heading} ${status}: ${passedCount}/${checks.length} checks passed`,
    "",
  ];

  for (const check of checks) {
    lines.push(
      `- [${check.passed ? "PASS" : "FAIL"}] **${check.name}** — ${check.message}`
    );

    if (!check.passed && check.details) {
      const details = Array.isArray(check.details)
        ? check.details
        : [check.details];

      for (const detail of details) {
        lines.push(`  - ${formatDetail(detail).replace(/\r?\n/g, " ").trim()}`);
      }
    }
  }

  return lines.join("\n");
}

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;

  if (!summaryPath || !markdown) return;

  fs.appendFileSync(summaryPath, `${markdown.trim()}\n`, "utf8");
}

module.exports = {
  getErrorMessage,
  formatDetail,
  formatResult,
  appendStepSummary,
};
