<script lang="ts">
  import type { Asset } from "@immich-community-apps/sdk";
  import { onMount, tick } from "svelte";
  import { flip } from "svelte/animate";
  import { ctx, navigate, settings } from "../lib/app.svelte.ts";
  import { assetDate, assetTime, peopleIn, randomPhotos } from "../lib/immich.ts";
  import { activeFilters, allowedPhoto, chronological, inOrder, pick, pickSpread, roundScore } from "../lib/logic.ts";
  import { filters, loadFilters } from "../lib/filters.svelte.ts";
  import FilterButton from "../components/FilterButton.svelte";
  import FilterPanel from "../components/FilterPanel.svelte";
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
  /** Who's in a photo, looked up for the left-out list when the search didn't say. */
  const known = new Map<string, { id: string }[]>();
  /** The filters match too few photos to fill another round. */
  let tooFew = $state(false);
  let showFilters = $state(false);

  let round = $state(1);
  let order = $state<Asset[]>([]);
  let truth: string[] = [];
  let hits = $state<Record<string, boolean>>({});
  let shown = $state<Record<string, boolean>>({}); // which dates are revealed
  let roundPts = $state(0);
  let total = $state(0);
  let history = $state<boolean[][]>([]);
  let comment = $state("");
  let newBest = $state(false);
  let best = $state(0);
  let zoomedId = $state<string | null>(null);
  const zoomIdx = $derived(zoomedId ? order.findIndex((a) => a.id === zoomedId) : -1);
  const zoomed = $derived(zoomIdx >= 0 ? order[zoomIdx]! : null);

  const fmt = (a: Asset) => new Date(assetDate(a)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const year = (a: Asset) => new Date(assetDate(a)).getUTCFullYear();
  const dated = (a: Asset) => ({ id: a.id, time: assetTime(a), a });

  onMount(() => {
    c.ui.setTitle("Time Warp");
    void Promise.all([
      c.storage.get<Level>("tw:level").then((l) => { if (l && l in LEVELS) level = l; }, () => undefined),
      loadFilters(),
    ]).then(() => start());
  });

  async function start() {
    round = 1; total = 0; history = []; newBest = false;
    await newRound();
  }

  async function newRound() {
    phase = "loading";
    hits = {}; shown = {}; comment = ""; roundPts = 0; zoomedId = null; tooFew = false;
    try {
      const { n, gap } = LEVELS[level];
      const f = filters.value;
      const ok = (a: Asset) => allowedPhoto(a.people ?? known.get(a.id), f);
      const freshOnes = () => pool.filter((a) => !used.has(a.id) && ok(a) !== false);
      let fresh = freshOnes();
      if (fresh.length < n * 3) {
        const have = new Set(pool.map((a) => a.id));
        pool = [...pool, ...(await randomPhotos(150, f)).filter((a) => !have.has(a.id))];
        fresh = freshOnes();
      }
      // With people left out, check who's really in the photos before dealing them (search results can leave
      // people out). Swap out any that fail and deal again.
      let chosen = pickSpread(fresh.map(dated), n, gap);
      for (let tries = 0; chosen && f.hidden.length && tries < 10; tries++) {
        const check = chosen.filter((x) => !known.has(x.id));
        const found = await Promise.all(check.map((x) => peopleIn(x.id).catch(() => undefined)));
        check.forEach((x, i) => { if (found[i]) known.set(x.id, found[i]); });
        if (chosen.every((x) => ok(x.a) === true)) break;
        fresh = freshOnes().filter((a) => ok(a) === true || !known.has(a.id));
        chosen = pickSpread(fresh.map(dated), n, gap);
      }
      if (chosen && f.hidden.length && !chosen.every((x) => ok(x.a) === true)) chosen = null;
      if (!chosen) {
        const filtered = activeFilters(f, "photos") > 0;
        tooFew = filtered;
        error = filtered
          ? used.size
            ? "You've seen every photo that matches your filters. Widen them a bit to keep playing?"
            : "Not enough photos match your filters. Try widening them?"
          : fresh.length ? "Couldn't find enough photos with different dates. Try an easier level?" : "No photos found. Upload some to Immich first!";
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

  /** New filters: forget the photos fetched for the old ones and start over. */
  function filtersChanged() {
    pool = [];
    used.clear();
    void start();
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
    if (phase !== "playing" || i < 0 || j < 0 || j >= order.length) return;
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
  let pressed: { id: string; x: number; y: number; dx: number; dy: number; fromZoom: boolean } | null = null;

  // Press and release without moving = look closer (or, in the large view, close it again);
  // press and move = drag to a new spot in the stack (from the large view too: it closes and the drag carries on).
  function down(e: PointerEvent, a: Asset, fromZoom = false) {
    if (phase === "loading" || phase === "revealing" || e.button !== 0) return;
    const slot = els[a.id]!, r = slot.getBoundingClientRect();
    // From the large view the small card isn't under the pointer, so hold it by its middle.
    const [dx, dy] = fromZoom ? [slot.offsetWidth / 2, slot.offsetHeight / 2] : [e.clientX - r.left, e.clientY - r.top];
    pressed = { id: a.id, x: e.clientX, y: e.clientY, dx, dy, fromZoom };
    e.preventDefault();
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  function move(e: PointerEvent) {
    if (!pressed || phase !== "playing") return;
    if (!dragId) {
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 6) return;
      dragId = pressed.id;
      zoomedId = null;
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

  function up(e?: PointerEvent) {
    if (e?.type === "pointerup" && pressed && !dragId) { zoomedId = pressed.fromZoom ? null : pressed.id; sfx("pop"); }
    pressed = null;
    dragId = null;
    ghost = null;
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
  }
  $effect(() => () => up());

  function cardKey(e: KeyboardEvent, i: number) {
    if (zoomedId) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); zoomedId = order[i]!.id; }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); void moveKeepingFocus(i, -1); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); void moveKeepingFocus(i, 1); }
  }

  // Reordering moves the DOM node, which drops focus: put it back so arrow keys can keep going.
  async function moveKeepingFocus(i: number, d: -1 | 1) {
    const id = order[i]!.id;
    nudge(i, d);
    await tick();
    els[id]?.querySelector<HTMLElement>(".card")?.focus();
  }

  function browse(d: -1 | 1) {
    if (zoomIdx < 0) return;
    zoomedId = order[(zoomIdx + d + order.length) % order.length]!.id;
  }

  function windowKey(e: KeyboardEvent) {
    if (!zoomedId) return;
    if (e.key === "Escape") zoomedId = null;
    else if (e.key === "ArrowLeft") browse(-1);
    else if (e.key === "ArrowRight") browse(1);
  }

  // ---------- reveal ----------
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function lockIn() {
    if (phase !== "playing") return;
    phase = "revealing";
    zoomedId = null;
    const ids = order.map((a) => a.id);
    const h = inOrder(ids, truth);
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
    // History in stack order (oldest first) reads more naturally on the results screen.
    const okById = Object.fromEntries(ids.map((id, i) => [id, h[i]!]));
    roundPts = roundScore(h);
    total += roundPts;
    history = [...history, truth.map((id) => okById[id]!)];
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
    // The out-of-order photo that was furthest from home.
    let worst = guess[0]!, dist = -1;
    guess.forEach((id, i) => { const d = Math.abs(truth.indexOf(id) - i); if (!h[i] && d > dist) { dist = d; worst = id; } });
    const a = order.find((x) => x.id === worst)!;
    const older = truth.indexOf(worst) < guess.indexOf(worst);
    const twist = older ? `That one from ${year(a)} is older than it looks. 👴` : `That one from ${year(a)} is fresher than you thought. 🌱`;
    if (n <= 1) return `${pick(["Bold strategy: total chaos. 🌪️", "Did you shuffle them on purpose? 😅", "Time is a construct anyway. 🫠"])} ${twist}`;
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
      <p class="ica-muted">Put the photos in order from <b>oldest</b> to <b>newest</b>.</p>
    </div>
    <div class="ica-row">
      <FilterButton mode="photos" onclick={() => (showFilters = true)} />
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
    <div class="center-msg">
      <span class="emoji">🫥</span><p class="oops">{error}</p>
      <div class="ica-row center">
        {#if tooFew}<button type="button" class="ica-btn fun" onclick={() => (showFilters = true)}>🎛️ Change filters</button>{/if}
        <button type="button" class="ica-btn" class:fun={!tooFew} onclick={() => { if (tooFew) used.clear(); void start(); }}>{tooFew && used.size ? "Start over" : "Try again"}</button>
      </div>
    </div>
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
    <div class="stack" class:frozen={!!dragId || !!zoomedId} bind:this={grid} style:--n={order.length} role="list" aria-label="Photos, oldest first">
      {#each order as a, i (a.id)}
        <div class="slot" role="listitem" style:z-index={i + 1} bind:this={els[a.id]} animate:flip={{ duration: 320 }}
          class:dragging={dragId === a.id} class:hit={shown[a.id] && hits[a.id]} class:miss={shown[a.id] && !hits[a.id]}>
          <div class="card" class:grab={phase === "playing"} role="button" tabindex="0"
            aria-label="Photo {i + 1}{shown[a.id] ? `, ${fmt(a)}, ${hits[a.id] ? "in order" : "out of order"}` : ""}. Enter to look closer{phase === 'playing' ? ', arrow keys to move' : ''}."
            onpointerdown={(e) => down(e, a)} onkeydown={(e) => cardKey(e, i)}>
            <img src={c.immich.assets.thumbnailUrl(a.id, "preview")} alt="" draggable="false" />
            <span class="label">{i + 1}</span>
            {#if shown[a.id]}
              <span class="mark" aria-hidden="true">{hits[a.id] ? "✓" : "✗"}</span>
              <span class="date">{fmt(a)}</span>
            {/if}
          </div>
        </div>
      {/each}
    </div>
    {#if phase === "playing"}
      <p class="hint ica-muted">Hover to pull a photo out · click to look closer · drag to move it</p>
    {/if}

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
  <div class="ghost" style:left="{ghost.x}px" style:top="{ghost.y}px" style:width="{ghost.w}px" style:height="{ghost.h}px">
    <img src={c.immich.assets.thumbnailUrl(ghost.a.id, "preview")} alt="" />
  </div>
{/if}

{#if zoomed}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="lightbox" tabindex="-1" onclick={(e) => e.target === e.currentTarget && (zoomedId = null)} role="dialog" aria-modal="true" aria-label="Photo {zoomIdx + 1} of {order.length}">
    <button type="button" class="arrow prev" aria-label="Previous photo" onclick={() => browse(-1)}>‹</button>
    {#key zoomed.id}
      <img src={c.immich.assets.thumbnailUrl(zoomed.id, "preview")} alt="Photo {zoomIdx + 1}, enlarged" draggable="false"
        class:grab={phase === "playing"} title={phase === "playing" ? "Click to close, drag to move it in the stack" : "Click to close"}
        onpointerdown={(e) => down(e, zoomed, true)} />
    {/key}
    <button type="button" class="arrow next" aria-label="Next photo" onclick={() => browse(1)}>›</button>
    {#if shown[zoomed.id]}<p class="lb-date">{fmt(zoomed)}</p>{/if}
  </div>
{/if}
{#if showFilters}
  <FilterPanel mode="photos" onclose={() => (showFilters = false)} onapply={filtersChanged} />
{/if}
<svelte:window onkeydown={windowKey} />

<style>
  .levels { display: inline-flex; padding: 4px; border-radius: 999px; background: var(--ica-surface); border: 1px solid var(--ica-border); }
  .levels button { border: 0; background: none; color: var(--ica-muted); font: inherit; font-weight: 700; padding: 6px 12px; border-radius: 999px; cursor: pointer; }
  .levels button[aria-pressed="true"] { background: var(--ica-bg); color: var(--ica-fg); box-shadow: 0 1px 4px rgb(0 0 0 / .14); }

  .axis { display: flex; align-items: center; gap: 12px; font-weight: 800; color: var(--ica-muted); margin: 6px 4px 12px; }
  .line { flex: 1; height: 4px; border-radius: 4px; background: linear-gradient(90deg, var(--g-a), var(--g-b)); position: relative; }
  .line::after { content: ""; position: absolute; right: -2px; top: -5px; border: 7px solid transparent; border-left: 10px solid var(--g-b); border-right: 0; }

  /* The photos stand in an angled 3D stack, overlapping like cards in a file browser: you see all of them at once,
     and hovering one slides it out of the stack (its neighbours make room). */
  .stack {
    --tilt: 30deg; --overlap: .36;
    /* Height taken by everything that isn't a card (header, timeline, the stack's padding, hint, the Lock it in button),
       so the whole round fits in the frame. --ar is a card's width/height; the .9 allows for the 3D tilt making the near
       edge look taller. */
    --chrome: 470px; --ar: .75;
    container-type: inline-size; position: relative; display: flex; justify-content: center; padding: 70px 0 46px; margin-inline: -16px;
    background: radial-gradient(60% 70% at 50% 60%, color-mix(in srgb, var(--g-a) 16%, transparent), transparent 70%);
  }
  .slot {
    /* Card width so that n cards, each overlapping the previous by --overlap, fill the row (cqw = the stack's width),
       leaving .3 of a card spare so neighbours have room to slide aside on hover without leaving the page. */
    --w: min(440px, max(130px, calc((100dvh - var(--chrome)) * var(--ar) * .9)), calc((100cqw - 24px) / (1.3 + (var(--n) - 1) * (1 - var(--overlap)))));
    position: relative; flex: none; width: var(--w); aspect-ratio: 3 / 4; animation: rise .4s both cubic-bezier(.3, 1.4, .5, 1); }
  @media (max-width: 600px) { .stack { --overlap: .56; --tilt: 30deg; --ar: calc(3 / 4.6); --chrome: 440px; padding-block: 50px 34px; margin-inline: -10px; } .slot { aspect-ratio: 3 / 4.6; } }
  .slot + .slot { margin-left: calc(var(--w) * var(--overlap) * -1); }
  /* --pull (up out of the stack), --lift (towards you), --turn and --shift are registered in app.css so each can be
     animated on its own timing: hovering pulls the card up first and then turns it to face you; leaving does the
     reverse (turn back, then slide down into the stack). */
  .card {
    --shift: 0px; --lift: 0px; --pull: 0px; --turn: var(--tilt);
    position: absolute; inset: 0; border-radius: 14px; overflow: hidden; background: var(--ica-surface); touch-action: none; outline-offset: 4px;
    border: 1px solid rgb(255 255 255 / .28);
    box-shadow: -14px 18px 34px rgb(0 0 0 / .32), -2px 2px 6px rgb(0 0 0 / .2);
    transform: perspective(1300px) translateX(var(--shift)) translateY(var(--pull)) translateZ(var(--lift)) rotateY(var(--turn));
    transition: --pull .3s cubic-bezier(.4, 0, .6, 1) .16s, --lift .3s ease-in, --turn .32s ease-in, --shift .4s cubic-bezier(.3, 1.3, .5, 1),
      box-shadow .3s, opacity .2s, filter .3s;
    cursor: zoom-in;
  }
  .card.grab { cursor: grab; }
  /* A glassy sheen across the face. */
  .card::before {
    content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none;
    background: linear-gradient(115deg, rgb(255 255 255 / .22), transparent 35%, transparent 70%, rgb(0 0 0 / .18));
  }
  /* Hover (or keyboard focus): pull the card out towards you and turn it to face you; neighbours slide aside. */
  .stack:not(.frozen) .slot:is(:hover, :has(.card:focus-visible)) { z-index: 100 !important; }
  .stack:not(.frozen) .slot:is(:hover, :has(.card:focus-visible)) .card {
    /* Up and out with a little overshoot, then (after a beat) towards you and face-on with a springy settle. */
    --pull: calc(var(--w) * -.2); --lift: 110px; --turn: 4deg;
    box-shadow: -10px 30px 54px rgb(0 0 0 / .42), 0 0 0 2px var(--g-glow);
    transition: --pull .32s cubic-bezier(.3, 1.9, .55, 1), --lift .5s cubic-bezier(.25, 1.35, .45, 1) .2s, --turn .55s cubic-bezier(.25, 1.4, .45, 1) .2s,
      --shift .4s cubic-bezier(.3, 1.3, .5, 1) .06s, box-shadow .4s .1s, opacity .2s, filter .3s;
  }
  .stack:not(.frozen) .slot:is(:hover, :has(.card:focus-visible)) ~ .slot .card { --shift: calc(var(--w) * .16); }
  .stack:not(.frozen) .slot:has(~ .slot:is(:hover, :has(.card:focus-visible))) .card { --shift: calc(var(--w) * -.12); filter: brightness(.88); }
  .card:focus-visible { outline: 3px solid var(--g-a); }
  .card img { width: 100%; height: 100%; object-fit: cover; display: block; user-select: none; -webkit-user-drag: none; pointer-events: none; }
  .dragging .card { opacity: .25; box-shadow: none; outline: 3px dashed var(--g-a); outline-offset: -3px; }
  .label {
    position: absolute; z-index: 2; top: 10px; left: 10px; min-width: 28px; height: 28px; padding: 0 8px; border-radius: 6px;
    display: grid; place-items: center; font-weight: 800; color: #fff; background: linear-gradient(135deg, var(--g-a), var(--g-b)); box-shadow: 0 2px 6px rgb(0 0 0 / .3);
  }
  .mark { position: absolute; z-index: 2; inset: 0; display: grid; place-items: center; font-size: 3.4rem; font-weight: 900; color: #fff; text-shadow: 0 3px 12px rgb(0 0 0 / .4); animation: pop .4s both; }
  .hit .card { border-color: var(--good); box-shadow: 0 0 0 3px var(--good), -14px 18px 34px rgb(0 0 0 / .32); }
  .miss .card { border-color: var(--bad); box-shadow: 0 0 0 3px var(--bad), -14px 18px 34px rgb(0 0 0 / .32); }
  .miss { animation: wobble .45s; }
  .hit .mark { background: color-mix(in srgb, var(--good) 18%, transparent); }
  .miss .mark { background: color-mix(in srgb, var(--bad) 18%, transparent); }
  /* The ✓/✗ and the date sit in the part of the card the next one doesn't cover (the last card is fully visible). */
  .mark, .date { --visible: calc((1 - var(--overlap)) * 100%); }
  .slot:last-child :is(.mark, .date) { --visible: 100%; }
  .mark { right: auto; width: var(--visible); }
  .date { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; padding: 22px calc(100% - var(--visible) + 6px) 9px 8px; text-align: center; font-weight: 800; font-size: .92rem; color: #fff; background: linear-gradient(transparent, rgb(0 0 0 / .75)); animation: rise .3s both; }
  .hint { text-align: center; margin: 14px 0 0; font-size: .9rem; }

  /* Pinned to the bottom of the frame, so on a very short window (where the cards hit their minimum size) the button is
     still reachable without scrolling. Above the stack, whose hovered card is raised to z-index 100. */
  .actions { position: sticky; bottom: 0; z-index: 150; text-align: center; margin: 12px 0 0; padding: 14px 0 12px; min-height: 96px;
    background: linear-gradient(transparent, var(--ica-bg) 30%); }
  .comment { font-size: 1.15rem; font-weight: 700; margin: 0 0 4px; animation: rise .4s both; }
  .pts { margin: 0 0 14px; color: var(--ica-muted); }
  .pts b { color: var(--g-a); font-size: 1.2rem; }

  .ghost { position: fixed; z-index: 1100; pointer-events: none; border-radius: 14px; overflow: hidden; transform: perspective(1300px) rotateY(12deg) scale(1.06); box-shadow: 0 18px 40px rgb(0 0 0 / .35); }
  .ghost img { width: 100%; height: 100%; object-fit: cover; }

  /* Above the stack, whose hovered card is raised to z-index 100. */
  .lightbox { position: fixed; inset: 0; z-index: 1000; background: rgb(0 0 0 / .85); display: flex; align-items: center; justify-content: center; padding: 24px 72px; animation: rise .2s; cursor: zoom-out; }
  /* Fill the space (scaling small previews up too); drop-shadow follows the photo itself, not the letterboxed box. */
  .lightbox > img { width: 100%; height: 100%; min-height: 0; object-fit: contain; filter: drop-shadow(0 20px 40px rgb(0 0 0 / .5)); animation: pop .25s both; touch-action: none; user-select: none; -webkit-user-drag: none; }
  .lightbox > img.grab { cursor: grab; }
  .arrow { position: absolute; top: 50%; translate: 0 -50%; width: 48px; height: 64px; border: 0; border-radius: 12px; background: rgb(255 255 255 / .12); color: #fff; font-size: 2.2rem; line-height: 1; cursor: pointer; }
  .arrow:hover { background: rgb(255 255 255 / .24); }
  .prev { left: 10px; }
  .next { right: 10px; }
  .lb-date { position: absolute; bottom: 14px; left: 50%; translate: -50% 0; margin: 0; padding: 6px 14px; border-radius: 999px; background: rgb(0 0 0 / .55); color: #fff; font-weight: 800; }
  @media (max-width: 500px) { .lightbox { padding: 70px 12px; } .arrow { top: auto; bottom: 18px; translate: none; width: 40px; height: 44px; } }

  .over { max-width: 520px; margin: 10px auto; text-align: center; padding: 30px 24px; border-radius: 24px; animation: rise .4s both; }
  .big-emoji { font-size: 4rem; display: block; animation: pop .5s both; }
  .over h2 { margin: 6px 0; }
  .final { font-size: 2.4rem; font-weight: 900; margin: 6px 0; }
  .badge-best { font-weight: 800; color: var(--g-a); }
  .history { margin: 14px 0 20px; letter-spacing: 2px; line-height: 1.5; }
  .center { justify-content: center; }
  .spin { display: inline-block; animation: spin 1.6s linear infinite; }
</style>
