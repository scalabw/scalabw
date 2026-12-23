#!/usr/bin/env node
// CLI: render the raccoon widget from a fixture or from live GitHub data.
//
//   node dist/src/index.js --fixture busy-day [--date 2026-12-25] [--out out/x.svg]
//   node dist/src/index.js [--user name] [--tz Europe/Paris] [--date ...] [--out assets/raccoon.svg] [--readme README.md]
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Stats } from './types.js';
import { altText, buildRun } from './game.js';
import { renderSvg } from './render.js';
import { daysBetween, localParts, addDays } from './time.js';

const MAX_BYTES = 150 * 1024;

interface Args {
  fixture?: string;
  date?: string;
  out?: string;
  readme?: string;
  user?: string;
  tz?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === '--fixture') args.fixture = val();
    else if (a === '--date') args.date = val();
    else if (a === '--out') args.out = val();
    else if (a === '--readme') args.readme = val();
    else if (a === '--user') args.user = val();
    else if (a === '--tz') args.tz = val();
    else throw new Error(`unknown argument: ${a}`);
  }
  if (args.date && !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error('--date must be YYYY-MM-DD');
  return args;
}

interface Config {
  username?: string;
  timezone?: string;
}

function loadConfig(): Config {
  const p = resolve('raccoon.config.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Config) : {};
}

/** Move every date and timestamp in a fixture by whole days so its "today" becomes `date`. */
export function shiftStats(stats: Stats, date: string): Stats {
  const delta = daysBetween(localParts(stats.now, stats.timezone).date, date);
  if (delta === 0) return stats;
  const ms = delta * 86_400_000;
  const iso = (s: string) => new Date(new Date(s).getTime() + ms).toISOString();
  return {
    ...stats,
    now: iso(stats.now),
    calendar: stats.calendar.map((d) => ({ date: addDays(d.date, delta), count: d.count })),
    repos: stats.repos.map((r) => ({
      ...r,
      createdAt: iso(r.createdAt),
      starredAt: r.starredAt.map(iso),
      forkedAt: r.forkedAt.map(iso),
    })),
    pullRequests: stats.pullRequests.map((p) => ({
      ...p,
      createdAt: iso(p.createdAt),
      mergedAt: p.mergedAt ? iso(p.mergedAt) : null,
    })),
    reviewDates: stats.reviewDates.map(iso),
    issueDates: stats.issueDates.map(iso),
    commitTimes: stats.commitTimes.map(iso),
  };
}

const START = '<!-- raccoon:start -->';
const END = '<!-- raccoon:end -->';

/** Replace (or append) the widget block in the README, with fresh alt text. */
export function updateReadme(readme: string, svgPath: string, alt: string): string {
  const safeAlt = alt.replace(/"/g, "'").replace(/</g, '').replace(/>/g, '');
  const block = `${START}\n<p align="center">\n  <img src="${svgPath}" width="840" alt="${safeAlt}" />\n</p>\n${END}`;
  const re = new RegExp(`${START}[\\s\\S]*?${END}`);
  if (re.test(readme)) return readme.replace(re, block);
  return `${readme.replace(/\s*$/, '')}\n\n${block}\n`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  let stats: Stats;

  if (args.fixture) {
    const p = resolve('fixtures', `${args.fixture}.json`);
    if (!existsSync(p)) throw new Error(`no fixture at ${p}`);
    stats = JSON.parse(readFileSync(p, 'utf8')) as Stats;
    if (args.date) stats = shiftStats(stats, args.date);
  } else {
    const username = args.user ?? config.username ?? process.env.RACCOON_USER ?? process.env.GITHUB_REPOSITORY_OWNER;
    const timezone = args.tz ?? config.timezone ?? process.env.RACCOON_TZ ?? 'UTC';
    const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    if (!username) throw new Error('set a username: --user, raccoon.config.json, or RACCOON_USER');
    if (!token) throw new Error('set GITHUB_TOKEN to fetch live data (or use --fixture <name>)');
    const { fetchStats } = await import('./fetch.js');
    stats = await fetchStats({ username, timezone, token, date: args.date });
  }

  const run = buildRun(stats);
  const svg = renderSvg(run);
  const out = args.out ?? (args.fixture ? `out/${args.fixture}.svg` : 'assets/raccoon.svg');
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, svg);

  const bytes = Buffer.byteLength(svg);
  const alt = altText(run);
  console.log(`${out}: ${(bytes / 1024).toFixed(1)} KB, scene=${run.scene}, loop=${run.dungeon?.duration ?? '-'}s`);
  console.log(`alt: ${alt}`);

  if (args.readme) {
    const readmePath = resolve(args.readme);
    const current = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : `# Hi, I'm ${run.username}\n`;
    // the image path as seen from the README (e.g. raccoon/assets/raccoon.svg)
    const src = relative(dirname(readmePath), resolve(out)).split('\\').join('/');
    const next = updateReadme(current, src, alt);
    if (next !== current) writeFileSync(readmePath, next);
  }

  if (bytes > MAX_BYTES) {
    console.error(`SVG is ${bytes} bytes, over the ${MAX_BYTES} byte budget`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
