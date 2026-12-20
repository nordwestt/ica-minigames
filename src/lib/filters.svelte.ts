import { ctx } from "./app.svelte.ts";
import { normalizeFilters, type Filters } from "./logic.ts";

export type { Filters };

const KEY = "filters";

/**
 * The player's picture filters, shared by every game and kept in app storage. Reactive: components that read
 * `filters.value` update when it changes.
 */
export const filters = $state<{ value: Filters; loaded: boolean }>({ value: normalizeFilters(undefined), loaded: false });

let loading: Promise<void> | null = null;
/** Loads the saved filters once, then resolves with the current ones (which may have changed since). */
export async function loadFilters(): Promise<Filters> {
  loading ??= ctx().storage.get<Partial<Filters>>(KEY).then(
    (f) => { if (!filters.loaded) filters.value = normalizeFilters(f); },
    () => undefined,
  ).finally(() => { filters.loaded = true; });
  await loading;
  return filters.value;
}

export async function saveFilters(f: Filters): Promise<void> {
  filters.value = normalizeFilters(f);
  await ctx().storage.set(KEY, filters.value).catch(() => undefined);
}
