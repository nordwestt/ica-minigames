<script lang="ts">
  import { onMount } from "svelte";
  import { ctx, navigate, settings } from "../lib/app.svelte.ts";
  import { players, portrait, type Player } from "../lib/immich.ts";
  import { activeFilters, nextChallenger, pick, visiblePeople } from "../lib/logic.ts";
  import { filters, loadFilters } from "../lib/filters.svelte.ts";
  import FilterButton from "../components/FilterButton.svelte";
  import FilterPanel from "../components/FilterPanel.svelte";
  import { getRecord, saveScore } from "../lib/scores.ts";
  import { sfx } from "../lib/sound.ts";
  import { confetti } from "../lib/confetti.ts";
  import { describeError } from "../lib/errors.ts";
  import Face from "../components/Face.svelte";

  const LIVES = 3;
  const c = ctx();
  let phase = $state<"loading" | "guess" | "reveal" | "over" | "few" | "error">("loading");
  let error = $state("");
  let people: Player[] = [];
  let champ = $state<Player | null>(null);
  let rival = $state<Player | null>(null);
  let shownCount = $state(0);
  let lastRight = $state<boolean | null>(null);
  let line = $state("");
  let score = $state(0);
  let lives = $state(LIVES);
  let best = $state(0);
  let newBest = $state(false);
  let recent: string[] = [];
  let slide = $state(0); // bumps to re-run the entrance animation
  let showFilters = $state(false);
  let everyone = $state<Player[]>([]);

  onMount(() => {
    c.ui.setTitle("More or Fewer?");
    void getRecord("more-or-fewer").then((r) => (best = r.best));
    Promise.all([players(), loadFilters()])
      .then(([ps]) => {
        everyone = ps.filter((p) => p.photos >= settings().minPhotos);
        setup();
      })
      .catch((e) => { error = describeError(e); phase = "error"; });
  });

  /** The pool is everyone with enough photos who isn't filtered out. Changing it starts a new game. */
  function setup() {
    people = visiblePeople(everyone, filters.value);
    if (people.length < 2) { phase = "few"; return; }
    start();
  }

  function start() {
    score = 0; lives = LIVES; newBest = false; recent = [];
    champ = pick(people);
    rival = nextChallenger(people, champ, recent);
    phase = "guess";
    slide++;
    if (rival) void portrait(rival.id);
  }

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function countUp(to: number) {
    const dur = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.min(1100, 400 + to * 2);
    const t0 = performance.now();
    let lastTick = 0;
    await new Promise<void>((done) => {
      const step = (t: number) => {
        const k = dur ? Math.min(1, (t - t0) / dur) : 1;
        shownCount = Math.round(to * (1 - (1 - k) ** 3));
        if (t - lastTick > 70 && k < 1) { sfx("tick"); lastTick = t; }
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }

  async function guess(more: boolean) {
    if (phase !== "guess" || !champ || !rival) return;
    phase = "reveal";
    shownCount = 0;
    await countUp(rival.photos);
    const tie = rival.photos === champ.photos;
    const right = tie || (more ? rival.photos > champ.photos : rival.photos < champ.photos);
    lastRight = right;
    line = flavour(right, tie);
    if (right) { score++; sfx("good"); } else { lives--; sfx("bad"); }
    await wait(1500);
    if (lives <= 0) return finish();
    recent = [...recent, champ.id].slice(-Math.min(4, people.length - 2));
    champ = rival;
    rival = nextChallenger(people, champ, recent);
    lastRight = null;
    slide++;
    phase = "guess";
    if (rival) {
      const after = nextChallenger(people, rival, [...recent, champ.id]);
      if (after) void portrait(after.id);
    }
  }

  function flavour(right: boolean, tie: boolean): string {
    const a = champ!, b = rival!;
    if (tie) return "Dead heat! Free point 🤝";
    const ratio = b.photos / Math.max(1, a.photos);
    const extra = ratio >= 3 ? ` ${b.name} is basically famous 🌟` : ratio <= 1 / 3 ? ` ${b.name} is a bit camera-shy 🫣` : Math.abs(b.photos - a.photos) <= Math.max(2, a.photos * 0.05) ? " That was close! 😮‍💨" : "";
    return (right ? pick(["Correct! 🎯", "Nailed it! 🔨", "Big brain! 🧠", "You know your people 👀", "Camera roll whisperer 🪄"]) : pick(["Nope! 🙈", "The camera says otherwise 📸", "Oof. 😬", "Plot twist! 🌀"])) + extra;
  }

  async function finish() {
    phase = "over";
    const r = await saveScore("more-or-fewer", score);
    newBest = r.newBest;
    best = r.record.best;
    if (newBest) { sfx("win"); if (settings().confetti) confetti(["#ff7a1a", "#ff3d7f", "#ffe066", "#7c5cff"]); } else sfx("lose");
  }

  const fmt = (n: number) => n.toLocaleString();
  const overLine = $derived(score >= 15 ? "Legendary. You might be the family archivist. 📚" : score >= 8 ? "Seriously impressive people-knowledge. 🧠" : score >= 3 ? "Not bad! Your photo instincts are warming up. 🔥" : "The camera roll remains a mystery to you. 🙃");
</script>

<div class="ica-page">
  <button type="button" class="back" onclick={() => navigate("/")}>← Arcade</button>
  <header class="game-top">
    <div>
      <h1>📈 More or <span class="grad">Fewer?</span></h1>
      <p class="ica-muted">Does the new challenger appear in more or fewer photos?</p>
    </div>
    {#if phase === "guess" || phase === "reveal" || phase === "few"}
      <div class="ica-row">
        <FilterButton mode="people" onclick={() => (showFilters = true)} />
        {#if phase !== "few"}
        <span class="pill" aria-label="{lives} lives left">{#each Array(LIVES) as _, i (i)}<span class="heart" class:lost={i >= lives}>{i < lives ? "❤️" : "🖤"}</span>{/each}</span>
        <span class="pill">🔥 {score}</span>
        {#if best}<span class="pill ica-muted">🏆 {best}</span>{/if}
        {/if}
      </div>
    {/if}
  </header>

  {#if phase === "error"}
    <div class="center-msg"><span class="emoji">😵</span><p class="oops">{error}</p></div>
  {:else if phase === "loading"}
    <div class="center-msg"><span class="emoji spin">🧮</span><p class="ica-muted">Counting everyone's photos…</p></div>
  {:else if phase === "few"}
    <div class="center-msg">
      <span class="emoji">🤷</span>
      <p><b>Not enough people to compare yet.</b></p>
      {#if everyone.length >= 2 && activeFilters(filters.value, "people")}
        <p class="ica-muted">Your filters leave out too many people. This game needs at least two.</p>
        <button type="button" class="ica-btn fun" onclick={() => (showFilters = true)}>🎛️ Change filters</button>
      {:else}
        <p class="ica-muted">Name at least two people in Immich (People → click a face → add a name) and come back.</p>
      {/if}
    </div>
  {:else if phase === "over"}
    <div class="over ica-card">
      <span class="big-emoji">{score >= 8 ? "🏆" : score >= 3 ? "🎉" : "💀"}</span>
      <h2>{score} right answer{score === 1 ? "" : "s"}</h2>
      <p>{overLine}</p>
      {#if newBest}<p class="badge-best">🎉 New personal best!</p>{:else if best}<p class="ica-muted">Your best: {best}</p>{/if}
      <div class="ica-row center">
        <button type="button" class="ica-btn fun big" onclick={start}>🔁 Play again</button>
        <button type="button" class="ica-btn" onclick={() => navigate("/")}>Back to the arcade</button>
      </div>
    </div>
  {:else if champ && rival}
    {#key slide}
      <div class="arena">
        <div class="side champ">
          <Face personId={champ.id} name={champ.name} size="min(32vw, 220px)" />
          <b class="name">{champ.name}</b>
          <span class="ica-muted">appears in</span>
          <span class="count">{fmt(champ.photos)}</span>
          <span class="ica-muted">photo{champ.photos === 1 ? "" : "s"}</span>
        </div>

        <div class="vs" aria-hidden="true">VS</div>

        <div class="side rival" class:right={lastRight === true} class:wrong={lastRight === false}>
          <Face personId={rival.id} name={rival.name} size="min(32vw, 220px)" />
          <b class="name">{rival.name}</b>
          <span class="ica-muted">appears in</span>
          {#if phase === "guess"}
            <div class="choices">
              <button type="button" class="ica-btn fun choice" onclick={() => guess(true)}>📈 More</button>
              <button type="button" class="ica-btn fun choice alt" onclick={() => guess(false)}>📉 Fewer</button>
            </div>
            <span class="ica-muted">photos than {champ.name}</span>
          {:else}
            <span class="count rolling">{fmt(shownCount)}</span>
            <span class="ica-muted">photo{rival.photos === 1 ? "" : "s"}</span>
          {/if}
        </div>
      </div>
    {/key}
    <p class="line" aria-live="polite">{lastRight !== null ? line : " "}</p>
  {/if}
</div>

{#if showFilters}
  <FilterPanel mode="people" need={2} onclose={() => (showFilters = false)} onapply={setup} />
{/if}

<svelte:window onkeydown={(e) => {
  if (phase !== "guess" || showFilters || e.target instanceof HTMLInputElement) return;
  if (e.key === "ArrowUp" || e.key === "m") guess(true);
  if (e.key === "ArrowDown" || e.key === "f") guess(false);
}} />

<style>
  .arena { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 18px; max-width: 880px; margin: 10px auto 0; }
  .side { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; padding: 22px 12px; border-radius: 26px; background: var(--ica-surface); border: 2px solid var(--ica-border); min-height: 400px; transition: border-color .2s, background .2s; }
  .champ { animation: from-right .45s both cubic-bezier(.3, 1.3, .5, 1); }
  .rival { animation: rise .5s .1s both cubic-bezier(.3, 1.4, .5, 1); }
  @keyframes from-right { from { transform: translateX(60%) scale(.9); opacity: .3; } }
  .side :global(.face) { box-shadow: 0 10px 26px rgb(0 0 0 / .18); margin-bottom: 10px; border: 4px solid var(--ica-bg); }
  .name { font-size: 1.35rem; margin-bottom: 2px; overflow-wrap: anywhere; }
  .count { font-size: clamp(2rem, 6vw, 3.2rem); font-weight: 900; line-height: 1.1; font-variant-numeric: tabular-nums; background: linear-gradient(100deg, var(--g-a), var(--g-b)); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .choices { display: flex; flex-direction: column; gap: 10px; margin: 8px 0; width: min(100%, 200px); }
  .choice { min-width: 0; }
  .choice { justify-content: center; padding: 12px 18px; font-size: 1.1rem; }
  .choice.alt { background: linear-gradient(110deg, var(--g-b), #9b5cff); }
  .right { border-color: var(--good); background: color-mix(in srgb, var(--good) 12%, var(--ica-surface)); }
  .right .count { animation: pop .4s; }
  .wrong { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 10%, var(--ica-surface)); animation: wobble .45s; }
  .vs { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; font-weight: 900; font-size: 1.3rem; color: #fff; background: linear-gradient(135deg, var(--g-a), var(--g-b)); box-shadow: 0 6px 18px var(--g-glow); animation: bob 2.4s ease-in-out infinite; }
  @media (max-width: 620px) { .arena { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: stretch; } .side { min-height: 0; padding: 16px 8px; } .vs { display: none; } }
  .line { text-align: center; font-size: 1.2rem; font-weight: 800; min-height: 1.6em; margin: 18px 0; animation: rise .3s; }
  .heart { display: inline-block; transition: transform .3s; }
  .heart.lost { animation: pop .4s; filter: grayscale(1); }
  .over { max-width: 480px; margin: 10px auto; text-align: center; padding: 30px 24px; border-radius: 24px; animation: rise .4s both; }
  .big-emoji { font-size: 4rem; display: block; animation: pop .5s both; }
  .badge-best { font-weight: 800; color: var(--g-a); }
  .center { justify-content: center; margin-top: 14px; }
  .spin { display: inline-block; animation: spin 1.6s linear infinite; }
</style>
