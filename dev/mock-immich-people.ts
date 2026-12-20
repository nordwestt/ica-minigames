/**
 * Dev-only: ICA's mock Immich plus a small, deterministic family photo library, so every minigame is playable
 * locally. The upstream mock has 30 photos and no people at all.
 *
 *   PORT=2283 node dev/mock-immich-people.ts      # admin@example.com / admin
 *
 * Adds (and replaces upstream for): GET /people, GET /people/:id/statistics, GET /faces?id=, GET /assets/:id (with
 * people + face boxes), GET /assets/:id/thumbnail (SVG with cartoon faces drawn where the face boxes are),
 * POST /search/metadata and POST /search/random (personIds, takenAfter/Before, city, country, isFavorite, withPeople,
 * plus order and pagination for metadata) and GET /search/suggestions?type=country|city.
 * Everything else (login, API keys, users, server version) is handled by the upstream mock.
 */
import http from "node:http";
import { createMockImmich } from "../../immich-community-apps/dev/mock-immich/server.ts";

const mock = createMockImmich();
const upstream = mock.server.listeners("request")[0] as http.RequestListener;

// ---------- deterministic data ----------
let seed = 20261214;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const uuid = (n: number) => `00000000-0000-4000-9000-${n.toString(16).padStart(12, "0")}`;

const PEOPLE = [
  { name: "Grandma Rosa", birthDate: "1948-03-02", from: 2009, to: 2026, weight: 5, city: "Rome", hue: 340 },
  { name: "Uncle Bob", birthDate: "1969-11-21", from: 2011, to: 2024, weight: 2, city: "Aarhus", hue: 25 },
  { name: "Mia", birthDate: "2015-06-10", from: 2015, to: 2026, weight: 9, city: "Copenhagen", hue: 200 },
  { name: "Oliver", birthDate: "2018-01-28", from: 2018, to: 2026, weight: 7, city: "Copenhagen", hue: 120 },
  { name: "Sofie", birthDate: "1987-09-14", from: 2009, to: 2026, weight: 6, city: "Copenhagen", hue: 280 },
  { name: "Lars", birthDate: "1985-04-03", from: 2009, to: 2026, weight: 4, city: "Oslo", hue: 50 },
  { name: "Aunt Ingrid", birthDate: null, from: 2010, to: 2019, weight: 1.5, city: "Oslo", hue: 170 },
  { name: "Mr. Whiskers", birthDate: "2016-08-01", from: 2016, to: 2025, weight: 3, city: "Copenhagen", hue: 30 },
  { name: "Jonas", birthDate: "1990-12-24", from: 2013, to: 2022, weight: 1, city: "Berlin", hue: 230 },
  { name: "Freja", birthDate: null, from: 2020, to: 2026, weight: 2.5, city: "Paris", hue: 310 },
  { name: "Karl", birthDate: "1979-07-07", from: 2012, to: 2017, weight: 0.8, city: "Berlin", hue: 90 },
].map((p, i) => ({ ...p, id: uuid(1 + i) }));
const COUNTRY: Record<string, string> = { Rome: "Italy", Aarhus: "Denmark", Copenhagen: "Denmark", Oslo: "Norway", Berlin: "Germany", Paris: "France" };
const SCENES = ["🏖️", "🎂", "🌲", "🏔️", "🍝", "🎄", "🚲", "🎡", "🏠", "⛵", "🌇", "🎈"];

type Face = { personId: string; x1: number; y1: number; x2: number; y2: number };
type MockAsset = { id: string; time: string; city: string; scene: string; hue: number; faces: Face[]; w: number; h: number; favorite: boolean };
const W = 1600, H = 1200;
const ASSETS: MockAsset[] = [];
for (let i = 0; i < 420; i++) {
  const year = 2009 + Math.floor(rnd() * 18);
  const t = Date.UTC(Math.min(year, 2026), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28), 8 + Math.floor(rnd() * 12), Math.floor(rnd() * 60));
  if (t > Date.UTC(2026, 11, 10)) continue;
  const yr = new Date(t).getUTCFullYear();
  const around = PEOPLE.filter((p) => p.from <= yr && yr <= p.to);
  const k = rnd() < 0.2 ? 0 : rnd() < 0.55 ? 1 : rnd() < 0.8 ? 2 : 3;
  const inPhoto: typeof PEOPLE = [];
  for (let j = 0; j < k && around.length; j++) {
    const total = around.reduce((s, p) => s + p.weight, 0);
    let r = rnd() * total;
    const p = around.find((p) => (r -= p.weight) < 0) ?? around[0]!;
    if (!inPhoto.includes(p)) inPhoto.push(p);
  }
  const faces = inPhoto.map((p, j) => {
    const size = 260 + rnd() * 160;
    const cx = (W / (inPhoto.length + 1)) * (j + 1) + (rnd() - 0.5) * 120;
    const cy = 380 + rnd() * 300;
    return { personId: p.id, x1: Math.round(cx - size / 2), y1: Math.round(cy - size / 2), x2: Math.round(cx + size / 2), y2: Math.round(cy + size / 2) };
  });
  const city = inPhoto[0] && rnd() < 0.7 ? inPhoto[0].city : ["Copenhagen", "Oslo", "Berlin", "Rome", "Paris", "Aarhus"][Math.floor(rnd() * 6)]!;
  ASSETS.push({ id: uuid(10_000 + i), time: new Date(t).toISOString(), city, scene: SCENES[Math.floor(rnd() * SCENES.length)]!, hue: (i * 67) % 360, faces, w: W, h: H, favorite: i % 6 === 0 });
}

const person = (id: string) => PEOPLE.find((p) => p.id === id);
const personDto = (p: (typeof PEOPLE)[number]) => ({ id: p.id, name: p.name, birthDate: p.birthDate, thumbnailPath: "", isHidden: false, isFavorite: false, updatedAt: "2026-01-01T00:00:00.000Z" });
const faceDto = (a: MockAsset, f: Face) => ({ id: `${a.id}:${f.personId}`, imageWidth: a.w, imageHeight: a.h, boundingBoxX1: f.x1, boundingBoxY1: f.y1, boundingBoxX2: f.x2, boundingBoxY2: f.y2, sourceType: "machine-learning" });
const assetDto = (a: MockAsset, withPeople = false) => ({
  id: a.id, type: "IMAGE", originalFileName: `IMG_${a.id.slice(-4)}.jpg`, fileCreatedAt: a.time, localDateTime: a.time, isFavorite: a.favorite, isArchived: false, isTrashed: false, thumbhash: null,
  exifInfo: { city: a.city, country: COUNTRY[a.city] ?? null, exifImageWidth: a.w, exifImageHeight: a.h, description: "" },
  // Like Immich: people only when asked for (asset details always include them).
  ...(withPeople ? { people: a.faces.map((f) => ({ ...personDto(person(f.personId)!), faces: [faceDto(a, f)] })) } : {}),
});

function svg(a: MockAsset): string {
  const faces = a.faces.map((f) => {
    const p = person(f.personId)!;
    const cx = (f.x1 + f.x2) / 2, cy = (f.y1 + f.y2) / 2, r = (f.x2 - f.x1) / 2;
    const cat = p.name === "Mr. Whiskers";
    return `<g>
      <rect x="${cx - r * 1.1}" y="${cy + r * 0.8}" width="${r * 2.2}" height="${H}" rx="${r * 0.8}" fill="hsl(${p.hue},55%,45%)"/>
      ${cat ? `<path d="M${cx - r * 0.9} ${cy - r * 0.4} L${cx - r * 0.7} ${cy - r * 1.3} L${cx - r * 0.2} ${cy - r * 0.8}Z M${cx + r * 0.9} ${cy - r * 0.4} L${cx + r * 0.7} ${cy - r * 1.3} L${cx + r * 0.2} ${cy - r * 0.8}Z" fill="hsl(${p.hue},70%,60%)"/>` : `<ellipse cx="${cx}" cy="${cy - r * 0.75}" rx="${r * 1.02}" ry="${r * 0.55}" fill="hsl(${(p.hue + 180) % 360},35%,${p.name.includes("Grandma") ? 85 : 30}%)"/>`}
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="hsl(${p.hue},70%,${cat ? 60 : 78}%)"/>
      <circle cx="${cx - r * 0.35}" cy="${cy - r * 0.1}" r="${r * 0.11}" fill="#222"/><circle cx="${cx + r * 0.35}" cy="${cy - r * 0.1}" r="${r * 0.11}" fill="#222"/>
      <path d="M${cx - r * 0.4} ${cy + r * 0.35} Q${cx} ${cy + r * 0.75} ${cx + r * 0.4} ${cy + r * 0.35}" stroke="#222" stroke-width="${r * 0.08}" fill="none" stroke-linecap="round"/>
      <text x="${cx}" y="${cy + r * 0.12}" font-family="sans-serif" font-weight="800" font-size="${r * 0.42}" fill="hsl(${p.hue},60%,30%)" opacity=".35" text-anchor="middle">${p.name.replace(/^(Grandma|Uncle|Aunt|Mr\.) /, "")[0]}</text>
    </g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W / 2}" height="${H / 2}">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${a.hue},70%,78%)"/><stop offset="1" stop-color="hsl(${(a.hue + 40) % 360},60%,58%)"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/><rect y="${H * 0.72}" width="${W}" height="${H * 0.28}" fill="hsl(${(a.hue + 90) % 360},40%,45%)" opacity=".6"/>
    <text x="${W - 190}" y="230" font-size="200">${a.scene}</text>${faces}</svg>`;
}

// ---------- server ----------
const page = <T>(items: T[], p: number, size: number) => ({
  items: items.slice((p - 1) * size, p * size), count: Math.min(size, Math.max(0, items.length - (p - 1) * size)),
  total: items.length, facets: [], nextPage: p * size < items.length ? String(p + 1) : null,
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://mock");
  const path = url.pathname.replace(/^\/api/, "");
  const method = req.method ?? "GET";
  const ours =
    (method === "GET" && /^\/(people(\/[^/]+(\/statistics)?)?|faces|assets\/[^/]+(\/thumbnail)?)$/.test(path)) ||
    (method === "POST" && /^\/search\/(metadata|random)$/.test(path)) ||
    (method === "GET" && path === "/search/suggestions");
  if (!ours || path === "/assets/statistics") return upstream(req, res);

  const send = (status: number, body: unknown, type = "application/json") => { res.writeHead(status, { "content-type": type }); res.end(type === "application/json" ? JSON.stringify(body) : (body as string)); };
  const fail = (status: number, message: string) => send(status, { message, statusCode: status });
  let raw = "";
  for await (const ch of req) raw += ch;
  const body = raw ? JSON.parse(raw) : {};

  const apiKey = req.headers["x-api-key"] as string | undefined;
  const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  let userId: string | undefined;
  let perms: string[] | "all" = "all";
  if (apiKey) {
    const k = mock.keys.find((k) => k.secret === apiKey);
    if (!k) return fail(401, "Invalid API key");
    userId = k.userId;
    perms = k.permissions.includes("all") ? "all" : k.permissions;
  } else if (bearer) userId = mock.sessions.get(bearer);
  if (!userId) return fail(401, "Authentication required");
  const need = (p: string) => (perms === "all" || perms.includes(p) ? true : (fail(403, `Missing required permission: ${p}`), false));

  let m: RegExpExecArray | null;
  if (method === "GET" && path === "/people") {
    if (!need("person.read")) return;
    const size = Number(url.searchParams.get("size") ?? 500), p = Number(url.searchParams.get("page") ?? 1);
    const pg = PEOPLE.slice((p - 1) * size, p * size);
    return send(200, { people: pg.map(personDto), total: PEOPLE.length, hidden: 0, hasNextPage: p * size < PEOPLE.length });
  }
  if (method === "GET" && (m = /^\/people\/([^/]+)\/statistics$/.exec(path))) {
    if (!need("person.statistics")) return;
    return send(200, { assets: ASSETS.filter((a) => a.faces.some((f) => f.personId === m![1])).length });
  }
  if (method === "GET" && (m = /^\/people\/([^/]+)$/.exec(path))) {
    if (!need("person.read")) return;
    const p = person(m[1]!);
    return p ? send(200, personDto(p)) : fail(400, "Person not found");
  }
  if (method === "GET" && path === "/faces") {
    if (!need("face.read")) return;
    const a = ASSETS.find((a) => a.id === url.searchParams.get("id"));
    return a ? send(200, a.faces.map((f) => ({ ...faceDto(a, f), person: personDto(person(f.personId)!) }))) : fail(400, "Not found");
  }
  if (method === "GET" && (m = /^\/assets\/([^/]+)\/thumbnail$/.exec(path))) {
    if (!need("asset.view")) return;
    const a = ASSETS.find((a) => a.id === m![1]);
    return a ? send(200, svg(a), "image/svg+xml") : upstream(req, res);
  }
  if (method === "GET" && (m = /^\/assets\/([^/]+)$/.exec(path))) {
    if (!need("asset.read")) return;
    const a = ASSETS.find((a) => a.id === m![1]);
    return a ? send(200, assetDto(a, true)) : fail(400, "Asset not found");
  }
  const matches = (a: MockAsset) =>
    (!Array.isArray(body.personIds) || body.personIds.every((id: string) => a.faces.some((f) => f.personId === id))) &&
    (!body.takenAfter || a.time >= new Date(body.takenAfter).toISOString()) &&
    (!body.takenBefore || a.time <= new Date(body.takenBefore).toISOString()) &&
    (!body.city || a.city === body.city) &&
    (!body.country || COUNTRY[a.city] === body.country) &&
    (body.isFavorite === undefined || a.favorite === body.isFavorite);
  if (method === "POST" && path === "/search/metadata") {
    if (!need("asset.read")) return;
    const items = ASSETS.filter(matches).sort((x, y) => (body.order === "asc" ? 1 : -1) * x.time.localeCompare(y.time));
    return send(200, { albums: page([], 1, 1), assets: page(items.map((a) => assetDto(a, !!body.withPeople)), Math.max(1, Number(body.page ?? 1)), Math.min(Number(body.size ?? 250), 1000)) });
  }
  if (method === "POST" && path === "/search/random") {
    if (!need("asset.read")) return;
    const size = Math.min(Number(body.size ?? 250), 1000);
    const shuffled = ASSETS.filter(matches).sort(() => Math.random() - 0.5).slice(0, size);
    return send(200, shuffled.map((a) => assetDto(a, !!body.withPeople)));
  }
  if (method === "GET" && path === "/search/suggestions") {
    if (!need("asset.read")) return;
    const type = url.searchParams.get("type");
    const values = type === "country" ? Object.values(COUNTRY) : type === "city" ? ASSETS.map((a) => a.city) : null;
    return values ? send(200, [...new Set(values)].sort()) : upstream(req, res);
  }
  return upstream(req, res);
});

const port = Number(process.env.PORT ?? 2283);
server.listen(port, () => {
  const counts = PEOPLE.map((p) => `${p.name}: ${ASSETS.filter((a) => a.faces.some((f) => f.personId === p.id)).length}`).join(", ");
  console.log(`Mock Immich (+ people) on http://localhost:${port}  (admin@example.com / admin)\n${ASSETS.length} photos. ${counts}`);
});
