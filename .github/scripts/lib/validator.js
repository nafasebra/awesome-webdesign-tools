const { execFileSync } = require("child_process");

const ENTRY_PATTERN =
  /^\s*[-*]\s+\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)\s+-\s+(.+)$/;

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

const ANY_LINK_PATTERN =
  /^\s*[-*]\s+\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/;

const LIST_ITEM_PATTERN = /^\s*[-*]\s+/;

const SECTION_HEADING_PATTERN = /^##\s+(.+?)\s*$/;

const CATEGORIES = [
  "Icons",
  "Colors",
  "Designs",
  "Shape makers",
  "Fonts",
  "Layouts",
  "CSS loaders",
  "Utils",
  "Learning",
  "Good for you",
  "Components UI",
  "AI",
];

const SHORTENER_HOSTS = [
  "bit.ly",
  "bitly.com",
  "tinyurl.com",
  "goo.gl",
  "t.co",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "shorturl.at",
  "rb.gy",
  "tiny.cc",
  "lnkd.in",
  "t.ly",
  "s.id",
];

const TRACKING_PARAMS = [
  "aff",
  "aff_id",
  "affiliate",
  "fbclid",
  "gclid",
  "ref_src",
  "via",
];

function git(args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function getChangedFiles(base, head) {
  const output = git([
    "diff",
    "--name-only",
    `${base}...${head}`,
  ]);

  return output.split("\n").filter(Boolean);
}

function getReadmeDiff(base, head) {
  return git([
    "diff",
    "--unified=0",
    `${base}...${head}`,
    "--",
    "README.md",
  ]);
}

function getDiffEntries(base, head) {
  const diff = getReadmeDiff(base, head);

  const addedEntries = [];
  const invalidAdded = [];
  const removedEntries = [];

  for (const rawLine of diff.split("\n")) {
    const line = rawLine.replace(/\r$/, "");

    if (line.startsWith("+++") || line.startsWith("---")) continue;

    if (line.startsWith("+")) {
      const content = line.slice(1);
      const match = content.match(ENTRY_PATTERN);

      if (match) {
        addedEntries.push({
          name: match[1].trim(),
          url: match[2].trim(),
          description: match[3].trim(),
        });
        continue;
      }

      if (LIST_ITEM_PATTERN.test(content)) {
        invalidAdded.push(content.trim());
      }

      continue;
    }

    if (line.startsWith("-")) {
      const content = line.slice(1);

      if (LIST_ITEM_PATTERN.test(content)) {
        const match = content.match(ENTRY_PATTERN);

        if (match) {
          removedEntries.push({
            name: match[1].trim(),
            url: match[2].trim(),
            description: match[3].trim(),
            raw: content.trim(),
          });
        } else {
          removedEntries.push({
            raw: content.trim(),
          });
        }
      }
    }
  }

  return {
    addedEntries,
    invalidAdded,
    removedEntries,
  };
}

function getExistingEntries(base) {
  let content;

  try {
    content = git(["show", `${base}:README.md`]);
  } catch {
    return [];
  }

  const entries = [];

  for (const rawLine of content.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const match = line.match(ANY_LINK_PATTERN);

    if (match) {
      entries.push({
        name: match[1].trim(),
        url: match[2].trim(),
      });
    }
  }

  return entries;
}

function normalizeUrl(url) {
  return url.trim().toLowerCase().replace(/\/+$/, "");
}

function pairUpdates(addedEntries, removedEntries) {
  const matchedAdded = new Set();
  const matchedRemoved = new Set();
  const updates = [];

  for (
    let removedIndex = 0;
    removedIndex < removedEntries.length;
    removedIndex++
  ) {
    const removed = removedEntries[removedIndex];

    if (!removed.url) continue;

    const addedIndex = addedEntries.findIndex(
      (entry, index) =>
        !matchedAdded.has(index) &&
        normalizeUrl(entry.url) === normalizeUrl(removed.url)
    );

    if (addedIndex === -1) continue;

    matchedAdded.add(addedIndex);
    matchedRemoved.add(removedIndex);

    updates.push({
      before: removed,
      after: addedEntries[addedIndex],
    });
  }

  return {
    updates,
    newEntries: addedEntries.filter((_, index) => !matchedAdded.has(index)),
    unpairedRemovals: removedEntries.filter(
      (_, index) => !matchedRemoved.has(index)
    ),
  };
}

function validateFiles(files) {
  const invalidFiles = files.filter(
    (file) => file !== "README.md"
  );

  if (invalidFiles.length > 0) {
    return {
      passed: false,
      message: "Only README.md can be modified.",
      details: invalidFiles,
    };
  }

  return {
    passed: true,
    message: "Only README.md was modified.",
  };
}

function validateEntryFormat(invalidAdded, removedEntries) {
  const details = [];

  for (const line of invalidAdded) {
    details.push(`Invalid added entry: ${line}`);
  }

  for (const entry of removedEntries) {
    details.push(`Removed entry: ${entry.raw}`);
  }

  if (details.length > 0) {
    return {
      passed: false,
      message:
        "Added entries must use the documented format and existing entries cannot be removed or replaced.",
      details,
    };
  }

  return {
    passed: true,
    message: "All changed entries use the documented format.",
  };
}

function validateEntryCount(newEntries, updates, invalidAdded) {
  const totalChanges = newEntries.length + updates.length;

  if (totalChanges !== 1) {
    const details = [
      ...newEntries,
      ...updates.map((update) => update.after),
    ];

    return {
      passed: false,
      message:
        totalChanges === 0
          ? "No valid new or updated tool entry detected."
          : "Only one tool addition or update is allowed per PR.",
      details: invalidAdded.length > 0 ? invalidAdded : details,
    };
  }

  if (updates.length === 1) {
    return {
      passed: true,
      message: `One tool update detected: ${updates[0].after.name}`,
    };
  }

  return {
    passed: true,
    message: `One new tool detected: ${newEntries[0].name}`,
  };
}

function validateDuplicates(entries, base) {
  if (entries.length === 0) {
    return {
      passed: true,
      message: "No new tool entries to check for duplicates.",
    };
  }

  const existing = getExistingEntries(base);
  const existingUrls = new Set(
    existing.map((entry) => normalizeUrl(entry.url))
  );
  const existingNames = new Set(
    existing.map((entry) => entry.name.trim().toLowerCase())
  );

  const duplicates = entries.filter(
    (entry) =>
      existingUrls.has(normalizeUrl(entry.url)) ||
      existingNames.has(entry.name.trim().toLowerCase())
  );

  if (duplicates.length > 0) {
    return {
      passed: false,
      message: "Duplicate tool name or URL detected.",
      details: duplicates.map(
        (entry) => `${entry.name} (${entry.url})`
      ),
    };
  }

  return {
    passed: true,
    message: "No duplicate tool name or URL detected.",
  };
}

function getReadmeAtHead(head) {
  try {
    return git(["show", `${head}:README.md`]);
  } catch {
    return "";
  }
}

function normalizeName(name) {
  return name.trim().toLowerCase();
}

function sameEntry(a, b) {
  return normalizeUrl(a.url) === normalizeUrl(b.url);
}

function parseSections(content) {
  const sections = [];
  let current = null;

  for (const rawLine of content.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const headingMatch = line.match(SECTION_HEADING_PATTERN);

    if (headingMatch) {
      current = {
        heading: headingMatch[1].trim(),
        entries: [],
      };
      sections.push(current);
      continue;
    }

    if (!current) continue;

    const linkMatch = line.match(ANY_LINK_PATTERN);

    if (linkMatch) {
      current.entries.push({
        name: linkMatch[1].trim(),
        url: linkMatch[2].trim(),
      });
    }
  }

  return sections;
}

function findSectionForEntry(sections, entry) {
  return sections.find((section) =>
    section.entries.some((existing) => sameEntry(existing, entry))
  );
}

function validateCategory(entries, head) {
  if (entries.length === 0) {
    return {
      passed: true,
      message: "No new tool entries to check for category placement.",
    };
  }

  const sections = parseSections(getReadmeAtHead(head));
  const details = [];

  for (const entry of entries) {
    const section = findSectionForEntry(sections, entry);

    if (!section) {
      details.push(
        `${entry.name} is not inside a recognized category section.`
      );
      continue;
    }

    if (!CATEGORIES.includes(section.heading)) {
      details.push(
        `${entry.name} is under "${section.heading}", which is not a valid category.`
      );
    }
  }

  if (details.length > 0) {
    return {
      passed: false,
      message: "New tools must be placed in a valid category section.",
      details,
    };
  }

  return {
    passed: true,
    message: "New tools are in valid category sections.",
  };
}

function validateAlphabeticalOrder(entries, head) {
  if (entries.length === 0) {
    return {
      passed: true,
      message: "No new tool entries to check for alphabetical order.",
    };
  }

  const sections = parseSections(getReadmeAtHead(head));
  const details = [];

  for (const entry of entries) {
    const section = findSectionForEntry(sections, entry);

    if (!section) continue;

    const index = section.entries.findIndex((existing) =>
      sameEntry(existing, entry)
    );

    const name = normalizeName(entry.name);
    const previous = section.entries[index - 1];
    const next = section.entries[index + 1];

    if (previous && normalizeName(previous.name) > name) {
      details.push(
        `${entry.name} should be placed before ${previous.name}.`
      );
    }

    if (next && normalizeName(next.name) < name) {
      details.push(
        `${entry.name} should be placed after ${next.name}.`
      );
    }
  }

  if (details.length > 0) {
    return {
      passed: false,
      message:
        "Entries must stay in alphabetical order within their section.",
      details,
    };
  }

  return {
    passed: true,
    message: "New tools are in alphabetical order.",
  };
}

function validateLinks(entries) {
  if (entries.length === 0) {
    return {
      passed: true,
      message: "No new tool entries to check for link quality.",
    };
  }

  const details = [];

  for (const entry of entries) {
    let url;

    try {
      url = new URL(entry.url);
    } catch {
      details.push(`${entry.name} has an invalid URL: ${entry.url}`);
      continue;
    }

    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (SHORTENER_HOSTS.includes(host)) {
      details.push(
        `${entry.name} uses a URL shortener (${host}). Use the official URL.`
      );
    }

    for (const key of url.searchParams.keys()) {
      const normalized = key.toLowerCase();

      if (
        normalized.startsWith("utm_") ||
        TRACKING_PARAMS.includes(normalized)
      ) {
        details.push(
          `${entry.name} has a tracking or affiliate parameter (${key}).`
        );
      }
    }
  }

  if (details.length > 0) {
    return {
      passed: false,
      message:
        "Links must point to the official URL without shorteners or tracking parameters.",
      details,
    };
  }

  return {
    passed: true,
    message: "Links use official URLs without shorteners or tracking.",
  };
}

function validateDescription(entries) {
  if (entries.length === 0) {
    return {
      passed: true,
      message: "No new or updated tool entries to check description style.",
    };
  }

  const details = [];

  for (const entry of entries) {
    const description = entry.description || "";

    if (EMOJI_PATTERN.test(description)) {
      details.push(`${entry.name} description must not contain emojis.`);
    }

    if (!/^[A-Z0-9]/.test(description)) {
      details.push(
        `${entry.name} description must start with a capital letter (sentence case).`
      );
    }

    if (!description.endsWith(".")) {
      details.push(`${entry.name} description must end with a period.`);
    }
  }

  if (details.length > 0) {
    return {
      passed: false,
      message:
        "Descriptions must be one concise sentence in sentence case, ending with a period, with no emojis.",
      details,
    };
  }

  return {
    passed: true,
    message: "Descriptions follow the documented sentence style.",
  };
}

function validatePR(base, head) {
  const files = getChangedFiles(base, head);

  const { addedEntries, invalidAdded, removedEntries } =
    getDiffEntries(base, head);

  const { updates, newEntries, unpairedRemovals } = pairUpdates(
    addedEntries,
    removedEntries
  );

  const alphabeticalEntries = [
    ...newEntries,
    ...updates
      .filter(
        (update) =>
          normalizeName(update.before.name) !== normalizeName(update.after.name)
      )
      .map((update) => update.after),
  ];

  const checks = [
    {
      name: "Modified files",
      ...validateFiles(files),
    },
    {
      name: "Entry format",
      ...validateEntryFormat(invalidAdded, unpairedRemovals),
    },
    {
      name: "Entry count",
      ...validateEntryCount(newEntries, updates, invalidAdded),
    },
    {
      name: "Duplicate entries",
      ...validateDuplicates(newEntries, base),
    },
    {
      name: "Category placement",
      ...validateCategory(addedEntries, head),
    },
    {
      name: "Alphabetical order",
      ...validateAlphabeticalOrder(alphabeticalEntries, head),
    },
    {
      name: "Link quality",
      ...validateLinks(addedEntries),
    },
    {
      name: "Description style",
      ...validateDescription(addedEntries),
    },
  ];

  const passed = checks.every((check) => check.passed);

  return {
    passed,
    checks,
    entries: addedEntries,
  };
}

module.exports = {
  validatePR,
};
