<script lang="ts">
  import { matchRoute } from "@immich-community-apps/sdk";
  import { ctx } from "./lib/app.svelte.ts";
  import Arcade from "./routes/Arcade.svelte";
  import TimeWarp from "./routes/TimeWarp.svelte";
  import MoreOrFewer from "./routes/MoreOrFewer.svelte";
  import Mystery from "./routes/Mystery.svelte";

  let path = $state(ctx().router.path);
  $effect(() => ctx().router.onChange((p) => { path = p; scrollTo(0, 0); }));

  const route = $derived.by(() => {
    const [pathname = "/"] = path.split("?");
    if (matchRoute("/time-warp", pathname)) return "time-warp" as const;
    if (matchRoute("/more-or-fewer", pathname)) return "more-or-fewer" as const;
    if (matchRoute("/mystery", pathname)) return "mystery" as const;
    return "arcade" as const;
  });
</script>

<div class="mg" data-game={route}>
  {#key route}
    {#if route === "time-warp"}
      <TimeWarp />
    {:else if route === "more-or-fewer"}
      <MoreOrFewer />
    {:else if route === "mystery"}
      <Mystery />
    {:else}
      <Arcade />
    {/if}
  {/key}
</div>
