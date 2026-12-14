import type { AppContext } from "@immich-community-apps/sdk";

export type Settings = { minPhotos: number; sounds: boolean; confetti: boolean };

let current: AppContext | null = null;
export const setCtx = (c: AppContext) => (current = c);
/** The SDK context. Set once in main.ts before the UI mounts. */
export function ctx(): AppContext {
  if (!current) throw new Error("Not connected");
  return current;
}

export function settings(): Settings {
  const s = ctx().settings.get<Partial<Settings>>();
  return { minPhotos: Math.max(1, Number(s.minPhotos ?? 3) || 3), sounds: s.sounds !== false, confetti: s.confetti !== false };
}

export const navigate = (path: string, opts?: { replace?: boolean }) => ctx().router.navigate(path, opts);
