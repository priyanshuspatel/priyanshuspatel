import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUTPUT_PATH = path.join(__dirname, 'data', 'github.json');

const QUERY = `
query ProfileStats($login: String!) {
  user(login: $login) {
    login
    followers {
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

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping GitHub GraphQL fetch; renderer will use sample data if profile/data/github.json is absent.');
    process.exit(0);
  }

  const configRaw = await fs.readFile(CONFIG_PATH, 'utf8');
  const config = JSON.parse(configRaw);
  const username = config.username;

  if (!username) {
    throw new Error('Missing "username" in profile/config.json');
  }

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
        color: edge.node?.color || '#8b949e',
        size: 0,
      };
      existing.size += edge.size || 0;
      languageMap.set(name, existing);
    }
  }

  const languages = Array.from(languageMap.values()).sort((a, b) => b.size - a.size);
  const contrib = user.contributionsCollection;

  const data = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    followers: user.followers?.totalCount ?? 0,
    stats: {
      commits: (contrib.totalCommitContributions ?? 0) + (contrib.restrictedContributionsCount ?? 0),
      pullRequests: contrib.totalPullRequestContributions ?? 0,
      issues: contrib.totalIssueContributions ?? 0,
      stars: totalStars,
      repos: user.repositories?.totalCount ?? repos.length,
    },
    calendar: contrib.contributionCalendar,
    languages,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data for ${user.login} to ${path.relative(ROOT, OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
