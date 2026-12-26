function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function getSampleData(username) {
  const rng = createSeededRng(42);
  const weeks = [];
  const end = new Date('2026-12-26T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7);

  let totalContributions = 0;
  const cursor = new Date(start);

  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      if (cursor > end) break;
      const iso = cursor.toISOString().slice(0, 10);
      // Create a realistic longest streak block around weeks 26..29
      let count = 0;
      if (w >= 26 && w <= 28) {
        count = 3 + Math.floor(rng() * 6);
      } else if (w >= 50) {
        count = 2 + Math.floor(rng() * 4);
      } else if (rng() > 0.42) {
        count = 1 + Math.floor(rng() * 7);
      }
      totalContributions += count;
      contributionDays.push({
        date: iso,
        contributionCount: count,
        contributionLevel:
          count === 0
            ? 'NONE'
            : count <= 2
              ? 'FIRST_QUARTILE'
              : count <= 4
                ? 'SECOND_QUARTILE'
                : count <= 6
                  ? 'THIRD_QUARTILE'
                  : 'FOURTH_QUARTILE',
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (contributionDays.length) {
      weeks.push({ contributionDays });
    }
  }

  return {
    isSample: true,
    username,
    followers: 24,
    stats: {
      commits: 412,
      pullRequests: 28,
      issues: 19,
      stars: 34,
      repos: 18,
    },
    calendar: {
      totalContributions,
      weeks,
    },
    languages: [
      { name: 'Python', color: '#3572A5', size: 42000 },
      { name: 'JavaScript', color: '#F1E05A', size: 24000 },
      { name: 'TypeScript', color: '#3178C6', size: 15000 },
      { name: 'Solidity', color: '#AA6746', size: 9000 },
      { name: 'C++', color: '#F34B7D', size: 6000 },
      { name: 'Java', color: '#B07219', size: 4000 },
    ],
  };
}
