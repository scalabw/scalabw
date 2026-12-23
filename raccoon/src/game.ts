// Pure mapping from GitHub `Stats` to a deterministic `RunState`.
import type { DayCount, RunState, Scene, Stats, Streaks } from './types.js';
import { hashString, Rng } from './rng.js';
import { addDays, localParts } from './time.js';
import { biomeFor, className, earnedRelics, FLAVOR, topLanguage } from './content.js';
import { generateDungeon, MAX_CHESTS, MAX_ENEMIES } from './dungeon.js';

/** 3..8 rooms from contributions in the last 24 hours. */
export function roomCountFor(contributions: number): number {
  const thresholds = [3, 6, 10, 15, 25]; // >= each adds a room
  return 3 + thresholds.filter((t) => contributions >= t).length;
}

/** Calendar as a date -> count map, plus the window of days ending today. */
function dayMap(calendar: DayCount[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of calendar) m.set(d.date, d.count);
  return m;
}

/**
 * Streak bookkeeping over the last year.
 * Today is still in progress, so a streak that reached yesterday is alive.
 */
export function analyzeStreaks(calendar: DayCount[], today: string): Streaks {
  const m = dayMap(calendar);
  const count = (d: string) => m.get(d) ?? 0;
  const first = addDays(today, -364);
  const yesterday = addDays(today, -1);
  const end = count(today) > 0 ? today : yesterday; // last day that "counts"

  // maximal runs of active days inside the window
  const runs: Array<{ start: string; end: string; length: number }> = [];
  let cur: { start: string; end: string; length: number } | null = null;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (count(d) > 0) {
      if (cur) {
        cur.end = d;
        cur.length++;
      } else {
        cur = { start: d, end: d, length: 1 };
        runs.push(cur);
      }
    } else {
      cur = null;
    }
  }

  const alive = runs.length > 0 && runs[runs.length - 1].end >= end;
  const current = alive ? runs[runs.length - 1].length : 0;
  let missedDays = 0;
  if (!alive) {
    for (let d = yesterday; d >= first && count(d) === 0 && missedDays < 3; d = addDays(d, -1)) missedDays++;
  }
  const deaths = runs.filter((r) => r.end < end).length;
  const brokeYesterday = count(today) === 0 && count(yesterday) === 0 && count(addDays(today, -2)) > 0;
  const lastRunLength = runs.length ? runs[runs.length - 1].length : 0;
  return { current, runs: runs.length, deaths, missedDays, brokeYesterday, lastRunLength };
}

/**
 * Today is in the top 10% of this calendar year's days. Days are ranked among *active*
 * days only; counting empty days would make nearly every active day a boss day for
 * anyone who contributes a few times a week.
 */
export function isBossDay(calendar: DayCount[], today: string): boolean {
  const year = today.slice(0, 4);
  const days = calendar.filter((d) => d.date.startsWith(year) && d.date <= today && d.count > 0);
  const todayCount = days.find((d) => d.date === today)?.count ?? 0;
  if (todayCount <= 0 || days.length === 0) return false;
  const better = days.filter((d) => d.count > todayCount).length;
  return better < Math.max(1, Math.floor(days.length * 0.1));
}

export function buildRun(stats: Stats): RunState {
  const local = localParts(stats.now, stats.timezone);
  const today = local.date;
  const seed = hashString(`${today}:${stats.username.toLowerCase()}`);
  const rng = new Rng(seed);

  const m = dayMap(stats.calendar);
  const todayCount = m.get(today) ?? 0;
  const year = today.slice(0, 4);
  const yearContributions = stats.calendar
    .filter((d) => d.date.startsWith(year) && d.date <= today)
    .reduce((a, d) => a + d.count, 0);

  const streaks = analyzeStreaks(stats.calendar, today);
  const hpThirds = Math.max(0, 3 - streaks.missedDays) as 0 | 1 | 2 | 3;

  const prsToday = stats.pullRequests.filter(
    (p) =>
      localParts(p.createdAt, stats.timezone).date === today ||
      (p.mergedAt !== null && localParts(p.mergedAt, stats.timezone).date === today),
  ).length;

  const active = stats.contributionsLast24h > 0;
  const scene: Scene = active ? 'dungeon' : streaks.brokeYesterday ? 'tombstone' : 'resting';
  const boss = active && isBossDay(stats.calendar, today);

  const roomCount = roomCountFor(stats.contributionsLast24h);
  const enemyCount = Math.min(MAX_ENEMIES, stats.commitsToday);
  const chestCount = Math.min(MAX_CHESTS, prsToday);

  const dungeon =
    scene === 'dungeon'
      ? generateDungeon(seed, {
          rooms: roomCount,
          enemies: enemyCount,
          chests: chestCount,
          boss,
          // the previous run died yesterday: leave its grave at the entrance
          grave: (m.get(addDays(today, -1)) ?? 0) === 0 && (m.get(addDays(today, -2)) ?? 0) > 0,
        })
      : null;

  const language30 = topLanguage(stats.languages30d);
  const languageWeek = topLanguage(stats.languagesWeek);

  const pool = scene === 'dungeon' ? (boss ? FLAVOR.boss : FLAVOR.dungeon) : FLAVOR[scene];
  const flavor = pool[rng.int(0, pool.length - 1)];

  return {
    username: stats.username,
    date: today,
    seed,
    seedHex: seed.toString(16).toUpperCase().padStart(8, '0').slice(0, 4),
    hour: local.hour,
    minute: local.minute,
    isNight: local.hour < 6 || local.hour >= 20,
    scene,
    biome: biomeFor(languageWeek),
    language: language30,
    className: className(language30),
    level: Math.floor(Math.sqrt(yearContributions)),
    yearContributions,
    hpThirds,
    floor: streaks.current,
    run: Math.max(1, streaks.runs),
    deaths: streaks.deaths,
    streaks,
    boss,
    roomCount,
    enemyCount,
    chestCount,
    contributionsLast24h: stats.contributionsLast24h,
    commitsToday: stats.commitsToday,
    prsToday,
    todayCount,
    relics: earnedRelics(stats).slice(0, 4),
    flavor,
    dungeon,
  };
}

/** Screen-reader description of the current run. */
export function altText(run: RunState): string {
  const relics = run.relics.length ? `Relics: ${run.relics.map((r) => r.name).join(', ')}.` : 'No relics yet.';
  const who = `${run.className}, level ${run.level}`;
  const hp = `HP ${run.hpThirds}/3, floor ${run.floor}, run #${run.run}, ${run.deaths} deaths`;
  let scene: string;
  if (run.scene === 'dungeon') {
    const parts = [
      `${run.roomCount} rooms`,
      `${run.enemyCount} ${run.enemyCount === 1 ? 'bug' : 'bugs'} to fight`,
      `${run.chestCount} ${run.chestCount === 1 ? 'chest' : 'chests'}`,
    ];
    if (run.boss) parts.push('and a merge-conflict boss');
    scene = `A pixel-art raccoon crawls today's dungeon in the ${titleCase(run.biome.name)}: ${parts.join(', ')}.`;
  } else if (run.scene === 'tombstone') {
    scene = `A tombstone reads: run #${run.run} ended on floor ${run.streaks.lastRunLength}. A ghostly raccoon floats nearby.`;
  } else {
    scene = 'No activity in the last 24 hours: the raccoon is asleep at a campfire beside a trash can, resting.';
  }
  return `Raccoon roguelite for ${run.username}. ${scene} ${who}. ${hp}. ${relics}`;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
