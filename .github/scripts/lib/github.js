function createGitHubClient({ token, repository }) {
  const API = `https://api.github.com/repos/${repository}`;

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  async function request(endpoint, options = {}) {
    const response = await fetch(`${API}${endpoint}`, {
      ...options,
      headers: {
        ...headers,
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(
        `GitHub API error: ${response.status} ${await response.text()}`
      );
    }

    if (response.status === 204) return null;

    return response.json();
  }

  async function getOpenPRs() {
    const prs = [];

    for (let page = 1; ; page++) {
      const data = await request(
        `/pulls?state=open&per_page=100&page=${page}`
      );

      prs.push(...data);

      if (data.length < 100) break;
    }

    return prs;
  }

  return {
    request,
    getOpenPRs,
  };
}

module.exports = {
  createGitHubClient,
};
