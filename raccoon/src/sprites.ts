// Sprites and the pixel font, defined as small string grids + a palette.
// '.' is transparent; every other character is a palette key.

export type Grid = readonly string[];

export const PAL: Record<string, string> = {
  K: '#1b1626', // outline
  G: '#8d8ba3', // fur gray
  D: '#5a5573', // dark ring / ear
  L: '#cfcddb', // light gray
  W: '#f6f2e8', // white
  M: '#2b2638', // mask
  Y: '#ffd65a', // gold
  O: '#ff8a3d', // orange
  R: '#e0475b', // red
  r: '#8f2440', // dark red
  B: '#6b3f2a', // brown dark
  b: '#a8663a', // brown light
  P: '#c06bff', // purple
  p: '#6a3aa8', // dark purple
  T: '#5fd4a0', // teal
  t: '#2f7d68', // dark teal
  S: '#7d8794', // steel
  s: '#4b525c', // dark steel
  C: '#7fc8ff', // cyan
};

/** Convert a grid into one <path> per colour, each row run merged into a rect. */
export function gridToPaths(grid: Grid, pal: Record<string, string> = PAL, ox = 0, oy = 0): string {
  const byColor = new Map<string, string[]>();
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (c === '.' || c === ' ') {
        x++;
        continue;
      }
      let n = 1;
      while (row[x + n] === c) n++;
      const d = byColor.get(c) ?? [];
      d.push(`M${x + ox} ${y + oy}h${n}v1h-${n}z`);
      byColor.set(c, d);
      x += n;
    }
  });
  let out = '';
  for (const [c, d] of byColor) out += `<path fill="${pal[c] ?? c}" d="${d.join('')}"/>`;
  return out;
}

export function gridSize(grid: Grid): { w: number; h: number } {
  return { w: Math.max(...grid.map((r) => r.length)), h: grid.length };
}

// ---------------------------------------------------------------- raccoon (16x16, facing right)

const UP: Grid = [
  '................',
  '.KK.....K..K....',
  'KDDK...KDKKDK...',
  'KDDK...KGGGGGK..',
  'KLLK..KGGGGGGGK.',
  'KDDK..KWWWWWWWK.',
  'KLLK..KMMMMWKMMK',
  'KDDK..KGMMMMMWWK',
  '.KLLKKKKGWWWWWK.',
  '..KLGGGGGGGLLK..',
  '..KGGGGGGGGLLK..',
  '..KGGGGGGGGGLK..',
  '...KGGGGGGGGK...',
];
const BLINK = UP.map((r, i) => (i === 6 ? 'KLLK..KMMMMMMMMK' : r));
const TAILSWAP = UP.map((r, i) =>
  i >= 2 && i <= 7 ? r.replace(/^K(DD|LL)K/, (m) => (m === 'KDDK' ? 'KLLK' : 'KDDK')) : r,
);
const LEGS = {
  idle: ['...KMK...KMK....', '...KMK...KMK....', '...KKK...KKK....'],
  a: ['..KMK.....KMK...', '.KMK.......KMK..', '.KK.........KK..'],
  c: ['...KMK....KMK...', '....KMK..KMK....', '....KK...KK.....'],
  pass: ['...KMK...KMK....', '...KK....KK.....'],
};
const BLANK16 = '................';

const SLEEP1: Grid = [
  BLANK16, BLANK16, BLANK16, BLANK16, BLANK16, BLANK16, BLANK16,
  '......KKKKK.....',
  '....KKGGGGGKK...',
  '...KGGGGGGGGGK..',
  '..KGGGGGGGKKKKK.',
  '..KGGGGGGKWWWWWK',
  '.KGGGGGGKMLLMWWK',
  '.KDDLLDDLKGMMGK.',
  '.KDDLLDDLLDKKK..',
  '..KKKKKKKKKK....',
];
// breathing: the back rises one pixel
const SLEEP2: Grid = [
  BLANK16, BLANK16, BLANK16, BLANK16, BLANK16, BLANK16,
  '......KKKKK.....',
  '....KKGGGGGKK...',
  '...KGGGGGGGGGK..',
  '...KGGGGGGGGGK..',
  '..KGGGGGGGKKKKK.',
  '..KGGGGGGKWWWWWK',
  '.KGGGGGGKMLLMWWK',
  '.KDDLLDDLKGMMGK.',
  '.KDDLLDDLLDKKK..',
  '..KKKKKKKKKK....',
];

export const RACCOON = {
  idle1: [...UP, ...LEGS.idle] as Grid,
  idle2: [...BLINK, ...LEGS.idle] as Grid,
  walk: [
    [...UP, ...LEGS.a],
    [BLANK16, ...UP, ...LEGS.pass],
    [...TAILSWAP, ...LEGS.c],
    [BLANK16, ...TAILSWAP, ...LEGS.pass],
  ] as Grid[],
  attack: [
    ...UP.map((r, i) =>
      i === 9 ? '..KLGGGGGGGLLKKK' : i === 10 ? '..KGGGGGGGGLLKWK' : i === 11 ? '..KGGGGGGGGGKKK.' : r,
    ),
    '..KMK.....KMK...',
    '.KMK.......KMK..',
    '.KK.........KK..',
  ] as Grid,
  sleep: [SLEEP1, SLEEP2] as Grid[],
};

export const SLASH: Grid = ['.....YY.', '......YY', '.......Y', '.......Y', '......YY', '.....YY.', '...YYY..'];

// 14x11 face for the run-summary portrait (drawn at 2x)
export const PORTRAIT: Grid = [
  '..KK......KK..',
  '.KDGK....KGDK.',
  '.KGGGKKKKGGGK.',
  'KGGWWGGGGWWGGK',
  'KMMMMGGGGMMMMK',
  'KMWKMMGGMMKWMK',
  'KMMMMMLLMMMMMK',
  'KGWWWLLLLWWWGK',
  '.KWWWWKKWWWWK.',
  '..KWWWWWWWWK..',
  '...KKKKKKKK...',
];

/** Pale palette for the ghost raccoon above a tombstone. */
export const GHOST_PAL: Record<string, string> = {
  ...PAL,
  K: '#5d8fa8',
  G: '#b9e3f2',
  D: '#8cc3d8',
  L: '#e2f6fc',
  W: '#ffffff',
  M: '#6fa3bb',
};

// ---------------------------------------------------------------- enemies

export const BUG: Grid[] = [
  [
    '.K.......K..',
    '..K.....K...',
    '...KKKKKK...',
    '..KrRRRRrK..',
    '.KRWKRRRRRK.',
    '.KRKKRrRRRK.',
    'KrRRRRrRRRrK',
    '.KRRRRrRRRK.',
    '..KKKKKKKK..',
    '.K.K..K.K.K.',
  ],
  [
    '..K.....K...',
    '..K.....K...',
    '...KKKKKK...',
    '..KrRRRRrK..',
    '.KRWKRRRRRK.',
    '.KRKKRrRRRK.',
    'KrRRRRrRRRrK',
    '.KRRRRrRRRK.',
    '..KKKKKKKK..',
    '..K.K..K.K..',
  ],
];

export const SLIME: Grid[] = [
  [
    '............',
    '....KKKK....',
    '..KKTTTTKK..',
    '.KTTWTTTTTK.',
    '.KTWWTTTTTK.',
    'KTTTKTTTKTTK',
    'KTTTKTTTKTTK',
    'KTTTTTTTTTtK',
    '.KtTTTTTTtK.',
    '..KKKKKKKK..',
  ],
  [
    '............',
    '............',
    '....KKKK....',
    '..KKTTTTKK..',
    '.KTWWTTTTTK.',
    'KTTTKTTTKTTK',
    'KTTTKTTTKTTK',
    'KTTTTTTTTTtK',
    'KtTTTTTTTTtK',
    '.KKKKKKKKKK.',
  ],
];

// 24x19 boss: a two-tone "merge conflict" blob, ours | theirs
export const BOSS: Grid = [
  '.........KKKKKK.........',
  '......KKKTTTTPPKKK......',
  '....KKTTTTTTTPPPPPKK....',
  '...KTTWTTTTTTTPPPPPPK...',
  '..KTWWTTTTTTPPPPPPPPPK..',
  '..KTTTTTTTTTTPPPPPPPPK..',
  '.KTTKKKTTTTTPPPPKKKPPPK.',
  '.KTTKWKTTTTTTPPPKWKPPPK.',
  '.KTTKKKTTTTTPPPPKKKPPPK.',
  '.KTTTTTTTTTTTPPPPPPPPPK.',
  'KTTTTTTTTTTTPPPPPPPPPPPK',
  'KTTTKKKKKKKKKKKKKKKPPPPK',
  'KTTTKWKWKWKRRKWKWKKPPPPK',
  'KTTTTKKKKKKKKKKKKKKPPPPK',
  'KTTTTTTTTTTTPPPPPPPPPPPK',
  'KtTTTTTTTTTTTPPPPPPPPPpK',
  '.KttTTTTTTTTPPPPPPPPppK.',
  '..KKtttttttttpppppppKK..',
  '....KKKKKKKKKKKKKKKK....',
];

export const POOF: Grid = [
  '...LL.LL..',
  '..LWWLWWL.',
  '.LWWWWWWWL',
  'LWWWWWWWL.',
  '.LWWWWWWWL',
  '..LWLWWL..',
  '...L..L...',
];

// ---------------------------------------------------------------- props

export const CHEST_CLOSED: Grid = [
  '..KKKKKKKK..',
  '.KbbbbbbbbK.',
  'KbBBBBBBBBbK',
  'KBbbbbbbbbBK',
  'KKKKKYYKKKKK',
  'KBbbbYYbbbBK',
  'KBbbbbbbbbBK',
  'KBbbbbbbbbBK',
  'KBBBBBBBBBBK',
  'KKKKKKKKKKKK',
];
export const CHEST_OPEN: Grid = [
  '.KKKKKKKKKK.',
  'KbbbbbbbbbbK',
  'KKKKKKKKKKKK',
  'KYYWYYYYWYYK',
  'KKYYYYYYYYKK',
  'KBbbbYYbbbBK',
  'KBbbbbbbbbBK',
  'KBbbbbbbbbBK',
  'KBBBBBBBBBBK',
  'KKKKKKKKKKKK',
];
export const SPARKLE: Grid = ['..Y..', '..W..', 'YWWWY', '..W..', '..Y..'];
export const COIN: Grid = ['.KKK.', 'KYWYK', 'KYYYK', 'KYYYK', '.KKK.'];

export const TORCH: Grid[] = [
  ['..Y..', '.YOY.', '.OYO.', '..O..', 'KBBBK', '.KBK.', '..B..', '..B..'],
  ['.Y...', '..YO.', '.OYY.', '..O..', 'KBBBK', '.KBK.', '..B..', '..B..'],
];

export const DOOR: Grid = [
  '....KKKKKKKK....',
  '..KKSSSSSSSSKK..',
  '.KSSKKKKKKKKSSK.',
  '.KSKMMMMMMMMKSK.',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMMMMKSK',
  'KSKMMMMMMMSSSKSK',
  'KSKMMMMMMMSsssKS',
  'KSKMMMMMSSSsssKS',
  'KSKMMMMMSsssssKS',
  'KSKMMMSSSsssssKS',
  'KSKMMMSsssssssKS',
  'KSKSSSSsssssssKS',
];

export const CAMPFIRE: Grid[] = [
  [
    '.......Y........',
    '......YO........',
    '......OYO.Y.....',
    '.....YORO.O.....',
    '....YORROOY.....',
    '....ORRYYROO....',
    '...OORYWWYRO....',
    '....ORYWWYRO....',
    '..BBKOOOOOOKBB..',
    '.BbbBKKKKKKBbbB.',
    '..BBBBBBBBBBBB..',
    '...SS.SS..SS.SS.',
  ],
  [
    '........Y.......',
    '.....Y..OY......',
    '.....OYOO.......',
    '.....OROYO......',
    '....YORROOY.....',
    '....OORYYROO....',
    '...OORYWWYRO....',
    '....ORYWWYRO....',
    '..BBKOOOOOOKBB..',
    '.BbbBKKKKKKBbbB.',
    '..BBBBBBBBBBBB..',
    '...SS.SS..SS.SS.',
  ],
];

export const TRASHCAN: Grid = [
  '....KKKK....',
  '...KSSSSK...',
  '.KKKKKKKKKK.',
  'KSSSSSSSSSSK',
  'KKKKKKKKKKKK',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KSsSSsSSsK.',
  '.KssssssssK.',
  '..KKKKKKKK..',
];

export const FISHBONE: Grid = ['K.L.L.L..', 'KLLLLLLLW', 'K.L.L.L..'];

export const CANDLE: Grid[] = [
  ['.Y.', '.O.', 'KWK', 'KWK', 'KLK', 'KKK'],
  ['Y..', '.O.', 'KWK', 'KWK', 'KLK', 'KKK'],
];

export const BARREL: Grid = [
  '.KKKKKK.',
  'KBbbbbBK',
  'KSSSSSSK',
  'KBbbbbBK',
  'KBbbbbBK',
  'KBbbbbBK',
  'KBbbbbBK',
  'KSSSSSSK',
  'KBbbbbBK',
  '.KKKKKK.',
];
export const CRATE: Grid = [
  'KKKKKKKK',
  'KbBbbBbK',
  'KBKbbKBK',
  'KbbKKbbK',
  'KbbKKbbK',
  'KBKbbKBK',
  'KbBbbBbK',
  'KKKKKKKK',
];
export const SKULL: Grid = ['.LLL.', 'LLLLL', 'LKLKL', '.LLL.', '.L.L.'];
export const BONE: Grid = ['L.....L', '.LLLLL.', 'L.....L'];
export const COBWEB: Grid = [
  'LLLLLLLL',
  'L.L..L..',
  'LL..L...',
  'L.LL....',
  'L..L....',
  'LL......',
  'L.......',
  'L.......',
];

// ---------------------------------------------------------------- 7x7 icons

export const ICONS: Record<string, Grid> = {
  moon: ['..YYY..', '.YY....', 'YY.....', 'YY.....', 'YY.....', '.YY....', '..YYY..'],
  sun: ['...Y...', '.Y.Y.Y.', '..YYY..', 'YYYWYYY', '..YYY..', '.Y.Y.Y.', '...Y...'],
  heart: ['.RR.RR.', 'RRRRRRR', 'RRRRRRR', '.RRRRR.', '..RRR..', '...R...', '.......'],
  skull: ['.LLLLL.', 'LLLLLLL', 'LKLLLKL', 'LLLKLLL', '.LLLLL.', '.L.L.L.', '.......'],
  snack: ['..YYY..', '.YY....', 'YY..b..', 'YY.bOb.', 'YY..b..', '.YY....', '..YYY..'],
  gem: ['.KKKKK.', 'KCWCCCK', 'KCCCCCK', '.KCCCK.', '..KCK..', '...K...', '.......'],
  can: ['.KKKKK.', 'KSSSSSK', 'KKKKKKK', '.KSsSK.', '.KSsSK.', '.KSsSK.', '.KKKKK.'],
  curse: ['.KKKKK.', 'KPPPPPK', 'KPKPKPK', 'KPPPPPK', '.KPKPK.', '.KKKKK.', '.......'],
  pelt: ['.KKKKK.', 'KWWWWWK', 'KWKWKWK', 'KWWWWWK', '.KKKKK.', '..KK...', '..K....'],
  lid: ['...K...', '..KSK..', '.KKKKK.', 'KSSSSSK', 'KSLLLSK', 'KSSSSSK', '.KKKKK.'],
  duck: ['..YY...', '.YKY...', '.YYYOO.', '..YY...', 'YYYYYY.', 'YYYYYY.', '.YYYY..'],
  wheel: ['..SSS..', '.S.S.S.', 'S..S..S', 'SSSKSSS', 'S..S..S', '.S.S.S.', '..SSS..'],
  acorn: ['...B...', '.bbbbb.', 'bBbBbBb', '.OOOOO.', '.OOOOO.', '..OOO..', '...O...'],
  feast: ['..OOO..', '.OOOOO.', '.OObOO.', '..OOO..', '...WL..', '....WL.', '.....WW'],
  fork: ['S.S.S..', 'S.S.S..', 'SSSSS..', '.SSS...', '..S....', '..S....', '..S....'],
  crown: ['Y..Y..Y', 'YY.Y.YY', 'YYYYYYY', 'YRYCYRY', 'YYYYYYY', '.......', '.......'],
  locked: ['.sssss.', 's.....s', 's..s..s', 's.s.s.s', 's...s.s', 's..s..s', '.sssss.'],
};

// ---------------------------------------------------------------- pixel font (5 rows, variable width)

const G = (s: string): Grid => s.split('/');
export const FONT: Record<string, Grid> = Object.fromEntries(
  Object.entries({
    A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##', D: '##./#.#/#.#/#.#/##.',
    E: '###/#../##./#../###', F: '###/#../##./#../#..', G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#',
    I: '###/.#./.#./.#./###', J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
    M: '#...#/##.##/#.#.#/#...#/#...#', N: '#..#/##.#/#.##/#..#/#..#', O: '.#./#.#/#.#/#.#/.#.',
    P: '##./#.#/##./#../#..', Q: '.#./#.#/#.#/##./.##', R: '##./#.#/##./#.#/#.#', S: '.##/#../.#./..#/##.',
    T: '###/.#./.#./.#./.#.', U: '#.#/#.#/#.#/#.#/###', V: '#.#/#.#/#.#/#.#/.#.',
    W: '#...#/#...#/#.#.#/##.##/#...#', X: '#.#/#.#/.#./#.#/#.#', Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
    0: '###/#.#/#.#/#.#/###', 1: '.#./##./.#./.#./###', 2: '##./..#/.#./#../###', 3: '##./..#/.#./..#/##.',
    4: '#.#/#.#/###/..#/..#', 5: '###/#../##./..#/##.', 6: '.##/#../###/#.#/###', 7: '###/..#/.#./.#./.#.',
    8: '###/#.#/###/#.#/###', 9: '###/#.#/###/..#/##.',
    ' ': '../../../../..', '.': '././././#', ':': './#/./#/.',
    '#': '.#.#./#####/.#.#./#####/.#.#.', '/': '..#/..#/.#./#../#..', '-': '.../.../###/.../...', "'": '#/#/././.',
    ',': '././././#', '!': '#/#/#/./#', '?': '##./..#/.#./.../.#.', '+': '.../.#./###/.#./...',
    '>': '#../.#./..#/.#./#..', '<': '..#/.#./#../.#./..#', '_': '.../.../.../.../###', '(': '.#/#./#./#./.#',
    ')': '#./.#/.#/.#/#.', '=': '.../###/.../###/...', '*': '.../#.#/.#./#.#/...', '%': '#.#/..#/.#./#../#.#',
    '&': '.#./#.#/.#./#.#/.##', '"': '#.#/#.#/.../.../...',
  }).map(([k, v]) => [k, G(v)]),
);

export function glyph(ch: string): Grid {
  return FONT[ch] ?? FONT[ch.toUpperCase()] ?? FONT['?'];
}

export function textWidth(s: string, scale = 1): number {
  if (!s.length) return 0;
  let w = 0;
  for (const ch of s.toUpperCase()) w += (glyph(ch)[0].length + 1) * scale;
  return w - scale;
}

/** All grids, for validation in tests. */
export function allGrids(): Record<string, Grid> {
  const out: Record<string, Grid> = {
    idle1: RACCOON.idle1,
    idle2: RACCOON.idle2,
    attack: RACCOON.attack,
    slash: SLASH,
    portrait: PORTRAIT,
    boss: BOSS,
    poof: POOF,
    chestClosed: CHEST_CLOSED,
    chestOpen: CHEST_OPEN,
    sparkle: SPARKLE,
    coin: COIN,
    door: DOOR,
    trashcan: TRASHCAN,
    fishbone: FISHBONE,
    barrel: BARREL,
    crate: CRATE,
    skull: SKULL,
    bone: BONE,
    cobweb: COBWEB,
  };
  RACCOON.walk.forEach((g, i) => (out[`walk${i + 1}`] = g));
  RACCOON.sleep.forEach((g, i) => (out[`sleep${i + 1}`] = g));
  BUG.forEach((g, i) => (out[`bug${i + 1}`] = g));
  SLIME.forEach((g, i) => (out[`slime${i + 1}`] = g));
  TORCH.forEach((g, i) => (out[`torch${i + 1}`] = g));
  CAMPFIRE.forEach((g, i) => (out[`campfire${i + 1}`] = g));
  CANDLE.forEach((g, i) => (out[`candle${i + 1}`] = g));
  for (const [k, v] of Object.entries(ICONS)) out[`icon-${k}`] = v;
  return out;
}

export const TOMBSTONE: Grid = (() => {
  const rows: string[] = [
    '.....KKKKKK.....',
    '...KKLLLLLLKK...',
    '..KLLGGGGGGGGK..',
    '.KLGGGGGGGGGGDK.',
  ];
  for (let i = 0; i < 12; i++) rows.push('.KLGGGGGGGGGGDK.');
  rows.push('.KGDDDDDDDDDDDK.', 'KBbbBbbBbbBbbBbK', 'KKKKKKKKKKKKKKKK');
  // stamp R I P
  const stamp = (ch: string, x: number, y: number) => {
    glyph(ch).forEach((r, gy) =>
      [...r].forEach((c, gx) => {
        if (c !== '#') return;
        const row = rows[y + gy].split('');
        row[x + gx] = 'K';
        rows[y + gy] = row.join('');
      }),
    );
  };
  stamp('R', 3, 5);
  stamp('I', 7, 5);
  stamp('P', 10, 5);
  // a crack
  const crack: Array<[number, number]> = [[10, 12], [11, 13], [10, 14]];
  for (const [x, y] of crack) {
    const row = rows[y].split('');
    row[x] = 'D';
    rows[y] = row.join('');
  }
  return rows;
})();

/** Hanging banner; X = banner colour, A = accent (filled per biome). */
export const BANNER_GRID: Grid = [
  'KKKKKKKK',
  '.XXXXXX.',
  '.XXXXXX.',
  '.XAXXAX.',
  '.XXAAXX.',
  '.XAAAAX.',
  '.XXAAXX.',
  '.XXXXXX.',
  '.XXXXXX.',
  '.XXXXXX.',
  '.XX..XX.',
  '.X....X.',
];
