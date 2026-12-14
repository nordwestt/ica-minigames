<script lang="ts">
  import { ctx } from "../lib/app.svelte.ts";
  import { portrait, type Portrait } from "../lib/immich.ts";

  /** A person's face, cropped from one of their photos. Falls back to their initial. */
  let { personId, name = "", size = 96, variant = 0, blur = 0, round = true, zoom = 1.9 }: {
    personId: string; name?: string; size?: number | string; variant?: number; blur?: number; round?: boolean; zoom?: number;
  } = $props();

  let p = $state<Portrait | null | undefined>(undefined);
  let failed = $state(false);
  let loaded = $state(false);

  $effect(() => {
    const id = personId, v = variant;
    p = undefined; failed = false; loaded = false;
    let live = true;
    portrait(id, v).then((r) => live && (p = r), () => live && (p = null));
    return () => { live = false; };
  });

  // Crop: a square around the face, `zoom` times the face size, kept inside the photo.
  const style = $derived.by(() => {
    const b = p?.box;
    if (!b) return "inset: 0; width: 100%; height: 100%; object-fit: cover;";
    const side = Math.min(Math.max(b.x2 - b.x1, b.y2 - b.y1) * zoom, b.w, b.h);
    const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2 - (b.y2 - b.y1) * 0.08;
    const x = Math.min(Math.max(cx - side / 2, 0), b.w - side);
    const y = Math.min(Math.max(cy - side / 2, 0), b.h - side);
    return `width: ${(b.w / side) * 100}%; height: ${(b.h / side) * 100}%; left: ${(-x / side) * 100}%; top: ${(-y / side) * 100}%;`;
  });
  const px = $derived(typeof size === "number" ? `${size}px` : size);
  const hue = $derived([...personId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7));
</script>

<span class="face" class:round class:loaded style:width={px} style:height={px} style:--hue={hue} aria-hidden="true">
  <span class="initial" style:font-size="calc({px} * .42)">{(name.trim()[0] ?? "?").toUpperCase()}</span>
  {#if p && !failed}
    <img src={ctx().immich.assets.thumbnailUrl(p.assetId, "preview")} alt="" style={style} style:filter={blur ? `blur(${blur}px)` : null}
      style:transform={blur && !p.box ? "scale(1.15)" : null} onload={() => (loaded = true)} onerror={() => (failed = true)} draggable="false" />
  {/if}
</span>

<style>
  .face {
    position: relative; display: inline-block; flex: none; overflow: hidden; border-radius: 18px; isolation: isolate;
    background: linear-gradient(135deg, hsl(var(--hue) 70% 62%), hsl(calc(var(--hue) + 50) 70% 55%));
  }
  .round { border-radius: 50%; }
  .initial { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-weight: 800; text-shadow: 0 2px 6px rgb(0 0 0 / .2); }
  img { position: absolute; max-width: none; opacity: 0; transition: opacity .3s, filter .6s ease; user-select: none; -webkit-user-drag: none; }
  .loaded img { opacity: 1; }
</style>
