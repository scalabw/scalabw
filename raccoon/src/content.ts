// Game content tables: biomes, classes, relics, flavor text.
import type { Biome, RelicView, Stats } from './types.js';
import { localParts, weekday } from './time.js';

// ---------------------------------------------------------------- biomes (6 + default)

export const BIOMES: Record<string, Biome> = {
  TypeScript: {
    id: 'azure', name: 'AZURE CRYPT',
    ceil: '#141828', wallA: '#2a3350', wallB: '#232a44', mortar: '#171c30',
    floorTop: '#5b6a96', floor: '#3a4468', floorDark: '#262d4a',
    pillar: '#3d4870', pillarHi: '#56639a', pillarLo: '#1d2338', rock: '#1a2036',
    accent: '#7fc8ff', banner: '#3178c6',
  },
  JavaScript: {
    id: 'amber', name: 'AMBER CATACOMBS',
    ceil: '#1c140a', wallA: '#4a3a22', wallB: '#3f311c', mortar: '#241a0e',
    floorTop: '#9a7a3e', floor: '#6a5228', floorDark: '#46361a',
    pillar: '#7a6030', pillarHi: '#a3843f', pillarLo: '#3a2c14', rock: '#21180c',
    accent: '#ffd65a', banner: '#c9a227',
  },
  Python: {
    id: 'moss', name: 'MOSSY SEWERS',
    ceil: '#0f1a12', wallA: '#2b4034', wallB: '#243829', mortar: '#142219',
    floorTop: '#5e8a5a', floor: '#3c5e3e', floorDark: '#27402a',
    pillar: '#46704a', pillarHi: '#6a9a62', pillarLo: '#1d3020', rock: '#122016',
    accent: '#ffd43b', banner: '#3d7ab8',
  },
  Rust: {
    id: 'oxide', name: 'OXIDE FORGE',
    ceil: '#1a0c08', wallA: '#4a2a22', wallB: '#3e231c', mortar: '#22120e',
    floorTop: '#a0583a', floor: '#6e3a26', floorDark: '#48251a',
    pillar: '#7a3e2a', pillarHi: '#b0603e', pillarLo: '#3a1c12', rock: '#1f0f0a',
    accent: '#ff8a3d', banner: '#c0392b',
  },
  Go: {
    id: 'glacier', name: 'GLACIER TUNNELS',
    ceil: '#0b1a1f', wallA: '#23444f', wallB: '#1d3a44', mortar: '#102229',
    floorTop: '#6ac0d4', floor: '#3a7d8e', floorDark: '#24525e',
    pillar: '#3f8496', pillarHi: '#7fd0e0', pillarLo: '#1b3d47', rock: '#0e2128',
    accent: '#7fe7ff', banner: '#00add8',
  },
  Ruby: {
    id: 'ruby', name: 'RUBY MINES',
    ceil: '#180810', wallA: '#47202e', wallB: '#3c1b27', mortar: '#210d15',
    floorTop: '#a8445e', floor: '#6e2a3e', floorDark: '#481a28',
    pillar: '#7a2e44', pillarHi: '#b84a66', pillarLo: '#3a1220', rock: '#1d0a12',
    accent: '#ff6b8a', banner: '#cc342d',
  },
};

export const DEFAULT_BIOME: Biome = {
  id: 'sewer', name: 'SEWER DEPTHS',
  ceil: '#13101c', wallA: '#35304a', wallB: '#2d2940', mortar: '#1a1726',
  floorTop: '#6e6890', floor: '#48435f', floorDark: '#302c42',
  pillar: '#524c6e', pillarHi: '#7a7398', pillarLo: '#262236', rock: '#16131f',
  accent: '#b48cff', banner: '#6b4fa8',
};

export function biomeFor(language: string | null): Biome {
  return (language && BIOMES[language]) || DEFAULT_BIOME;
}

// ---------------------------------------------------------------- classes

const CLASS_NOUNS: Record<string, string> = {
  Rust: 'Scavenger',
  TypeScript: 'Tinkerer',
  JavaScript: 'Bandit',
  Python: 'Charmer',
  Go: 'Runner',
  Ruby: 'Jeweler',
  Java: 'Brewer',
  Kotlin: 'Trickster',
  Swift: 'Swooper',
  'C++': 'Smith',
  C: 'Delver',
  'C#': 'Duelist',
  Shell: 'Burrower',
  HTML: 'Weaver',
  CSS: 'Stylist',
  Lua: 'Moonwalker',
  Elixir: 'Alchemist',
  Haskell: 'Sage',
  Zig: 'Zealot',
  Nix: 'Hermit',
};
const FALLBACK_NOUNS = ['Rummager', 'Pilferer', 'Forager', 'Lurker', 'Snatcher'];

export function className(language: string | null): string {
  if (!language) return 'Feral Rummager';
  const lang = language.length > 14 ? language.slice(0, 14) : language;
  const noun =
    CLASS_NOUNS[language] ??
    FALLBACK_NOUNS[[...language].reduce((a, c) => a + c.charCodeAt(0), 0) % FALLBACK_NOUNS.length];
  return `${lang} ${noun}`;
}

export function topLanguage(weights: Record<string, number>): string | null {
  let best: string | null = null;
  let bestW = 0;
  for (const [lang, w] of Object.entries(weights).sort(([a], [b]) => a.localeCompare(b))) {
    if (w > bestW) {
      best = lang;
      bestW = w;
    }
  }
  return best;
}

// ---------------------------------------------------------------- relics

interface RelicDef {
  id: string;
  name: string;
  effect: string;
  icon: string;
  /** ISO date the relic was earned, or null if not (yet) earned. */
  earned(stats: Stats): string | null;
}

const nth = (sortedIso: string[], n: number): string | null => (sortedIso.length >= n ? sortedIso[n - 1] : null);
const asc = (xs: string[]) => [...xs].sort();

/** Walks the calendar and returns the date on which `pred` first becomes true. */
function calendarFirst(stats: Stats, pred: (acc: { total: number; streak: number; weekend: number }, day: { date: string; count: number }) => boolean): string | null {
  const acc = { total: 0, streak: 0, weekend: 0 };
  for (const d of stats.calendar) {
    acc.total += d.count;
    acc.streak = d.count > 0 ? acc.streak + 1 : 0;
    const wd = weekday(d.date);
    if (d.count > 0 && (wd === 0 || wd === 6)) acc.weekend++;
    if (pred(acc, d)) return `${d.date}T12:00:00Z`;
  }
  return null;
}

export const RELICS: RelicDef[] = [
  {
    id: 'midnight-snack', name: 'Midnight Snack', icon: 'snack',
    effect: '10+ commits between midnight and 4am. +1 night vision, -1 sleep.',
    earned: (s) => nth(asc(s.commitTimes.filter((t) => localParts(t, s.timezone).hour < 4)), 10),
  },
  {
    id: 'shiny-thing', name: 'Shiny Thing', icon: 'gem',
    effect: 'One of your repos reached 10 stars. Must. Touch. It.',
    earned: (s) => {
      const dates = s.repos.filter((r) => r.stars >= 10).map((r) => r.starredAt[9] ?? r.createdAt);
      return dates.length ? asc(dates)[0] : null;
    },
  },
  {
    id: 'trash-panda-hoard', name: "Trash Panda's Hoard", icon: 'can',
    effect: '20+ public repos. Nothing is ever thrown away.',
    earned: (s) => (s.publicRepoCount >= 20 ? nth(asc(s.repos.map((r) => r.createdAt)), 20) ?? s.now : null),
  },
  {
    id: 'cursed-merge', name: 'Cursed Merge', icon: 'curse',
    effect: 'A PR with 1000+ changed lines. It whispers in the night.',
    earned: (s) => nth(asc(s.pullRequests.filter((p) => p.changedLines >= 1000).map((p) => p.mergedAt ?? p.createdAt)), 1),
  },
  {
    id: 'polyglot-pelt', name: 'Polyglot Pelt', icon: 'pelt',
    effect: 'Repos in 5+ languages. Fluent in every kind of garbage.',
    earned: (s) => {
      const seen = new Set<string>();
      for (const r of [...s.repos].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
        if (r.language) seen.add(r.language);
        if (seen.size >= 5) return r.createdAt;
      }
      return null;
    },
  },
  {
    id: 'unbroken-lid', name: 'Unbroken Lid', icon: 'lid',
    effect: 'A 30-day streak. The lid stays on. The raccoon stays in.',
    earned: (s) => calendarFirst(s, (a) => a.streak >= 30),
  },
  {
    id: 'rubber-duck', name: 'Rubber Duck', icon: 'duck',
    effect: '25+ code reviews. Every line quack-checked.',
    earned: (s) => nth(asc(s.reviewDates), 25),
  },
  {
    id: 'squeaky-wheel', name: 'Squeaky Wheel', icon: 'wheel',
    effect: '10+ issues opened. Gets the grease. Gets the snacks.',
    earned: (s) => nth(asc(s.issueDates), 10),
  },
  {
    id: 'weekend-forager', name: 'Weekend Forager', icon: 'acorn',
    effect: 'Contributed on 10+ weekend days. Rest is for possums.',
    earned: (s) => calendarFirst(s, (a) => a.weekend >= 10),
  },
  {
    id: 'feast-day', name: 'Feast Day', icon: 'feast',
    effect: '30+ contributions in a single day. Belly full, bins empty.',
    earned: (s) => calendarFirst(s, (_a, d) => d.count >= 30),
  },
  {
    id: 'fork-in-the-road', name: 'Fork in the Road', icon: 'fork',
    effect: 'A repo of yours was forked 5+ times. Others follow the scent.',
    earned: (s) => {
      const dates = s.repos.filter((r) => r.forks >= 5).map((r) => r.forkedAt[4] ?? r.createdAt);
      return dates.length ? asc(dates)[0] : null;
    },
  },
  {
    id: 'bottlecap-crown', name: 'Bottlecap Crown', icon: 'crown',
    effect: '1000+ contributions in a year. Royalty of the alley.',
    earned: (s) => calendarFirst(s, (a) => a.total >= 1000),
  },
];

/** Every earned relic, most recent first. */
export function earnedRelics(stats: Stats): RelicView[] {
  const out: RelicView[] = [];
  for (const r of RELICS) {
    const at = r.earned(stats);
    if (at) out.push({ id: r.id, name: r.name, effect: r.effect, icon: r.icon, earnedAt: at });
  }
  return out.sort((a, b) => b.earnedAt.localeCompare(a.earnedAt) || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------- flavor text

export const FLAVOR = {
  dungeon: [
    'SOMETHING IN NODE_MODULES SMELLS DELICIOUS.',
    'THE RACCOON WASHES EACH BUG BEFORE EATING IT.',
    'FOUND: ONE SOCK, TWO SEMICOLONS, ZERO TESTS.',
    'THE TRASH IS FRESHER ON THIS FLOOR.',
    "IT'S DANGEROUS TO GO ALONE. TAKE THIS BAGEL.",
    'EVERY CHEST IS A PULL REQUEST IF YOU SQUINT.',
    'THE TORCHES RUN ON DEPRECATION WARNINGS.',
    'SHINY OBJECT DETECTED. FOCUS LOST.',
    'THE MAP SAYS: HERE BE LINTERS.',
    'A DISTANT CI PIPELINE HOWLS IN THE DARK.',
    'THE RACCOON FORCE-PUSHES THROUGH A COBWEB.',
    'NO ONE KNOWS WHO LEFT THESE TODO COMMENTS.',
  ],
  boss: [
    'THE FLOOR SHAKES. TODAY WAS A BIG ONE.',
    'A BOSS APPEARS. IT IS MADE OF YOUR COMMITS.',
    'OURS OR THEIRS? THE RACCOON CHOOSES SNACKS.',
    '<<<<<<< HEAD: THE MERGE CONFLICT AWAKENS.',
  ],
  resting: [
    'THE RACCOON NAPS. THE BUGS WILL KEEP.',
    'RESTING BY THE FIRE, DREAMING OF GREEN CHECKS.',
    'NO RUN TODAY. ONLY SNACKS.',
    'THE TRASH CAN IS WARM. THE CODE CAN WAIT.',
    'A QUIET DAY IN THE ALLEY. EVEN BANDITS REST.',
    'ZZZ... GIT PULL... ZZZ...',
  ],
  tombstone: [
    'THE RUN ENDED. THE TRASH REMEMBERS.',
    'ONE COMMIT STARTS THE NEXT RUN.',
    'HERE LIES A STREAK. IT HAD GOOD SNACKS.',
    "PRESS ANY KEY TO CONTINUE. OR DON'T. NAP FIRST.",
  ],
};
