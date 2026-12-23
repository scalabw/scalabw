// Side-on dungeon generation: rooms joined by corridors, encounters placed in rooms,
// and a precomputed, timed path for the raccoon from the entrance to the exit door.
import { Rng } from './rng.js';

export const VIEW_W = 272; // visible width of the top panel, in logical pixels
export const FLOOR_Y = 64; // y of the floor surface in the top panel

export type EncounterKind = 'bug' | 'slime' | 'chest' | 'boss';
export interface Encounter {
  id: number;
  kind: EncounterKind;
  x: number;
  room: number;
}

export type DecorKind = 'torch' | 'banner' | 'window' | 'cobweb' | 'barrel' | 'crate' | 'bones' | 'skull' | 'grave';
export interface Decor {
  kind: DecorKind;
  x: number;
}

export interface Room {
  index: number;
  x: number;
  width: number;
  boss: boolean;
  decor: Decor[];
}

export interface Corridor {
  x: number;
  width: number;
}

export type SegmentKind = 'idle' | 'walk' | 'fight' | 'open' | 'boss' | 'enter' | 'fade';
export interface Segment {
  kind: SegmentKind;
  t0: number;
  t1: number;
  x0: number;
  x1: number;
  /** encounter id for fight/open/boss */
  target?: number;
}

export interface Dungeon {
  rooms: Room[];
  corridors: Corridor[];
  width: number;
  encounters: Encounter[];
  startX: number;
  doorX: number;
  segments: Segment[];
  duration: number;
  /** seconds per 4-frame walk cycle, matched to walking speed */
  walkCycle: number;
}

export interface DungeonOptions {
  rooms: number;
  enemies: number;
  chests: number;
  boss: boolean;
  /** a fresh grave in the first room: the previous run ended yesterday */
  grave: boolean;
}

export const MIN_ROOMS = 3;
export const MAX_ROOMS = 8;
export const MAX_ENEMIES = 8;
export const MAX_CHESTS = 4;
export const MIN_LOOP = 20;
export const MAX_LOOP = 30;

const ACTION_TIME: Record<'fight' | 'open' | 'boss', number> = { fight: 0.8, open: 0.7, boss: 2.6 };
/** raccoon x relative to the encounter x when it stops to act */
const STANDOFF: Record<EncounterKind, number> = { bug: 20, slime: 20, chest: 15, boss: 21 };
const START_IDLE = 0.9;
const ENTER_TIME = 0.6;
const FADE_TIME = 0.9;
const BASE_SPEED = 36; // px/s
const MIN_SPEED = 26;
const ITEM_SPACING = 34;

export function generateDungeon(seed: number, opts: DungeonOptions): Dungeon {
  const rng = new Rng(seed ^ 0x9e3779b9);
  const roomCount = Math.min(MAX_ROOMS, Math.max(MIN_ROOMS, Math.round(opts.rooms)));
  const enemyCount = Math.min(MAX_ENEMIES, Math.max(0, opts.enemies));
  const chestCount = Math.min(MAX_CHESTS, Math.max(0, opts.chests));

  // ---- what goes where
  const items: EncounterKind[] = [];
  for (let i = 0; i < enemyCount; i++) items.push(rng.chance(0.55) ? 'bug' : 'slime');
  for (let i = 0; i < chestCount; i++) items.push('chest');
  rng.shuffle(items);

  const eligible = Array.from({ length: opts.boss ? roomCount - 1 : roomCount }, (_, i) => i);
  const perRoom: EncounterKind[][] = Array.from({ length: roomCount }, () => []);
  items.forEach((kind, i) => {
    perRoom[eligible[Math.floor((i * eligible.length) / items.length)]].push(kind);
  });
  if (opts.boss) perRoom[roomCount - 1].push('boss');

  // ---- room geometry
  const rooms: Room[] = [];
  const corridors: Corridor[] = [];
  const encounters: Encounter[] = [];
  let x = 0;
  let startX = 0;
  let doorX = 0;
  for (let r = 0; r < roomCount; r++) {
    const isFirst = r === 0;
    const isLast = r === roomCount - 1;
    const kinds = perRoom[r];
    const lead = isFirst ? (opts.grave ? 56 : 44) : 30;
    const tail = isLast ? 46 : 18;
    const itemSpace = kinds.reduce((w, k) => w + (k === 'boss' ? 52 : ITEM_SPACING), 0);
    let width = Math.max(isLast ? 104 : 88, lead + itemSpace + tail + rng.int(0, 20));
    const room: Room = { index: r, x, width, boss: opts.boss && isLast, decor: [] };
    rooms.push(room);

    if (isFirst) startX = x + (opts.grave ? 26 : 10);

    // spread encounters across the usable span
    const span0 = x + lead;
    const span1 = x + width - tail;
    const usable = span1 - span0;
    kinds.forEach((kind, k) => {
      const at = kind === 'boss' ? span1 - 30 : Math.round(span0 + ((k + 0.5) * usable) / kinds.length) - 6;
      encounters.push({ id: encounters.length, kind, x: at, room: r });
    });

    if (isLast) doorX = x + width - 30;
    x += width;
    if (!isLast) {
      const cw = rng.int(16, 28);
      corridors.push({ x, width: cw });
      x += cw;
    }
  }
  // the world must at least fill the view
  if (x < VIEW_W) {
    const last = rooms[rooms.length - 1];
    const extra = VIEW_W - x;
    last.width += extra;
    doorX += extra;
    for (const e of encounters) if (e.room === last.index && e.kind === 'boss') e.x += extra;
    x = VIEW_W;
  }
  const width = x;

  // ---- decor
  for (const room of rooms) {
    const avoid = encounters.filter((e) => e.room === room.index).map((e) => e.x);
    if (room.index === rooms.length - 1) avoid.push(doorX, doorX + 8);
    if (room.index === 0) avoid.push(startX);
    const free = (px: number, gap = 14) => avoid.every((a) => Math.abs(a - px) > gap);

    if (room.index === 0) room.decor.push({ kind: 'window', x: room.x + Math.min(room.width - 30, 30 + rng.int(0, 12)) });
    if (room.index === 0 && opts.grave) room.decor.push({ kind: 'grave', x: room.x + 6 });

    const torches = room.width > 120 ? 2 : 1;
    const win = room.decor.find((dd) => dd.kind === 'window');
    for (let t = 0; t < torches; t++) {
      let tx = room.x + Math.round(((t + 1) * room.width) / (torches + 1)) + rng.int(-6, 6);
      // keep torches (and their glow) clear of the window
      if (win && Math.abs(tx - (win.x + 6)) < 24) tx = win.x + 6 + 26;
      if (tx < room.x + room.width - 8) room.decor.push({ kind: 'torch', x: tx });
    }
    if (rng.chance(0.6) || room.boss) {
      const lit = room.decor.filter((dd) => dd.kind === 'torch' || dd.kind === 'window').map((dd) => dd.x);
      for (let tries = 0; tries < 6; tries++) {
        const bx = room.x + 10 + rng.int(0, Math.max(0, room.width - 30));
        if (lit.every((lx) => Math.abs(lx - bx) > 16)) {
          room.decor.push({ kind: 'banner', x: bx });
          break;
        }
      }
    }
    if (rng.chance(0.5)) room.decor.push({ kind: 'cobweb', x: room.x });

    const floorDecor: DecorKind[] = ['barrel', 'crate', 'bones', 'skull'];
    const n = rng.int(0, 2);
    for (let i = 0; i < n; i++) {
      const dx = room.x + 8 + rng.int(0, room.width - 24);
      if (free(dx) && free(dx + 8)) {
        room.decor.push({ kind: rng.pick(floorDecor), x: dx });
        avoid.push(dx);
      }
    }
  }

  // ---- timed path
  const ordered = [...encounters].sort((a, b) => a.x - b.x);
  const plan: Array<{ kind: SegmentKind; x: number; target?: number }> = [];
  for (const e of ordered) {
    const stop = Math.max(startX, e.x - STANDOFF[e.kind]);
    plan.push({ kind: 'walk', x: stop });
    plan.push({ kind: e.kind === 'chest' ? 'open' : e.kind === 'boss' ? 'boss' : 'fight', x: stop, target: e.id });
  }
  plan.push({ kind: 'walk', x: doorX });

  const walkDist = doorX - startX;
  const actionTime = plan.reduce(
    (t, p) => t + (p.kind === 'fight' || p.kind === 'open' || p.kind === 'boss' ? ACTION_TIME[p.kind] : 0),
    0,
  );
  const fixed = START_IDLE + ENTER_TIME + FADE_TIME;
  const natural = fixed + actionTime + walkDist / BASE_SPEED;
  const duration = round3(Math.min(MAX_LOOP, Math.max(MIN_LOOP, natural)));
  let walkTime = duration - fixed - actionTime;
  let startIdle = START_IDLE;
  // never stroll slower than MIN_SPEED: spend the spare time sniffing around at the start
  if (walkDist / walkTime < MIN_SPEED) {
    const wanted = walkDist / MIN_SPEED;
    startIdle += walkTime - wanted;
    walkTime = wanted;
  }
  const speed = walkDist / walkTime;

  const segments: Segment[] = [];
  let t = 0;
  let cx = startX;
  const push = (kind: SegmentKind, dt: number, x1: number, target?: number) => {
    const seg: Segment = { kind, t0: round3(t), t1: round3(t + dt), x0: cx, x1 };
    if (target !== undefined) seg.target = target;
    segments.push(seg);
    t += dt;
    cx = x1;
  };
  push('idle', startIdle, startX);
  for (const p of plan) {
    if (p.kind === 'walk') {
      if (p.x > cx) push('walk', (p.x - cx) / speed, p.x);
    } else {
      push(p.kind, ACTION_TIME[p.kind as 'fight' | 'open' | 'boss'], cx, p.target);
    }
  }
  push('enter', ENTER_TIME, cx);
  push('fade', FADE_TIME, cx);
  // absorb float drift into the final segment so the loop is exactly `duration`
  segments[segments.length - 1].t1 = duration;

  const walkCycle = round3(Math.min(0.6, Math.max(0.24, 22 / speed)));
  return { rooms, corridors, width, encounters, startX, doorX, segments, duration, walkCycle };
}

/** Raccoon x at time t (seconds into the loop). */
export function raccoonXAt(d: Dungeon, t: number): number {
  for (const s of d.segments) {
    if (t >= s.t0 && t <= s.t1) {
      if (s.t1 === s.t0) return s.x1;
      return s.x0 + ((s.x1 - s.x0) * (t - s.t0)) / (s.t1 - s.t0);
    }
  }
  return d.segments[d.segments.length - 1].x1;
}

/** First time the raccoon reaches x (or the end of the loop if never). */
export function timeAtX(d: Dungeon, x: number): number {
  for (const s of d.segments) {
    if (s.x1 >= x && s.kind === 'walk') {
      if (s.x0 >= x) return s.t0;
      return s.t0 + ((x - s.x0) / (s.x1 - s.x0)) * (s.t1 - s.t0);
    }
    if (s.x0 >= x) return s.t0;
  }
  return d.duration;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
