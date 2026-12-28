/**
 * Daily seed challenge (step 5): one deterministic variant per calendar
 * day — same level, modifiers and seeded star layout for everyone that
 * day, different tomorrow. Seed = local date string, PRNG = mulberry32
 * over an FNV-1a hash, so no server is needed and a refresh (or the
 * online guest recomputing from the host's date) always agrees.
 */

export type DailyModId =
  | 'lowgrav' | 'headwind' | 'tailwind' | 'swift'
  | 'pistol' | 'par' | 'stars' | 'combo';

export interface DailyMod {
  id: DailyModId;
  icon: string;
  name: string;
  desc: string;
}

export interface DailyChallenge {
  /** Local date key, YYYY-MM-DD. */
  date: string;
  level: number;
  mods: DailyMod[];
  /** Target time in seconds when the par modifier is active, else 0. */
  parSeconds: number;
  /** Extra seeded stars beyond the level's own. */
  extraStars: number;
  /** Seed for the star-layout RNG (positions derive from checkpoints). */
  layoutSeed: number;
}

const MOD_POOL: DailyMod[] = [
  { id: 'lowgrav', icon: '🌙', name: '低重力', desc: '全程重力降低，跳得更远' },
  { id: 'headwind', icon: '🌬️', name: '逆风', desc: '全程逆风，冲刺别停' },
  { id: 'tailwind', icon: '🍃', name: '顺风', desc: '全程顺风，推你向前' },
  { id: 'swift', icon: '⚡', name: '疾跑', desc: '移速 +12%' },
  { id: 'pistol', icon: '🔫', name: '只能手枪', desc: '全程锁定手枪' },
  { id: 'par', icon: '⏱️', name: '限时冲刺', desc: '在目标时间内完赛' },
  { id: 'stars', icon: '⭐', name: '星星猎手', desc: '额外种子星星，尽量全收' },
  { id: 'combo', icon: '🔥', name: '连中强化', desc: '连中加速持续更久' },
];

/** Date key in Asia/Shanghai, so both players share one seed per day
 *  regardless of device timezone. */
export function todayKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG; same seed → same sequence on every device. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dailyChallenge(date: string): DailyChallenge {
  const rng = mulberry32(hashSeed(`running-daily-${date}`));
  const level = 1 + Math.floor(rng() * 15);
  // Two distinct modifiers; never headwind+tailwind together. Weapon
  // lock is pistol-only by design: knife-only could not shoot gate
  // targets open and would make most levels impossible.
  const pool = [...MOD_POOL];
  const pick = (): DailyMod => pool.splice(Math.floor(rng() * pool.length), 1)[0];
  const first = pick();
  let second = pick();
  const windClash = (a: DailyMod, b: DailyMod) =>
    (a.id === 'headwind' && b.id === 'tailwind') ||
    (a.id === 'tailwind' && b.id === 'headwind');
  while (windClash(first, second) && pool.length > 0) second = pick();
  const mods = [first, second];
  const has = (id: DailyModId) => mods.some((m) => m.id === id);
  return {
    date,
    level,
    mods,
    parSeconds: has('par') ? 40 + level * 8 : 0,
    extraStars: has('stars') ? 5 : 3,
    layoutSeed: hashSeed(`running-daily-layout-${date}`),
  };
}

export function dailyBestKey(date: string): string {
  return `parkour-daily-best-${date}`;
}
