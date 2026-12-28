import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUTPUT_PATH = path.join(__dirname, 'data', 'github.json');

const LANG_COLORS = {
  Python: '#E34C26',
  JavaScript: '#3178C6',
  TypeScript: '#F1E05A',
  Solidity: '#AA6746',
  'C++': '#F34B7D',
  C: '#555555',
  Java: '#B07219',
  HTML: '#2DD4BF',
  CSS: '#563D7C',
  Shell: '#89E051',
  Jupyter: '#DA5B0B',
  'Jupyter Notebook': '#DA5B0B',
  Go: '#00ADD8',
  Rust: '#DEA584',
};

const QUERY = `
query ProfileStats($login: String!) {
  user(login: $login) {
    login
    followers {
      totalCount
    }
    allRepositories: repositories(ownerAffiliations: OWNER) {
      totalCount
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

async function fetchWithGraphQL(username, token) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${username}-profile-cards`,
    },
    body: JSON.stringify({
      query: QUERY,
      variables: { login: username },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub GraphQL API failed (${response.status}): ${body}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }

  const user = payload.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${username}" not found.`);
  }

  const repos = user.repositories?.nodes ?? [];
  const totalStars = repos.reduce((sum, repo) => sum + (repo.stargazerCount || 0), 0);

  const languageMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      if (!name) continue;
      const existing = languageMap.get(name) ?? {
        name,
        color: LANG_COLORS[name] || edge.node?.color || '#8b949e',
        size: 0,
      };
      existing.size += edge.size || 0;
      languageMap.set(name, existing);
    }
  }

  const languages = Array.from(languageMap.values()).sort((a, b) => b.size - a.size);
  const contrib = user.contributionsCollection;

  return {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    followers: user.followers?.totalCount ?? 0,
    stats: {
      commits: contrib.contributionCalendar?.totalContributions ?? ((contrib.totalCommitContributions ?? 0) + (contrib.restrictedContributionsCount ?? 0)),
      pullRequests: contrib.totalPullRequestContributions ?? 0,
      issues: contrib.totalIssueContributions ?? 0,
      stars: totalStars,
      repos: user.allRepositories?.totalCount ?? user.repositories?.totalCount ?? repos.length,
    },
    calendar: contrib.contributionCalendar,
    languages,
  };
}

async function fetchJson(url, username) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${username}-profile-cards`,
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub REST API failed (${res.status}) for ${url}`);
  }
  return res.json();
}

async function fetchPublicCalendar(username) {
  const res = await fetch(`https://github.com/users/${username}/contributions`, {
    headers: { 'User-Agent': `${username}-profile-cards` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch public contributions (${res.status})`);
  }
  const html = await res.text();

  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in the last year/i);
  const totalContributions = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : 0;

  // Map tool-tip counts by cell id (e.g. for="contribution-day-component-0-0")
  const tooltipCounts = new Map();
  const tipRegex = /for="(contribution-day-component-[^"]+)"[^>]*>([^<]+)</g;
  for (const m of html.matchAll(tipRegex)) {
    const numMatch = m[2].match(/^(\d+)\s+contribution/);
    tooltipCounts.set(m[1], numMatch ? Number(numMatch[1]) : 0);
  }

  const levelNames = [
    'NONE',
    'FIRST_QUARTILE',
    'SECOND_QUARTILE',
    'THIRD_QUARTILE',
    'FOURTH_QUARTILE',
  ];

  const dayRegex = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="(contribution-day-component-[^"]+)"[^>]*data-level="(\d)"/g;
  const dayRegexAlt = /<td[^>]*id="(contribution-day-component-[^"]+)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"/g;

  const days = [];
  let matches = [...html.matchAll(dayRegex)];
  if (matches.length > 0) {
    for (const m of matches) {
      const date = m[1];
      const id = m[2];
      const level = Number(m[3]);
      const count = tooltipCounts.get(id) ?? (level > 0 ? level : 0);
      days.push({ date, contributionCount: count, contributionLevel: levelNames[level] || 'NONE' });
    }
  } else {
    matches = [...html.matchAll(dayRegexAlt)];
    for (const m of matches) {
      const id = m[1];
      const date = m[2];
      const level = Number(m[3]);
      const count = tooltipCounts.get(id) ?? (level > 0 ? level : 0);
      days.push({ date, contributionCount: count, contributionLevel: levelNames[level] || 'NONE' });
    }
  }

  days.sort((a, b) => a.date.localeCompare(b.date));

  const weeks = [];
  let currentWeek = [];
  for (const day of days) {
    const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (dow === 0 && currentWeek.length > 0) {
      weeks.push({ contributionDays: currentWeek });
      currentWeek = [];
    }
    currentWeek.push(day);
  }
  if (currentWeek.length > 0) {
    weeks.push({ contributionDays: currentWeek });
  }

  const resolvedTotal = totalContributions || days.reduce((s, d) => s + d.contributionCount, 0);
  return { totalContributions: resolvedTotal, weeks };
}

async function fetchPublicRest(username) {
  const [user, repos, prs, issues, calendar] = await Promise.all([
    fetchJson(`https://api.github.com/users/${username}`, username),
    fetchJson(`https://api.github.com/users/${username}/repos?per_page=100&type=owner&sort=updated`, username),
    fetchJson(`https://api.github.com/search/issues?q=author:${username}+type:pr&per_page=1`, username),
    fetchJson(`https://api.github.com/search/issues?q=author:${username}+type:issue&per_page=1`, username),
    fetchPublicCalendar(username),
  ]);

  const ownRepos = repos.filter((r) => !r.fork);
  const totalStars = ownRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  const languageMap = new Map();
  // Fetch language byte breakdown for up to 15 most recently updated own repos
  const langResults = await Promise.all(
    ownRepos.slice(0, 15).map((r) =>
      fetchJson(r.languages_url, username).catch(() => ({}))
    )
  );
  for (const langObj of langResults) {
    for (const [name, size] of Object.entries(langObj)) {
      const existing = languageMap.get(name) ?? {
        name,
        color: LANG_COLORS[name] || '#8b949e',
        size: 0,
      };
      existing.size += Number(size) || 0;
      languageMap.set(name, existing);
    }
  }

  const languages = Array.from(languageMap.values()).sort((a, b) => b.size - a.size);

  return {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    followers: user.followers ?? 0,
    stats: {
      commits: calendar.totalContributions,
      pullRequests: prs.total_count ?? 0,
      issues: issues.total_count ?? 0,
      stars: totalStars,
      repos: user.public_repos ?? ownRepos.length,
    },
    calendar,
    languages,
  };
}

async function main() {
  const configRaw = await fs.readFile(CONFIG_PATH, 'utf8');
  const config = JSON.parse(configRaw);
  const username = config.username;

  if (!username) {
    throw new Error('Missing "username" in profile/config.json');
  }

  const token = process.env.GITHUB_TOKEN?.trim();
  let data;

  if (token) {
    data = await fetchWithGraphQL(username, token);
  } else {
    console.log('GITHUB_TOKEN is not set. Fetching public GitHub data via REST & contributions...');
    try {
      data = await fetchPublicRest(username);
    } catch (err) {
      console.log(`Could not fetch public GitHub data (${err.message}). Exiting without error.`);
      process.exit(0);
    }
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data for ${data.username} to ${path.relative(ROOT, OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
