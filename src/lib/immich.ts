import type { Asset, Person } from "@immich-community-apps/sdk";
import { ctx } from "./app.svelte.ts";
import { shuffle } from "./logic.ts";

/** A named person with the facts the games need. Details load lazily. */
export interface Player {
  id: string;
  name: string;
  birthDate: string | null;
  photos: number;
}

export interface PlayerDetails {
  first: string | null;
  last: string | null;
  place: { city: string | null; country: string | null } | null;
  assetIds: string[];
}

export interface FaceBox { x1: number; y1: number; x2: number; y2: number; w: number; h: number }
export interface Portrait { assetId: string; box: FaceBox | null }

export const assetTime = (a: Asset) => new Date(a.localDateTime || a.fileCreatedAt).getTime();
export const assetDate = (a: Asset) => (a.localDateTime || a.fileCreatedAt) as string;

// ---------- people ----------

let peoplePromise: Promise<Person[]> | null = null;

/** Every named, visible person. */
export function namedPeople(): Promise<Person[]> {
  peoplePromise ??= (async () => {
    const out: Person[] = [];
    const size = 500;
    for (let page = 1; page <= 20; page++) {
      const r = await ctx().immich.people.list({ page, size, withHidden: false });
      out.push(...r.people);
      const more = (r as { hasNextPage?: boolean }).hasNextPage;
      if (more === false || r.people.length < size) break;
    }
    return out.filter((p) => !p.isHidden && p.name?.trim());
  })();
  peoplePromise.catch(() => (peoplePromise = null));
  return peoplePromise;
}

const statsCache = new Map<string, Promise<number>>();
export function photoCount(personId: string): Promise<number> {
  let p = statsCache.get(personId);
  if (!p) {
    p = ctx().immich.request<{ assets: number }>("GET", `/people/${encodeURIComponent(personId)}/statistics`).then((r) => r.assets ?? 0);
    p.catch(() => statsCache.delete(personId));
    statsCache.set(personId, p);
  }
  return p;
}

/** Runs `fn` over `xs` with at most `limit` in flight. */
async function pool<T, R>(xs: readonly T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, xs.length) }, async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i]!);
    }
  }));
  return out;
}

let playersPromise: Promise<Player[]> | null = null;
/** Named people with their photo counts, biggest stars first. */
export function players(): Promise<Player[]> {
  playersPromise ??= (async () => {
    const people = await namedPeople();
    const counts = await pool(people, 8, (p) => photoCount(p.id).catch(() => 0));
    return people
      .map((p, i) => ({ id: p.id, name: p.name.trim(), birthDate: p.birthDate ?? null, photos: counts[i]! }))
      .sort((a, b) => b.photos - a.photos || a.name.localeCompare(b.name));
  })();
  playersPromise.catch(() => (playersPromise = null));
  return playersPromise;
}

const detailsCache = new Map<string, Promise<PlayerDetails>>();
export function details(personId: string): Promise<PlayerDetails> {
  let p = detailsCache.get(personId);
  if (!p) {
    p = (async () => {
      const search = ctx().immich.search.metadata;
      const [recent, oldest] = await Promise.all([
        search({ personIds: [personId], order: "desc", size: 150, withExif: true }),
        search({ personIds: [personId], order: "asc", size: 1 }),
      ]);
      const places = new Map<string, { n: number; city: string | null; country: string | null }>();
      for (const a of recent.items) {
        const city = a.exifInfo?.city ?? null, country = a.exifInfo?.country ?? null;
        if (!city && !country) continue;
        const k = `${city}|${country}`;
        const e = places.get(k) ?? { n: 0, city, country };
        e.n++;
        places.set(k, e);
      }
      const top = [...places.values()].sort((a, b) => b.n - a.n)[0];
      return {
        first: oldest.items[0] ? assetDate(oldest.items[0]) : null,
        last: recent.items[0] ? assetDate(recent.items[0]) : null,
        place: top ? { city: top.city, country: top.country } : null,
        assetIds: recent.items.filter((a) => a.type === "IMAGE").map((a) => a.id),
      };
    })();
    p.catch(() => detailsCache.delete(personId));
    detailsCache.set(personId, p);
  }
  return p;
}

// ---------- faces ----------

type FaceDto = { boundingBoxX1: number; boundingBoxY1: number; boundingBoxX2: number; boundingBoxY2: number; imageWidth: number; imageHeight: number; person?: { id: string } | null };
const toBox = (f: FaceDto): FaceBox => ({ x1: f.boundingBoxX1, y1: f.boundingBoxY1, x2: f.boundingBoxX2, y2: f.boundingBoxY2, w: f.imageWidth, h: f.imageHeight });

/** Where `personId`'s face is in an asset. Asset details first (no extra permission), then /faces. */
export async function faceBox(assetId: string, personId: string): Promise<FaceBox | null> {
  try {
    const a = await ctx().immich.assets.get(assetId);
    const people = (a.people ?? []) as { id: string; faces?: FaceDto[] }[];
    const f = people.find((p) => p.id === personId)?.faces?.[0];
    if (f?.imageWidth) return toBox(f);
  } catch { /* fall through */ }
  try {
    const faces = await ctx().immich.request<FaceDto[]>("GET", "/faces", { query: { id: assetId } });
    const f = faces.find((x) => x.person?.id === personId);
    if (f?.imageWidth) return toBox(f);
  } catch { /* no face info: show the whole photo */ }
  return null;
}

const portraitCache = new Map<string, Promise<Portrait | null>>();
/** A photo of the person with their face located, picked at random from their recent photos. */
export function portrait(personId: string, variant = 0): Promise<Portrait | null> {
  const key = `${personId}#${variant}`;
  let p = portraitCache.get(key);
  if (!p) {
    p = (async () => {
      const d = await details(personId);
      // Variant 0 is the person's "face card": their most recent clear photo. Others are random.
      const candidates = variant === 0 ? d.assetIds.slice(0, 6) : shuffle(d.assetIds).slice(0, 6);
      for (const assetId of candidates) {
        const box = await faceBox(assetId, personId);
        if (box) return { assetId, box };
      }
      return candidates[0] ? { assetId: candidates[0], box: null } : null;
    })();
    p.catch(() => portraitCache.delete(key));
    portraitCache.set(key, p);
  }
  return p;
}

// ---------- random photos (Time Warp) ----------

/** A pool of random photos with dates. Uses /search/random; falls back to random time windows. */
export async function randomPhotos(count = 120): Promise<Asset[]> {
  const im = ctx().immich;
  const usable = (xs: Asset[]) => xs.filter((a) => a.type === "IMAGE" && !Number.isNaN(assetTime(a)) && !a.isTrashed && !a.isArchived);
  try {
    const r = await im.request<Asset[]>("POST", "/search/random", { body: { size: count, type: "IMAGE" } });
    if (Array.isArray(r) && usable(r).length >= 12) return usable(r);
  } catch { /* fall back */ }
  const [oldest, newest] = await Promise.all([
    im.search.metadata({ type: "IMAGE", order: "asc", size: 1 }),
    im.search.metadata({ type: "IMAGE", order: "desc", size: 1 }),
  ]);
  const lo = oldest.items[0] ? assetTime(oldest.items[0]) : 0;
  const hi = newest.items[0] ? assetTime(newest.items[0]) : 0;
  if (!hi) return [];
  const windows = Array.from({ length: 12 }, () => new Date(lo + Math.random() * (hi - lo)).toISOString());
  const pages = await Promise.all(windows.map((takenAfter) => im.search.metadata({ type: "IMAGE", order: "asc", size: 8, takenAfter }).then((r) => r.items, () => [])));
  return usable(pages.flat());
}
