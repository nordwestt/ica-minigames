<script lang="ts">
  import type { Asset } from "@immich-community-apps/sdk";
  import { onMount, tick } from "svelte";
  import { flip } from "svelte/animate";
  import { ctx, navigate, settings } from "../lib/app.svelte.ts";
  import { assetDate, assetTime, randomPhotos } from "../lib/immich.ts";
  import { chronological, correctPositions, pick, pickSpread, roundScore } from "../lib/logic.ts";
  import { saveScore } from "../lib/scores.ts";
  import { sfx } from "../lib/sound.ts";
  import { confetti } from "../lib/confetti.ts";
  import { describeError } from "../lib/errors.ts";

  type Level = "easy" | "medium" | "hard";
  const DAY = 86_400_000;
  const LEVELS: Record<Level, { n: number; gap: number; label: string; hint: string }> = {
    easy: { n: 4, gap: 730 * DAY, label: "🐣 Easy", hint: "4 photos, years apart" },
    medium: { n: 5, gap: 120 * DAY, label: "🤔 Medium", hint: "5 photos, months apart" },
    hard: { n: 6, gap: 7 * DAY, label: "🔥 Hard", hint: "6 photos, could be days apart" },
  };
  const ROUNDS = 5;

  const c = ctx();
  let level = $state<Level>("medium");
  let phase = $state<"loading" | "playing" | "revealing" | "revealed" | "over" | "error">("loading");
  let error = $state("");
  let pool: Asset[] = [];
  const used = new Set<string>();

  let round = $state(1);
  let order = $state<Asset[]>([]);
  let truth: string[] = [];
  let hits = $state<Record<string, boolean>>({});
  let shown = $state<Record<string, boolean>>({}); // which dates are revealed
  let guessPos = $state<Record<string, number>>({});
  let roundPts = $state(0);
  let total = $state(0);
  let history = $state<boolean[][]>([]);
  let comment = $state("");
  let newBest = $state(false);
  let best = $state(0);
  let zoomed = $state<Asset | null>(null);

  const fmt = (a: Asset) => new Date(assetDate(a)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const year = (a: Asset) => new Date(assetDate(a)).getUTCFullYear();
  const dated = (a: Asset) => ({ id: a.id, time: assetTime(a), a });

  onMount(() => {
    c.ui.setTitle("Time Warp");
    void c.storage.get<Level>("tw:level").then((l) => { if (l && l in LEVELS) level = l; start(); }, () => start());
  });

  async function start() {
    round = 1; total = 0; history = []; newBest = false;
    await newRound();
  }

  async function newRound() {
    phase = "loading";
    hits = {}; shown = {}; comment = ""; roundPts = 0;
    try {
      const { n, gap } = LEVELS[level];
      let fresh = pool.filter((a) => !used.has(a.id));
      if (fresh.length < n * 3) {
        pool = [...pool, ...(await randomPhotos(150))];
        fresh = pool.filter((a) => !used.has(a.id));
      }
      const chosen = pickSpread(fresh.map(dated), n, gap);
      if (!chosen) {
        error = fresh.length ? "Couldn't find enough photos with different dates. Try an easier level?" : "No photos found. Upload some to Immich first!";
        phase = "error";
        return;
      }
      chosen.forEach((x) => used.add(x.id));
      order = chosen.map((x) => x.a);
      truth = chronological(chosen);
      phase = "playing";
      sfx("whoosh");
    } catch (e) {
      error = describeError(e);
      phase = "error";
    }
  }

  function setLevel(l: Level) {
    if (l === level && phase !== "error") return;
    level = l;
    void c.storage.set("tw:level", l);
    pool = pool.filter((a) => !used.has(a.id));
    void start();
  }

  function nudge(i: number, d: -1 | 1) {
    const j = i + d;
    if (phase !== "playing" || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    order = next;
    sfx("tick");
  }

  // ---------- dragging ----------
  let grid = $state<HTMLElement>();
  const els: Record<string, HTMLElement> = {};
  let dragId = $state<string | null>(null);
  let ghost = $state<{ x: number; y: number; w: number; h: number; a: Asset } | null>(null);
  let pressed: { id: string; x: number; y: number; dx: number; dy: number } | null = null;

  function down(e: PointerEvent, a: Asset) {
    if (phase !== "playing" || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const r = els[a.id]!.getBoundingClientRect();
    pressed = { id: a.id, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.preventDefault();
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  function move(e: PointerEvent) {
    if (!pressed) return;
    if (!dragId) {
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 6) return;
      dragId = pressed.id;
      sfx("pop");
    }
    const el = els[pressed.id]!;
    const a = order.find((x) => x.id === pressed!.id)!;
    ghost = { x: e.clientX - pressed.dx, y: e.clientY - pressed.dy, w: el.offsetWidth, h: el.offsetHeight, a };
    // Nearest slot by layout position (offsets ignore the flip animation's transforms, so no jitter).
    const g = grid!.getBoundingClientRect();
    const px = e.clientX - g.left, py = e.clientY - g.top;
    let bestI = -1, bestD = Infinity;
    order.forEach((x, i) => {
      const s = els[x.id]!;
      const d = Math.hypot(s.offsetLeft + s.offsetWidth / 2 - px, s.offsetTop + s.offsetHeight / 2 - py);
      if (d < bestD) { bestD = d; bestI = i; }
    });
    const from = order.findIndex((x) => x.id === dragId);
    if (bestI >= 0 && bestI !== from) {
      const next = [...order];
      const [item] = next.splice(from, 1);
      next.splice(bestI, 0, item!);
      order = next;
      sfx("tick");
    }
  }

  function up() {
    pressed = null;
    dragId = null;
    ghost = null;
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
  }
  $effect(() => up);

  // ---------- reveal ----------
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function lockIn() {
    if (phase !== "playing") return;
    phase = "revealing";
    const ids = order.map((a) => a.id);
    const h = correctPositions(ids, truth);
    guessPos = Object.fromEntries(ids.map((id, i) => [id, i]));
    for (let i = 0; i < ids.length; i++) {
      await wait(380);
      shown[ids[i]!] = true;
      hits[ids[i]!] = h[i]!;
      sfx(h[i] ? "good" : "bad");
    }
    await wait(700);
    // Slide everything into the real order.
    const byId = new Map(order.map((a) => [a.id, a]));
    order = truth.map((id) => byId.get(id)!);
    if (!h.every(Boolean)) sfx("whoosh");
    roundPts = roundScore(h);
    total += roundPts;
    history = [...history, h];
    comment = commentFor(h, ids);
    await tick();
    phase = "revealed";
    if (h.every(Boolean)) {
      sfx("win");
      if (settings().confetti) confetti(["#7c5cff", "#2ec5d3", "#ffe066", "#ff5fa2"]);
    }
  }

  function commentFor(h: boolean[], guess: string[]): string {
    const n = h.filter(Boolean).length;
    if (n === h.length) return pick(["Time Lord! 🧙 Perfect order.", "Flawless. Do you have a calendar for a brain? 📅", "Perfect! The photos are impressed. 🤩"]);
    // The photo that was furthest from home.
    let worst = guess[0]!, dist = -1;
    guess.forEach((id, i) => { const d = Math.abs(truth.indexOf(id) - i); if (d > dist) { dist = d; worst = id; } });
    const a = order.find((x) => x.id === worst)!;
    const older = truth.indexOf(worst) < guess.indexOf(worst);
    const twist = older ? `That one from ${year(a)} is older than it looks. 👴` : `That one from ${year(a)} is fresher than you thought. 🌱`;
    if (n === 0) return `${pick(["Bold strategy: total chaos. 🌪️", "Did you shuffle them on purpose? 😅", "Time is a construct anyway. 🫠"])} ${twist}`;
    return `${pick(["So close!", "Not bad!", "Respectable time-travelling.", "Your memory is… mostly working."])} ${twist}`;
  }

  async function next() {
    if (round >= ROUNDS) {
      phase = "over";
      const r = await saveScore("time-warp", total);
      newBest = r.newBest;
      best = r.record.best;
      if (newBest) { sfx("win"); if (settings().confetti) confetti(); }
      return;
    }
    round++;
    await newRound();
  }

  const maxScore = $derived(ROUNDS * (LEVELS[level].n * 100 + 250));
  const verdict = $derived(total >= maxScore * 0.8 ? "🏆 Certified Time Lord" : total >= maxScore * 0.5 ? "🕰️ Decent Time Tourist" : total >= maxScore * 0.25 ? "🦕 Lost in the Jurassic" : "🌀 Hopelessly Time-Scrambled");
</script>

<div class="ica-page">
  <button type="button" class="back" onclick={() => navigate("/")}>← Arcade</button>
  <header class="game-top">
    <div>
      <h1>⏳ Time <span class="grad">Warp</span></h1>
      <p class="ica-muted">Drag the photos from <b>oldest</b> to <b>newest</b>.</p>
    </div>
    <div class="ica-row">
      <div class="levels" role="group" aria-label="Difficulty">
        {#each Object.entries(LEVELS) as [k, l] (k)}
          <button type="button" aria-pressed={level === k} title={l.hint} onclick={() => setLevel(k as Level)}>{l.label}</button>
        {/each}
      </div>
      {#if phase !== "over"}
        <span class="pill">Round {round}/{ROUNDS}</span>
        <span class="pill">⭐ {total}</span>
      {/if}
    </div>
  </header>

  {#if phase === "error"}
    <div class="center-msg"><span class="emoji">🫥</span><p class="oops">{error}</p><button type="button" class="ica-btn fun" onclick={() => start()}>Try again</button></div>
  {:else if phase === "loading"}
    <div class="center-msg"><span class="emoji spin">⏳</span><p class="ica-muted">Rummaging through your timeline…</p></div>
  {:else if phase === "over"}
    <div class="over ica-card">
      <span class="big-emoji">{verdict.split(" ")[0]}</span>
      <h2>{verdict.slice(verdict.indexOf(" ") + 1)}</h2>
      <p class="final"><span class="grad">{total.toLocaleString()}</span> points</p>
      {#if newBest}<p class="badge-best">🎉 New personal best!</p>{:else if best}<p class="ica-muted">Your best: {best.toLocaleString()}</p>{/if}
      <div class="history" aria-label="Round results">
        {#each history as h, i (i)}<div>{h.map((x) => (x ? "🟩" : "🟥")).join("")}</div>{/each}
      </div>
      <div class="ica-row center">
        <button type="button" class="ica-btn fun big" onclick={() => start()}>🔁 Play again</button>
        <button type="button" class="ica-btn" onclick={() => navigate("/")}>Back to the arcade</button>
      </div>
    </div>
  {:else}
    <div class="axis" aria-hidden="true"><span>🦕 Oldest</span><span class="line"></span><span>Newest 🚀</span></div>
    <div class="grid" bind:this={grid} style:--n={order.length}>
      {#each order as a, i (a.id)}
        <div class="slot" bind:this={els[a.id]} animate:flip={{ duration: 320 }}
          class:dragging={dragId === a.id} class:hit={shown[a.id] && hits[a.id]} class:miss={shown[a.id] && !hits[a.id]}>
          <div class="photo" role="listitem" aria-label="Photo {i + 1}" onpointerdown={(e) => down(e, a)} class:grab={phase === "playing"}>
            <img src={c.immich.assets.thumbnailUrl(a.id, "preview")} alt="Photo {i + 1}" draggable="false" />
            <span class="num">{i + 1}</span>
            <button type="button" class="zoom" title="Look closer" aria-label="Look closer at photo {i + 1}" onclick={() => (zoomed = a)}>🔍</button>
            {#if shown[a.id]}
              <span class="mark" aria-hidden="true">{hits[a.id] ? "✓" : "✗"}</span>
              <span class="date">{fmt(a)}</span>
            {/if}
          </div>
          {#if phase === "playing"}
            <div class="nudges">
              <button type="button" class="nudge" aria-label="Move photo {i + 1} earlier" disabled={i === 0} onclick={() => nudge(i, -1)}>◀</button>
              <button type="button" class="nudge" aria-label="Move photo {i + 1} later" disabled={i === order.length - 1} onclick={() => nudge(i, 1)}>▶</button>
            </div>
          {:else if phase === "revealed" && !hits[a.id]}
            <p class="was ica-muted">you said #{(guessPos[a.id] ?? 0) + 1}</p>
          {/if}
        </div>
      {/each}
    </div>

    <div class="actions">
      {#if phase === "playing"}
        <button type="button" class="ica-btn fun big" onclick={lockIn}>🔒 Lock it in</button>
      {:else if phase === "revealed"}
        <p class="comment">{comment}</p>
        <p class="pts"><b>+{roundPts}</b> points{roundPts > LEVELS[level].n * 100 ? " (perfect bonus!)" : ""}</p>
        <button type="button" class="ica-btn fun big" onclick={next}>{round >= ROUNDS ? "🏁 See results" : "Next round →"}</button>
      {:else}
        <p class="ica-muted">Checking the timeline… 🧐</p>
      {/if}
    </div>
  {/if}
</div>

{#if ghost}
  <div class="ghost" style:left="{ghost.x}px" style:top="{ghost.y}px" style:width="{ghost.w}px" style:height="{ghost.w}px">
    <img src={c.immich.assets.thumbnailUrl(ghost.a.id, "preview")} alt="" />
  </div>
{/if}

{#if zoomed}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="lightbox" onclick={() => (zoomed = null)}>
    <img src={c.immich.assets.thumbnailUrl(zoomed.id, "preview")} alt="Enlarged" />
    <button type="button" class="ica-btn" onclick={() => (zoomed = null)}>Close</button>
  </div>
{/if}
<svelte:window onkeydown={(e) => e.key === "Escape" && (zoomed = null)} />

<style>
  .levels { display: inline-flex; padding: 4px; border-radius: 999px; background: var(--ica-surface); border: 1px solid var(--ica-border); }
  .levels button { border: 0; background: none; color: var(--ica-muted); font: inherit; font-weight: 700; padding: 6px 12px; border-radius: 999px; cursor: pointer; }
  .levels button[aria-pressed="true"] { background: var(--ica-bg); color: var(--ica-fg); box-shadow: 0 1px 4px rgb(0 0 0 / .14); }

  .axis { display: flex; align-items: center; gap: 12px; font-weight: 800; color: var(--ica-muted); margin: 6px 4px 12px; }
  .line { flex: 1; height: 4px; border-radius: 4px; background: linear-gradient(90deg, var(--g-a), var(--g-b)); position: relative; }
  .line::after { content: ""; position: absolute; right: -2px; top: -5px; border: 7px solid transparent; border-left: 10px solid var(--g-b); border-right: 0; }

  .grid { position: relative; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 14px; }
  @media (max-width: 760px) { .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 460px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .slot { display: flex; flex-direction: column; gap: 6px; animation: rise .4s both cubic-bezier(.3, 1.4, .5, 1); }
  .photo { position: relative; aspect-ratio: 1; border-radius: 16px; overflow: hidden; background: var(--ica-surface); box-shadow: 0 2px 10px rgb(0 0 0 / .12); touch-action: none; transition: transform .2s, box-shadow .2s, opacity .2s; }
  .grab { cursor: grab; }
  .grab:hover { transform: translateY(-3px) rotate(-1deg); box-shadow: 0 8px 22px var(--g-glow); }
  .photo img { width: 100%; height: 100%; object-fit: cover; display: block; user-select: none; -webkit-user-drag: none; pointer-events: none; }
  .dragging .photo { opacity: .25; outline: 3px dashed var(--g-a); outline-offset: -3px; transform: none; box-shadow: none; }
  .num { position: absolute; top: 8px; left: 8px; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; color: #fff; background: linear-gradient(135deg, var(--g-a), var(--g-b)); box-shadow: 0 2px 6px rgb(0 0 0 / .25); }
  .zoom { position: absolute; top: 6px; right: 6px; border: 0; border-radius: 50%; width: 30px; height: 30px; background: rgb(0 0 0 / .45); cursor: pointer; opacity: 0; transition: opacity .15s; font-size: .85rem; }
  .photo:hover .zoom, .zoom:focus-visible { opacity: 1; }
  @media (hover: none) { .zoom { opacity: .85; } }
  .mark { position: absolute; inset: 0; display: grid; place-items: center; font-size: 3.4rem; font-weight: 900; color: #fff; text-shadow: 0 3px 12px rgb(0 0 0 / .4); animation: pop .4s both; }
  .hit .photo { box-shadow: 0 0 0 4px var(--good), 0 6px 18px rgb(0 0 0 / .15); }
  .miss .photo { box-shadow: 0 0 0 4px var(--bad), 0 6px 18px rgb(0 0 0 / .15); animation: wobble .45s; }
  .hit .mark { background: color-mix(in srgb, var(--good) 35%, transparent); }
  .miss .mark { background: color-mix(in srgb, var(--bad) 35%, transparent); }
  .date { position: absolute; left: 0; right: 0; bottom: 0; padding: 18px 8px 7px; text-align: center; font-weight: 800; color: #fff; background: linear-gradient(transparent, rgb(0 0 0 / .7)); animation: rise .3s both; }
  .nudges { display: flex; justify-content: center; gap: 6px; }
  .nudge { border: 1px solid var(--ica-border); background: var(--ica-surface); color: var(--ica-fg); border-radius: 999px; width: 38px; height: 28px; cursor: pointer; font-size: .8rem; }
  .nudge:hover:not(:disabled) { border-color: var(--g-a); color: var(--g-a); }
  .nudge:disabled { opacity: .3; cursor: default; }
  .was { text-align: center; margin: 0; font-size: .82rem; }

  .actions { text-align: center; margin: 26px 0 10px; min-height: 120px; }
  .comment { font-size: 1.15rem; font-weight: 700; margin: 0 0 4px; animation: rise .4s both; }
  .pts { margin: 0 0 14px; color: var(--ica-muted); }
  .pts b { color: var(--g-a); font-size: 1.2rem; }

  .ghost { position: fixed; z-index: 50; pointer-events: none; border-radius: 16px; overflow: hidden; transform: rotate(4deg) scale(1.06); box-shadow: 0 18px 40px rgb(0 0 0 / .35); }
  .ghost img { width: 100%; height: 100%; object-fit: cover; }

  .lightbox { position: fixed; inset: 0; z-index: 60; background: rgb(0 0 0 / .8); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 20px; animation: rise .2s; }
  .lightbox img { max-width: 100%; max-height: 80vh; border-radius: 12px; box-shadow: 0 20px 50px rgb(0 0 0 / .5); }

  .over { max-width: 520px; margin: 10px auto; text-align: center; padding: 30px 24px; border-radius: 24px; animation: rise .4s both; }
  .big-emoji { font-size: 4rem; display: block; animation: pop .5s both; }
  .over h2 { margin: 6px 0; }
  .final { font-size: 2.4rem; font-weight: 900; margin: 6px 0; }
  .badge-best { font-weight: 800; color: var(--g-a); }
  .history { margin: 14px 0 20px; letter-spacing: 2px; line-height: 1.5; }
  .center { justify-content: center; }
  .spin { display: inline-block; animation: spin 1.6s linear infinite; }
</style>
