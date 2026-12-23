import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DayCount, Stats } from '../src/types.js';
import { analyzeStreaks, buildRun, isBossDay, roomCountFor } from '../src/game.js';
import { addDays } from '../src/time.js';
import { FLAVOR, RELICS, className, topLanguage } from '../src/content.js';
import { renderSvg, LAYOUT } from '../src/render.js';
import { allGrids, textWidth } from '../src/sprites.js';
import { shiftStats, updateReadme } from '../src/index.js';

const FIXTURES = ['busy-day', 'quiet-day', 'zero-day', 'streak-broken', 'boss-day'];
const load = (name: string): Stats => JSON.parse(readFileSync(`fixtures/${name}.json`, 'utf8')) as Stats;

/** Calendar ending at `today` whose last entries are `tail`. */
function cal(today: string, tail: number[], before = 0): DayCount[] {
  const days: DayCount[] = [];
  for (let i = 380; i >= 0; i--) days.push({ date: addDays(today, -i), count: before });
  tail.forEach((c, k) => (days[days.length - tail.length + k].count = c));
  return days;
}

test('same stats give the same run', () => {
  for (const f of FIXTURES) assert.deepEqual(buildRun(load(f)), buildRun(load(f)));
});

test('same stats render byte-identical SVG', () => {
  for (const f of FIXTURES) assert.equal(renderSvg(buildRun(load(f))), renderSvg(buildRun(load(f))));
});

test('the seed changes with the date', () => {
  const s = load('busy-day');
  assert.notEqual(buildRun(s).seed, buildRun(shiftStats(s, '2026-12-24')).seed);
});

test('room count maps 24h contributions into 3..8', () => {
  assert.equal(roomCountFor(1), 3);
  assert.equal(roomCountFor(3), 4);
  assert.equal(roomCountFor(10), 6);
  assert.equal(roomCountFor(25), 8);
  for (let n = 0; n <= 500; n++) {
    const r = roomCountFor(n);
    assert.ok(r >= 3 && r <= 8);
    if (n > 0) assert.ok(r >= roomCountFor(n - 1), 'monotonic');
  }
});

test('fixtures produce their intended scenes', () => {
  const busy = buildRun(load('busy-day'));
  assert.equal(busy.scene, 'dungeon');
  assert.equal(busy.boss, false);
  assert.equal(busy.roomCount, 7);
  assert.equal(busy.dungeon?.rooms.length, 7);
  assert.equal(busy.chestCount, 3);
  assert.equal(busy.className, 'Rust Scavenger');
  assert.equal(busy.biome.name, 'AZURE CRYPT');
  assert.equal(busy.relics.length, 4);

  const quiet = buildRun(load('quiet-day'));
  assert.equal(quiet.scene, 'dungeon');
  assert.equal(quiet.roomCount, 3);
  assert.equal(quiet.boss, false);

  const zero = buildRun(load('zero-day'));
  assert.equal(zero.scene, 'resting');
  assert.equal(zero.hpThirds, 3);
  assert.equal(zero.dungeon, null);
  assert.equal(zero.isNight, true);

  const broken = buildRun(load('streak-broken'));
  assert.equal(broken.scene, 'tombstone');
  assert.equal(broken.streaks.lastRunLength, 41);
  assert.equal(broken.hpThirds, 2);
  assert.equal(broken.floor, 0);

  const boss = buildRun(load('boss-day'));
  assert.equal(boss.scene, 'dungeon');
  assert.equal(boss.boss, true);
  assert.ok(boss.dungeon?.rooms.at(-1)?.boss);
});

test('streaks: alive through yesterday, HP drops a third per missed day', () => {
  const today = '2026-06-10';
  const alive = analyzeStreaks(cal(today, [0, 1, 1, 1, 0]), today); // today still in progress
  assert.equal(alive.current, 3);
  assert.equal(alive.missedDays, 0);
  assert.equal(alive.deaths, 0);
  assert.equal(alive.runs, 1);

  const one = analyzeStreaks(cal(today, [0, 1, 1, 1, 0, 0]), today);
  assert.equal(one.current, 0);
  assert.equal(one.missedDays, 1);
  assert.equal(one.brokeYesterday, true);
  assert.equal(one.deaths, 1);
  assert.equal(one.lastRunLength, 3);

  const many = analyzeStreaks(cal(today, [1, 0, 0, 0, 0, 0, 0]), today);
  assert.equal(many.missedDays, 3, 'capped at 3 = 0 HP');
  assert.equal(many.brokeYesterday, false);

  const runs = analyzeStreaks(cal(today, [1, 1, 0, 1, 0, 1, 1, 1]), today);
  assert.equal(runs.runs, 3);
  assert.equal(runs.deaths, 2);
  assert.equal(runs.current, 3);
});

test('boss day: top 10% of this year\'s active days', () => {
  const today = '2026-06-10';
  const days = cal(today, [], 0).map((d, i) => ({ ...d, count: d.date.startsWith('2026') ? 1 + (i % 10) : 0 }));
  days[days.length - 1].count = 100;
  assert.equal(isBossDay(days, today), true);
  days[days.length - 1].count = 2;
  assert.equal(isBossDay(days, today), false);
  days[days.length - 1].count = 0;
  assert.equal(isBossDay(days, today), false);
});

test('class names and top languages', () => {
  assert.equal(className('Rust'), 'Rust Scavenger');
  assert.equal(className(null), 'Feral Rummager');
  assert.match(className('Brainfuck'), /^Brainfuck \w+$/);
  assert.equal(topLanguage({ Go: 3, Rust: 5 }), 'Rust');
  assert.equal(topLanguage({}), null);
});

test('there are 12 relics and they are ordered most recent first', () => {
  assert.equal(RELICS.length, 12);
  const run = buildRun(load('busy-day'));
  const dates = run.relics.map((r) => r.earnedAt);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test('all text fits its slot', () => {
  for (const r of RELICS) assert.ok(textWidth(r.name) <= LAYOUT.relicWidth, r.name);
  for (const pool of Object.values(FLAVOR)) {
    for (const line of pool) assert.ok(textWidth(`> ${line}`) <= LAYOUT.flavorWidth, line);
  }
  for (const lang of ['Rust', 'JavaScript', 'Jupyter Notebook', 'TypeScript', 'Python', 'Dockerfile']) {
    const words = className(lang).toUpperCase().split(' ');
    const fits = textWidth(words.join(' ')) <= LAYOUT.classWidth;
    const twoLines = textWidth(words.slice(0, -1).join(' ')) <= LAYOUT.classWidth && textWidth(words.at(-1)!) <= LAYOUT.classWidth;
    assert.ok(fits || twoLines, className(lang));
  }
});

test('sprite grids are rectangular', () => {
  for (const [name, grid] of Object.entries(allGrids())) {
    const w = grid[0].length;
    for (const row of grid) assert.equal(row.length, w, `${name} has ragged rows`);
  }
});

test('every fixture renders a well-formed SVG under 150 KB', () => {
  for (const f of FIXTURES) {
    const svg = renderSvg(buildRun(load(f)));
    assert.ok(Buffer.byteLength(svg) < 150 * 1024, `${f} too big`);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(!/NaN|undefined|Infinity/.test(svg), `${f} has bad numbers`);
    assert.ok(svg.includes('prefers-reduced-motion'));
    assert.ok(!/<script|href="http/.test(svg), 'no scripts or external resources');
    // every referenced symbol is defined
    const defined = new Set([...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of svg.matchAll(/(?:href="#|url\(#)([^")]+)/g)) assert.ok(defined.has(m[1]), `${f}: #${m[1]} missing`);
  }
});

test('README block is inserted once and replaced in place', () => {
  const a = updateReadme('# Hi\n', 'assets/raccoon.svg', 'first "alt"');
  assert.match(a, /<!-- raccoon:start -->[\s\S]*first 'alt'[\s\S]*<!-- raccoon:end -->/);
  const b = updateReadme(a, 'assets/raccoon.svg', 'second');
  assert.equal(b.match(/raccoon:start/g)?.length, 1);
  assert.ok(b.includes('second') && !b.includes('first'));
});
