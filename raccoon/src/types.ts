// Shared data shapes. `Stats` is what fetch.ts produces (and what fixtures contain);
// `RunState` is what game.ts derives from it and render.ts draws.

export interface DayCount {
  date: string; // YYYY-MM-DD
  count: number;
}

export interface RepoInfo {
  name: string;
  createdAt: string;
  stars: number;
  forks: number;
  language: string | null;
  /** starredAt of the first (oldest) stargazers, ascending, up to 10 */
  starredAt: string[];
  /** createdAt of the first (oldest) forks, ascending, up to 5 */
  forkedAt: string[];
}

export interface PullRequestInfo {
  createdAt: string;
  mergedAt: string | null;
  changedLines: number;
}

export interface Stats {
  username: string;
  timezone: string; // IANA, e.g. Europe/Paris
  now: string; // ISO instant the stats were taken at
  /** Contribution calendar, ascending, covering at least the last 365 days. */
  calendar: DayCount[];
  contributionsLast24h: number;
  commitsToday: number;
  /** language -> weight (commit-weighted) over the last 30 days */
  languages30d: Record<string, number>;
  /** language -> weight over the last 7 days */
  languagesWeek: Record<string, number>;
  publicRepoCount: number;
  repos: RepoInfo[];
  pullRequests: PullRequestInfo[];
  reviewDates: string[];
  issueDates: string[];
  /** ISO timestamps of the user's own commits over the last year (sampled) */
  commitTimes: string[];
}

export type Scene = 'dungeon' | 'resting' | 'tombstone';

export interface Biome {
  id: string;
  name: string;
  ceil: string;
  wallA: string;
  wallB: string;
  mortar: string;
  floorTop: string;
  floor: string;
  floorDark: string;
  pillar: string;
  pillarHi: string;
  pillarLo: string;
  rock: string;
  accent: string;
  banner: string;
}

export interface RelicView {
  id: string;
  name: string;
  effect: string;
  icon: string;
  earnedAt: string;
}

export interface Streaks {
  current: number;
  runs: number;
  deaths: number;
  missedDays: number;
  brokeYesterday: boolean;
  lastRunLength: number;
}

export interface RunState {
  username: string;
  date: string; // local YYYY-MM-DD
  seed: number;
  seedHex: string;
  hour: number;
  minute: number;
  isNight: boolean;
  scene: Scene;
  biome: Biome;
  language: string | null;
  className: string;
  level: number;
  yearContributions: number;
  hpThirds: 0 | 1 | 2 | 3;
  floor: number;
  run: number;
  deaths: number;
  streaks: Streaks;
  boss: boolean;
  roomCount: number;
  enemyCount: number;
  chestCount: number;
  contributionsLast24h: number;
  commitsToday: number;
  prsToday: number;
  todayCount: number;
  relics: RelicView[];
  flavor: string;
  dungeon: import('./dungeon.js').Dungeon | null;
}
