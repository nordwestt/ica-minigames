import { test } from "node:test";
import assert from "node:assert/strict";
import { activeFilters, ageOn, allowedPhoto, blurFor, chronological, compareInitial, compareNum, comparePlace, inOrder, emojiRow, nextChallenger, normalizeFilters, photoSearch, pickSpread, roundScore, seeded, shuffle, visiblePeople } from "./logic.ts";

const DAY = 86_400_000;

test("seeded rng is deterministic and shuffle keeps every item", () => {
  const a = shuffle([1, 2, 3, 4, 5, 6], seeded(42));
  const b = shuffle([1, 2, 3, 4, 5, 6], seeded(42));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6]);
});

test("pickSpread respects the gap when it can", () => {
  const pool = Array.from({ length: 50 }, (_, i) => ({ id: `a${i}`, time: i * 10 * DAY }));
  for (let s = 0; s < 20; s++) {
    const got = pickSpread(pool, 5, 60 * DAY, seeded(s))!;
    assert.equal(got.length, 5);
    const times = got.map((x) => x.time).sort((x, y) => x - y);
    for (let i = 1; i < times.length; i++) assert.ok(times[i]! - times[i - 1]! >= 60 * DAY);
  }
});

test("pickSpread relaxes the gap, and gives up only when too few photos", () => {
  const pool = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, time: i * DAY }));
  assert.equal(pickSpread(pool, 5, 365 * DAY, seeded(1))!.length, 5);
  assert.equal(pickSpread(pool.slice(0, 3), 5, DAY), null);
  // Duplicate ids count once.
  assert.equal(pickSpread([...pool.slice(0, 2), ...pool.slice(0, 2)], 3, 0), null);
});

test("chronological order and scoring", () => {
  const xs = [{ id: "c", time: 3 }, { id: "a", time: 1 }, { id: "b", time: 2 }];
  const truth = chronological(xs);
  assert.deepEqual(truth, ["a", "b", "c"]);
  // One photo out of place costs one, not everything after it.
  assert.deepEqual(inOrder(["b", "c", "a"], truth), [true, true, false]);
  assert.deepEqual(inOrder(["c", "a", "b"], truth), [false, true, true]);
  assert.deepEqual(inOrder(["a", "b", "c"], truth), [true, true, true]);
  assert.deepEqual(inOrder(["c", "b", "a"], truth).filter(Boolean).length, 1);
  // Ties prefer the run with photos in their exact spot: truth abcde, guess "a c b d e" → a, d, e plus one of b/c.
  assert.deepEqual(inOrder(["a", "c", "b", "d", "e"], ["a", "b", "c", "d", "e"]).filter(Boolean).length, 4);
  assert.deepEqual(inOrder(["e", "a", "b", "c", "d"], ["a", "b", "c", "d", "e"]), [false, true, true, true, true]);
  assert.equal(roundScore([true, true, true]), 550);
  assert.equal(roundScore([true, false, false]), 100);
});

test("number clues point towards the secret", () => {
  assert.deepEqual(compareNum(10, 10), { verdict: "exact", dir: null });
  assert.deepEqual(compareNum(10, 100, { closeRatio: 0.25 }), { verdict: "far", dir: "up" });
  assert.deepEqual(compareNum(90, 100, { closeRatio: 0.25 }), { verdict: "close", dir: "up" });
  assert.deepEqual(compareNum(2020, 2019, { closeBy: 1 }), { verdict: "close", dir: "down" });
  assert.equal(compareNum(null, 5).verdict, "unknown");
});

test("place and initial clues", () => {
  assert.equal(comparePlace({ city: "Oslo", country: "Norway" }, { city: "Oslo", country: "Norway" }).verdict, "exact");
  assert.equal(comparePlace({ city: "Bergen", country: "Norway" }, { city: "Oslo", country: "Norway" }).verdict, "close");
  assert.equal(comparePlace({ city: "Rome", country: "Italy" }, { city: "Oslo", country: "Norway" }).verdict, "far");
  assert.equal(comparePlace(null, { city: "Oslo", country: "Norway" }).verdict, "unknown");
  assert.deepEqual(compareInitial("anna", "Albert"), { verdict: "exact", dir: null });
  assert.deepEqual(compareInitial("Bob", "Zoe"), { verdict: "far", dir: "up" });
});

test("age, blur and emoji rows", () => {
  assert.equal(ageOn("2000-06-15", new Date(2026, 5, 14)), 25);
  assert.equal(ageOn("2000-06-15", new Date(2026, 5, 15)), 26);
  assert.equal(ageOn(null), null);
  assert.ok(blurFor(0, 8, false) > blurFor(7, 8, false));
  assert.equal(blurFor(3, 8, true), 0);
  assert.equal(emojiRow([{ verdict: "exact", dir: null }, { verdict: "close", dir: "up" }, { verdict: "far", dir: "down" }]), "🟩🟨⬛");
});

test("nextChallenger avoids the champion, recent faces and ties", () => {
  const ps = [{ id: "a", photos: 5 }, { id: "b", photos: 5 }, { id: "c", photos: 9 }, { id: "d", photos: 2 }];
  for (let s = 0; s < 30; s++) {
    const n = nextChallenger(ps, ps[0]!, ["c"], seeded(s))!;
    assert.equal(n.id, "d");
  }
  assert.equal(nextChallenger([ps[0]!], ps[0]!, []), null);
});

test("normalizeFilters fills defaults, swaps years and drops left-out people from the featured list", () => {
  assert.deepEqual(normalizeFilters(undefined), { hidden: [], fromYear: null, toYear: null, people: [], country: null, favorites: false });
  const f = normalizeFilters({ hidden: ["a", "a", 3 as unknown as string], fromYear: 2020, toYear: 2012, people: ["a", "b"], country: "  ", favorites: true });
  assert.deepEqual(f, { hidden: ["a"], fromYear: 2012, toYear: 2020, people: ["b"], country: null, favorites: true });
  assert.equal(normalizeFilters({ fromYear: "" as unknown as number }).fromYear, null);
});

test("photoSearch covers whole years", () => {
  const s = photoSearch(normalizeFilters({ fromYear: 2015, toYear: 2015, country: "Norway" }));
  assert.equal(s.takenAfter, "2015-01-01T00:00:00.000Z");
  assert.equal(s.takenBefore, "2015-12-31T23:59:59.999Z");
  assert.equal(s.country, "Norway");
  assert.equal(s.isFavorite, undefined);
  assert.deepEqual(photoSearch(normalizeFilters({})), {});
});

test("allowedPhoto skips photos with left-out people", () => {
  const f = normalizeFilters({ hidden: ["x"], people: ["a"] });
  assert.equal(allowedPhoto([{ id: "a" }], f), true);
  assert.equal(allowedPhoto([{ id: "a" }, { id: "x" }], f), false);
  assert.equal(allowedPhoto([], f), true);
  assert.equal(allowedPhoto(undefined, f), "unknown");
  assert.equal(allowedPhoto(undefined, normalizeFilters({ people: ["a"] })), true);
});

test("activeFilters and visiblePeople", () => {
  const f = normalizeFilters({ hidden: ["x", "y"], fromYear: 2010, favorites: true });
  assert.equal(activeFilters(f, "people"), 1);
  assert.equal(activeFilters(f, "photos"), 3);
  assert.deepEqual(visiblePeople([{ id: "x" }, { id: "z" }], f), [{ id: "z" }]);
});
