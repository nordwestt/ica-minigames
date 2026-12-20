/**
 * Pure game logic: no SDK, no DOM. Unit tested in logic.test.ts.
 */

export type Rng = () => number;

/** Small, fast seeded PRNG (mulberry32). */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function shuffle<T>(xs: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export const pick = <T>(xs: readonly T[], rng: Rng = Math.random): T => xs[Math.floor(rng() * xs.length)]!;

/** Local calendar day as YYYY-MM-DD (for the daily puzzle). */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------- Time Warp ----------

export interface Dated { id: string; time: number }

/**
 * Picks `n` items whose times are at least `minGapMs` apart, spread over the whole range rather than bunched up.
 * Relaxes the gap (halving it) until it can fill the round. Returns them in random order (the puzzle).
 */
export function pickSpread<T extends Dated>(pool: readonly T[], n: number, minGapMs: number, rng: Rng = Math.random): T[] | null {
  const uniq = [...new Map(pool.map((p) => [p.id, p])).values()];
  if (uniq.length < n) return null;
  for (let gap = minGapMs; ; gap = Math.floor(gap / 2)) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const chosen: T[] = [];
      for (const cand of shuffle(uniq, rng)) {
        if (chosen.every((c) => Math.abs(c.time - cand.time) >= gap)) chosen.push(cand);
        if (chosen.length === n) return shuffle(chosen, rng);
      }
    }
    if (gap === 0) return null;
  }
}

/**
 * Which items are in the right order. The longest run of photos (not necessarily adjacent) that is already
 * chronological counts as correct, so one misplaced photo costs one point instead of knocking everything else
 * off its spot. Among equally long runs, the one with the most photos in their exact place wins.
 */
export function inOrder(guess: readonly string[], truth: readonly string[]): boolean[] {
  const rank = guess.map((id) => truth.indexOf(id));
  const n = rank.length;
  // len[i] / exact[i]: longest increasing run ending at i, and how many exact positions it holds.
  const len = Array<number>(n).fill(1), exact = rank.map((r, i): number => (r === i ? 1 : 0)), prev = Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (rank[j]! >= rank[i]!) continue;
      const l = len[j]! + 1, e = exact[j]! + (rank[i] === i ? 1 : 0);
      if (l > len[i]! || (l === len[i]! && e > exact[i]!)) { len[i] = l; exact[i] = e; prev[i] = j; }
    }
  }
  let end = -1;
  for (let i = 0; i < n; i++) if (end < 0 || len[i]! > len[end]! || (len[i] === len[end] && exact[i]! > exact[end]!)) end = i;
  const ok = Array<boolean>(n).fill(false);
  for (let i = end; i >= 0; i = prev[i]!) ok[i] = true;
  return ok;
}

/** Ids sorted oldest first (ties broken by id so the "right answer" is stable). */
export function chronological<T extends Dated>(xs: readonly T[]): string[] {
  return [...xs].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id)).map((x) => x.id);
}

export function roundScore(hits: boolean[]): number {
  const n = hits.filter(Boolean).length;
  return n * 100 + (n === hits.length ? 250 : 0);
}

// ---------- Mystery Mug ----------

export type Verdict = "exact" | "close" | "far" | "unknown";
export interface Clue { verdict: Verdict; /** Where the mystery person is, relative to the guess. */ dir: "up" | "down" | null }

/** Compare two numbers. "close" means within `closeBy` (absolute) or `closeRatio` (relative to the secret). */
export function compareNum(guess: number | null, secret: number | null, opts: { closeBy?: number; closeRatio?: number } = {}): Clue {
  if (guess == null || secret == null) return { verdict: "unknown", dir: null };
  if (guess === secret) return { verdict: "exact", dir: null };
  const diff = Math.abs(guess - secret);
  const close = (opts.closeBy !== undefined && diff <= opts.closeBy) || (opts.closeRatio !== undefined && diff <= Math.abs(secret) * opts.closeRatio);
  return { verdict: close ? "close" : "far", dir: secret > guess ? "up" : "down" };
}

export function comparePlace(guess: { city: string | null; country: string | null } | null, secret: { city: string | null; country: string | null } | null): Clue {
  if (!guess || !secret || (!guess.country && !guess.city) || (!secret.country && !secret.city)) return { verdict: "unknown", dir: null };
  if (guess.city && guess.city === secret.city) return { verdict: "exact", dir: null };
  if (guess.country && guess.country === secret.country) return { verdict: "close", dir: null };
  return { verdict: "far", dir: null };
}

export function compareInitial(guess: string, secret: string): Clue {
  const g = initial(guess), s = initial(secret);
  if (g === s) return { verdict: "exact", dir: null };
  return { verdict: "far", dir: s.localeCompare(g) > 0 ? "up" : "down" };
}

export const initial = (name: string) => (name.trim()[0] ?? "?").toLocaleUpperCase();

export function ageOn(birthDate: string | null, on = new Date()): number | null {
  if (!birthDate) return null;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return null;
  let age = on.getFullYear() - b.getFullYear();
  if (on.getMonth() < b.getMonth() || (on.getMonth() === b.getMonth() && on.getDate() < b.getDate())) age--;
  return age;
}

/** Wordle-ish share line: 🟩 exact, 🟨 close, ⬛ otherwise. */
export function emojiRow(clues: Clue[]): string {
  return clues.map((c) => (c.verdict === "exact" ? "🟩" : c.verdict === "close" ? "🟨" : "⬛")).join("");
}

/** Blur for the mystery photo: very blurry at first, sharp once the game is over. */
export function blurFor(guesses: number, max: number, done: boolean): number {
  if (done) return 0;
  const left = Math.max(0, max - guesses);
  return Math.round(4 + 36 * (left / max) ** 1.5);
}

// ---------- More or Fewer ----------

/** Picks the next challenger: not the current champion, preferably with a different count (ties are boring). */
export function nextChallenger<T extends { id: string; photos: number }>(people: readonly T[], current: T, recent: readonly string[], rng: Rng = Math.random): T | null {
  const others = people.filter((p) => p.id !== current.id);
  if (!others.length) return null;
  const fresh = others.filter((p) => !recent.includes(p.id));
  const pool = fresh.length ? fresh : others;
  const distinct = pool.filter((p) => p.photos !== current.photos);
  return pick(distinct.length ? distinct : pool, rng);
}

// ---------- Filters ----------

/**
 * What the player wants to see. `hidden` applies to every game: those people are left out of the people games and
 * their photos out of Time Warp. The rest narrows Time Warp's photos.
 */
export interface Filters {
  /** People left out of every game. Kept as a deny list, so people named later are included by default. */
  hidden: string[];
  /** Time Warp: years to take photos from (inclusive). null = no limit. */
  fromYear: number | null;
  toYear: number | null;
  /** Time Warp: only photos with at least one of these people. Empty = anyone (or no one). */
  people: string[];
  /** Time Warp: only photos taken in this country. */
  country: string | null;
  /** Time Warp: only favourites. */
  favorites: boolean;
}

const year = (y: unknown): number | null => {
  const n = Math.trunc(Number(y));
  return y != null && y !== "" && Number.isFinite(n) && n > 1800 && n < 3000 ? n : null;
};
const ids = (xs: unknown): string[] => (Array.isArray(xs) ? [...new Set(xs.filter((x): x is string => typeof x === "string" && !!x))] : []);

/** Cleans up saved (possibly old or hand-edited) filters. Swaps the years if they're the wrong way round. */
export function normalizeFilters(f: Partial<Filters> | null | undefined): Filters {
  let fromYear = year(f?.fromYear), toYear = year(f?.toYear);
  if (fromYear != null && toYear != null && fromYear > toYear) [fromYear, toYear] = [toYear, fromYear];
  const hidden = ids(f?.hidden);
  return {
    hidden,
    fromYear,
    toYear,
    people: ids(f?.people).filter((id) => !hidden.includes(id)),
    country: typeof f?.country === "string" && f.country.trim() ? f.country.trim() : null,
    favorites: f?.favorites === true,
  };
}

/** How many filters are switched on for a game (for the badge on the Filters button). */
export function activeFilters(f: Filters, game: "photos" | "people"): number {
  const people = f.hidden.length ? 1 : 0;
  if (game === "people") return people;
  return people + (f.fromYear != null || f.toYear != null ? 1 : 0) + (f.people.length ? 1 : 0) + (f.country ? 1 : 0) + (f.favorites ? 1 : 0);
}

/** Immich search filters for Time Warp's photos (the people deny list is applied afterwards, see `allowedPhoto`). */
export function photoSearch(f: Filters): { takenAfter?: string; takenBefore?: string; country?: string; isFavorite?: true } {
  const out: ReturnType<typeof photoSearch> = {};
  if (f.fromYear != null) out.takenAfter = new Date(Date.UTC(f.fromYear, 0, 1)).toISOString();
  if (f.toYear != null) out.takenBefore = new Date(Date.UTC(f.toYear, 11, 31, 23, 59, 59, 999)).toISOString();
  if (f.country) out.country = f.country;
  if (f.favorites) out.isFavorite = true;
  return out;
}

/**
 * Whether a photo passes the left-out list. `people` is who's in it, or undefined when unknown (then "unknown": look
 * it up before showing the photo). "Only photos of" is left to the search itself.
 */
export function allowedPhoto(people: readonly { id: string }[] | undefined, f: Filters): boolean | "unknown" {
  if (!f.hidden.length) return true;
  if (!people) return "unknown";
  return !people.some((p) => f.hidden.includes(p.id));
}

/** The people games' pool: everyone not left out. */
export const visiblePeople = <T extends { id: string }>(people: readonly T[], f: Filters): T[] => people.filter((p) => !f.hidden.includes(p.id));
