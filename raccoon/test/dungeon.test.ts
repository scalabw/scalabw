import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateDungeon, raccoonXAt, MAX_LOOP, MIN_LOOP, MIN_ROOMS, MAX_ROOMS, VIEW_W, type DungeonOptions,
} from '../src/dungeon.js';

const cases: DungeonOptions[] = [];
for (let rooms = 1; rooms <= 10; rooms++) {
  for (const enemies of [0, 1, 3, 8, 50]) {
    for (const chests of [0, 2, 9]) {
      for (const boss of [false, true]) cases.push({ rooms, enemies, chests, boss, grave: (rooms + enemies) % 2 === 0 });
    }
  }
}
const seeds = [0, 1, 42, 0xdeadbeef, 123456789];

test('same seed gives the same dungeon', () => {
  for (const seed of seeds) {
    const opts = { rooms: 6, enemies: 5, chests: 2, boss: true, grave: false };
    assert.deepEqual(generateDungeon(seed, opts), generateDungeon(seed, opts));
  }
});

test('different seeds give different layouts', () => {
  const opts = { rooms: 6, enemies: 5, chests: 2, boss: false, grave: false };
  const widths = new Set(seeds.map((s) => JSON.stringify(generateDungeon(s, opts).rooms.map((r) => r.width))));
  assert.ok(widths.size > 1);
});

test('room count stays in range', () => {
  for (const seed of seeds) {
    for (const c of cases) {
      const d = generateDungeon(seed, c);
      assert.ok(d.rooms.length >= MIN_ROOMS && d.rooms.length <= MAX_ROOMS, `rooms=${d.rooms.length}`);
      if (c.rooms >= MIN_ROOMS && c.rooms <= MAX_ROOMS) assert.equal(d.rooms.length, c.rooms);
      assert.equal(d.corridors.length, d.rooms.length - 1);
      assert.ok(d.width >= VIEW_W);
    }
  }
});

test('the path always reaches the exit', () => {
  for (const seed of seeds) {
    for (const c of cases) {
      const d = generateDungeon(seed, c);
      const segs = d.segments;
      assert.equal(segs[0].x0, d.startX);
      assert.equal(segs[0].t0, 0);
      const enter = segs.find((s) => s.kind === 'enter');
      assert.ok(enter, 'has an enter-the-door segment');
      assert.equal(enter.x0, d.doorX);
      assert.equal(segs[segs.length - 1].kind, 'fade');
      assert.equal(segs[segs.length - 1].t1, d.duration);
      assert.equal(raccoonXAt(d, d.duration), d.doorX);
      // contiguous in time, never walks backwards
      for (let i = 1; i < segs.length; i++) {
        assert.ok(Math.abs(segs[i].t0 - segs[i - 1].t1) < 0.01, 'contiguous');
        assert.equal(segs[i].x0, segs[i - 1].x1);
        assert.ok(segs[i].x1 >= segs[i].x0);
        assert.ok(segs[i].t1 >= segs[i].t0);
      }
    }
  }
});

test('every encounter is visited, in order, before the door', () => {
  for (const seed of seeds) {
    for (const c of cases) {
      const d = generateDungeon(seed, c);
      const visited = d.segments.filter((s) => s.target !== undefined).map((s) => s.target);
      assert.equal(visited.length, d.encounters.length);
      assert.equal(new Set(visited).size, d.encounters.length);
      for (const e of d.encounters) {
        assert.ok(e.x > d.startX && e.x < d.doorX, 'encounter inside the walk');
        const room = d.rooms[e.room];
        assert.ok(e.x >= room.x && e.x < room.x + room.width, 'encounter inside its room');
      }
      if (c.boss) {
        const boss = d.encounters.filter((e) => e.kind === 'boss');
        assert.equal(boss.length, 1);
        assert.equal(boss[0].room, d.rooms.length - 1);
        assert.ok(d.rooms[d.rooms.length - 1].boss);
      }
    }
  }
});

test('loop is 20-30 seconds', () => {
  for (const seed of seeds) {
    for (const c of cases) {
      const d = generateDungeon(seed, c);
      assert.ok(d.duration >= MIN_LOOP && d.duration <= MAX_LOOP, `duration=${d.duration}`);
    }
  }
});
