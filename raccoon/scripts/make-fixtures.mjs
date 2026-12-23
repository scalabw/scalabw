// Generates fixtures/*.json: realistic, deterministic sample Stats for offline rendering.
// Run with `npm run fixtures`. The output is committed; this script documents how it was made.
import { mkdirSync, writeFileSync } from 'node:fs';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10);
};
// Fixtures use Europe/Paris in winter: UTC+1.
const TZ = 'Europe/Paris';
const local = (date, hh, mm = 0) => new Date(`${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+01:00`).toISOString();

function calendar(r, today, { activeP, maxCount, tail }) {
  const days = [];
  let state = true;
  let left = 0;
  for (let i = 399; i >= 0; i--) {
    if (left <= 0) {
      state = !state;
      left = state ? 2 + Math.floor(r() * 24) : 1 + Math.floor(r() * 4);
      if (state && r() > activeP) state = false;
    }
    left--;
    const count = state ? 1 + Math.floor(r() ** 2 * maxCount) : 0;
    days.push({ date: addDays(today, -i), count });
  }
  // force the last days so the streak story is exact
  tail.forEach((c, k) => {
    days[days.length - tail.length + k].count = c;
  });
  return days;
}

function repos(r, today, n, { starsOn, forksOn, langs }) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const created = addDays(today, -1400 + Math.floor((i * 1350) / n));
    const stars = i === starsOn ? 14 : Math.floor(r() * 4);
    const forks = i === forksOn ? 6 : Math.floor(r() * 2);
    out.push({
      name: `repo-${i + 1}`,
      createdAt: local(created, 12),
      stars,
      forks,
      language: langs[i % langs.length],
      starredAt: Array.from({ length: Math.min(10, stars) }, (_, k) => local(addDays(created, 3 + k * 9), 10)),
      forkedAt: Array.from({ length: Math.min(5, forks) }, (_, k) => local(addDays(created, 20 + k * 30), 15)),
    });
  }
  return out;
}

const spread = (r, today, n, span, hour = 14) =>
  Array.from({ length: n }, () => local(addDays(today, -1 - Math.floor(r() * span)), hour, Math.floor(r() * 59)));

function fixture(name, seed, o) {
  const r = rng(seed);
  const today = o.today;
  const stats = {
    username: 'raccoon-dev',
    timezone: TZ,
    now: local(today, o.hour, o.minute),
    calendar: calendar(r, today, o.cal),
    contributionsLast24h: o.last24h,
    commitsToday: o.commitsToday,
    languages30d: o.lang30,
    languagesWeek: o.langWeek,
    publicRepoCount: o.repoCount,
    repos: repos(r, today, o.repoCount, o.repos),
    pullRequests: [
      ...Array.from({ length: o.prs }, (_, k) => ({
        createdAt: local(addDays(today, -2 - k * 6), 11),
        mergedAt: k % 3 === 2 ? null : local(addDays(today, -1 - k * 6), 16),
        changedLines: k === o.cursedAt ? 1420 : 20 + Math.floor(r() * 400),
      })),
      ...o.prsToday.map(([h, merged]) => ({
        createdAt: local(merged ? addDays(today, -1) : today, h),
        mergedAt: merged ? local(today, h + 1) : null,
        changedLines: 60 + Math.floor(r() * 200),
      })),
    ],
    reviewDates: spread(r, today, o.reviews, 300),
    issueDates: spread(r, today, o.issues, 300),
    commitTimes: [
      ...spread(r, today, o.dayCommits, 300),
      ...Array.from({ length: o.midnight }, (_, k) => local(addDays(today, -10 - k * 11), 1, 20 + k)),
    ],
  };
  mkdirSync('fixtures', { recursive: true });
  writeFileSync(`fixtures/${name}.json`, JSON.stringify(stats, null, 2) + '\n');
  console.log(`fixtures/${name}.json`);
}

const TODAY = '2026-12-23';

// A productive afternoon mid-streak: 7 rooms, 8 bugs, 3 chests, lots of relics.
fixture('busy-day', 101, {
  today: TODAY, hour: 15, minute: 40,
  cal: { activeP: 0.92, maxCount: 22, tail: [0, ...Array(22).fill(5), 12] },
  last24h: 22, commitsToday: 9,
  lang30: { Rust: 120, TypeScript: 80 }, langWeek: { TypeScript: 40, Rust: 12 },
  repoCount: 26, repos: { starsOn: 7, forksOn: 3, langs: ['Rust', 'TypeScript', 'Python', 'Go', 'Shell', 'Lua'] },
  prs: 18, cursedAt: 5, prsToday: [[10, false], [13, true], [14, false]],
  reviews: 30, issues: 12, dayCommits: 60, midnight: 12,
});

// One small commit in the morning: 3 rooms, 1 bug, few relics.
fixture('quiet-day', 202, {
  today: TODAY, hour: 9, minute: 10,
  cal: { activeP: 0.45, maxCount: 5, tail: [0, 1, 2, 1, 2] },
  last24h: 2, commitsToday: 1,
  lang30: { Python: 14 }, langWeek: { Python: 3 },
  repoCount: 5, repos: { starsOn: -1, forksOn: -1, langs: ['Python', 'Python', 'HTML'] },
  prs: 3, cursedAt: -1, prsToday: [],
  reviews: 3, issues: 2, dayCommits: 20, midnight: 0,
});

// Nothing in the last 24h but the streak is still alive: resting at the campfire, at night.
fixture('zero-day', 303, {
  today: TODAY, hour: 23, minute: 30,
  cal: { activeP: 0.8, maxCount: 12, tail: [0, ...Array(8).fill(3), 6, 0] },
  last24h: 0, commitsToday: 0,
  lang30: { Go: 40, Shell: 10 }, langWeek: { Go: 12 },
  repoCount: 21, repos: { starsOn: 2, forksOn: -1, langs: ['Go', 'Shell', 'Go'] },
  prs: 9, cursedAt: -1, prsToday: [],
  reviews: 26, issues: 4, dayCommits: 40, midnight: 3,
});

// Missed yesterday after a 41-day streak: the run is over.
fixture('streak-broken', 404, {
  today: TODAY, hour: 19, minute: 5,
  cal: { activeP: 0.7, maxCount: 10, tail: [0, ...Array(40).fill(2), 7, 0, 0] },
  last24h: 0, commitsToday: 0,
  lang30: { Ruby: 30 }, langWeek: {},
  repoCount: 12, repos: { starsOn: 4, forksOn: 4, langs: ['Ruby', 'JavaScript', 'CSS'] },
  prs: 12, cursedAt: 2, prsToday: [],
  reviews: 8, issues: 15, dayCommits: 30, midnight: 0,
});

// A top-10% day: the boss room appears.
fixture('boss-day', 505, {
  today: TODAY, hour: 23, minute: 14,
  cal: { activeP: 0.9, maxCount: 20, tail: [0, ...Array(11).fill(4), 48] },
  last24h: 52, commitsToday: 14,
  lang30: { JavaScript: 200, TypeScript: 30 }, langWeek: { JavaScript: 90 },
  repoCount: 31, repos: { starsOn: 1, forksOn: 9, langs: ['JavaScript', 'TypeScript', 'CSS', 'HTML', 'Python'] },
  prs: 25, cursedAt: 9, prsToday: [[9, true], [18, false]],
  reviews: 40, issues: 20, dayCommits: 80, midnight: 11,
});
