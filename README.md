# Minigames 🎲

Silly little games made from your own Immich photos and people. An Immich Community App.

- **⏳ Time Warp**: you get 4–6 random photos with no dates, fanned out in an angled 3D stack so you can see them all at once. Hover a photo to slide it out of the stack, click it to see it large (browse with ‹ › or ←/→; click it again to close, or drag it to move it in the stack), drag it to a new spot, or use the arrow keys. Put them from oldest to newest, then **Lock it in**. Only the order counts: the longest run of photos that's already in the right order gets ✓, so one misplaced photo costs one point instead of everything after it. Each photo shows ✓ or ✗ with its date, the stack slides into the real order, and you get a comment on the photo you were most wrong about ("That one from 2014 is older than it looks 👴"). A game is 5 rounds. Easy, Medium and Hard control how far apart the dates are (years, months, days).
- **📈 More or Fewer?**: higher/lower with the people you've named. Does the challenger appear in more or fewer photos than the champion? Their count rolls up, the winner moves across, and you keep going until you've lost three ❤️. Keys: ↑/M and ↓/F.
- **🕵️ Mystery Mug**: Wordle-style "guess who" with up to 8 guesses. Every guess gets clue tiles comparing that person to the mystery person: 📸 photo count, 🐣 first seen, 👋 last seen, 🎂 age (when birthdays are set), 📍 hangout (most common city in their recent photos) and 🔤 first letter. 🟩 means spot on, 🟨 close, and ⬆⬇ point towards the answer. A blurred polaroid of the mystery face gets sharper with every guess. There's one **Daily** suspect per day (progress survives a reload) and unlimited **Random** ones, with a streak and guess distribution.

**🎛️ Filters** (the button at the top of each game) choose which pictures show up, and are saved per user:

- **Who can show up** (every game): untick people you'd rather not see. They're left out of More or Fewer and Mystery Mug, and Time Warp skips any photo they're in. People named later are included automatically. The games say so if the filters leave too few people to play (2 for More or Fewer, 3 for Mystery Mug).
- **Time Warp only**: a time period (from/to year), only photos of certain people (any of them), a country (from Immich's search suggestions) and favourites only. Narrow filters make the photos' dates closer together, so the game gets harder rather than easier. If the filters match too few photos, it says so and offers to change them.
- Changing the filters starts a new game. A **Daily** Mystery Mug that's under way keeps its suspect, so the filters can't be used to reroll it.

High scores, streaks, filters and the daily puzzle are kept in app storage. Faces are cropped from photos using Immich's face boxes. Synthesized sound effects and confetti can be switched off in *Settings & data*, and so can the minimum photo count for people to be included (default 3). It follows the host's light and dark themes, works on narrow screens and respects `prefers-reduced-motion`.

## Permissions

`asset.read` (search, random photos, country suggestions for the filters, face boxes and people in asset details), `asset.view` (thumbnails), `person.read` (the people list), `person.statistics` (photo counts per person), `face.read` (fallback for face boxes when asset details don't include them). The app reads only. It never changes anything in Immich.

## Develop

```bash
pnpm install
pnpm mock          # mock Immich with 11 named people and ~400 dated photos, on :2283 (admin@example.com / admin)
pnpm dev           # Vite on :5175; register it in ICA → Add apps → Developer
pnpm test          # unit tests for the game logic (src/lib/logic.ts)
pnpm build         # svelte-check + vite build + ica-app validate
pnpm run pack      # → ica-app.zip, upload in ICA → Add apps → Upload .zip
```

Use `pnpm run pack`, not `pnpm pack`: pnpm's built-in `pack` command wins over the script and makes an npm tarball instead.

`pnpm mock` needs the [ICA repository](https://github.com/nordwestt/immich-community-apps) checked out next to this one. `dev/mock-immich-people.ts` wraps its `dev/mock-immich` and adds people, faces, statistics, `search/random`, `search/suggestions` (countries) and date/person/place/favourite filters for both searches (every sixth photo is a favourite). The thumbnails are SVG cartoons with faces drawn where the face boxes are, so the face crops can be checked.

Stack: Svelte 5 + Vite, with `connect()` from the SDK (about 38 KB gzipped in total).

| Path | What |
|---|---|
| `src/App.svelte` | In-app router: `/`, `/time-warp`, `/more-or-fewer`, `/mystery` |
| `src/routes/Arcade.svelte` | Home screen with the three games and your records |
| `src/routes/TimeWarp.svelte` | Chronological sorting game in a 3D photo stack, with pointer dragging, a lightbox and a FLIP reveal |
| `src/routes/MoreOrFewer.svelte` | Higher/lower with people's photo counts |
| `src/routes/Mystery.svelte` | Guess-who with comparative clues, daily and random modes |
| `src/components/Face.svelte` | A person's face cropped from one of their photos (falls back to their initial) |
| `src/components/FilterPanel.svelte`, `FilterButton.svelte` | The Filters dialog and the button (with a count of active filters) in each game's header |
| `src/lib/filters.svelte.ts` | The saved filters, shared by every game |
| `src/lib/immich.ts` | People, photo counts, per-person details, face boxes and random photos, all cached |
| `src/lib/logic.ts` | Pure game logic: seeded RNG, spread-out photo picking, scoring, clue comparisons and filter rules |
| `src/lib/scores.ts`, `sound.ts`, `confetti.ts` | Records in `ctx.storage`, WebAudio bleeps and confetti |

## Release

`.github/workflows/release.yml` works the same way as Album Wizard's. Every push to `main` checks `version` in `public/ica-app.json`, and if there's no release `v<version>` yet it builds, tags and attaches `ica-app.zip`. To ship an update, bump `version` (and `package.json` to match) and push.

The repository has the `immich-community-app` topic, so the app is listed in every ICA's App Store. The
[registry](https://github.com/nordwestt/immich-community-apps/tree/main/registry) picks up a new release within a
day. The release workflow warns if the topic goes missing.

## Platform notes (for the ICA maintainers)

1. **Person thumbnails aren't proxied.** `/app-media` only serves `assets/:id/thumbnail`, so apps can't show `GET /people/:id/thumbnail`. This app crops faces out of photo previews instead (`Face.svelte`). An `assets.personThumbnailUrl(id)` helper would be simpler and cheaper.
2. **No SDK helpers for people stats or random photos.** Photo counts come from `GET /people/:id/statistics` and random photos from `POST /search/random` (with a fallback to random date windows over metadata search). Both go through `ctx.immich.request()`.
3. **The `Asset.people` type has no faces.** Real Immich returns `people[].faces[]` with bounding boxes from `GET /assets/:id`. The SDK type only has `{ id, name }`.
4. **The upstream mock has no people** (and `search/metadata` ignores most filters), so people-based apps can't be tried against it. `dev/mock-immich-people.ts` could be merged into it.
5. **The `pnpm pack` trap.** Album Wizard's README says `pnpm pack`, which runs pnpm's built-in tarball command, not the script. `pnpm run pack` works. (The template uses `npm run pack`, which is fine.)
