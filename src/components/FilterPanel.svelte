<script lang="ts">
  import type { Person } from "@immich-community-apps/sdk";
  import { onMount } from "svelte";
  import { countries, libraryYears, namedPeople } from "../lib/immich.ts";
  import { normalizeFilters, type Filters } from "../lib/logic.ts";
  import { filters, saveFilters } from "../lib/filters.svelte.ts";

  /**
   * The Filters dialog. `photos` (Time Warp) shows the time period, people, place and favourites filters;
   * `people` (the people games) shows who can show up. Who's left out is shared by every game.
   */
  let { mode, need = 0, onclose, onapply }: {
    mode: "photos" | "people";
    /** People games: how many people the game needs, to warn before leaving out too many. */
    need?: number;
    onclose: () => void;
    /** Called after saving, only when something changed. */
    onapply: (f: Filters) => void;
  } = $props();

  // A copy to edit; nothing changes until Apply.
  let draft = $state<Filters>(structuredClone($state.snapshot(filters.value)));
  let people = $state<Person[] | null>(null);
  let years = $state<{ from: number; to: number } | null>(null);
  let places = $state<string[]>([]);
  let query = $state("");
  let featuredQuery = $state("");
  let dialog = $state<HTMLDialogElement>();

  onMount(() => {
    dialog?.showModal();
    void namedPeople().then((ps) => (people = [...ps].sort((a, b) => a.name.localeCompare(b.name))), () => (people = []));
    if (mode === "photos") {
      void libraryYears().then((y) => (years = y), () => undefined);
      void countries().then((c) => (places = c));
    }
  });

  const thisYear = new Date().getFullYear();
  const yearList = $derived.by(() => {
    const lo = Math.min(years?.from ?? thisYear - 30, draft.fromYear ?? thisYear, draft.toYear ?? thisYear);
    const hi = Math.max(years?.to ?? thisYear, draft.fromYear ?? 0, draft.toYear ?? 0);
    return Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
  });
  const placeList = $derived(draft.country && !places.includes(draft.country) ? [draft.country, ...places] : places);

  const match = (p: Person, q: string) => !q.trim() || p.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase());
  const shownPeople = $derived((people ?? []).filter((p) => match(p, query)));
  const inPlay = $derived((people ?? []).filter((p) => !draft.hidden.includes(p.id)).length);
  const featuredChoices = $derived((people ?? []).filter((p) => !draft.hidden.includes(p.id) && !draft.people.includes(p.id) && match(p, featuredQuery)).slice(0, 12));
  const nameOf = (id: string) => people?.find((p) => p.id === id)?.name ?? "Someone";

  function toggleHidden(id: string, show: boolean) {
    draft.hidden = show ? draft.hidden.filter((x) => x !== id) : [...draft.hidden, id];
    if (!show) draft.people = draft.people.filter((x) => x !== id);
  }
  function setAll(show: boolean) {
    const ids = shownPeople.map((p) => p.id);
    draft.hidden = show ? draft.hidden.filter((x) => !ids.includes(x)) : [...new Set([...draft.hidden, ...ids])];
    if (!show) draft.people = draft.people.filter((x) => !ids.includes(x));
  }
  const yearValue = (v: string) => (v ? Number(v) : null);

  function reset() {
    const clean = normalizeFilters(undefined);
    // Each game only resets what it shows; the shared "left out" list stays unless it's the one on screen.
    draft = mode === "photos" ? { ...clean, hidden: draft.hidden } : { ...draft, hidden: [] };
  }

  async function apply() {
    const next = normalizeFilters($state.snapshot(draft));
    const changed = JSON.stringify(next) !== JSON.stringify(filters.value);
    if (changed) await saveFilters(next);
    dialog?.close();
    if (changed) onapply(next);
  }

  const tooFew = $derived(mode === "people" && people !== null && need > 0 && inPlay < need);
</script>

<dialog bind:this={dialog} class="filters ica-card" aria-labelledby="filters-title" onclose={onclose}
  onclick={(e) => e.target === e.currentTarget && dialog?.close()}>
  <form method="dialog" onsubmit={(e) => { e.preventDefault(); void apply(); }}>
    <header>
      <h2 id="filters-title">🎛️ Filters</h2>
      <button type="button" class="x" aria-label="Close" onclick={() => dialog?.close()}>✕</button>
    </header>

    {#if mode === "photos"}
      <p class="ica-muted intro">Choose which photos Time Warp deals out. Narrow filters make the dates closer together, so the game gets harder.</p>

      <fieldset>
        <legend>📅 Time period</legend>
        <div class="ica-row">
          <label>From
            <select class="ica-select" value={draft.fromYear ?? ""} onchange={(e) => (draft.fromYear = yearValue(e.currentTarget.value))}>
              <option value="">the start</option>
              {#each [...yearList].reverse() as y (y)}<option value={y}>{y}</option>{/each}
            </select>
          </label>
          <label>to
            <select class="ica-select" value={draft.toYear ?? ""} onchange={(e) => (draft.toYear = yearValue(e.currentTarget.value))}>
              <option value="">now</option>
              {#each yearList as y (y)}<option value={y}>{y}</option>{/each}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>🧑‍🤝‍🧑 Only photos of</legend>
        {#if draft.people.length}
          <div class="chips">
            {#each draft.people as id (id)}
              <button type="button" class="chip on" aria-label="Remove {nameOf(id)}" onclick={() => (draft.people = draft.people.filter((x) => x !== id))}>{nameOf(id)} ✕</button>
            {/each}
          </div>
        {:else}
          <p class="ica-muted small">Anyone (and photos without people). Pick people to only get photos with at least one of them.</p>
        {/if}
        {#if people === null}
          <p class="ica-muted small">Loading people…</p>
        {:else if people.length}
          <input class="ica-input" type="search" placeholder="Find a person…" aria-label="Find a person to feature" bind:value={featuredQuery} />
          <div class="chips">
            {#each featuredChoices as p (p.id)}
              <button type="button" class="chip" onclick={() => { draft.people = [...draft.people, p.id]; featuredQuery = ""; }}>+ {p.name}</button>
            {/each}
          </div>
        {:else}
          <p class="ica-muted small">Name people in Immich to filter by them.</p>
        {/if}
      </fieldset>

      {#if placeList.length}
        <fieldset>
          <legend>📍 Place</legend>
          <select class="ica-select" aria-label="Country" value={draft.country ?? ""} onchange={(e) => (draft.country = e.currentTarget.value || null)}>
            <option value="">Anywhere</option>
            {#each placeList as c (c)}<option value={c}>{c}</option>{/each}
          </select>
        </fieldset>
      {/if}

      <fieldset>
        <legend>⭐ Favourites</legend>
        <label class="check"><input type="checkbox" bind:checked={draft.favorites} /> Only photos marked as favourite</label>
      </fieldset>
    {:else}
      <p class="ica-muted intro">Untick anyone you'd rather not see. They're left out of every game, and their photos out of Time Warp.</p>
    {/if}

    {#if mode === "people" || people?.length}
      <details class="people" open={mode === "people" || draft.hidden.length > 0}>
        <summary>{mode === "people" ? "🙋 Who can show up" : "🙈 Leave people out"} <span class="ica-muted">({!people ? "…" : mode === "people" ? `${inPlay} of ${people.length}` : inPlay === people.length ? "nobody" : `${people.length - inPlay} left out`})</span></summary>
        {#if mode === "photos"}<p class="ica-muted small">Photos with an unticked person are skipped. This applies to the people games too.</p>{/if}
        {#if people === null}
          <p class="ica-muted small">Loading people…</p>
        {:else if !people.length}
          <p class="ica-muted small">No named people yet.</p>
        {:else}
          <div class="ica-row tools">
            <input class="ica-input grow" type="search" placeholder="Find a person…" aria-label="Find a person" bind:value={query} />
            <button type="button" class="ica-btn" onclick={() => setAll(true)}>All</button>
            <button type="button" class="ica-btn" onclick={() => setAll(false)}>None</button>
          </div>
          <ul class="list">
            {#each shownPeople as p (p.id)}
              <li><label class="check"><input type="checkbox" checked={!draft.hidden.includes(p.id)} onchange={(e) => toggleHidden(p.id, e.currentTarget.checked)} /> {p.name}</label></li>
            {/each}
          </ul>
        {/if}
      </details>
    {/if}

    {#if tooFew}<p class="warn">This game needs at least {need} people, and {inPlay === 0 ? "nobody is" : inPlay === 1 ? "only 1 is" : `only ${inPlay} are`} ticked.</p>{/if}

    <footer class="ica-row">
      <button type="button" class="ica-btn" onclick={reset}>Reset</button>
      <span class="grow"></span>
      <button type="button" class="ica-btn" onclick={() => dialog?.close()}>Cancel</button>
      <button type="submit" class="ica-btn fun">Apply</button>
    </footer>
  </form>
</dialog>

<style>
  .filters { width: min(520px, calc(100vw - 24px)); max-height: min(86vh, 760px); padding: 0; border-radius: 22px; color: var(--ica-fg); background: var(--ica-bg); border: 1px solid var(--ica-border); box-shadow: 0 24px 60px rgb(0 0 0 / .3); }
  .filters::backdrop { background: rgb(0 0 0 / .45); }
  .filters[open] { animation: rise .25s both; }
  form { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px 16px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 1.3rem; }
  .x { border: 0; background: none; color: var(--ica-muted); font-size: 1.1rem; cursor: pointer; padding: 4px 8px; border-radius: 8px; }
  .x:hover { color: var(--ica-fg); background: var(--ica-surface); }
  .intro { margin: -4px 0 0; font-size: .92rem; }
  .small { margin: 0; font-size: .86rem; }
  fieldset { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  legend { font-weight: 800; padding: 0; margin-bottom: 8px; }
  label { display: inline-flex; align-items: center; gap: 6px; }
  .check { cursor: pointer; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { border: 1px solid var(--ica-border); background: var(--ica-surface); color: var(--ica-fg); font: inherit; font-size: .86rem; font-weight: 600; padding: 4px 10px; border-radius: 999px; cursor: pointer; }
  .chip:hover { border-color: var(--g-a); }
  .chip.on { background: linear-gradient(110deg, var(--g-a), var(--g-b)); color: #fff; border-color: transparent; }
  .people summary { font-weight: 800; cursor: pointer; margin-bottom: 8px; }
  .people .small { margin-bottom: 8px; }
  .tools { margin-bottom: 6px; flex-wrap: nowrap; }
  .tools .ica-input { min-width: 0; }
  .list { list-style: none; margin: 0; padding: 4px 2px; max-height: 240px; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 4px 12px; }
  .list label { overflow-wrap: anywhere; }
  .warn { margin: 0; font-weight: 700; color: var(--ica-danger); }
  footer { position: sticky; bottom: 0; margin: 0 -20px -16px; padding: 12px 20px 16px; background: var(--ica-bg); border-top: 1px solid var(--ica-border); }
</style>
