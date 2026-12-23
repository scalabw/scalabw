// GitHub GraphQL client: gathers everything game.ts needs into one `Stats` object.
// Uses only global fetch. Works with the Actions GITHUB_TOKEN (public data); a PAT with
// read:user lets private contributions count too.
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
  if (!res.ok) throw new Error(`GitHub GraphQL HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`GitHub GraphQL: ${body.errors.map((e) => e.message).join('; ')}`);
  if (!body.data) throw new Error('GitHub GraphQL: empty response');
  return body.data;
}

const MAIN_QUERY = /* GraphQL */ `
  query Raccoon($login: String!, $yearFrom: DateTime!, $now: DateTime!, $from24: DateTime!,
                $todayFrom: DateTime!, $from30: DateTime!, $fromWeek: DateTime!) {
    user(login: $login) {
      id
      year: contributionsCollection(from: $yearFrom, to: $now) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
        pullRequestReviewContributions(first: 100, orderBy: { direction: ASC }) { nodes { occurredAt } }
        issueContributions(first: 100, orderBy: { direction: ASC }) { nodes { occurredAt } }
        commitContributionsByRepository(maxRepositories: 10) {
          repository { name owner { login } }
        }
      }
      last24: contributionsCollection(from: $from24, to: $now) {
        totalCommitContributions totalIssueContributions totalPullRequestContributions
        totalPullRequestReviewContributions totalRepositoryContributions restrictedContributionsCount
      }
      today: contributionsCollection(from: $todayFrom, to: $now) { totalCommitContributions restrictedContributionsCount }
      month: contributionsCollection(from: $from30, to: $now) {
        commitContributionsByRepository(maxRepositories: 25) {
          repository { primaryLanguage { name } } contributions { totalCount }
        }
      }
      week: contributionsCollection(from: $fromWeek, to: $now) {
        commitContributionsByRepository(maxRepositories: 25) {
          repository { primaryLanguage { name } } contributions { totalCount }
        }
      }
      allPublic: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
      recent: repositories(first: 15, ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER],
                           orderBy: { field: PUSHED_AT, direction: DESC }) {
        nodes { name owner { login } pushedAt }
      }
      repositories(first: 100, privacy: PUBLIC, ownerAffiliations: OWNER, isFork: false,
                   orderBy: { field: CREATED_AT, direction: ASC }) {
        nodes {
          name createdAt stargazerCount forkCount primaryLanguage { name }
          stargazers(first: 10, orderBy: { field: STARRED_AT, direction: ASC }) { edges { starredAt } }
          forks(first: 5, orderBy: { field: CREATED_AT, direction: ASC }) { nodes { createdAt } }
        }
      }
      pullRequests(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
        nodes { createdAt mergedAt additions deletions }
      }
    }
  }
`;

interface ByRepo {
  repository: { primaryLanguage: { name: string } | null };
  contributions: { totalCount: number };
}

interface MainData {
  user: {
    id: string;
    year: {
      contributionCalendar: { weeks: Array<{ contributionDays: Array<{ date: string; contributionCount: number }> }> };
      pullRequestReviewContributions: { nodes: Array<{ occurredAt: string }> };
      issueContributions: { nodes: Array<{ occurredAt: string }> };
      commitContributionsByRepository: Array<{ repository: { name: string; owner: { login: string } } }>;
    };
    last24: {
      totalCommitContributions: number;
      totalIssueContributions: number;
      totalPullRequestContributions: number;
      totalPullRequestReviewContributions: number;
      totalRepositoryContributions: number;
      restrictedContributionsCount: number;
    };
    today: { totalCommitContributions: number; restrictedContributionsCount: number };
    recent: { nodes: Array<{ name: string; owner: { login: string }; pushedAt: string | null }> };
    month: { commitContributionsByRepository: ByRepo[] };
    week: { commitContributionsByRepository: ByRepo[] };
    allPublic: { totalCount: number };
    repositories: {
      nodes: Array<{
        name: string;
        createdAt: string;
        stargazerCount: number;
        forkCount: number;
        primaryLanguage: { name: string } | null;
        stargazers: { edges: Array<{ starredAt: string }> };
        forks: { nodes: Array<{ createdAt: string }> };
      }>;
    };
    pullRequests: { nodes: Array<{ createdAt: string; mergedAt: string | null; additions: number; deletions: number }> };
  } | null;
}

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
 * The user's own commits (author timestamps) in their most active repos this year.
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
  const realNow = Date.now();
  const todayLocal = localParts(realNow, opts.timezone).date;
  // a past --date renders as of the last minute of that local day
  const nowMs = !opts.date || opts.date >= todayLocal ? realNow : startOfLocalDay(addDays(opts.date, 1), opts.timezone) - 60_000;
  const today = localParts(nowMs, opts.timezone).date;
  const iso = (ms: number) => new Date(ms).toISOString();

  const data = await gql<MainData>(opts.token, MAIN_QUERY, {
    login: opts.username,
    yearFrom: iso(startOfLocalDay(addDays(today, -364), opts.timezone)),
    now: iso(nowMs),
    from24: iso(nowMs - DAY),
    todayFrom: iso(startOfLocalDay(today, opts.timezone)),
    from30: iso(nowMs - 30 * DAY),
    fromWeek: iso(nowMs - 7 * DAY),
  });
  const u = data.user;
  if (!u) throw new Error(`GitHub user not found: ${opts.username}`);

  const calendar: DayCount[] = u.year.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const l = u.last24;
  const last24Total =
    l.totalCommitContributions + l.totalIssueContributions + l.totalPullRequestContributions +
    l.totalPullRequestReviewContributions + l.totalRepositoryContributions + l.restrictedContributionsCount;
  const todayCalendar = calendar.find((d) => d.date === today)?.count ?? 0;

  const repos: RepoInfo[] = u.repositories.nodes.map((r) => ({
    name: r.name,
    createdAt: r.createdAt,
    stars: r.stargazerCount,
    forks: r.forkCount,
    language: r.primaryLanguage?.name ?? null,
    starredAt: r.stargazers.edges.map((e) => e.starredAt),
    forkedAt: r.forks.nodes.map((f) => f.createdAt),
  }));

  const pullRequests: PullRequestInfo[] = u.pullRequests.nodes.map((p) => ({
    createdAt: p.createdAt,
    mergedAt: p.mergedAt,
    changedLines: p.additions + p.deletions,
  }));

  // repos to read history from: where the contributions API says we committed, plus
  // recently pushed repos (private ones never show up in the contributions breakdown)
  const yearAgo = nowMs - 365 * DAY;
  const candidates = new Map<string, { owner: string; name: string }>();
  for (const c of u.year.commitContributionsByRepository) {
    candidates.set(`${c.repository.owner.login}/${c.repository.name}`, { owner: c.repository.owner.login, name: c.repository.name });
  }
  for (const r of u.recent.nodes) {
    if (r.pushedAt && Date.parse(r.pushedAt) >= yearAgo) candidates.set(`${r.owner.login}/${r.name}`, { owner: r.owner.login, name: r.name });
  }
  let repoCommits: RepoCommits[] = [];
  try {
    repoCommits = await fetchRepoCommits(opts.token, u.id, iso(yearAgo), [...candidates.values()].slice(0, 15));
  } catch (err) {
    // history refines the picture but isn't essential; don't fail the whole render over it
    console.warn(`commit history unavailable: ${err instanceof Error ? err.message : err}`);
  }
  const commitTimes = repoCommits.flatMap((r) => r.times).filter((t) => Date.parse(t) <= nowMs);
  const historyToday = commitTimes.filter((t) => localParts(t, opts.timezone).date === today).length;
  // best available count of today's commits; private work we can't break down counts as commits
  let commitsToday = Math.max(u.today.totalCommitContributions, historyToday);
  if (commitsToday === 0) commitsToday = u.today.restrictedContributionsCount;

  const pick = (api: Record<string, number>, from: number) =>
    Object.keys(api).length ? api : historyWeights(repoCommits, from, nowMs);

  return {
    username: opts.username,
    timezone: opts.timezone,
    now: iso(nowMs),
    calendar,
    // the API buckets some contribution types by day; never report less than today's calendar
    contributionsLast24h: Math.max(last24Total, todayCalendar),
    commitsToday,
    languages30d: pick(languageWeights(u.month.commitContributionsByRepository), nowMs - 30 * DAY),
    languagesWeek: pick(languageWeights(u.week.commitContributionsByRepository), nowMs - 7 * DAY),
    publicRepoCount: u.allPublic.totalCount,
    repos,
    pullRequests,
    reviewDates: u.year.pullRequestReviewContributions.nodes.map((n) => n.occurredAt),
    issueDates: u.year.issueContributions.nodes.map((n) => n.occurredAt),
    commitTimes,
  };
}
