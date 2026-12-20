<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ctx, navigate, settings } from "../lib/app.svelte.ts";
  import { details, players, portrait, type Player, type PlayerDetails } from "../lib/immich.ts";
  import { activeFilters, ageOn, blurFor, compareInitial, compareNum, comparePlace, dayKey, emojiRow, hash, initial, pick, visiblePeople, type Clue } from "../lib/logic.ts";
  import { filters, loadFilters } from "../lib/filters.svelte.ts";
  import FilterButton from "../components/FilterButton.svelte";
  import FilterPanel from "../components/FilterPanel.svelte";
  import { getDaily, getMysteryStats, saveMysteryResult, setDaily, type MysteryStats } from "../lib/scores.ts";
  import { sfx } from "../lib/sound.ts";
  import { confetti } from "../lib/confetti.ts";
  import { describeError } from "../lib/errors.ts";
  import Face from "../components/Face.svelte";

  const MAX = 8;
  const c = ctx();
  type Mode = "daily" | "random";
  type Col = { key: string; icon: string; label: string; up: string; down: string };
  type Row = { p: Player; d: PlayerDetails; cells: { text: string; clue: Clue }[] };

  let mode = $state<Mode>("daily");
  let phase = $state<"loading" | "playing" | "won" | "lost" | "few" | "error">("loading");
  let error = $state("");
  let pool: Player[] = [];
  /** Everyone with enough photos, before the filters. */
  let everyone = $state<Player[]>([]);
  let showFilters = $state(false);
  let secret = $state<Player | null>(null);
  let secretD: PlayerDetails | null = null;
  let rows = $state<Row[]>([]);
  let stats = $state<MysteryStats | null>(null);
  let busy = $state(false);
  let animateFrom = $state(0); // rows at or after this index flip in
  const today = dayKey();

  const year = (iso: string | null) => (iso ? new Date(iso).getUTCFullYear() : null);
  const showAge = $derived(!!secret?.birthDate);
  const cols = $derived<Col[]>([
    { key: "photos", icon: "📸", label: "Photos", up: "more", down: "fewer" },
    { key: "first", icon: "🐣", label: "First seen", up: "later", down: "earlier" },
    { key: "last", icon: "👋", label: "Last seen", up: "later", down: "earlier" },
    ...(showAge ? [{ key: "age", icon: "🎂", label: "Age", up: "older", down: "younger" }] : []),
    { key: "place", icon: "📍", label: "Hangout", up: "", down: "" },
    { key: "initial", icon: "🔤", label: "Name", up: "later A–Z", down: "earlier A–Z" },
  ]);

  onMount(() => {
    c.ui.setTitle("Mystery Mug");
    void getMysteryStats().then((s) => (stats = s));
    void load("daily");
  });

  async function load(m: Mode) {
    mode = m;
    phase = "loading";
    rows = []; query = ""; animateFrom = 0;
    try {
      const [all, f] = await Promise.all([players(), loadFilters()]);
      everyone = all.filter((p) => p.photos >= settings().minPhotos).sort((a, b) => a.id.localeCompare(b.id));
      pool = visiblePeople(everyone, f);
      const saved = m === "daily" ? await getDaily(today) : null;
      // A daily that's under way keeps its suspect, whatever the filters say now (so they can't reroll it).
      const kept = saved?.secret && saved.guesses.length ? everyone.find((p) => p.id === saved.secret) : undefined;
      if (kept && !pool.includes(kept)) pool = [...pool, kept].sort((a, b) => a.id.localeCompare(b.id));
      if (pool.length < 3) { phase = "few"; return; }
      secret = m === "daily" ? (kept ?? pool[hash(`${today}:${c.user?.id ?? ""}`) % pool.length]!) : pick(pool.filter((p) => p.id !== secret?.id));
      secretD = await details(secret.id);
      void portrait(secret.id);
      if (saved) {
        const ps = saved.guesses.map((id) => everyone.find((p) => p.id === id)).filter((p): p is Player => !!p);
        rows = await Promise.all(ps.map(makeRow));
        animateFrom = rows.length;
        const won = rows.some((r) => r.p.id === secret!.id);
        phase = won ? "won" : rows.length >= MAX ? "lost" : "playing";
      } else phase = "playing";
    } catch (e) {
      error = describeError(e);
      phase = "error";
    }
  }

  async function makeRow(p: Player): Promise<Row> {
    const d = await details(p.id);
    const s = secret!, sd = secretD!;
    const age = ageOn(p.birthDate);
    const place = d.place?.city || d.place?.country || "?";
    const cells: Row["cells"] = [
      { text: p.photos.toLocaleString(), clue: compareNum(p.photos, s.photos, { closeRatio: 0.25 }) },
      { text: String(year(d.first) ?? "?"), clue: compareNum(year(d.first), year(sd.first), { closeBy: 1 }) },
      { text: String(year(d.last) ?? "?"), clue: compareNum(year(d.last), year(sd.last), { closeBy: 1 }) },
      ...(s.birthDate ? [{ text: age == null ? "?" : String(age), clue: compareNum(age, ageOn(s.birthDate), { closeBy: 3 }) }] : []),
      { text: place, clue: comparePlace(d.place, sd.place) },
      { text: initial(p.name), clue: compareInitial(p.name, s.name) },
    ];
    return { p, d, cells };
  }

  async function guess(p: Player) {
    if (phase !== "playing" || busy || rows.some((r) => r.p.id === p.id)) return;
    busy = true;
    query = ""; open = false;
    try {
      const row = await makeRow(p);
      animateFrom = rows.length;
      rows = [...rows, row];
      if (mode === "daily") void setDaily(today, { secret: secret!.id, guesses: rows.map((r) => r.p.id) });
      cols.forEach((_, i) => setTimeout(() => sfx(row.cells[i]!.clue.verdict === "exact" ? "good" : "tick"), 150 + i * 160));
      const won = p.id === secret!.id;
      if (won || rows.length >= MAX) {
        await new Promise((r) => setTimeout(r, 250 + cols.length * 160));
        phase = won ? "won" : "lost";
        stats = await saveMysteryResult(won, rows.length, mode === "daily" ? today : null);
        if (won) { sfx("win"); if (settings().confetti) confetti(["#18a999", "#7c5cff", "#ffe066", "#ff5fa2"]); } else sfx("lose");
      } else {
        await tick();
        inputEl?.focus();
      }
    } catch (e) {
      c.ui.toast(describeError(e), { type: "error" });
    } finally {
      busy = false;
    }
  }

  // ---------- picker ----------
  let query = $state("");
  let open = $state(false);
  let active = $state(0);
  let inputEl = $state<HTMLInputElement>();
  const guessed = $derived(new Set(rows.map((r) => r.p.id)));
  const matches = $derived.by(() => {
    const q = query.trim().toLocaleLowerCase();
    return pool
      .filter((p) => !guessed.has(p.id) && (!q || p.name.toLocaleLowerCase().includes(q)))
      .sort((a, b) => Number(!a.name.toLocaleLowerCase().startsWith(q)) - Number(!b.name.toLocaleLowerCase().startsWith(q)) || a.name.localeCompare(b.name))
      .slice(0, 40);
  });
  $effect(() => { void query; active = 0; });

  function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); open = true; active = Math.min(active + 1, matches.length - 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === "Enter") { e.preventDefault(); const p = matches[active]; if (p && (open || query.trim())) void guess(p); else open = true; }
    else if (e.key === "Escape") open = false;
  }

  const done = $derived(phase === "won" || phase === "lost");
  const blur = $derived(blurFor(rows.length, MAX, done));
  const grid = $derived(rows.map((r) => emojiRow(r.cells.map((x) => x.clue))).join("\n"));
  const wonIn = $derived(rows.length);
  const winLine = $derived(wonIn === 1 ? "First try?! Are you psychic? 🔮" : wonIn <= 3 ? "Detective-level deduction! 🕵️" : wonIn <= 6 ? "Case closed! 📁" : "Phew, just in time! 😅");
  const arrow = (cl: Clue) => (cl.dir === "up" ? "⬆" : cl.dir === "down" ? "⬇" : "");
</script>

<div class="ica-page">
  <button type="button" class="back" onclick={() => navigate("/")}>← Arcade</button>
  <header class="game-top">
    <div>
      <h1>🕵️ Mystery <span class="grad">Mug</span></h1>
      <p class="ica-muted">Someone from your photos is hiding. You have {MAX} guesses.</p>
    </div>
    <div class="ica-row">
      <FilterButton mode="people" onclick={() => (showFilters = true)} />
      <div class="modes" role="group" aria-label="Game mode">
        <button type="button" aria-pressed={mode === "daily"} onclick={() => load("daily")}>📅 Daily</button>
        <button type="button" aria-pressed={mode === "random"} onclick={() => load("random")}>🎲 Random</button>
      </div>
    </div>
  </header>

  {#if phase === "error"}
    <div class="center-msg"><span class="emoji">😵</span><p class="oops">{error}</p></div>
  {:else if phase === "loading"}
    <div class="center-msg"><span class="emoji spin">🔎</span><p class="ica-muted">Choosing a suspect…</p></div>
  {:else if phase === "few"}
    <div class="center-msg">
      <span class="emoji">🤷</span>
      <p><b>Not enough suspects.</b></p>
      {#if everyone.length >= 3 && activeFilters(filters.value, "people")}
        <p class="ica-muted">Your filters leave out too many people. This game needs at least three.</p>
        <button type="button" class="ica-btn fun" onclick={() => (showFilters = true)}>🎛️ Change filters</button>
      {:else}
        <p class="ica-muted">Name at least three people in Immich (People → click a face → add a name) and come back.</p>
      {/if}
    </div>
  {:else if secret}
    <div class="stage">
      <div class="suspect" class:solved={phase === "won"} class:failed={phase === "lost"}>
        <div class="frame">
          <Face personId={secret.id} name={done ? secret.name : "?"} size={150} round={false} {blur} zoom={done ? 1.9 : 2.6} />
          {#if !done}<span class="q" aria-hidden="true">?</span>{/if}
        </div>
        <div class="who">
          {#if done}
            <span class="ica-muted">{phase === "won" ? "You found" : "It was"}</span>
            <b class="reveal">{secret.name}</b>
          {:else}
            <b>Who's this?</b>
            <span class="ica-muted">{MAX - rows.length} guess{MAX - rows.length === 1 ? "" : "es"} left · the photo gets clearer every guess</span>
          {/if}
        </div>
      </div>

      {#if phase === "playing"}
        <div class="picker">
          <input bind:this={inputEl} class="ica-input" type="text" placeholder="Type a name…" aria-label="Guess a person" autocomplete="off"
            role="combobox" aria-expanded={open} aria-controls="suspects" aria-autocomplete="list" disabled={busy}
            bind:value={query} oninput={() => (open = true)} onfocus={() => (open = true)} onclick={() => (open = true)} onkeydown={key} onblur={() => setTimeout(() => (open = false), 150)} />
          {#if open && matches.length}
            <ul class="list" id="suspects" role="listbox">
              {#each matches as p, i (p.id)}
                <li role="option" aria-selected={i === active}>
                  <button type="button" class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => guess(p)} onmouseenter={() => (active = i)}>
                    <Face personId={p.id} name={p.name} size={34} />
                    <span>{p.name}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else if open && query.trim()}
            <div class="list empty ica-muted">Nobody by that name… 👻</div>
          {/if}
        </div>
      {/if}
    </div>

    <div class="board" style:--cols={cols.length}>
      <div class="row head">
        <span class="cell who-h">Suspect</span>
        {#each cols as col (col.key)}<span class="cell h" title={col.label}><span class="ic">{col.icon}</span><span class="lbl">{col.label}</span></span>{/each}
      </div>
      {#each rows as r, ri (r.p.id)}
        <div class="row" class:win={r.p.id === secret.id}>
          <span class="cell person"><Face personId={r.p.id} name={r.p.name} size={36} /><span class="pname">{r.p.name}</span></span>
          {#each r.cells as cell, ci (ci)}
            {@const col = cols[ci]!}
            <span class="cell tile {cell.clue.verdict}" class:flip={ri >= animateFrom} style:animation-delay="{ci * 160}ms"
              title="{col.label}: {cell.text}{cell.clue.dir ? ` (the mystery person is ${cell.clue.dir === 'up' ? col.up : col.down})` : ''}">
              <span class="v">{cell.text}</span>
              {#if cell.clue.dir}<span class="dir">{arrow(cell.clue)}<span class="w"> {cell.clue.dir === "up" ? col.up : col.down}</span></span>{/if}
            </span>
          {/each}
        </div>
      {/each}
      {#each Array(Math.max(0, (done ? 0 : MAX) - rows.length)) as _, i (i)}
        <div class="row ghost-row" aria-hidden="true"><span class="cell person"></span>{#each cols as col (col.key)}<span class="cell tile blank"></span>{/each}</div>
      {/each}
    </div>

    <p class="legend ica-muted">
      <span><span class="sw exact"></span> spot on</span>
      <span><span class="sw close"></span> close (photos within 25%, years within 1, same country)</span>
      <span><span class="sw far"></span> not close</span>
      <span>⬆⬇ point towards the mystery person</span>
    </p>

    {#if done}
      <div class="result ica-card">
        <h2>{phase === "won" ? winLine : "The suspect got away! 🏃💨"}</h2>
        <pre class="grid-share" aria-label="Your guesses as coloured squares">{grid}</pre>
        {#if stats}
          <div class="stats">
            <div><b>{stats.played}</b><span>played</span></div>
            <div><b>{stats.played ? Math.round((stats.wins / stats.played) * 100) : 0}%</b><span>solved</span></div>
            <div><b>{stats.streak}</b><span>streak</span></div>
            <div><b>{stats.bestStreak}</b><span>best streak</span></div>
          </div>
          {@const maxD = Math.max(1, ...stats.dist.map((x) => x ?? 0))}
          <div class="dist" aria-label="Guess distribution">
            {#each Array(MAX) as _, i (i)}
              <div class="bar-row"><span>{i + 1}</span><span class="bar" class:me={phase === "won" && wonIn === i + 1} style:width="{8 + ((stats.dist[i] ?? 0) / maxD) * 92}%">{stats.dist[i] ?? 0}</span></div>
            {/each}
          </div>
        {/if}
        <div class="ica-row center">
          <button type="button" class="ica-btn fun big" onclick={() => load("random")}>🎲 {mode === "daily" ? "Play a random one" : "Another suspect"}</button>
          <button type="button" class="ica-btn" onclick={() => c.ui.openInImmich("person", secret!.id)}>Open {secret.name} in Immich</button>
        </div>
        {#if mode === "daily"}<p class="ica-muted small">A new daily suspect arrives tomorrow. 🌅</p>{/if}
      </div>
    {/if}
  {/if}
</div>

{#if showFilters}
  <FilterPanel mode="people" need={3} onclose={() => (showFilters = false)} onapply={() => load(mode)} />
{/if}

<style>
  .modes { display: inline-flex; padding: 4px; border-radius: 999px; background: var(--ica-surface); border: 1px solid var(--ica-border); }
  .modes button { border: 0; background: none; color: var(--ica-muted); font: inherit; font-weight: 700; padding: 6px 14px; border-radius: 999px; cursor: pointer; }
  .modes button[aria-pressed="true"] { background: var(--ica-bg); color: var(--ica-fg); box-shadow: 0 1px 4px rgb(0 0 0 / .14); }

  .stage { display: flex; flex-wrap: wrap; gap: 18px 28px; align-items: center; justify-content: space-between; margin-bottom: 18px; }
  .suspect { display: flex; align-items: center; gap: 18px; }
  .frame { position: relative; transform: rotate(-3deg); padding: 8px 8px 26px; background: #fff; border-radius: 6px; box-shadow: 0 10px 26px rgb(0 0 0 / .2); transition: transform .4s cubic-bezier(.3, 1.6, .5, 1); }
  .frame :global(.face) { border-radius: 3px; }
  .solved .frame { transform: rotate(2deg) scale(1.05); animation: pop .5s; }
  .failed .frame { filter: grayscale(.6); }
  .q { position: absolute; left: 8px; right: 8px; top: 8px; height: 150px; display: grid; place-items: center; font-size: 4.5rem; font-weight: 900; color: rgb(255 255 255 / .85); text-shadow: 0 4px 14px rgb(0 0 0 / .4); animation: bob 2.6s ease-in-out infinite; pointer-events: none; }
  .who { display: flex; flex-direction: column; gap: 2px; max-width: 260px; }
  .who b { font-size: 1.3rem; }
  .reveal { font-size: 1.8rem !important; animation: pop .5s both; background: linear-gradient(100deg, var(--g-a), var(--g-b)); -webkit-background-clip: text; background-clip: text; color: transparent; }

  .picker { position: relative; width: min(100%, 360px); }
  .picker input { width: 100%; padding: 12px 18px; font-size: 1.05rem; border-width: 2px; }
  .picker input:focus { outline: none; border-color: var(--g-a); box-shadow: 0 0 0 4px var(--g-glow); }
  .list { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; right: 0; max-height: 320px; overflow: auto; margin: 0; padding: 6px; list-style: none; background: var(--ica-bg); border: 1px solid var(--ica-border); border-radius: 16px; box-shadow: 0 14px 34px rgb(0 0 0 / .2); }
  .list.empty { padding: 14px; text-align: center; }
  .list button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; border-radius: 10px; cursor: pointer; font-weight: 600; }
  .list button.active { background: var(--ica-surface); color: var(--g-a); }

  .board { display: flex; flex-direction: column; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
  .row { display: grid; grid-template-columns: minmax(130px, 1.4fr) repeat(var(--cols), minmax(74px, 1fr)); gap: 6px; min-width: calc(140px + var(--cols) * 80px); }
  .cell { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; border-radius: 12px; min-height: 58px; padding: 4px 6px; }
  .head .cell { min-height: 0; font-size: .78rem; font-weight: 700; color: var(--ica-muted); }
  .head .ic { font-size: 1.15rem; }
  .who-h { align-items: flex-start !important; padding-left: 8px; }
  .person { flex-direction: row; justify-content: flex-start; gap: 8px; background: var(--ica-surface); }
  .pname { font-weight: 700; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile { color: #fff; font-weight: 800; text-shadow: 0 1px 2px rgb(0 0 0 / .2); }
  .tile .v { font-size: 1.05rem; line-height: 1.15; overflow-wrap: anywhere; hyphens: auto; }
  .tile .dir { font-size: .72rem; font-weight: 700; opacity: .95; }
  .exact { background: var(--good); }
  .close { background: var(--close); }
  .far { background: #6b7280; }
  .unknown { background: color-mix(in srgb, var(--ica-muted) 60%, transparent); }
  .blank { background: transparent; border: 2px dashed var(--ica-border); }
  .ghost-row .person { background: transparent; border: 2px dashed var(--ica-border); }
  .flip { animation: flip-in .5s both cubic-bezier(.3, 1.4, .5, 1); }
  @keyframes flip-in { from { transform: rotateX(90deg) scale(.9); opacity: 0; } }
  .win .person { background: color-mix(in srgb, var(--good) 22%, var(--ica-surface)); }

  @media (max-width: 560px) {
    .row { grid-template-columns: 40px repeat(var(--cols), minmax(0, 1fr)); gap: 4px; min-width: 0; }
    .pname, .who-h, .head .lbl, .dir .w { display: none; }
    .person { justify-content: center; padding: 0; }
    .cell { min-height: 50px; padding: 2px; border-radius: 9px; }
    .tile .v { font-size: .78rem; }
    .tile .dir { font-size: .9rem; }
    .stage { gap: 14px; }
    .picker { width: 100%; }
  }
  .legend { font-size: .85rem; margin: 12px 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; }
  .legend > span { display: inline-flex; align-items: center; gap: 6px; }
  .sw { display: inline-block; width: 14px; height: 14px; border-radius: 4px; flex: none; }
  .sw.exact { background: var(--good); } .sw.close { background: var(--close); } .sw.far { background: #6b7280; }

  .result { max-width: 560px; margin: 24px auto 0; text-align: center; padding: 26px 22px; border-radius: 24px; animation: rise .45s both; }
  .grid-share { font-family: inherit; font-size: 1.15rem; line-height: 1.25; letter-spacing: 2px; margin: 10px 0 16px; }
  .stats { display: flex; justify-content: center; gap: 22px; margin-bottom: 14px; }
  .stats div { display: flex; flex-direction: column; }
  .stats b { font-size: 1.6rem; }
  .stats span { font-size: .75rem; color: var(--ica-muted); }
  .dist { display: flex; flex-direction: column; gap: 3px; margin: 0 auto 18px; max-width: 320px; text-align: left; }
  .bar-row { display: flex; gap: 6px; align-items: center; font-size: .8rem; font-weight: 700; }
  .bar { background: #6b7280; color: #fff; padding: 1px 6px; border-radius: 4px; text-align: right; transition: width .6s; }
  .bar.me { background: linear-gradient(90deg, var(--g-a), var(--g-b)); }
  .center { justify-content: center; }
  .small { font-size: .85rem; margin: 12px 0 0; }
  .spin { display: inline-block; animation: spin 1.6s linear infinite; }
</style>
