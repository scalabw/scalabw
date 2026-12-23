// GitHub GraphQL client: gathers everything game.ts needs into one `Stats` object.
// Uses only global fetch.
//
// Tokens: the Actions GITHUB_TOKEN is scoped to one repo, so GitHub refuses most user-level
// fields ("Resource not accessible by integration"). Only the contribution calendar is
// required; every other piece is fetched separately and degrades to a sensible fallback.
// A read-only fine-grained PAT (RACCOON_TOKEN) unlocks the rest, including private repos.
import type { DayCount, PullRequestInfo, RepoInfo, Stats } from './types.js';
import { addDays, localParts, startOfLocalDay } from './time.js';

const ENDPOINT = 'https://api.github.com/graphql';
const DAY = 86_400_000;

export interface FetchOptions {
  username: string;
  timezone: string;
  token: string;
  /** Render as of this local date (YYYY-MM-DD) instead of now. */
  date?: string;
}

async function gql<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'raccoon-roguelite-widget',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string; path?: string[] }> };
  if (body.errors?.length) {
    const msgs = [...new Set(body.errors.map((e) => `${e.message}${e.path ? ` (${e.path.join('.')})` : ''}`))];
    throw new Error(msgs.slice(0, 3).join('; '));
  }
  if (!body.data) throw new Error('empty response');
  return body.data;
}

/** Run an optional query; on failure log what was skipped and use the fallback. */
async function optional<T>(what: string, run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    console.warn(`skipping ${what}: ${err instanceof Error ? err.message : err}`);
    return fallback;
  }
}

interface ByRepo {
  repository: { name: string; owner: { login: string }; primaryLanguage: { name: string } | null };
  contributions: { totalCount: number };
}

const BY_REPO = `commitContributionsByRepository(maxRepositories: 25) {
  repository { name owner { login } primaryLanguage { name } } contributions { totalCount }
}`;

function languageWeights(rows: ByRepo[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const lang = r.repository.primaryLanguage?.name;
    if (lang) out[lang] = (out[lang] ?? 0) + r.contributions.totalCount;
  }
  return out;
}

interface RepoCommits {
  language: string | null;
  times: string[];
}

/**
 * The user's own commits (author timestamps) in the given repos since `since`.
 * This also covers private repos the token can read, which the contributions API only
 * reports as an anonymous "restricted" count.
 */
async function fetchRepoCommits(
  token: string,
  authorId: string,
  since: string,
  repos: Array<{ owner: string; name: string }>,
): Promise<RepoCommits[]> {
  if (!repos.length) return [];
  const vars: Record<string, unknown> = { id: authorId, since };
  const decls = ['$id: ID!', '$since: GitTimestamp!'];
  const fields = repos.map((r, i) => {
    vars[`o${i}`] = r.owner;
    vars[`n${i}`] = r.name;
    decls.push(`$o${i}: String!`, `$n${i}: String!`);
    return `r${i}: repository(owner: $o${i}, name: $n${i}) {
      primaryLanguage { name }
      defaultBranchRef { target { ... on Commit {
        history(first: 100, since: $since, author: { id: $id }) { nodes { authoredDate } }
      } } }
    }`;
  });
  const query = `query Commits(${decls.join(', ')}) { ${fields.join('\n')} }`;
  type Hist = {
    primaryLanguage: { name: string } | null;
    defaultBranchRef: { target: { history?: { nodes: Array<{ authoredDate: string }> } } | null } | null;
  } | null;
  const data = await gql<Record<string, Hist>>(token, query, vars);
  return Object.values(data).map((r) => ({
    language: r?.primaryLanguage?.name ?? null,
    times: r?.defaultBranchRef?.target?.history?.nodes.map((n) => n.authoredDate) ?? [],
  }));
}

/** language -> number of commits in [fromMs, toMs] */
function historyWeights(repos: RepoCommits[], fromMs: number, toMs: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of repos) {
    if (!r.language) continue;
    const n = r.times.filter((t) => {
      const ms = Date.parse(t);
      return ms >= fromMs && ms <= toMs;
    }).length;
    if (n) out[r.language] = (out[r.language] ?? 0) + n;
  }
  return out;
}

export async function fetchStats(opts: FetchOptions): Promise<Stats> {
  const { token, timezone } = opts;
  const login = opts.username;
  const realNow = Date.now();
  const todayLocal = localParts(realNow, timezone).date;
  // a past --date renders as of the last minute of that local day
  const nowMs =
    !opts.date || opts.date >= todayLocal ? realNow : startOfLocalDay(addDays(opts.date, 1), timezone) - 60_000;
  const today = localParts(nowMs, timezone).date;
  const iso = (ms: number) => new Date(ms).toISOString();
  const now = iso(nowMs);
  const yearFrom = iso(startOfLocalDay(addDays(today, -364), timezone));
  const todayFrom = iso(startOfLocalDay(today, timezone));

  // ---- required: the contribution calendar
  const core = await gql<{
    user: {
      id: string;
      contributionsCollection: {
        contributionCalendar: { weeks: Array<{ contributionDays: Array<{ date: string; contributionCount: number }> }> };
      };
    } | null;
  }>(
    token,
    `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) { id
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`,
    { login, from: yearFrom, to: now },
  );
  if (!core.user) throw new Error(`GitHub user not found: ${login}`);
  const userId = core.user.id;
  const calendar: DayCount[] = core.user.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const todayCalendar = calendar.find((d) => d.date === today)?.count ?? 0;

  type Totals = {
    totalCommitContributions: number;
    totalIssueContributions: number;
    totalPullRequestContributions: number;
    totalPullRequestReviewContributions: number;
    totalRepositoryContributions: number;
    restrictedContributionsCount: number;
  };
  const TOTALS = `totalCommitContributions totalIssueContributions totalPullRequestContributions
    totalPullRequestReviewContributions totalRepositoryContributions restrictedContributionsCount`;

  // ---- optional pieces, fetched in parallel
  const [totals, activity, byRepo, owned, prs, recent] = await Promise.all([
    optional(
      'recent contribution totals',
      () =>
        gql<{ user: { last24: Totals; today: Totals } }>(
          token,
          `query($login: String!, $from24: DateTime!, $todayFrom: DateTime!, $to: DateTime!) { user(login: $login) {
            last24: contributionsCollection(from: $from24, to: $to) { ${TOTALS} }
            today: contributionsCollection(from: $todayFrom, to: $to) { ${TOTALS} } } }`,
          { login, from24: iso(nowMs - DAY), todayFrom, to: now },
        ).then((d) => d.user),
      null,
    ),
    optional(
      'reviews and issues',
      () =>
        gql<{ user: { c: { r: { nodes: Array<{ occurredAt: string }> }; i: { nodes: Array<{ occurredAt: string }> } } } }>(
          token,
          `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) {
            c: contributionsCollection(from: $from, to: $to) {
              r: pullRequestReviewContributions(first: 100, orderBy: { direction: ASC }) { nodes { occurredAt } }
              i: issueContributions(first: 100, orderBy: { direction: ASC }) { nodes { occurredAt } } } } }`,
          { login, from: yearFrom, to: now },
        ).then((d) => ({ reviews: d.user.c.r.nodes.map((n) => n.occurredAt), issues: d.user.c.i.nodes.map((n) => n.occurredAt) })),
      { reviews: [] as string[], issues: [] as string[] },
    ),
    optional(
      'commits by repository',
      () =>
        gql<{ user: { year: { [k: string]: ByRepo[] }; month: { [k: string]: ByRepo[] }; week: { [k: string]: ByRepo[] } } }>(
          token,
          `query($login: String!, $year: DateTime!, $from30: DateTime!, $fromWeek: DateTime!, $to: DateTime!) { user(login: $login) {
            year: contributionsCollection(from: $year, to: $to) { ${BY_REPO} }
            month: contributionsCollection(from: $from30, to: $to) { ${BY_REPO} }
            week: contributionsCollection(from: $fromWeek, to: $to) { ${BY_REPO} } } }`,
          { login, year: yearFrom, from30: iso(nowMs - 30 * DAY), fromWeek: iso(nowMs - 7 * DAY), to: now },
        ).then((d) => ({
          year: d.user.year.commitContributionsByRepository,
          month: d.user.month.commitContributionsByRepository,
          week: d.user.week.commitContributionsByRepository,
        })),
      { year: [] as ByRepo[], month: [] as ByRepo[], week: [] as ByRepo[] },
    ),
    optional(
      'repositories',
      () =>
        gql<{
          user: {
            all: { totalCount: number };
            repositories: {
              nodes: Array<{
                name: string;
                createdAt: string;
                stargazerCount: number;
                forkCount: number;
                primaryLanguage: { name: string } | null;
              }>;
            };
          };
        }>(
          token,
          `query($login: String!) { user(login: $login) {
            all: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
            repositories(first: 100, privacy: PUBLIC, ownerAffiliations: OWNER, isFork: false,
                         orderBy: { field: CREATED_AT, direction: ASC }) {
              nodes {
                name createdAt stargazerCount forkCount primaryLanguage { name } } } } }`,
          { login },
        ).then((d) => ({
          count: d.user.all.totalCount,
          repos: d.user.repositories.nodes.map(
            (r): RepoInfo => ({
              name: r.name,
              createdAt: r.createdAt,
              stars: r.stargazerCount,
              forks: r.forkCount,
              language: r.primaryLanguage?.name ?? null,
              starredAt: [],
              forkedAt: [],
            }),
          ),
        })),
      { count: 0, repos: [] as RepoInfo[] },
    ),
    optional(
      'pull requests',
      () =>
        gql<{ user: { pullRequests: { nodes: Array<{ createdAt: string; mergedAt: string | null; additions: number; deletions: number }> } } }>(
          token,
          `query($login: String!) { user(login: $login) {
            pullRequests(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
              nodes { createdAt mergedAt additions deletions } } } }`,
          { login },
        ).then((d) =>
          d.user.pullRequests.nodes.map(
            (p): PullRequestInfo => ({ createdAt: p.createdAt, mergedAt: p.mergedAt, changedLines: p.additions + p.deletions }),
          ),
        ),
      [] as PullRequestInfo[],
    ),
    optional(
      'recently pushed repositories',
      () =>
        gql<{ user: { repositories: { nodes: Array<{ name: string; owner: { login: string }; pushedAt: string | null }> } } }>(
          token,
          `query($login: String!) { user(login: $login) {
            repositories(first: 15, ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER],
                         orderBy: { field: PUSHED_AT, direction: DESC }) {
              nodes { name owner { login } pushedAt } } } }`,
          { login },
        ).then((d) => d.user.repositories.nodes),
      [] as Array<{ name: string; owner: { login: string }; pushedAt: string | null }>,
    ),
  ]);

  // ---- when the 10th star / 5th fork happened, for relic dates (only for repos that qualify;
  // the Actions token can't read stargazers, so relics fall back to the repo's creation date)
  const notable = owned.repos.filter((r) => r.stars >= 10 || r.forks >= 5).slice(0, 20);
  if (notable.length) {
    await optional(
      'star and fork dates',
      async () => {
        const vars: Record<string, unknown> = { owner: login };
        const decls = ['$owner: String!'];
        const fields = notable.map((r, i) => {
          vars[`n${i}`] = r.name;
          decls.push(`$n${i}: String!`);
          return `r${i}: repository(owner: $owner, name: $n${i}) {
            stargazers(first: 10, orderBy: { field: STARRED_AT, direction: ASC }) { edges { starredAt } }
            forks(first: 5, orderBy: { field: CREATED_AT, direction: ASC }) { nodes { createdAt } } }`;
        });
        type Dates = { stargazers: { edges: Array<{ starredAt: string }> }; forks: { nodes: Array<{ createdAt: string }> } } | null;
        const data = await gql<Record<string, Dates>>(token, `query(${decls.join(', ')}) { ${fields.join('\n')} }`, vars);
        notable.forEach((r, i) => {
          const d = data[`r${i}`];
          if (!d) return;
          r.starredAt = d.stargazers.edges.map((e) => e.starredAt);
          r.forkedAt = d.forks.nodes.map((f) => f.createdAt);
        });
      },
      undefined,
    );
  }

  // ---- commit history: where the contributions API says we committed, plus recently
  // pushed repos (private ones never show up in the contributions breakdown)
  const yearAgo = nowMs - 365 * DAY;
  const candidates = new Map<string, { owner: string; name: string }>();
  for (const c of byRepo.year) {
    candidates.set(`${c.repository.owner.login}/${c.repository.name}`, { owner: c.repository.owner.login, name: c.repository.name });
  }
  for (const r of recent) {
    if (r.pushedAt && Date.parse(r.pushedAt) >= yearAgo) candidates.set(`${r.owner.login}/${r.name}`, { owner: r.owner.login, name: r.name });
  }
  const repoCommits = await optional(
    'commit history',
    () => fetchRepoCommits(token, userId, iso(yearAgo), [...candidates.values()].slice(0, 15)),
    [] as RepoCommits[],
  );
  const commitTimes = repoCommits.flatMap((r) => r.times).filter((t) => Date.parse(t) <= nowMs);
  const historyToday = commitTimes.filter((t) => localParts(t, timezone).date === today).length;

  // ---- derived numbers, with fallbacks when a piece was unavailable
  const sum = (t: Totals) =>
    t.totalCommitContributions + t.totalIssueContributions + t.totalPullRequestContributions +
    t.totalPullRequestReviewContributions + t.totalRepositoryContributions + t.restrictedContributionsCount;
  // the API buckets some contribution types by day; never report less than today's calendar
  const contributionsLast24h = Math.max(totals ? sum(totals.last24) : 0, todayCalendar);
  // best available count of today's commits; private work we can't break down counts as commits
  let commitsToday = Math.max(totals?.today.totalCommitContributions ?? 0, historyToday);
  if (commitsToday === 0) commitsToday = totals ? totals.today.restrictedContributionsCount : todayCalendar;

  const pick = (api: Record<string, number>, from: number) =>
    Object.keys(api).length ? api : historyWeights(repoCommits, from, nowMs);

  return {
    username: login,
    timezone,
    now,
    calendar,
    contributionsLast24h,
    commitsToday,
    languages30d: pick(languageWeights(byRepo.month), nowMs - 30 * DAY),
    languagesWeek: pick(languageWeights(byRepo.week), nowMs - 7 * DAY),
    publicRepoCount: owned.count,
    repos: owned.repos,
    pullRequests: prs,
    reviewDates: activity.reviews,
    issueDates: activity.issues,
    commitTimes,
  };
}
