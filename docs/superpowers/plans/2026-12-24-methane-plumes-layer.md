# Methane Plumes Layer (map-sdk 1.6.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A methane plumes preset in map-sdk: store, plugin, card, credit and toolbar row, released as 1.6.0.

**Architecture:** `createMethanePlumesStore` (`./stores`) fetches the recent sources and the emissions meta. `methanePlumesPlugin` draws each source's newest plume as its own static MapLibre `canvas` source, trimmed to its shading and enlarged so it never drops below 24 px, over a circle layer that takes hovers and clicks. `MethanePlumeCard` is the hover card and is exported for a host's popup. `MapPlugin.credit` is a small core addition for the Carbon Mapper credit.

**Tech Stack:** Svelte 5 runes, TypeScript, MapLibre 5.24 via `@maptiler/sdk` ~4.2.0, `@sjvair/sdk` 5.6.0, Vitest (unit / client / browser), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-24-methane-plumes-layer-design.md`. Read it with this plan.

## Global Constraints

- Work in `/home/alex/workspace/sjvair/map-sdk/.worktrees/methane-plumes`, branch `feature/methane-plumes`. **Never push, tag, merge, publish or release without the user's yes for that one action.** No AI attribution in commits or docs.
- Read other SJVAir repos only; change nothing in them. If the SDK lacks something, tell the coordinator.
- Local stack rules: "sjvair.com's stack runs in `podman`, not `docker`, and only during work hours. **Local data has gaps**: rule out downtime and catch-up order before calling anything local a bug." "**It sends real texts** (real Twilio credentials). Check that the user's phone is unverified before any subscription or alert write." "Minutes **:40–:50** are kept clear for scheduled imports: no migrations, backfills, bulk writes or container restarts then." Don't start, stop, restart, rebuild or swap it.
- Every UI string is a `mapsdk_*` key in `src/lib/data/messages/en.json`; no concatenated sentences. Sector labels, colors, the credit, the window and the links come from the server.
- `./stores` and `./data` never reach maplibre or MapTiler. Run `npm run test:bundle` before committing anything under `src/lib`.
- Plugin id `methane-plumes`. Values key `methanePlumes`, default off. Unavailable reason `methane-plumes`. Refresh `21_600_000` ms. Smallest drawn size `24` px. At most `8` image downloads at once.
- Plume images are loaded with `fetch`, never `new Image()`.
- Never name a nearby dairy, facility or operator. Say "days observed", never "passes". Never state how the average rate is calculated.
- Fixtures are synthetic: don't commit Carbon Mapper's images or real sources.
- Each new test is seen failing without its code. Run only the touched specs per task; the full suites run once, in Task 8.

## Review Focus

- **A refresh lands while images are downloading:** a source that left the data must not draw late, and one that stayed must not download twice. Task 4.
- **The map is switched to another basemap, or the layer is turned off, mid-download:** no error, no layer added to a dead map, and the images still arrive after a switch. Tasks 4 and 6.
- **The meta arrives after the plumes, or never:** dots take their sector colors when it arrives; without it the credit still shows. Task 6.
- **An unknown sector key, or a color MapLibre can't parse:** the dot is neutral and the layer still draws. Task 6.
- **A blank county or sector, or a malformed date:** the card and list read sensibly, with no "undefined", stray comma or "Invalid Date". Tasks 1, 5 and 6.

## Files

| File | Responsibility |
|---|---|
| `src/lib/data/methane.ts` | Feature property types |
| `src/lib/data/format.ts` | `calendarDate`, for a day with no time |
| `src/lib/stores/methane-plumes-store.svelte.ts` | Fetching and refreshing |
| `src/lib/ui/http-url.ts` | The one `http(s)` check for links |
| `src/lib/presets/plume-geometry.ts` | Pure size and corner math |
| `src/lib/presets/plume-image.ts` | One image: fetch, measure, trim (DOM) |
| `src/lib/presets/plume-images.svelte.ts` | The download queue and cache |
| `src/lib/presets/MethanePlumeCard.svelte` | The card |
| `src/lib/presets/legend-note.ts` | `textSnippet`, moved out of `spray-notices.svelte.ts` |
| `src/lib/presets/methane-plumes.svelte.ts` | The plugin |
| `src/lib/options/methane-plumes-options.ts` | The toolbar row |

---

### Task 1: SDK 5.6.0, types, calendar dates, messages and the toolbar row

**Files:**
- Modify: `package.json`, `package-lock.json`, `src/lib/data/format.ts`, `src/lib/data/index.ts`, `src/lib/data/messages/en.json`, `src/lib/index.ts`
- Create: `src/lib/data/methane.ts`, `src/lib/options/methane-plumes-options.ts`
- Test: `tests/unit/data/format.test.ts`, `tests/unit/options/methane-plumes-options.test.ts`

**Interfaces — Produces:**
- `MethanePlumeProperties` = the SDK's `RecentMethaneSourceProperties` + `MapFeatureProperties` (`value: null`) + `{ lng: number; lat: number }`, exported from `./data`.
- `FormatProvider.calendarDate?(day: string): string` and `calendarDateOf(format: FormatProvider, day: string): string`, which uses the default provider's form when the host's has none.
- `methanePlumesOptions(map: MapContext, options?: { key?: string; icons?: { row?: OptionIcon } }): { row: OptionCheckbox; defaults: OptionValues }` and `MethanePlumesOptionsOptions`, from the root entry.
- These messages, copied exactly:

```json
"mapsdk_methane_row": "Methane Plumes",
"mapsdk_methane_name": "{sector} methane source, {county}",
"mapsdk_methane_name_no_county": "{sector} methane source",
"mapsdk_methane_title": "{sector} methane source",
"mapsdk_methane_title_no_sector": "Methane source",
"mapsdk_methane_name_no_sector": "Methane source, {county}",
"mapsdk_methane_seen_on": "Plume seen {date}",
"mapsdk_methane_newest": "Newest plume",
"mapsdk_methane_rate": "Rate",
"mapsdk_methane_all": "All observations",
"mapsdk_methane_average": "Average rate",
"mapsdk_methane_average_help": "Carbon Mapper's estimate for this source over all the days it was observed, not this plume's rate.",
"mapsdk_methane_detected": "Plume seen",
"mapsdk_methane_days": "{seen} of {observed} days observed",
"mapsdk_methane_link": "See this area in the explorer",
"mapsdk_methane_link_title": "Sign-in required",
"mapsdk_methane_credit": "Data by Carbon Mapper®",
"mapsdk_methane_legend_plume": "Newest plume from each source",
"mapsdk_methane_legend_no_image": "No plume image",
"mapsdk_methane_legend_note": "Shaded by methane concentration, and drawn larger than life when zoomed out. Snapshots from flights and satellites, not live readings or annual totals.",
"mapsdk_methane_none": "No plumes seen in this period",
"mapsdk_methane_unavailable": "Methane plumes couldn't be loaded."
```

- [ ] **Step 1:** `npm ci`, then set `@sjvair/sdk` to `npm:@jsr/sjvair__sdk@5.6.0` (dev) and `^5.6.0` (peer) and run `npm install`. Run `npm run check`; fix only type errors the bump causes (5.4 and 5.5 added keys to `display` and HPI `texts`, which test fakes may need).
- [ ] **Step 2: Write the failing tests**

```ts
const f = createDefaultFormat("Asia/Tokyo");
expect(f.calendarDate!("2026-09-13")).toBe("Sep 13, 2026");
expect(f.calendarDate!("2026-01-01")).toBe("Jan 1, 2026"); // never the day before
expect(f.calendarDate!("soon")).toBe("soon"); // unreadable: as given
expect(calendarDateOf({ ...f, calendarDate: undefined }, "2026-09-13")).toBe("Sep 13, 2026");
```

  For the options, mirror `spray-notices-options.test.ts`: the default row `{ kind: "checkbox", id: "methanePlumes", label: "Methane Plumes" }` with defaults `{ methanePlumes: false }`, a custom key, the icon, and a host's message provider.
- [ ] **Step 3:** Run `npx vitest run --project unit tests/unit/data/format.test.ts tests/unit/options/methane-plumes-options.test.ts`. Expected: fails.
- [ ] **Step 4: Implement.** `calendarDate` parses `YYYY-MM-DD` as UTC and formats in UTC (`month: "short"`, `day: "numeric"`, `year: "numeric"`), since the day carries no zone.
- [ ] **Step 5:** Run the specs again, plus `tests/unit/data/messages.test.ts`. Expected: pass.
- [ ] **Step 6:** `npm run test:bundle`, then commit `feat(methane): SDK 5.6.0, types, calendar dates, messages and options row`.

### Task 2: `createMethanePlumesStore`

**Files:**
- Create: `src/lib/stores/methane-plumes-store.svelte.ts`
- Modify: `src/lib/stores/index.ts` (also re-export `MethanePlumeProperties`), `DEFERRED.md`
- Test: `tests/client/stores/methane-plumes-store.test.ts`

**Interfaces:**
- Consumes: `MethanePlumeProperties`.
- Produces: `createMethanePlumesStore(options?: MethanePlumesStoreOptions): MethanePlumesStore`. Options `{ refreshIntervalMs?: number; now?: () => number }`. The store has `init(options?: SignalOptions): Promise<void>`, `pauseAutoUpdate()`, `resumeAutoUpdate()`, `dispose()`, and readonly `initialized`, `status`, `meta: MethaneMeta | null`, `dataSource: DataSource<MethanePlumeProperties>` (`scale: null`).

Follow `spray-notices-store.svelte.ts` for every init, pause, abort, visibility and meta-retry rule, leaving out its notice states and transition timer.

- [ ] **Step 1: Write the failing tests**, mocking `@sjvair/sdk` as the spray store's spec does. Port its cases for: refresh every 6 hours and not sooner; the timer cap; refetch on becoming visible past the interval; pause, resume and pause during init; aborted calls; dispose during the first load (`unavailable`, reason `disposed`); meta pending, failed, malformed (`{}` with no `methane`) and retried. Add:

```ts
await store.init();
expect(sdk.getRecentMethaneSources).toHaveBeenCalledWith({}, { signal: expect.any(AbortSignal) });
expect(store.dataSource.scale).toBeNull();
expect(store.dataSource.features!.features[0].properties).toMatchObject({
	refKey: "feature:s1", name: "", value: null, lng: -119.5, lat: 35.2, sector: "Oil & gas"
});
// A 404 (no server support, or nothing imported) is unavailable, and the next refresh recovers.
expect(store.status).toEqual({ state: "unavailable", reason: "methane-plumes" });
expect(store.dataSource.features).toBeNull();
// Zero sources is ready with an empty collection. A failed refresh keeps the plumes.
```

- [ ] **Step 2:** Run `npx vitest run --project client tests/client/stores/methane-plumes-store.test.ts`. Expected: fails.
- [ ] **Step 3: Implement.** Log failures with `console.error`, as the spray store does.
- [ ] **Step 4:** Run it again. Expected: passes.
- [ ] **Step 5:** Add to `DEFERRED.md`, under "Layers and data": the weather, spray and methane stores repeat the same init, refresh and pause code; deferred so this release leaves two shipped stores alone; revisit when a fourth refreshing store is added or one of those rules changes.
- [ ] **Step 6:** `npm run test:bundle`, then commit `feat(stores): methane plumes store`.

### Task 3: `MapPlugin.credit`

**Files:**
- Create: `src/lib/ui/http-url.ts`
- Modify: `src/lib/core/plugin.ts`, `src/lib/ui/data-credits.svelte.ts`, `src/lib/view/create-gl-map.ts`, `src/lib/index.ts`, `tests/fixtures/DataCreditsHost.svelte`
- Test: `tests/browser/credits.browser.test.ts`, `tests/unit/ui/http-url.test.ts`

**Interfaces — Produces:**
- `interface PluginCredit { text: string; url?: string }`, exported from the root; `MapPlugin.credit?: PluginCredit | null` (readonly, reactive).
- `httpUrl(value: string | null | undefined): string | null` (the normalized URL for `http:`/`https:`, else null).
- `createDataCredits(map).list: PluginCredit[]` (dataset credits first, then plugin credits, one per `text`); `setDataCredits(gl, credits: PluginCredit[])`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(httpUrl("https://carbonmapper.org")).toBe("https://carbonmapper.org/");
for (const bad of ["javascript:alert(1)", "data:text/html,x", "/path", "", null]) expect(httpUrl(bad)).toBeNull();
```

  In the browser spec, with a plugin whose `credit` is reactive: the credit shows as a link with `target="_blank"` and `rel="noopener noreferrer"`; a `javascript:` URL shows as plain text; `<b>` in the text shows as written; setting `credit` to null, or removing the plugin, removes it; two plugins with the same text show it once; a dataset credit on the same map still shows.
- [ ] **Step 2:** Run `npx vitest run --project unit tests/unit/ui/http-url.test.ts` and `npx vitest run --project browser tests/browser/credits.browser.test.ts`. Expected: the new cases fail.
- [ ] **Step 3: Implement**, escaping both text and URL with the existing `escapeHtml`.
- [ ] **Step 4:** Run both again. Expected: pass, the existing credit cases included.
- [ ] **Step 5:** `npm run test:bundle`, then commit `feat(core): a plugin can carry its own linked credit`.

### Task 4: Plume geometry and images

**Files:**
- Create: `src/lib/presets/plume-geometry.ts`, `src/lib/presets/plume-image.ts`, `src/lib/presets/plume-images.svelte.ts`
- Test: `tests/unit/presets/plume-geometry.test.ts`, `tests/browser/plume-image.browser.test.ts`, `tests/client/presets/plume-images.test.ts`

**Interfaces — Produces:**
- `type Box = [west: number, south: number, east: number, north: number]`; `type Trim = [left: number, top: number, right: number, bottom: number]` (fractions of the image, from its top left); `MIN_PLUME_PX = 24`.
- `trimBox(bbox: Box, trim: Trim): Box`; `boxCenter(box: Box): [number, number]`; `sizeAtZoom0(box: Box): number` (the longer side in px at zoom 0, 512 px world); `plumeCorners(box: Box, zoom: number, minPx?: number): [[number, number], [number, number], [number, number], [number, number]]` (top left, top right, bottom right, bottom left).
- `createPlumeCanvas(): HTMLCanvasElement` (1×1, transparent); `drawPlume(url: string, canvas: HTMLCanvasElement, signal: AbortSignal): Promise<Trim | null>` (null when no pixel is visible; rejects when it can't be fetched or read).
- `class PlumeImages` with `sync(urls: readonly string[]): void`, `start(): void`, `stop(): void`, `get(url: string): { canvas: HTMLCanvasElement; state: "loading" | "ready" | "failed"; trim: Trim | null } | undefined` (reactive).

- [ ] **Step 1: Write the failing geometry tests**

```ts
const box: Box = [-119.5, 35.2, -119.48, 35.21];
expect(trimBox([0, 0, 10, 10], [0.2, 0.1, 0.6, 0.5])).toEqual([2, 5, 6, 9]);
// Large enough already: the true box, untouched.
expect(plumeCorners(box, 14)).toEqual([[-119.5, 35.21], [-119.48, 35.21], [-119.48, 35.2], [-119.5, 35.2]]);
```

  And, measuring corners in Web Mercator pixels: at zooms 0, 7 and 9 the longer side is 24 px (±0.01); the center stays where the true box's is; the aspect ratio is kept; at the zoom where the true size is exactly 24 px there is no jump; every latitude at zoom 0 is within ±85.06.
- [ ] **Step 2:** Run it (`--project unit`), see it fail, implement in Mercator space, see it pass.
- [ ] **Step 3: Write the failing image tests** in the browser project, with PNGs made on a canvas and stubbed `fetch`: a 100×100 image with a 20×10 block at (30, 40) gives trim `[0.3, 0.4, 0.5, 0.5]` and a 20×10 canvas whose center pixel is the block's color; a fully transparent image gives null; a 404, and a body that isn't an image, reject; `fetch` gets the signal.
- [ ] **Step 4:** Run it (`--project browser`), see it fail, implement with `createImageBitmap`, see it pass.
- [ ] **Step 5: Write the failing queue tests** in the client project, mocking `plume-image.js`: 20 URLs start 8 downloads, and each finish starts one more; the same URL twice downloads once; a `sync` that drops a URL aborts it and never marks it ready; a `sync` that keeps a loading or ready URL doesn't download it again; a failed or empty URL is tried again on the next `sync` and not before; `stop()` aborts what is running and starts nothing; `start()` after it downloads only what isn't ready; an aborted download is never `failed` and logs nothing.
- [ ] **Step 6:** Run it (`--project client`), see it fail, implement, see it pass. A null trim counts as `failed`.
- [ ] **Step 7:** `npm run test:bundle`, then commit `feat(methane): plume geometry and image loading`.

### Task 5: `MethanePlumeCard`

**Files:**
- Create: `src/lib/presets/MethanePlumeCard.svelte`
- Modify: `src/lib/index.ts`
- Test: `tests/browser/methane-plume-card.browser.test.ts`

**Interfaces:**
- Consumes: `MethanePlumeProperties`, `calendarDateOf`, `httpUrl`, the SDK's `methaneLinkUrl`.
- Produces: `MethanePlumeCard`, props `{ source: MethanePlumeProperties; meta: MethaneMeta | null; messages: MessageProvider; format: FormatProvider; link?: boolean }`, from the root entry.

Layout and order as the spec's card: title, county, then two labelled groups. Theme tokens only, `text-*` sizes, at most `20rem` wide, content marked `mapsdk-tooltip-wide`. The average-rate help is visible muted text under the figures, since a hover card can't open a tooltip of its own. The credit is always shown: `meta.attribution.text`, else `mapsdk_methane_credit`; linked only when `link` is true.

- [ ] **Step 1: Write the failing tests** with the source `{ sector: "Oil & gas", county: "Kern County", rate_text: "85 ± 11 kg/h", det: 4, obs: 30, plume: { date: "2026-09-13", rate_text: "1,490 ± 142 kg/h", … } }`:
  - The "Newest plume" group holds "Sep 13, 2026" and "1,490 ± 142 kg/h"; the "All observations" group holds "85 ± 11 kg/h" and "4 of 30 days observed". Query each group by its accessible name, so swapped rates fail.
  - No link by default. With `link`, the explorer link's `href` is `methaneLinkUrl(meta, "source_area", { lat, lng })`, and it has `target="_blank"` and `rel="noopener noreferrer"`.
  - Mounted with `mount()` outside any map with `link` and `meta: null`: no explorer link, and the credit reads "Data by Carbon Mapper®"; when the `meta` prop then arrives, the link appears.
  - A `javascript:` link or missing `link_params` gives no link and no error.
  - Blank county: no empty line. Blank sector: "Methane source". Date "soon": shown as given.
  - axe finds nothing on the card, with and without the link.
- [ ] **Step 2:** Run `npx vitest run --project browser tests/browser/methane-plume-card.browser.test.ts`. Expected: fails.
- [ ] **Step 3: Implement**, then run it again. Expected: passes.
- [ ] **Step 4:** `npm run test:bundle`, then commit `feat(methane): plume card`.

### Task 6: `methanePlumesPlugin`

**Files:**
- Create: `src/lib/presets/methane-plumes.svelte.ts`, `src/lib/presets/legend-note.ts`
- Modify: `src/lib/presets/spray-notices.svelte.ts` (import the moved `textSnippet`), `src/lib/index.ts`, `tests/fixtures/fake-gl.ts` (`getSource(id).setCoordinates` records the coordinates on the spec)
- Test: `tests/client/presets/methane-plumes.test.ts`, `tests/browser/methane-plumes.browser.test.ts`

**Interfaces:**
- Consumes: everything Tasks 1 to 5 produce.
- Produces: `methanePlumesPlugin(options: MethanePlumesPluginOptions): MapPlugin`, options `{ id?: string; source: DataSource<MethanePlumeProperties>; meta: () => MethaneMeta | null; layerLabel: string; tooltipOnTouch?: boolean }` (`tooltipOnTouch` default true).

**How it draws**, bottom to top:
1. One `canvas` source (`animate: false`) and `raster` layer per source with an image URL, local id `plume-<id>`, `raster-opacity` 0.9, `raster-fade-duration` 0. All are added at once, each with its URL's canvas from `PlumeImages`, still 1×1 until the image arrives, because `ctx.addLayer` only adds on top and downloads finish in any order. Sources are ordered by `plume.date`, then `id`, so the newest is on top.
2. `dots`: a circle layer for sources without a ready image, radius 5, edge `theme.countMarkerText`, color `["to-color", ["get", "color"], theme.neutral]`.
3. `targets`: a circle layer at opacity 0 over every source, registered with `ctx.interactive`. It sits at the trimmed box's center, or at the source's point without an image. Its radius is half of `max(24, sizeAtZoom0 * 2^zoom)`, as `["interpolate", ["exponential", 2], ["zoom"], …]` with a stop at each whole zoom from 0 to 22.

`dots` and `targets` share one GeoJSON source, its features in the same date order. On `zoom`, each ready plume gets `setCoordinates(plumeCorners(…))`, skipped while it stays at true size. The rasters are rebuilt only when the list of ids, URLs or boxes changes.

- [ ] **Step 1:** Move `textSnippet` to `legend-note.ts` and run `npx vitest run --project client tests/client/presets/spray-notices.test.ts`. Expected: passes unchanged.
- [ ] **Step 2: Write the failing client tests**, on `PluginHost` and `createFakeGl` as `spray-notices.test.ts` does, mocking `plume-image.js`:
  - Three sources give three rasters, oldest first, then `dots` and `targets`. A source with a null `image_url` has no raster and is a dot.
  - Before its image arrives a source is a dot; after, it isn't, its target moves to the shading's center, and its coordinates equal `plumeCorners(trimBox(bbox, trim), 7)`.
  - A `zoom` event to 9 updates the coordinates; from 13 to 14 it calls `setCoordinates` for none.
  - A failed image leaves the dot, and a new features object retries it.
  - The target radius, through `createExpression`, is 12 at zoom 5 and matches the true size at zoom 13.
  - A dot takes its group's color once the meta arrives; an unknown group and the color `"not-a-color"` evaluate to neutral.
  - A refresh with the same sources removes no layer. One that drops a source removes its raster and source.
  - Removing the plugin mid-download leaves no layers, sources or `zoom` listener, and a late finish does nothing. After `setStyle` and `fireStyleLoad`, ready images are drawn with no new download.
  - `features()`: name "Oil & gas methane source, Kern County" (no comma without a county; "Methane source, Kern County" without a sector), `detail` "Plume seen Sep 13, 2026", `NO_LEVEL`, not selectable. `properties("feature:s1")` holds `lng`, `lat` and both rates.
  - `legend()`: the plume row; the "No plume image" row only once an image is null or failed, not while loading; the note's lines are `recent.label`, the shading note, then "No plumes seen in this period" only with none; without the meta the first line is left out; unavailable gives "Methane plumes couldn't be loaded.". No line contains a URL.
  - `credit`: null until the source is ready; `{ text, url }` from the attribution; `{ text: "Data by Carbon Mapper®" }` without the meta. `dataset` is unset.
  - `tooltip(item)` passes `link: true` only while `ctx.pinned` is that feature.
- [ ] **Step 3: Write the failing browser test** on a real map (`MapView`, stubbed style, a plain red PNG through stubbed `fetch`): after `idle` the pixel at the plume's center is red, which proves a canvas filled after its source was added is drawn; `projection: "globe"` with pitch 50 and bearing 60 draws it too; hovering it shows the card; with `card` on, a click pins the card with its explorer link, and with `card` off `featureclick` carries `properties.lng`. Read the pixel inside the map's `render` event.
- [ ] **Step 4:** Run both. Expected: fail.
- [ ] **Step 5: Implement.** The legend's plume swatch is decorative inline SVG in fixed `#30123b`, `#4145ab` and `#39a2fc`, the images' own colors; the dot swatch uses `var(--muted)`. If the pixel test shows a late-filled canvas isn't picked up, call the source's `play()` and then `pause()` after the next `render`, as the explorer does.
- [ ] **Step 6:** Run both again. Expected: pass, with no console errors.
- [ ] **Step 7:** `npm run test:bundle`, then commit `feat(presets): methane plumes plugin`.

### Task 7: Demo and e2e

**Files:**
- Modify: `vite.config.ts` (proxy `/media/`), `demo/App.svelte`, `demo/today-options.svelte.ts`, `demo/toolbar-icons.ts`, `e2e/demo.spec.ts`
- Create: `demo/methane-popup.ts`, `e2e/fixtures/emissions-meta.json` (wrapped in `data`), `e2e/fixtures/emissions-methane-recent.json` (bare collection), `e2e/fixtures/methane-plume.png`

**Interfaces — Consumes:** the public API only.

The fixture has three made-up sources: one with an image, one with `image_url: null`, one whose image answers 404. `stubNetwork` rewrites the image URLs to the page's origin and serves `/media/`. The demo row follows Pesticide Sprays; the plugin goes in before `monitors`, with `tooltipOnTouch: false`, and pauses its store when off. `methane-popup.ts` opens `MethanePlumeCard` with `link` in a MapTiler `Popup` on `featureclick`, and closes it when the plugin leaves.

- [ ] **Step 1: Write the failing e2e tests:** the row is off at first; turning it on shows the legend section, three list rows and the credit link; hovering the plume shows the card with no explorer link; clicking it opens the popup with the link; turning it off removes the section, the rows, the popup and the credit. With both endpoints answering 404, the legend reads "Methane plumes couldn't be loaded." and the monitors still list.
- [ ] **Step 2:** Run `npx playwright test --project=chromium -g "Methane"`. Expected: fails.
- [ ] **Step 3: Implement**, then run it again with `--project=firefox` too. Expected: passes.
- [ ] **Step 4:** Check the demo by eye against the local stack: flat, tilted, and zooming from 7 to 13. Save screenshots for the user.
- [ ] **Step 5:** Commit `feat(demo): methane plumes layer and popup`.

### Task 8: Docs, version and full checks

**Files:**
- Modify: `README.md`, `tests/unit/readme-examples.test.ts`, `CLAUDE.md`, `docs/working-notes.md`, `DEFERRED.md`, `package.json`, `package-lock.json`

- [ ] **Step 1: README.** A "Methane plumes" section beside "Spray notices", with the plugin, store, row and popup example, and the same example in `readme-examples.test.ts`. "Changes" for 1.6.0: the new exports; `MapPlugin.credit` and `PluginCredit`; `FormatProvider.calendarDate` and `calendarDateOf`; every new message key; `@sjvair/sdk` `^5.6.0`, one copy per host; needs sjvair.com #377, and what shows without it; plume images load only on origins the image server allows (in production `https://www.sjvair.com` and `https://sjvair.com`), otherwise each source is a dot.
- [ ] **Step 2: `CLAUDE.md`.** The store, preset, options and `credit`; "Presets never fetch" gains the plume images exception; the swatch's fixed colors, noted as copied from the images; and `carryClustered` reads `settingsGroup`'s marked row (`values.ts`'s `CLUSTERS_ROW`).
- [ ] **Step 3: `docs/working-notes.md`.** Near the options lessons: don't find a preset's own row by its shape (a group whose children are all `${id}:...`), because a host's own group, such as EV Chargers, matches too; mark the row with a symbol key, which `{...row}` keeps and `structuredClone` drops, and add it with `Object.assign`, since an object literal typed `OptionRow` refuses an unknown key. Under MapLibre: plume images are mostly empty, so measure the shading, not the image; and what Task 6 found about a canvas filled after its source is added.
- [ ] **Step 4: `DEFERRED.md`.** The western Kern overlap at zoom 7, as the spec words it.
- [ ] **Step 5:** Set the version to 1.6.0 with `npm version 1.6.0 --no-git-tag-version`.
- [ ] **Step 6: Full checks:** `npm run lint`, `npm run check`, `npm test`, `npm run test:bundle`, `npm run test:licenses`, and `npx playwright test --project chromium --project firefox`. Expected: all pass. A failure that comes and goes has a cause: find it, don't rerun it away.
- [ ] **Step 7:** Commit `docs: methane plumes, 1.6.0`. Send the coordinator the final names and messages. Ask the user before pushing.
