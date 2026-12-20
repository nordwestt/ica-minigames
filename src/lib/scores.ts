import { ctx } from "./app.svelte.ts";

/** Per-user high scores and stats, kept in app storage. */
export type GameId = "time-warp" | "more-or-fewer" | "mystery";

export interface Record_ { best: number; played: number; last?: number }
export interface MysteryStats { played: number; wins: number; streak: number; bestStreak: number; lastDaily?: string; dist: number[] }

const key = (g: GameId) => `score:${g}`;

export async function getRecord(g: GameId): Promise<Record_> {
  return (await ctx().storage.get<Record_>(key(g)).catch(() => undefined)) ?? { best: 0, played: 0 };
}

/** Saves a finished game. Returns the record and whether it was a new best. */
export async function saveScore(g: GameId, score: number): Promise<{ record: Record_; newBest: boolean }> {
  const prev = await getRecord(g);
  const newBest = score > prev.best && score > 0;
  const record = { best: Math.max(prev.best, score), played: prev.played + 1, last: score };
  await ctx().storage.set(key(g), record).catch(() => undefined);
  return { record, newBest };
}

export async function getMysteryStats(): Promise<MysteryStats> {
  return (await ctx().storage.get<MysteryStats>("mystery:stats").catch(() => undefined)) ?? { played: 0, wins: 0, streak: 0, bestStreak: 0, dist: [] };
}

export async function saveMysteryResult(won: boolean, guesses: number, daily: string | null): Promise<MysteryStats> {
  const s = await getMysteryStats();
  s.played++;
  if (won) {
    s.wins++;
    s.streak++;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    s.dist[guesses - 1] = (s.dist[guesses - 1] ?? 0) + 1;
  } else s.streak = 0;
  if (daily) s.lastDaily = daily;
  await ctx().storage.set("mystery:stats", s).catch(() => undefined);
  return s;
}

/**
 * The daily puzzle's suspect and guesses (person ids), so reloading the page doesn't reset it. The suspect is kept
 * so that changing the filters mid-puzzle doesn't swap it for someone else. Older versions saved only the guesses.
 */
export interface DailyProgress { secret: string | null; guesses: string[] }
export const dailyKey = (day: string) => `mystery:daily:${day}`;
export async function getDaily(day: string): Promise<DailyProgress> {
  const v = await ctx().storage.get<string[] | DailyProgress>(dailyKey(day)).catch(() => undefined);
  if (Array.isArray(v)) return { secret: null, guesses: v };
  return { secret: typeof v?.secret === "string" ? v.secret : null, guesses: Array.isArray(v?.guesses) ? v.guesses : [] };
}
export async function setDaily(day: string, progress: DailyProgress): Promise<void> {
  await ctx().storage.set(dailyKey(day), progress).catch(() => undefined);
}
