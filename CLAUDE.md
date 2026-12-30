# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Where this fits

map-sdk is the shared map library of the SJVAir apps: the data-dashboard's Map widget and
monitor-map are built on it, and the mobile app uses it through monitor-map. Each milestone's and
feature's spec and plan are in `docs/superpowers/specs/` and `plans/`.

- **`DEFERRED.md` holds this repo's deferred work.** Search it for due triggers before starting
  work, and record every deferral there in the change that defers it, with the date, why, and a
  revisit trigger.
- **`docs/working-notes.md`** has the testing, MapLibre, touch, lens and release lessons. Read the
  parts your change touches.

Rules that cross repos:

- Don't modify monitor-map, mobile, or the dashboard; read them freely. sjvair.com builds
  monitor-map `main` unpinned, and mobile depends on it.
- When map-sdk needs something `@sjvair/sdk` lacks, change the SDK, not a workaround here. If
  another session owns sdk-js, message it (ListAgents / SendMessage) instead of editing it.
- **Check before designing** (the user, 2026-12-17). Before proposing any option, read the code it
  touches in every repo involved (other repos read-only) and say what you checked. Before stating
  what exists, read it.
- **Don't design around breaking another SJVAir repo** (the user, 2026-12-17). The user owns them
  all and updates and releases them together. A new message key, option or changed signature is
  fine: put things where they belong (map-sdk names its own presets' labels), list the change in
  the release notes, and tell the coordinator, so the other repo adopts it in its own session.

## Commands

```bash
npm run dev            # Demo page (demo/) on the Vite dev server; /api/ proxies to localhost:8000
npm run build          # svelte-package: src/lib -> dist/
npm run check          # svelte-check (also type-checks the README examples spec)
npm run lint           # Prettier check + ESLint
npm run format         # Auto-format with Prettier
npm test               # All Vitest projects (specs in tests/**)
npm run test:unit      # Server-compiled specs, node
npm run test:client    # Client-compiled specs (runes' $effects run), no DOM
npm run test:browser   # Component specs in real Chromium
npm run test:bundle    # build, then check the light entries stay off the map engine
npm run test:licenses  # build, then check bundled dependencies' licenses
npm run test:e2e       # Playwright against the demo (Chromium, Firefox, WebKit)
```

Run `npm run test:bundle` before committing any change under `src/lib`.

**No flakes** (the user, 2026-12-16). A test that fails only under load or only sometimes has a
real cause: find and fix it; don't rerun, retry or defer it, CI reruns included. Raise a time limit
only when the work is measured to need it; a limit that hides a hang is not a fix.

WebKit e2e runs in CI only: locally it needs system libraries installed with sudo, so run the
`chromium` and `firefox` projects (`npx playwright test --project chromium --project firefox`).
The e2e web server uses a placeholder MapTiler key, never `.env`.

## Architecture Overview

A Svelte 5 library (`@sjvair/map-sdk`, built with `svelte-package`) of map components for SJVAir
air-quality data on the MapTiler SDK. The demo page in `demo/` is the dev server's root and is
not shipped. Specs live in top-level `tests/`, never in `src/lib`.

- **Core** (`src/lib/core/`): `createMap()` returns a `MapContext` (`create-map.svelte.ts`):
  reactive camera, bounds, basemap, plugin list, selection per plugin, `featureclick` (`touch`: a
  tap, or a tapped list row, `pickFromList`'s optional fourth argument), `featuresAt`,
  `pinned`/`unpin()` (the card pinned by a click, a tap, or list focus while `MapView`'s `card` is on;
  `pin(pluginId, refKey)` pins one from host code in place of the open card, kept exactly there
  (`inPlace`) when that point lies on the new shape, else at its own point, no pan; `MapTooltip`
  moves focus to the card on a swap a click or key inside the card caused, `tabindex` only then),
  `pickWith`/`canSelect` plugin options with `togglePick` and `notice` (a refused pick's message),
  `cooperativeGestures`/`setCooperativeGestures(on)` (reactive; `config.cooperativeGestures` is
  the starting value; applied untracked, at once to the attached map and on `attach`, through
  `GlMapLike`'s optional engine handler; turning off waits 120 ms past the last
  `cooperativegestureprevented` (stamped again in a microtask, after its listeners), as the
  engine's hint timer reads the element `disable()` deletes),
  `featureForElement`, camera moves (`easeTo`/`flyTo`/`fitBounds`), `ready`, `gl`,
  `projection`/`space`/`telemetry` config (`telemetry: false` turns MapTiler's page-wide telemetry
  off before the GL map is made; sessions stay on, as MapTiler bills by them), and the `maptilerMap()` escape hatch (for markers
  and popups only).
  It has no GL map of its own; `MapView` attaches one. `plugin.ts` defines `MapPlugin`
  (`hoverPriority`, `tooltipShowsName`, `hoverable`, `tooltipOnTouch` (false: `MapTooltip` skips
  a hover whose `touch` is set, a tap's emulated move), `showsTooltip(refKey)`
  (false: no hover tooltip for that feature now, as while a host's popup shows it), `properties` for `featureclick`, `drawnAt`,
  `credit` (`{ text, url? }`, reactive: a credit for data with no metadata dataset))
  and `PluginContext` (`addCustomLayer`, `coveredAt`: another plugin draws a marker exactly there;
  `hoverOf(pluginId)`: that plugin's own topmost feature under the pointer even beneath another's,
  with `touch`, from the router's `watchHover` so unwatched plugins cost moves nothing; `pinned`,
  `focusedKey`, `pointerInCard` from `MapTooltip`'s card);
  `scoped-context.ts`'s internal `scopedContext` lets a preset run a nested plugin under a prefix. `shape-view.ts` is the shape-aware
  in-view test (`intersectsBounds`, `geometryBbox`) and the in-view anchor (`shapeAnchor`); focusing
  a shape that overlaps the view with its label point off-screen keeps the camera and sets
  `focusedAnchor` (`anchorFor` gives the same point for hover).
  `basemap.svelte.ts`'s `BasemapState` also has `failed` (reactive: no style could be loaded, the
  first included, or none came in 45 s; `select(current)` loads it again, a late one clears it; a first style that is gone, 404 or 410, gives way to the default),
  `styles`, `defaultId`, `resolve(id)` (an unlisted
  id goes to its basemap's default variant, else the default) and `onFallback` (a load revert or a
  resolve; never a toolbar change). `plugin-host.svelte.ts` runs plugins' `setup` when the style is ready and tears them down on
  detach or restyle (draw order = registry order); `interactions.svelte.ts` routes clicks, hovers
  (and the pointer cursor), and blocking layers (cluster bubbles); a `hoverable: false` plugin's
  features are left out of the hover as if not drawn, but still clicked; a click is a tap by its
  press's `pointerdown`, not its own type (`click-pointer.ts`'s `isTouchClick`, shared with
  `FeatureList`; iOS Safari's tap clicks say "mouse"); `basemap.svelte.ts`
  switches and falls back between styles. Nothing is module-global: two maps on a page never share
  state, and every source/layer id is namespaced `${mapUid}:${pluginId}:${local}`.
- **Data** (`src/lib/data/`, entry `./data`): types (`DataSource`, `FeatureRef`,
  `SpatialSelection`, `FireFeatureProperties`), `Scale` helpers (`levelFor`, `NO_LEVEL`), refs,
  selection rules, `staticSource`, `WEATHER_DATASET` and `weatherEntryType`, and the three
  providers (`metadata` (optional `datasetNote(ref)`; the default one asks again 15 s
  after its last request, or 2 s after it for a new question, two at most, the newer one replaced), `messages`, `format`) with defaults
  (`format.dateTime` gives sjvair.com's "4:00 pm Friday Nov 06, 2026", in Pacific; the optional
  `shortDateTime`/`shortDate` give "Mon Dec 14, 7:30 am"/"Dec 13", read through `shortDateTimeOf`/
  `shortDateOf`, which fall back to `dateTime` for a host's provider without them; the optional
  `calendarDate` gives a zoneless day as "Sep 13, 2026", through `calendarDateOf`), and
  `spray-notices.ts` (`SPRAY_NOTICES_SCALE`, the notice and group types; the default
  `MetadataProvider` reads the `pesticide-notices` scale from a memoized `getPesticidesMeta`;
  requests repeat, as above, until one answers or the map's `destroy()`).
  `messages/en.json` holds every `mapsdk_*` UI string.
- **Stores** (`src/lib/stores/`, entry `./stores`): `createMonitorsStore()` (live monitors list and
  readings with polling, `meta`; each request has `abort.ts`'s 45 s `REQUEST_TIME_LIMIT_MS` through
  `withTimeLimit`, then `error`; a poll leaves an update alone while the markers are blank),
  `createHmsSmokeStore`, `createHmsFireStore`, and
  `createCollocationSitesStore`, the last three on the shared `load-once` core (45 s time limit; the
  spray and methane stores have it too, and a `retry()` on their `unavailable`), and
  `createWeatherStationsStore` (`weather-stations-store.svelte.ts`: one reading at a time with
  `setReading`, which blanks the markers and refetches; stations from `getMonitors` with
  `dataset: "weather"`, the monitor types from the dataset catalog, values from the bulk daily open
  summaries; `temperature_f`/`dew_point_f` keys; an empty or failed first load is `unavailable`,
  reason `weather-data`), and `createSprayNoticesStore` (`spray-notices-store.svelte.ts`: the
  weather store's init/pause/resume/abort rules; `getActivePesticideNotices()` with no params and
  `getPesticidesMeta()` (never holds back the notices; `meta` is method labels and the explainer),
  refetched every 6 h (`refreshIntervalMs`, capped at the longest timer) and on a return to the tab
  past it; grouped one feature per `section_id` (else `notice:<id>`), `name` left empty for the
  preset; each notice's `state` "upcoming"/"open" by the clock with one timer for the next change,
  expired notices and empty groups dropped; a failed load is `unavailable`, reason
  `spray-notices`, a failed refresh keeps the notices), and `createMethanePlumesStore`
  (`methane-plumes-store.svelte.ts`: the spray store's rules without its clock;
  `getRecentMethaneSources({})` unfiltered and `getEmissionsMeta()`, whose `methane` part is `meta`;
  the server's properties plus `lng`/`lat`, `name` empty, no scale; reason `methane-plumes`). A store disposed while loading is `unavailable`, reason `disposed`
  (`abort.ts`'s `DISPOSED`); a loaded one keeps its status. Each exposes a
  `dataSource`. `cleanFires` is exported from here.
- **Plugins** (`src/lib/plugins/`): the general `pointsPlugin` (icons, clusters; `selectedStyle`,
  `icon.mutedColor`, `zoomRange`, `legendDisplay`, `legendTitle`, `detail` for features with no
  level, `truncateValues` to cut values off instead of rounding, `marksPlaces` for `drawnAt`,
  answers per point refreshed at the map's `idle`; `tooltipOnTouch`; `label` (a number on each
  marker, `beside(props, scale)` for an offset) and `rotate` (icon angle from a property);
  `icon.category(props, scale)`; `countChip` (opt-in: a white pill with a black count and edge at
  an icon's top-right where the count is 2 or more, in its own layer above all the icons, never
  interactive, under the "ring" selection's check badge); `count` numbers circle
  markers and sums them in clusters as `mapsdk:count`; the number is black or white by the
  level's color (`readableTextExpression`), the edge `countMarkerText` (`--background`);
  `marker-images.svelte.ts`: data and layers wait until the images they use are on the map, 5 s at
  most) and
  `shapesPlugin` (`zoomRange` from `zoom-range.svelte.ts`, shared with points; out of range it
  lists nothing and has no legend; `tooltip`; `noFigureLabel` (the layer's text for "No data",
  outline only) and
  `detail(props)` (a no-figure feature's reason beside it, or in place of "No level");
  `lens-hooks.ts`'s symbol-keyed hooks for a lens: `shown`, `live`, `keys`, `geometryOf`,
  `setHidden` by the `lensHidden` feature state, the paint's case added only once a lens hides
  something) and `shapesLens` (`shapes-lens.svelte.ts`: its own plugin after the
  parents, an inner `shapesPlugin` over the block's children, the centre outline, a scoped Esc;
  a parent hides only where a child is drawn and the host's `childrenLoaded(key)` (default true)
  says it holds all of them; the parents' hidden set applies whole once the children's source has
  loaded (a `sourcedata` tile or `idle` event with `isSourceLoaded`, never `metadata`/`content`;
  an `error` or the map's `idle` applies it; at once when nothing loads or the children have no
  layers), but a parent leaving the set shows at the first reloaded tile overlapping it
  (`tile-bounds.ts`), so no frame shows a parent clear;
  rules in `lens-state.svelte.ts`, no GL: Explorer hover with a 120 ms grace, `pin`/`release`,
  a click opens a card only, touch hover ignored; a section or notice card's hold carries over
  when the card is swapped for the centre parent's; children listed only while pinned, but
  `itemFor` gives a drawn child's item to the tooltip and card either way). Both take
  `legendUnits`/`legendNote` (`shared.ts`'s `hostLegend`, which keeps the note on an unavailable
  status), `legendDisplay`, `noFigureLabel` and `detail`. `shapesPlugin` also has
  fill/`outline`/check overlay, `hoverable`, `noFigure: "outline"` for a no-level feature's
  unfilled `--foreground` edge, a `no-figure` line layer under `outline: "none"`, and `noFigure` on
  those polygons' items, by the legend's rule. Plus shared style expressions, scale resolution
  (`scale-resolution.svelte.ts`: an "unavailable" scale is asked for again when the source becomes
  ready, after 15 s, then every minute; `monitorsOptions` keeps the same pace),
  and the exported marker shapes (`circle`, `square`, `triangle`, `withCrosshair`).
- **Presets** (`src/lib/presets/`): `monitorsPlugin` (`detail`, `legendUnits`, `legendNote` and
  `tooltipOnTouch` pass through; `figureLabel` replaces the tooltip's interval note and names a
  cluster's figure, never the legend; the reading box gives screen
  readers a `mapsdk_reading_pause` before each line under the value), `collocationSitesPlugin`, `regionsPlugin`,
  `calHeatScorePlugin`, `forecastZonesPlugin` (`regionsPlugin` passes `noFigure`/`fillOpacity`/
  `outline`/`noFigureLabel`/`detail`/`legendUnits`/`legendNote` through), `hmsSmokePlugin`,
  `hmsFirePlugin` (groups, then hotspots from zoom 10), `focusAreaPlugin` (`focus-area.svelte.ts`:
  an area's slate outline and white wash outside it, from `focus-geometry.ts`'s `worldMask`; or a
  point's ring and canvas label, listed as one `noReading` row (left out while `ctx.coveredAt` its
  point) and clickable, never selectable; `set()` changes it in place), `schoolsPlugin`
  (`schools.svelte.ts`: the host's raw `getPesticideLocations` features, a `types` allow-list,
  `school-icons.ts`'s school-house badges with Lucide's `school`/`baby` paths (ISC) and
  school-house count bubbles, `SchoolTooltip` and `SchoolClusterTooltip`, a `symbols` legend with
  one row per badge, labels from `locationTypeLabel`, never selectable, `marksPlaces`), and
  `weatherStationsPlugin` (`weather-stations.svelte.ts`: arrows for wind with `wind-direction.ts`,
  value text markers, `WeatherStationTooltip`, inactive stations in `MONITOR_INACTIVE_COLOR`, the
  siting note from `datasetNote`, a legend note and an unavailable message), `sprayNoticesPlugin`
  (`spray-notices.svelte.ts`: the store's source wrapped to name each section through the map's
  messages, `spray-icons.ts`'s pink badges with Lucide's `paint-gun` path (ISC) and bubbles that
  sum `notices`, `countChip` on `count`, `SprayNoticeTooltip` (up to 5 rows, then
  `spray-summary.ts`'s line) and `SprayNoticeClusterTooltip`, a `symbols` legend (one badge row
  reading the units text, no `unitsLine`) with the explainer as `note`, never selectable, `tooltipOnTouch`), and `groupFires`,
  with the monitor, cluster (its "within a X mi² area" line from `cluster-area.ts`'s
  convex hull), collocation (`CollocationTooltip`), and fire (`FireTooltip`, the reading box)
  tooltips. And `methanePlumesPlugin` (`methane-plumes.svelte.ts`, its own plugin, not `pointsPlugin`:
  each source's newest plume as a static `canvas` source and raster layer; `plume-image.ts` trims an
  image to its shading, `plume-images.svelte.ts` downloads 8 at a time while set up and keeps them
  through a restyle, `plume-geometry.ts` grows a plume to 24 px on `zoom`; a dot in the sector's color
  without an image; one invisible target box per source, never under 24 px a side and set again on
  `zoomend`, as the plugin's lowest layer, since the host places other plugins around the first layer added; `MethanePlumeCard`, which
  reads no context, with links only in the pinned card or a host's popup (`link`); `legend-note.ts`'s
  `legendNotes`, shared with the spray legend). Smoke takes no hover. Presets never fetch data; the
  plume images are the one download a preset makes.
- **Options** (`src/lib/options/`): `OptionsToolbar` (monitor-map 5.0's toolbar, shared): plain
  declarations (`types.ts`: `OptionGroup`, `OptionRow`, `OptionValues`), pure value logic
  (`values.ts`: select-all, reset, one change per action, `carryClustered` for a saved single
  `clustered`, which reads the row `settingsGroup` marked with `values.ts`'s private `CLUSTERS_ROW`),
  `menus.svelte.ts` (per-toolbar open state: menus, and each `group` row's dropdown,
  by menu and row id, starting open if a child is on when its menu first opens, kept while the page is
  open, never in the values), `OptionsMenu` (a trigger and its dropdown, or a narrow-panel section; a press that
  starts inside it never closes it on focusout, so a host's focusable ancestor taking focus from a
  label press doesn't), the recursive `OptionRows` (a group row's chevron is its own button,
  "{label} choices", that opens its list; ticking opens it, unticking leaves it; a checkbox row's
  children show while it's on, its chevron only a sign; columns: control 0.75rem, icon 2.25rem,
  text 4rem; a heading's icon, or text without one, in the icon column, its choices at its text;
  nested rows start at the parent's text; the guide line, under the parent's checkbox, is a border
  that is transparent without `--border`), `Glyph` (inline Lucide
  chevron/sliders/x, ISC + Feather MIT), and `toolbar-context.ts`. On the narrow bar the `search`
  slot fills the rest
  of the bar (a definite width; its empty part passes the pointer). Wide vs narrow comes from `MapView`'s `MapLayout` context
  (`view/map-layout.ts`, 48rem of the map's box); without one it's wide. The host owns the values;
  setting them never fires `onchange`; read-only is `aria-disabled`. Presets: `presets.ts`
  (`basemapOptions` (the select reads "Map Style"), `settingsGroup` (`clusters.types`:
  `ClusterType`s, map-sdk's `monitors`/`sprayNotices` or a host's `{ id, label }`, make Marker
  Clusters a group over `${key}:${id}` keys), `hmsOptions`, `schoolsOptions`),
  `spray-notices-options.ts` (`sprayNoticesOptions(map, { key?, icons? })`: a plain checkbox
  labelled through `map.messages`, no help text), `methane-plumes-options.ts`
  (`methanePlumesOptions(map, { key?, icons? })`, the same) and
  `monitors-options.svelte.ts` (`monitorsOptions(map)`: Pollutant and Monitors from the
  `MetadataProvider`'s optional `monitorGroups`/`monitorTypeGroup`/`monitorTypeReports`/
  `entryTypeHelp`, into per-map `$state`) and `weather-stations-options.svelte.ts`
  (`weatherStationsOptions(map)`: a checkbox with a reading radio, labels cached per map in a
  `WeakMap`, so call it in a `$derived`). Rows bound to `basemapKey` show `map.basemap.current`.
- **View** (`src/lib/view/`): `MapView.svelte` creates the GL map (`create-gl-map.ts`: per-map key
  through `transformRequest`, the SDK's own fallback style off, theme watching, `active` releases WebGL). Props include `controls`
  (`"mapsdk"` | `"engine"` | `"none"`), `selectionBar`, `tooltip` (`"pinned"` | `"pointer"`), `card`
  (the pinned reading card, drawn by `MapTooltip` after the list so Tab reaches it; `{ actions }`
  adds the host's buttons, `ui/card.ts`), `PickNotice` (refusals), and
  `toolbar` (a snippet, normally `OptionsToolbar`: a top-left slot above the list and card; the bar
  stops 0.5rem short of the top-right controls (zoom buttons and the engine's corner), measured
  (`--mapsdk-toolbar-right`; 4rem until then), 1rem with none; the bar registers itself through
  `MapLayout.setBar`, the List button stacks below it, and the map's box gets
  `--mapsdk-toolbar-height`; the narrow panel makes the map's other children inert; `layoutRoot`,
  an element, makes the wide/narrow switch measure that box instead of the map's), and
  `featureList` (`boolean` or `{ position, reveal, note }`; `list-placement.ts`; the button stacks clear
  of the controls in its corner, measured with a `ResizeObserver`). It sets `--mapsdk-map-width`,
  which caps the list panel and framed legend at the map's width. Credits come from the engine's
  AttributionControl, with data credits (the datasets' and each plugin's `credit`) from `ui/data-credits.svelte.ts`; `GlMap` keeps each compact
  credits control folded (a `MutationObserver` per control, all disconnected on `remove()`) unless the person opened them with ⓘ, until a drag, and
  across `setDataCredits` replacements.
- **UI** (`src/lib/ui/`): Legend (`order`, `framed`; a section's `unitsLine` replaces "(units)" and its
  `note` snippet sits at the foot, a shared section taking the first set; blocks legends are one labeled bar; `symbols`
  legends a row per symbol; `legend-data.ts`'s `shareSections` makes one section per equal
  `ScaleRef`, from `LegendData`'s `scaleRef`/`scaleLabel`, which the scale resolver sets, and a
  "No data" row from `noFigure`, reading the first `noFigureLabel` set), FeatureList,
  MapTooltip, SelectionBar, ViewSummary, and MapControls (zoom buttons only; basemap switching is
  `MapContext`, credits are the engine's). `controls.css` holds the focus ring and motion classes.
  A `FeatureListItem` with `noReading` (the focus point) shows its name alone everywhere.
  One with `noFigure` (no level) reads "No data" (`mapsdk_legend_no_figure`), or its
  `noFigureLabel`, in `levelText`, `rowLabel` and `summaryText`, with an unfilled list swatch; its
  `detail` is the reason beside it (`levelText`'s `detail`: the accessible name with
  `mapsdk_list_row_level_detail`, and under `TooltipItem`'s chip).
  `feature-list.ts`'s `shownValue` is the one place a row's or tooltip's value text is made; it
  hides a category reading's code, since the level label already says it.
- **Entries**: `.` (everything, reaches the map engine), `./data` and `./stores` (must not reach
  maplibre or MapTiler; `test:bundle` enforces it), `./messages/en.json`, `./theme.css`.
  `theme.css` maps the family tokens to Tailwind utilities with fallbacks.

### Rules that bind new code

- Components use only theme tokens (shadcn names plus family tokens with fallbacks, listed in
  README.md). `--highlight` is never for text. Never assume a `.dark` class. Type sizes are
  Tailwind `text-*` classes, so hosts add the `@source` line. The spray card also uses Tailwind's
  `sr-only` (a row's " of concern"): a host whose Tailwind doesn't scan map-sdk's dist shows it
  visibly. The user's fixed-color exceptions
  (decided 2026-11-04, never "fix" them back to tokens): inactive monitors `#969696`, the
  inside-monitor outline `#000000`, and the collocation crosshair `#4A5FC6`. And (2026-11-11) the
  focus area's defaults: line, ring and label `#1f2d3d`, casing, halo and wash `#ffffff`, which the
  `--focus-area*` tokens override but which never fall back to theme tokens (the basemap under
  them doesn't follow the theme). And (2026-11-12) the school markers: `--school-marker` `#5a6b7b`
  and `--child-care-marker` `#15747c`, fixed fallbacks too, with the badges' white outline and
  glyph and the bubbles' white count. And (2026-12-14) inactive weather stations use the inactive
  monitors' `#969696` (`MONITOR_INACTIVE_COLOR`). And (2026-12-16) the spray notice badges' white
  outline and glyph, and `pointsPlugin`'s count chip: `#ffffff` with `#000000` text and edge. And (2026-12-24) the methane legend's plume swatch, in
  the plume images' own colors: `#30123b`, `#4145ab` and `#39a2fc`.
- No hardcoded labels, units, breakpoints, colors, or scales: they come from a `Scale` or the
  metadata provider. Every UI string is a `mapsdk_*` message key in `en.json`; no concatenated
  sentences. Dates and times are formatted in America/Los_Angeles through the `format` provider.
- Color never carries meaning alone: levels are shown with labels, swatches have an outline,
  selection is a `--highlight` ring plus a check mark. Respect `prefers-reduced-motion`.
- Bundled dependencies may only be MIT, BSD, Apache-2.0, ISC, MPL-2.0 (unmodified), or OFL-1.1
  (fonts). Never add `@maptiler/weather`. `@maptiler/sdk` is pinned `~4.2.0` because `GlMap`
  depends on its internals.
- Keep the README token list, examples, and `tests/unit/readme-examples.test.ts` in step with the
  public API.

### Test projects

`vitest.config.ts` defines three projects. `unit` (`tests/unit/**`) compiles Svelte in server mode
in node, so `$effect`s do not run. `client` (`tests/client/**`) uses `tests/client/environment.ts`
to compile for the client with no DOM, so rune modules' effects run. `browser` (`tests/browser/**`)
mounts components in headless Chromium. Fixtures are in `tests/fixtures/`. e2e (`e2e/`) runs the demo
with MapTiler requests routed to a local style.

### Local stack

The demo needs the sjvair.com stack on `localhost:8000` (Vite proxies `/api/` and `/media/`) and
`VITE_MAPTILER_KEY` in `.env` (copy `.env.example`; never print or commit it). A fresh database
needs `podman exec sjvaircom_web_1 python manage.py loaddata default-calibrations.yaml`.

## Code Style

- **Tabs** for indentation (not spaces)
- **Double quotes** for strings
- No trailing commas
- Print width: 100 characters
- Prettier + ESLint (flat config); run `npm run format` before committing
- Svelte 5 runes only; Tailwind CSS v4 utility classes in markup
- Never give a component and a `.svelte.ts` module the same base name in one folder
  (`Foo.svelte` + `foo.svelte.ts`); import rune modules with their full extension
  (`./foo.svelte.js`)

## Commits, pull requests, and docs

Never include Claude or AI attribution in anything produced in this repository: no
`Co-Authored-By: Claude ...` (or similar) trailers in commits, no AI attribution in pull request
descriptions, comments, issue text, documentation, or any other generated content. Write and
commit as if solely authored by the user.

## Releases and publishing — standing restriction

Publishing to npm happens via `.github/workflows/release.yml`, triggered by a GitHub Release being
published. It runs `ci.yml`'s checks (through `workflow_call`, so there is one copy of them) and
publishes only if they pass. `ci.yml` runs on pull requests and pushes to `main` only (not on
other branch or tag pushes), inside Playwright's Docker image, whose tag must match the installed
Playwright version (`tests/unit/ci-playwright-image.test.ts`). NEVER create a GitHub release, run `npm publish`, or otherwise trigger this workflow
without the user's explicit permission for that specific release — every single time. Approval for
one release does not carry forward to the next, even later in the same session or as the natural
next step of a task already in progress (e.g. bumping a dependency and then "finishing" by
releasing it). Always stop and ask first, and wait for an explicit yes. The same goes for merging
and tagging. Pushing needs no yes (the user, 2026-12-29).

**Docs-only changes don't need a PR** (the user, 2026-12-29): commit them straight to an up-to-date
`main` and push. Code still goes through a PR.

**No PR just for a version bump.** The bump goes in the PR that carries the work.

The workflow publishes with npm trusted publishing (OIDC, `--provenance`, no token secret), like
monitor-map. npm only allows a trusted publisher on a package that already exists, so the first
publish (`0.1.0-beta.1`, 2026-11-05) was run by hand by the user; the trusted publisher for
`@sjvair/map-sdk` (repository `SJVAir/map-sdk`, workflow `release.yml`) is now configured, and
later releases go through the workflow. `prepack` builds `dist`, so a hand-run publish never ships
without it. The release tag must be the package version (`v0.1.0` or `0.1.0`), and a
prerelease version (one with `-`) publishes to the `next` dist-tag.
