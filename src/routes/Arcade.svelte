<script lang="ts">
  import { onMount } from "svelte";
  import { ctx, navigate } from "../lib/app.svelte.ts";
  import { dayKey, pick } from "../lib/logic.ts";
  import { getMysteryStats, getRecord, type MysteryStats, type Record_ } from "../lib/scores.ts";

  const c = ctx();
  const name = c.user?.name?.split(" ")[0];
  const greetings = [
    "Your photos have been waiting for this.",
    "Warning: may cause sudden nostalgia.",
    "No skill required. Some memory helps.",
    "Pick a game. Your camera roll is ready to judge you.",
    "Today's forecast: 100% chance of “wait, when was that?”",
  ];
  const greeting = pick(greetings);

  let records = $state<Partial<Record<"time-warp" | "more-or-fewer", Record_>>>({});
  let mystery = $state<MysteryStats | null>(null);
  let dailyDone = $state(false);

  onMount(() => {
    c.ui.setTitle(null);
    void getRecord("time-warp").then((r) => (records["time-warp"] = r));
    void getRecord("more-or-fewer").then((r) => (records["more-or-fewer"] = r));
    void getMysteryStats().then((s) => { mystery = s; dailyDone = s.lastDaily === dayKey(); });
  });

  const games = [
    { path: "/time-warp", emoji: "⏳", title: "Time Warp", blurb: "Five photos, zero dates. Drag them from oldest to newest before your memory gives up.", a: "#7c5cff", b: "#2ec5d3", tilt: -2, cta: "Warp me" },
    { path: "/more-or-fewer", emoji: "📈", title: "More or Fewer?", blurb: "Does Uncle Bob have more photos than your cat? Keep the streak alive.", a: "#ff7a1a", b: "#ff3d7f", tilt: 1.5, cta: "Let's compare" },
    { path: "/mystery", emoji: "🕵️", title: "Mystery Mug", blurb: "Someone from your photos is hiding. Guess who, with hot-and-cold clues. New suspect daily.", a: "#18a999", b: "#7c5cff", tilt: -1, cta: "Investigate" },
  ] as const;
</script>

<div class="ica-page">
  <header class="hero">
    <div class="dice" aria-hidden="true">🎲</div>
    <h1>{name ? `Hi ${name}, ready to` : "Ready to"} <span class="grad">play?</span></h1>
    <p class="ica-muted">{greeting}</p>
  </header>

  <div class="cards">
    {#each games as g, i (g.path)}
      <button type="button" class="card" style:--a={g.a} style:--b={g.b} style:--tilt="{g.tilt}deg" style:animation-delay="{i * 90}ms" onclick={() => navigate(g.path)}>
        <span class="art" aria-hidden="true"><span class="e">{g.emoji}</span></span>
        <span class="body">
          <b class="title">{g.title}</b>
          <span class="blurb">{g.blurb}</span>
          <span class="foot">
            <span class="go">{g.cta} →</span>
            {#if g.path === "/mystery"}
              {#if mystery && mystery.played}<span class="score">🔥 {mystery.streak} streak · {mystery.wins}/{mystery.played} solved</span>{/if}
              {#if dailyDone}<span class="score done">✅ Today's done</span>{:else}<span class="score new">✨ New daily</span>{/if}
            {:else}
              {@const r = records[g.path.slice(1) as "time-warp" | "more-or-fewer"]}
              {#if r && r.played}<span class="score">🏆 Best {r.best.toLocaleString()}</span>{/if}
            {/if}
          </span>
        </span>
      </button>
    {/each}
  </div>

  <p class="ica-muted tip">Tip: the people games use the people you've named in Immich. Name a few more faces for harder games.</p>
</div>

<style>
  .hero { text-align: center; margin: 18px auto 30px; max-width: 640px; }
  .hero h1 { font-size: clamp(2rem, 5vw, 3rem); margin: 6px 0 4px; letter-spacing: -.02em; }
  .hero p { margin: 0; font-size: 1.05rem; }
  .dice { font-size: 3.2rem; display: inline-block; animation: roll 4s cubic-bezier(.5, 0, .3, 1) infinite; }
  @keyframes roll { 0%, 70% { transform: rotate(0); } 80% { transform: rotate(200deg) translateY(-14px) scale(1.15); } 90% { transform: rotate(350deg); } 100% { transform: rotate(360deg); } }

  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 22px; max-width: 1100px; margin: 0 auto; }
  .card {
    all: unset; box-sizing: border-box; cursor: pointer; display: flex; flex-direction: column; border-radius: 24px; overflow: hidden;
    background: var(--ica-surface); border: 1px solid var(--ica-border); animation: rise .5s both cubic-bezier(.3, 1.4, .5, 1);
    transition: transform .25s cubic-bezier(.3, 1.6, .5, 1), box-shadow .25s;
  }
  .card:hover, .card:focus-visible { transform: translateY(-6px) rotate(var(--tilt)); box-shadow: 0 14px 34px color-mix(in srgb, var(--a) 30%, transparent); }
  .card:focus-visible { outline: 3px solid var(--a); outline-offset: 3px; }
  .art {
    height: 150px; display: grid; place-items: center; position: relative; overflow: hidden;
    background: radial-gradient(circle at 25% 30%, rgb(255 255 255 / .35) 0 8%, transparent 9%), radial-gradient(circle at 80% 70%, rgb(255 255 255 / .22) 0 12%, transparent 13%), linear-gradient(130deg, var(--a), var(--b));
  }
  .e { font-size: 4.4rem; filter: drop-shadow(0 6px 10px rgb(0 0 0 / .25)); transition: transform .35s cubic-bezier(.3, 1.8, .5, 1); }
  .card:hover .e { transform: scale(1.18) rotate(-10deg); }
  .body { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px 18px; flex: 1; }
  .title { font-size: 1.3rem; }
  .blurb { color: var(--ica-muted); flex: 1; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
  .go { font-weight: 800; color: var(--a); margin-right: auto; }
  .score { font-size: .8rem; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: var(--ica-bg); border: 1px solid var(--ica-border); }
  .score.new { background: linear-gradient(110deg, var(--a), var(--b)); color: #fff; border-color: transparent; }
  .tip { text-align: center; margin-top: 30px; font-size: .9rem; }
</style>
