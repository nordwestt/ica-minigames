<script lang="ts">
  import { filters } from "../lib/filters.svelte.ts";
  import { activeFilters } from "../lib/logic.ts";

  let { mode, onclick }: { mode: "photos" | "people"; onclick: () => void } = $props();
  const n = $derived(activeFilters(filters.value, mode));
</script>

<button type="button" class="filter-btn" class:on={n > 0} {onclick} aria-label={n ? `Filters, ${n} on` : "Filters"} title="Choose which pictures show up">
  🎛️ Filters{#if n}<span class="n">{n}</span>{/if}
</button>

<style>
  .filter-btn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: var(--ica-surface); border: 1px solid var(--ica-border); color: var(--ica-fg); font: inherit; font-weight: 700; cursor: pointer; transition: border-color .15s; }
  .filter-btn:hover, .filter-btn.on { border-color: var(--g-a); }
  .n { display: inline-grid; place-items: center; min-width: 1.3em; height: 1.3em; padding: 0 4px; border-radius: 999px; font-size: .78rem; color: #fff; background: linear-gradient(110deg, var(--g-a), var(--g-b)); }
</style>
