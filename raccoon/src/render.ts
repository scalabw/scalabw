// RunState -> self-contained animated SVG string.
//
// Everything is drawn on a 280x140 logical pixel grid and scaled 3x. All motion is
// precomputed CSS keyframes; with prefers-reduced-motion the attributes on each
// element describe a single "poster" frame, so the static image still tells the story.
import type { Biome, RunState } from './types.js';
import type { Dungeon, Encounter, Segment } from './dungeon.js';
import { FLOOR_Y, VIEW_W, raccoonXAt, timeAtX } from './dungeon.js';
import {
  BANNER_GRID,
  BARREL, BONE, BOSS, BUG, CAMPFIRE, CANDLE, CHEST_CLOSED, CHEST_OPEN, COBWEB, COIN, CRATE, DOOR, FISHBONE,
  GHOST_PAL, ICONS, PAL, POOF, PORTRAIT, RACCOON, SKULL, SLASH, SLIME, SPARKLE, TOMBSTONE, TORCH, TRASHCAN,
  glyph, gridToPaths, textWidth, type Grid,
} from './sprites.js';
import { altText } from './game.js';
import { shortDate } from './time.js';

const SCALE = 3;
const W = 280;
const H = 140;
const TOP_H = 76;
const C = {
  frame: '#0d0a12',
  border: '#3b3352',
  borderHi: '#5a4f78',
  panel: '#17121f',
  text: '#f6f2e8',
  soft: '#cfcddb',
  dim: '#7d8794',
  faint: '#8d8ba3',
  orange: '#ff8a3d',
  red: '#e0475b',
  redHi: '#ff8a9a',
  redDark: '#3a2230',
  gold: '#ffd65a',
  green: '#5fd4a0',
};

const num = (n: number) => String(Math.round(n * 100) / 100);

// ---------------------------------------------------------------- SVG builder with animation tracks

class Svg {
  private defs = new Map<string, string>();
  private css: string[] = [];
  private n = 0;
  constructor(readonly T: number, readonly tp: number) {}

  symbol(id: string, grid: Grid, pal: Record<string, string> = PAL): string {
    if (!this.defs.has(id)) this.defs.set(id, `<symbol id="${id}" overflow="visible">${gridToPaths(grid, pal)}</symbol>`);
    return id;
  }
  def(id: string, markup: string): string {
    if (!this.defs.has(id)) this.defs.set(id, markup);
    return id;
  }
  use(id: string, x: number, y: number, attrs = ''): string {
    return `<use href="#${id}" x="${num(x)}" y="${num(y)}"${attrs}/>`;
  }
  sprite(id: string, grid: Grid, x: number, y: number, attrs = '', pal?: Record<string, string>): string {
    return this.use(this.symbol(id, grid, pal), x, y, attrs);
  }

  /** Pixel-font text: each glyph is a reusable symbol filled by the parent group. */
  text(str: string, x: number, y: number, color: string, scale = 1, attrs = ''): string {
    let cx = 0;
    let uses = '';
    for (const ch of str.toUpperCase()) {
      const g = glyph(ch);
      if (ch !== ' ') {
        const id = `f${ch.toUpperCase().charCodeAt(0)}`;
        if (!this.defs.has(id)) {
          const d: string[] = [];
          g.forEach((row, ry) => {
            let rx = 0;
            while (rx < row.length) {
              if (row[rx] !== '#') {
                rx++;
                continue;
              }
              let n = 1;
              while (row[rx + n] === '#') n++;
              d.push(`M${rx} ${ry}h${n}v1h-${n}z`);
              rx += n;
            }
          });
          this.defs.set(id, `<symbol id="${id}" overflow="visible"><path d="${d.join('')}"/></symbol>`);
        }
        uses += `<use href="#${id}" x="${cx}"/>`;
      }
      cx += g[0].length + 1;
    }
    const tf = scale === 1 ? `translate(${num(x)} ${num(y)})` : `translate(${num(x)} ${num(y)}) scale(${scale})`;
    return `<g fill="${color}" transform="${tf}"${attrs}>${uses}</g>`;
  }

  /** A free-running CSS animation (sprite cycles, flicker). Returns a class name. */
  loop(keyframes: string, duration: number, timing = 'linear', delay = 0): string {
    const k = `l${this.n++}`;
    this.css.push(
      `.${k}{animation:${k} ${num(duration)}s ${timing} infinite${delay ? ` ${num(delay)}s` : ''}}@keyframes ${k}{${keyframes}}`,
    );
    return k;
  }

  private pct(t: number): number {
    return Math.min(100, Math.max(0, Math.round((t / this.T) * 100000) / 1000));
  }

  private timeline(stops: Array<[number, string]>): string {
    const k = `t${this.n++}`;
    const body = stops.map(([p, v]) => `${p}%{${v}}`).join('');
    this.css.push(`.${k}{animation:${k} ${num(this.T)}s linear infinite}@keyframes ${k}{${body}}`);
    return k;
  }

  /** Opacity that holds each value until the next change (changes at times in seconds). */
  stepOpacity(changes: Array<[number, number]>): string {
    const sorted = [...changes].sort((a, b) => a[0] - b[0]);
    if (!sorted.length || sorted[0][0] > 0) sorted.unshift([0, sorted.length ? 1 - sorted[0][1] : 1]);
    const stops: Array<[number, string]> = [];
    let prev = sorted[0][1];
    stops.push([0, `opacity:${prev}`]);
    for (const [t, v] of sorted.slice(1)) {
      const p = this.pct(t);
      if (v === prev) continue;
      stops.push([Math.max(0, Math.round((p - 0.001) * 1000) / 1000), `opacity:${prev}`]);
      stops.push([p, `opacity:${v}`]);
      prev = v;
    }
    stops.push([100, `opacity:${prev}`]);
    let poster = sorted[0][1];
    for (const [t, v] of sorted) if (t <= this.tp) poster = v;
    return ` class="${this.timeline(dedupe(stops))}" opacity="${poster}"`;
  }

  /** Opacity interpolated linearly between keyed values. */
  linearOpacity(points: Array<[number, number]>): string {
    const stops = points.map(([t, v]) => [this.pct(t), `opacity:${v}`] as [number, string]);
    return ` class="${this.timeline(dedupe(stops))}" opacity="${num(interp(points, this.tp))}"`;
  }

  /** translate(x, y) interpolated linearly between keyed points. */
  translate(points: Array<[number, number, number]>): string {
    const stops = points.map(([t, x, y]) => [this.pct(t), `transform:translate(${num(x)}px,${num(y)}px)`] as [number, string]);
    const px = interp(points.map(([t, x]) => [t, x]), this.tp);
    const py = interp(points.map(([t, , y]) => [t, y]), this.tp);
    return ` class="${this.timeline(dedupe(stops))}" transform="translate(${num(px)} ${num(py)})"`;
  }

  document(body: string, title: string): string {
    const style =
      this.css.join('') + '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}" ` +
      `shape-rendering="crispEdges" role="img" aria-label="${esc(title)}">` +
      `<title>${esc(title)}</title><style>${style}</style><defs>${[...this.defs.values()].join('')}</defs>${body}</svg>`
    );
  }
}

function dedupe(stops: Array<[number, string]>): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  for (const s of stops) {
    const last = out[out.length - 1];
    if (last && last[0] === s[0]) {
      // keep both values at a shared stop only if it is the hold boundary; otherwise last wins
      last[1] = s[1];
    } else out.push([s[0], s[1]]);
  }
  if (out[0][0] !== 0) out.unshift([0, out[0][1]]);
  if (out[out.length - 1][0] !== 100) out.push([100, out[out.length - 1][1]]);
  return out;
}

function interp(points: Array<[number, number]>, t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t0, v0] = points[i - 1];
    const [t1, v1] = points[i];
    if (t <= t1) return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return points[points.length - 1][1];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------- shared pieces

function patterns(svg: Svg, b: Biome): void {
  svg.def(
    'brick',
    `<pattern id="brick" width="16" height="8" patternUnits="userSpaceOnUse">` +
      `<rect width="16" height="8" fill="${b.mortar}"/>` +
      `<rect width="7" height="3" fill="${b.wallA}"/><rect x="8" width="8" height="3" fill="${b.wallB}"/>` +
      `<rect y="4" width="3" height="3" fill="${b.wallB}"/><rect x="4" y="4" width="8" height="3" fill="${b.wallA}"/>` +
      `<rect x="13" y="4" width="3" height="3" fill="${b.wallB}"/></pattern>`,
  );
  svg.def(
    'floor',
    `<pattern id="floor" width="8" height="12" patternUnits="userSpaceOnUse">` +
      `<rect width="8" height="12" fill="${b.floor}"/><rect width="8" height="2" fill="${b.floorTop}"/>` +
      `<rect x="7" y="2" width="1" height="10" fill="${b.floorDark}"/><rect y="7" width="8" height="1" fill="${b.floorDark}"/></pattern>`,
  );
  svg.def(
    'rock',
    `<pattern id="rock" width="12" height="9" patternUnits="userSpaceOnUse">` +
      `<rect width="12" height="9" fill="${b.rock}"/><rect x="1" y="1" width="5" height="3" fill="${b.pillarLo}"/>` +
      `<rect x="7" y="5" width="4" height="3" fill="${b.pillarLo}"/></pattern>`,
  );
  svg.def('c16', `<clipPath id="c16"><rect width="16" height="16"/></clipPath>`);
  svg.def('c24', `<clipPath id="c24"><rect width="24" height="16"/></clipPath>`);
}

/** Back wall, ceiling band, and floor across [0, width). */
function room(width: number, b: Biome): string {
  return (
    `<rect width="${width}" height="${TOP_H}" fill="${b.ceil}"/>` +
    `<rect y="8" width="${width}" height="${FLOOR_Y - 8}" fill="url(#brick)"/>` +
    `<rect y="8" width="${width}" height="2" fill="${b.pillarLo}"/>` +
    `<rect y="${FLOOR_Y}" width="${width}" height="${TOP_H - FLOOR_Y}" fill="url(#floor)"/>`
  );
}

function windowAt(svg: Svg, x: number, night: boolean, b: Biome): string {
  const sky = night ? '#0d1b3a' : '#7fc8ff';
  let s = `<rect x="${x - 1}" y="15" width="16" height="16" fill="${b.pillarLo}"/><rect x="${x}" y="16" width="14" height="14" fill="${sky}"/>`;
  if (night) {
    s += svg.sprite('i-moon', ICONS.moon, x + 6, 18);
    s += `<rect x="${x + 2}" y="19" width="1" height="1" fill="#fff"/><rect x="${x + 4}" y="26" width="1" height="1" fill="#fff"/><rect x="${x + 11}" y="27" width="1" height="1" fill="#cfe"/>`;
  } else {
    s += svg.sprite('i-sun', ICONS.sun, x + 4, 18);
    s += `<rect x="${x + 1}" y="27" width="5" height="2" fill="#fff"/><rect x="${x + 8}" y="25" width="4" height="2" fill="#fff"/>`;
    // light shaft down to the floor
    s += `<path fill="#fff6c0" opacity=".07" d="M${x} 30h14l8 34h-30z"/>`;
  }
  s += `<rect x="${x + 4}" y="16" width="1" height="14" fill="${b.pillarLo}"/><rect x="${x + 9}" y="16" width="1" height="14" fill="${b.pillarLo}"/>`;
  s += `<rect x="${x - 2}" y="31" width="18" height="2" fill="${b.pillarHi}"/>`;
  return s;
}

function torchAt(svg: Svg, x: number, i: number): string {
  const glow = svg.loop('0%,100%{opacity:.9}50%{opacity:.6}', 0.9, 'steps(2)', -0.2 * i);
  const a = svg.loop('0%,49.9%{opacity:1}50%,100%{opacity:0}', 0.5, 'linear', -0.13 * i);
  const bcls = svg.loop('0%,49.9%{opacity:0}50%,100%{opacity:1}', 0.5, 'linear', -0.13 * i);
  return (
    `<g class="${glow}"><path fill="#ffb347" opacity=".10" d="M${x - 8} 16h21v4h4v12h-4v4h-21v-4h-4v-12h4z"/>` +
    `<path fill="#ffb347" opacity=".12" d="M${x - 3} 18h11v3h3v8h-3v3h-11v-3h-3v-8h3z"/></g>` +
    svg.sprite('torch1', TORCH[0], x, 22, ` class="${a}"`) +
    svg.sprite('torch2', TORCH[1], x, 22, ` class="${bcls}" opacity="0"`)
  );
}

function banner(svg: Svg, x: number, b: Biome, boss: boolean): string {
  const pal = { ...PAL, X: boss ? '#8f2440' : b.banner, A: boss ? C.gold : b.accent };
  return svg.sprite(boss ? 'banner-boss' : 'banner', BANNER_GRID, x, 10, '', pal);
}

function hud(svg: Svg, run: RunState, left: string, leftColor = C.text): string {
  let s = svg.text(left, 4, 2, leftColor);
  const icon = run.isNight ? svg.sprite('i-moon', ICONS.moon, 263, 1) : svg.sprite('i-sun', ICONS.sun, 263, 1);
  const right = `${shortDate(run.date)}`;
  const seed = `SEED ${run.seedHex}`;
  s += svg.text(right, 259 - textWidth(right), 2, C.soft);
  s += svg.text(seed, 259 - textWidth(right) - 8 - textWidth(seed), 2, C.dim);
  return s + icon;
}

// ---------------------------------------------------------------- top panel: dungeon

function posterTime(d: Dungeon): number {
  const s = d.segments.find((x) => x.kind === 'fight' || x.kind === 'boss') ?? d.segments.find((x) => x.kind === 'open');
  // just after the first hit lands: damage number up, enemy not mid-flash
  if (s) return s.t0 + 0.45;
  const w = d.segments.find((x) => x.kind === 'walk');
  return w ? (w.t0 + w.t1) / 2 : 1;
}

function dungeonScene(svg: Svg, run: RunState, d: Dungeon): string {
  const b = run.biome;
  const T = d.duration;
  let world = room(d.width, b);

  // corridors: low rock ceiling, darker back wall, pillars at room edges
  for (const c of d.corridors) {
    world += `<rect x="${c.x}" y="8" width="${c.width}" height="${FLOOR_Y - 8}" fill="${b.mortar}" opacity=".55"/>`;
    world += `<rect x="${c.x}" y="8" width="${c.width}" height="20" fill="url(#rock)"/><rect x="${c.x}" y="28" width="${c.width}" height="1" fill="${b.pillarLo}"/>`;
  }
  for (const r of d.rooms) {
    for (const px of [r.x - 3, r.x + r.width - 3]) {
      if (px < 0 || px > d.width - 6) continue;
      world += `<rect x="${px}" y="8" width="6" height="${FLOOR_Y - 8}" fill="${b.pillar}"/><rect x="${px}" y="8" width="1" height="${FLOOR_Y - 8}" fill="${b.pillarHi}"/><rect x="${px + 5}" y="8" width="1" height="${FLOOR_Y - 8}" fill="${b.pillarLo}"/><rect x="${px - 1}" y="8" width="8" height="3" fill="${b.pillarHi}"/>`;
    }
  }

  // decor behind everything
  let torchN = 0;
  const lights: string[] = [];
  for (const r of d.rooms) {
    for (const dec of r.decor) {
      switch (dec.kind) {
        case 'window':
          world += windowAt(svg, dec.x, run.isNight, b);
          break;
        case 'torch':
          lights.push(torchAt(svg, dec.x, torchN++));
          break;
        case 'banner':
          world += banner(svg, dec.x, b, r.boss);
          break;
        case 'cobweb':
          world += svg.sprite('cobweb', COBWEB, dec.x + 3, 10, ' opacity=".35"');
          break;
        case 'barrel':
          world += svg.sprite('barrel', BARREL, dec.x, FLOOR_Y - 10);
          break;
        case 'crate':
          world += svg.sprite('crate', CRATE, dec.x, FLOOR_Y - 8);
          break;
        case 'bones':
          world += svg.sprite('bone', BONE, dec.x, FLOOR_Y - 3);
          break;
        case 'skull':
          world += svg.sprite('skull', SKULL, dec.x, FLOOR_Y - 5);
          break;
        case 'grave':
          world += svg.sprite('tombstone', TOMBSTONE, dec.x, FLOOR_Y - TOMBSTONE.length);
          break;
      }
    }
  }
  if (run.isNight) world += `<rect width="${d.width}" height="${TOP_H}" fill="#03040c" opacity=".38"/>`;
  world += lights.join('');

  // exit door
  const doorGlow = svg.loop('0%,100%{opacity:.25}50%{opacity:.5}', 1.2, 'steps(2)');
  world += svg.sprite('door', DOOR, d.doorX, FLOOR_Y - DOOR.length);
  world += `<rect class="${doorGlow}" x="${d.doorX + 4}" y="${FLOOR_Y - 16}" width="6" height="14" fill="${C.green}"/>`;
  world += svg.text('EXIT', d.doorX + 8 - textWidth('EXIT') / 2, FLOOR_Y - DOOR.length - 7, C.green);

  // encounters
  const segFor = (e: Encounter) => d.segments.find((s) => s.target === e.id)!;
  for (const e of d.encounters) world += encounter(svg, e, segFor(e), run);

  // the raccoon
  world += raccoon(svg, d);

  // camera follows the raccoon, clamped to the world
  const maxCam = Math.max(0, d.width - VIEW_W);
  const camAt = (t: number) => Math.min(maxCam, Math.max(0, raccoonXAt(d, t) - 96));
  const times = new Set<number>([0, T]);
  for (const s of d.segments) {
    times.add(s.t0);
    times.add(s.t1);
    if (s.kind === 'walk' && s.x1 > s.x0) {
      for (const edge of [96, 96 + maxCam]) {
        if (s.x0 < edge && s.x1 > edge) times.add(s.t0 + ((edge - s.x0) / (s.x1 - s.x0)) * (s.t1 - s.t0));
      }
    }
  }
  const camPts = [...times].sort((a, b2) => a - b2).map((t) => [t, -camAt(t), 0] as [number, number, number]);
  let s = `<g${svg.translate(camPts)}>${world}</g>`;

  // HUD: floor + room counter that ticks as the raccoon enters each room
  s += `<rect width="${VIEW_W}" height="8" fill="${b.ceil}" opacity=".85"/>`;
  const floorLabel = `FLOOR ${run.floor}`;
  s += hud(svg, run, floorLabel);
  const rx = 4 + textWidth(floorLabel) + 8;
  d.rooms.forEach((r, i) => {
    const enter = i === 0 ? 0 : timeAtX(d, r.x - 8);
    const leave = i === d.rooms.length - 1 ? T + 1 : timeAtX(d, d.rooms[i + 1].x - 8);
    const label = r.boss ? `BOSS ROOM ${i + 1}/${d.rooms.length}` : `ROOM ${i + 1}/${d.rooms.length}`;
    const changes: Array<[number, number]> = i === 0 ? [[0, 1], [leave, 0]] : [[0, 0], [enter, 1]];
    if (i > 0 && leave <= T) changes.push([leave, 0]);
    s += svg.text(label, rx, 2, r.boss ? C.red : C.dim, 1, svg.stepOpacity(changes));
  });

  // title card + fade to black at the loop seam
  const fade = d.segments[d.segments.length - 1];
  s += `<rect width="${VIEW_W}" height="${TOP_H}" fill="#000"${svg.linearOpacity([[0, 1], [0.55, 1], [1.05, 0], [fade.t0, 0], [T, 1]])}/>`;
  const title = `FLOOR ${run.floor}`;
  s += `<g${svg.stepOpacity([[0, 1], [0.9, 0]])}>${svg.text(title, 136 - textWidth(title, 2) / 2, 26, C.text, 2)}${svg.text(b.name, 136 - textWidth(b.name) / 2, 42, b.accent)}</g>`;
  const cleared = run.boss ? 'BOSS DEFEATED' : 'FLOOR CLEARED';
  s += `<g${svg.stepOpacity([[0, 0], [fade.t0 + 0.35, 1]])}>${svg.text(cleared, 136 - textWidth(cleared) / 2, 34, C.gold)}</g>`;
  return s;
}

function encounter(svg: Svg, e: Encounter, seg: Segment, run: RunState): string {
  const { t0, t1 } = seg;
  let s = '';
  if (e.kind === 'bug' || e.kind === 'slime') {
    const frames = e.kind === 'bug' ? BUG : SLIME;
    const y = FLOOR_Y - 10;
    const a = svg.loop('0%,49.9%{opacity:1}50%,100%{opacity:0}', 0.6, 'linear', -0.11 * e.id);
    const bcls = svg.loop('0%,49.9%{opacity:0}50%,100%{opacity:1}', 0.6, 'linear', -0.11 * e.id);
    const alive = svg.stepOpacity([[0, 1], [t0 + 0.3, 0.3], [t0 + 0.4, 1], [t0 + 0.6, 0.3], [t0 + 0.7, 1], [t1, 0]]);
    s += `<g${alive}>${svg.sprite(`${e.kind}1`, frames[0], e.x, y, ` class="${a}"`)}${svg.sprite(`${e.kind}2`, frames[1], e.x, y, ` class="${bcls}" opacity="0"`)}</g>`;
    s += svg.sprite('poof', POOF, e.x + 1, y + 2, svg.stepOpacity([[0, 0], [t1, 1], [t1 + 0.35, 0]]));
    const dmg = `-${1 + ((e.id * 7 + run.seed) % 3)}`;
    s += `<g${svg.stepOpacity([[0, 0], [t0 + 0.3, 1], [t0 + 0.75, 0]])}><g${svg.translate([[0, 0, 0], [t0 + 0.3, 0, 0], [t0 + 0.75, 0, -7], [svg.T, 0, -7]])}>${svg.text(dmg, e.x + 3, y - 8, C.gold)}</g></g>`;
  } else if (e.kind === 'chest') {
    const y = FLOOR_Y - 10;
    const open = t0 + 0.25;
    s += svg.sprite('chest', CHEST_CLOSED, e.x, y, svg.stepOpacity([[0, 1], [open, 0]]));
    s += svg.sprite('chest-open', CHEST_OPEN, e.x, y, svg.stepOpacity([[0, 0], [open, 1]]));
    s += `<g${svg.stepOpacity([[0, 0], [open, 1], [open + 0.5, 0]])}>${svg.sprite('sparkle', SPARKLE, e.x - 3, y - 6)}${svg.sprite('sparkle', SPARKLE, e.x + 10, y - 3)}</g>`;
    s += `<g${svg.stepOpacity([[0, 0], [open, 1], [open + 0.6, 0]])}><g${svg.translate([[0, 0, 0], [open, 0, 0], [open + 0.6, 0, -10], [svg.T, 0, -10]])}>${svg.sprite('coin', COIN, e.x + 4, y - 4)}</g></g>`;
  } else if (e.kind === 'boss') {
    const y = FLOOR_Y - BOSS.length;
    const bob = svg.loop('0%,49.9%{transform:translate(0,0)}50%,100%{transform:translate(0,1px)}', 0.8);
    const hits = [0.4, 0.9, 1.4, 1.9].map((h) => t0 + h);
    const flashes: Array<[number, number]> = [[0, 1]];
    for (const h of hits) flashes.push([h, 0.35], [h + 0.1, 1]);
    flashes.push([t1, 0]);
    s += `<g${svg.stepOpacity(flashes)}><g class="${bob}">${svg.sprite('boss', BOSS, e.x, y)}</g>`;
    // name + HP bar
    const label = 'MERGE CONFLICT';
    s += svg.text(label, e.x + 12 - textWidth(label) / 2, y - 14, C.red);
    s += `<rect x="${e.x - 1}" y="${y - 6}" width="26" height="4" fill="#000"/>`;
    hits.forEach((h, i) => {
      s += `<rect x="${e.x + i * 6}" y="${y - 5}" width="5" height="2" fill="${C.red}"${svg.stepOpacity([[0, 1], [h, 0]])}/>`;
    });
    s += `</g>`;
    s += `<g${svg.stepOpacity([[0, 0], [t1, 1], [t1 + 0.45, 0]])}>${svg.sprite('poof', POOF, e.x, y + 4)}${svg.sprite('poof', POOF, e.x + 12, y + 8)}${svg.sprite('poof', POOF, e.x + 6, y)}</g>`;
    hits.forEach((h, i) => {
      const txt = i === 3 ? 'CRIT!' : `-${2 + i}`;
      s += `<g${svg.stepOpacity([[0, 0], [h, 1], [h + 0.4, 0]])}><g${svg.translate([[0, 0, 0], [h, 0, 0], [h + 0.4, 0, -6], [svg.T, 0, -6]])}>${svg.text(txt, e.x + 4 + (i % 2) * 8, y - 22 + (i % 2) * 3, C.gold)}</g></g>`;
    });
  }
  return s;
}

function raccoon(svg: Svg, d: Dungeon): string {
  const y = FLOOR_Y - 16;
  const pts: Array<[number, number, number]> = [];
  for (const s of d.segments) {
    pts.push([s.t0, s.x0, y], [s.t1, s.x1, y]);
  }
  // at the loop seam the raccoon jumps back to the entrance (hidden by the fade)
  const fade = d.segments[d.segments.length - 1];
  pts.pop();
  pts.push([d.duration - 0.001, fade.x1, y], [d.duration, d.startX, y]);

  const during = (kinds: Segment['kind'][]) => {
    const ch: Array<[number, number]> = [[0, 0]];
    for (const s of d.segments) {
      if (kinds.includes(s.kind)) ch.push([s.t0, 1], [s.t1, 0]);
    }
    // merge adjacent on/off at identical times
    const merged: Array<[number, number]> = [];
    for (const c of ch) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last[0] - c[0]) < 1e-6) last[1] = c[1];
      else merged.push(c);
    }
    return svg.stepOpacity(merged);
  };

  const walk = svg.loop('from{transform:translateX(0)}to{transform:translateX(-64px)}', d.walkCycle, 'steps(4)');
  const attack = svg.loop('from{transform:translateX(0)}to{transform:translateX(-48px)}', 0.3, 'steps(2)');
  const blink = svg.loop('0%,91.9%{transform:translateX(0)}92%,100%{transform:translateX(-16px)}', 2.6);

  const walkStrip = RACCOON.walk.map((g, i) => svg.sprite(`rac-walk${i}`, g, i * 16, 0)).join('');
  const attackStrip =
    svg.sprite('rac-attack', RACCOON.attack, 0, 0) + svg.sprite('slash', SLASH, 17, 5) + svg.sprite('rac-idle1', RACCOON.idle1, 24, 0);
  const idleStrip = svg.sprite('rac-idle1', RACCOON.idle1, 0, 0) + svg.sprite('rac-idle2', RACCOON.idle2, 16, 0);

  const enter = d.segments.find((s) => s.kind === 'enter')!;
  const vis = svg.linearOpacity([[0, 1], [enter.t0, 1], [enter.t1, 0], [d.duration - 0.001, 0], [d.duration, 1]]);

  return (
    `<g${svg.translate(pts)}><g${vis}>` +
    `<g${during(['walk'])}><g clip-path="url(#c16)"><g class="${walk}">${walkStrip}</g></g></g>` +
    `<g${during(['fight', 'boss'])}><g clip-path="url(#c24)"><g class="${attack}">${attackStrip}</g></g></g>` +
    `<g${during(['idle', 'open', 'enter', 'fade'])}><g clip-path="url(#c16)"><g class="${blink}">${idleStrip}</g></g></g>` +
    `</g></g>`
  );
}

// ---------------------------------------------------------------- top panel: resting / tombstone

function restingScene(svg: Svg, run: RunState): string {
  const b = run.biome;
  let s = room(VIEW_W, b);
  s += windowAt(svg, 36, run.isNight, b);
  s += banner(svg, 224, b, false);
  s += svg.sprite('cobweb', COBWEB, 3, 10, ' opacity=".35"');
  if (run.isNight) s += `<rect width="${VIEW_W}" height="${TOP_H}" fill="#03040c" opacity=".45"/>`;

  const fx = 124;
  // firelight
  const glow = svg.loop('0%,100%{opacity:1}50%{opacity:.7}', 0.7, 'steps(2)');
  s += `<g class="${glow}"><path fill="#ff8a3d" opacity=".07" d="M${fx - 30} 34h76v6h8v24h-92v-24h8z"/><path fill="#ffb347" opacity=".10" d="M${fx - 14} 42h44v6h6v16h-56v-16h6z"/></g>`;
  const fa = svg.loop('0%,49.9%{opacity:1}50%,100%{opacity:0}', 0.4);
  const fb = svg.loop('0%,49.9%{opacity:0}50%,100%{opacity:1}', 0.4);
  s += svg.sprite('fire1', CAMPFIRE[0], fx, FLOOR_Y - 12, ` class="${fa}"`);
  s += svg.sprite('fire2', CAMPFIRE[1], fx, FLOOR_Y - 12, ` class="${fb}" opacity="0"`);

  // trash can + snack remains
  s += svg.sprite('trashcan', TRASHCAN, fx + 30, FLOOR_Y - TRASHCAN.length);
  s += svg.sprite('fishbone', FISHBONE, fx + 46, FLOOR_Y - 3);

  // sleeping raccoon, breathing
  const breathe = svg.loop('from{transform:translateX(0)}to{transform:translateX(-32px)}', 2.4, 'steps(2)');
  s += `<g transform="translate(${fx - 22} ${FLOOR_Y - 16})"><g clip-path="url(#c16)"><g class="${breathe}">${svg.sprite('rac-sleep1', RACCOON.sleep[0], 0, 0)}${svg.sprite('rac-sleep2', RACCOON.sleep[1], 16, 0)}</g></g></g>`;

  // drifting Zs
  for (let i = 0; i < 3; i++) {
    const z = svg.loop(
      '0%{transform:translate(0,0);opacity:0}15%{opacity:1}80%{opacity:1}100%{transform:translate(6px,-16px);opacity:0}',
      3,
      'linear',
      -i,
    );
    const zx = fx - 10;
    const zy = FLOOR_Y - 14;
    const poster = [`translate(${2 * i} ${-5 * i})`, `opacity="${i === 2 ? 0 : 1}"`];
    s += `<g transform="${poster[0]}"><g class="${z}" ${poster[1]}>${svg.text('Z', zx, zy, C.soft, i === 1 ? 2 : 1)}</g></g>`;
  }

  // label
  const label = 'RESTING';
  const lw = textWidth(label, 2);
  s += `<rect x="${136 - lw / 2 - 5}" y="13" width="${lw + 10}" height="16" fill="#000" opacity=".45"/>`;
  s += svg.text(label, 136 - lw / 2, 16, b.accent, 2);

  s += `<rect width="${VIEW_W}" height="8" fill="${b.ceil}" opacity=".85"/>`;
  s += hud(svg, run, `FLOOR ${run.floor}  CAMP`);
  return s;
}

function tombstoneScene(svg: Svg, run: RunState): string {
  const b = run.biome;
  let s = room(VIEW_W, b);
  s += windowAt(svg, 36, run.isNight, b);
  s += svg.sprite('cobweb', COBWEB, 3, 10, ' opacity=".35"');
  s += `<rect width="${VIEW_W}" height="${TOP_H}" fill="#03040c" opacity="${run.isNight ? 0.5 : 0.3}"/>`;

  const tx = 128;
  const ty = FLOOR_Y - TOMBSTONE.length;
  const cf = svg.loop('0%,49.9%{opacity:1}50%,100%{opacity:0}', 0.5);
  const cg = svg.loop('0%,49.9%{opacity:0}50%,100%{opacity:1}', 0.5);
  for (const cx of [tx - 12, tx + 26]) {
    s += svg.sprite('candle1', CANDLE[0], cx, FLOOR_Y - 6, ` class="${cf}"`);
    s += svg.sprite('candle2', CANDLE[1], cx, FLOOR_Y - 6, ` class="${cg}" opacity="0"`);
  }
  s += svg.sprite('tombstone', TOMBSTONE, tx, ty);
  s += svg.sprite('skull', SKULL, tx - 24, FLOOR_Y - 5);
  s += svg.sprite('bone', BONE, tx + 40, FLOOR_Y - 3);

  // ghost raccoon drifting above the grave
  const bob = svg.loop('0%,100%{transform:translate(0,0)}50%{transform:translate(0,-3px)}', 2.2, 'steps(3)');
  s += `<g opacity=".6"><g class="${bob}">${svg.sprite('ghost', RACCOON.idle1, tx + 34, ty - 6, '', GHOST_PAL)}</g></g>`;

  const l1 = `RUN #${run.run} ENDED`;
  const l2 = `ON FLOOR ${run.streaks.lastRunLength}`;
  s += svg.text(l1, 136 - textWidth(l1, 2) / 2, 13, C.text, 2);
  s += svg.text(l2, 136 - textWidth(l2) / 2, 27, C.red);

  s += `<rect width="${VIEW_W}" height="8" fill="${b.ceil}" opacity=".85"/>`;
  s += hud(svg, run, 'GAME OVER', C.red);
  return s;
}

// ---------------------------------------------------------------- bottom panel

function summary(svg: Svg, run: RunState): string {
  const b = run.biome;
  let s = `<rect x="4" y="84" width="272" height="42" fill="${C.panel}"/><rect x="3.5" y="83.5" width="273" height="43" fill="none" stroke="${C.border}"/>`;

  // portrait
  s += `<rect x="8" y="89" width="32" height="32" fill="${b.floor}"/><rect x="8" y="113" width="32" height="8" fill="${b.floorDark}"/>`;
  s += `<rect x="8.5" y="89.5" width="31" height="31" fill="none" stroke="${C.dim}"/>`;
  s += `<g transform="translate(10 95) scale(2)">${svg.use(svg.symbol('portrait', PORTRAIT), 0, 0)}</g>`;

  // class, level, xp
  const LEFT = 45;
  const LEFT_W = 59;
  const cls = run.className.toUpperCase();
  let y = 89;
  if (textWidth(cls) <= LEFT_W) {
    s += svg.text(cls, LEFT, y, C.orange);
    y = 97;
  } else {
    const cut = cls.lastIndexOf(' ');
    s += svg.text(cls.slice(0, cut), LEFT, 88, C.orange);
    s += svg.text(cls.slice(cut + 1), LEFT, 95, C.orange);
    y = 102;
  }
  s += svg.text('LV', LEFT, y + 5, C.dim);
  s += svg.text(String(run.level), LEFT + 10, y, C.text, 2);
  const next = (run.level + 1) ** 2;
  const xp = `XP ${run.yearContributions}/${next}`;
  s += svg.text(xp, LEFT, y + 13, C.dim);
  const base = run.level ** 2;
  const frac = next > base ? (run.yearContributions - base) / (next - base) : 0;
  s += `<rect x="${LEFT}" y="${y + 20}" width="${LEFT_W}" height="2" fill="#2a2338"/><rect x="${LEFT}" y="${y + 20}" width="${Math.max(1, Math.round(LEFT_W * frac))}" height="2" fill="${C.gold}"/>`;

  // dividers
  for (const dx of [107, 174]) {
    s += `<path fill="${C.border}" d="${Array.from({ length: 18 }, (_, i) => `M${dx} ${88 + i * 2}h1v1h-1z`).join('')}"/>`;
  }

  // HP, floor, run, deaths
  const MID = 111;
  const MID_R = 170;
  s += svg.sprite('i-heart', ICONS.heart, MID, 89);
  s += `<rect x="120" y="89" width="51" height="7" fill="${C.frame}"/>`;
  for (let i = 0; i < 3; i++) {
    const on = i < run.hpThirds;
    s += `<rect x="${121 + i * 17}" y="90" width="15" height="5" fill="${on ? C.red : C.redDark}"/>`;
    if (on) s += `<rect x="${121 + i * 17}" y="90" width="15" height="1" fill="${C.redHi}"/>`;
  }
  const row = (label: string, val: string, yy: number, col: string = C.text) =>
    svg.text(label, MID, yy, C.dim) + svg.text(val, MID_R - textWidth(val), yy, col);
  s += row('FLOOR', String(run.floor), 100);
  s += row('RUN', `#${run.run}`, 108);
  s += row('DEATHS', String(run.deaths), 116, run.deaths ? C.red : C.text);

  // relics
  const RIGHT = 178;
  for (let i = 0; i < 4; i++) {
    const r = run.relics[i];
    const yy = 88 + i * 9;
    if (r) {
      s += svg.sprite(`i-${r.icon}`, ICONS[r.icon], RIGHT, yy);
      s += svg.text(r.name, RIGHT + 10, yy + 1, C.soft);
    } else {
      s += svg.sprite('i-locked', ICONS.locked, RIGHT, yy);
      s += svg.text('???', RIGHT + 10, yy + 1, '#4b525c');
    }
  }

  // flavor line
  const flav = `> ${run.flavor}`;
  s += svg.text(flav, 140 - Math.floor(textWidth(flav) / 2), 130, C.faint);
  return s;
}

// ---------------------------------------------------------------- entry point

export function renderSvg(run: RunState): string {
  const d = run.dungeon;
  const T = d ? d.duration : 24;
  const svg = new Svg(T, d ? posterTime(d) : 0);
  patterns(svg, run.biome);

  let top: string;
  if (run.scene === 'dungeon' && d) top = dungeonScene(svg, run, d);
  else if (run.scene === 'tombstone') top = tombstoneScene(svg, run);
  else top = restingScene(svg, run);

  const body =
    `<rect width="${W}" height="${H}" fill="${C.frame}"/>` +
    `<rect x="1.5" y="1.5" width="277" height="137" fill="none" stroke="${C.border}"/>` +
    `<svg x="4" y="4" width="${VIEW_W}" height="${TOP_H}" viewBox="0 0 ${VIEW_W} ${TOP_H}" overflow="hidden">${top}</svg>` +
    `<rect x="3.5" y="3.5" width="273" height="77" fill="none" stroke="${C.border}"/>` +
    summary(svg, run);
  return svg.document(body, altText(run));
}

/** Layout widths that must fit; exposed for tests. */
export const LAYOUT = { classWidth: 59, relicWidth: 84, flavorWidth: 268 };
