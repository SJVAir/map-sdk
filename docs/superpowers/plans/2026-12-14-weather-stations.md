# Weather Stations layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `@sjvair/map-sdk` 1.1.0: a "Weather Stations" layer (store, plugin, tooltip, legend,
toolbar row) that shows one CIMIS reading at a time on every weather station, coloured by the
server's weather scales.

**Architecture:** A polling store under `./stores` fetches one reading's stations through
`@sjvair/sdk` 5.1.0 (`getMonitors(t, { dataset: "weather" })`, the bulk open-day summaries for
precipitation), keeps only the catalog's weather monitor types, and reports "unavailable" when the
server can't answer. A preset on `pointsPlugin` draws round or arrow markers with text, using two
new opt-in `pointsPlugin` options (`label`, `rotate`); the default `MetadataProvider` reads the
scales and the siting note from `getWeatherMeta()`. The tooltip reuses `MonitorReadingBox`
unchanged; the toolbar row is a checkbox with one radio child.

**Tech Stack:** Svelte 5 runes, TypeScript, MapTiler SDK / MapLibre expressions, Vitest (unit,
client, browser projects), Playwright e2e, `svelte-package`.

**Spec:** `docs/superpowers/specs/2026-12-14-weather-stations-layer-design.md`

## Global Constraints

- Fixed cross-repo interface, names exact. From `./stores`: `createWeatherStationsStore(options?:
  WeatherStationsStoreOptions): WeatherStationsStore`; `WeatherStationsStoreOptions {
  pollIntervalMs?: number }` (default 600000); `WeatherStationsStore { readonly reading:
  WeatherReading; setReading(reading: WeatherReading): void; init(options?: { signal?: AbortSignal
  }): Promise<void>; pauseAutoUpdate(): void; resumeAutoUpdate(): void; readonly initialized:
  boolean; readonly status: DataStatus; readonly dataSource: DataSource<WeatherStationProperties>
  }`; `type WeatherReading = "temperature" | "humidity" | "dewpoint" | "wind" | "precipitation"`;
  `WEATHER_READINGS` in that order; `type WeatherStationProperties`. From `.`:
  `weatherStationsPlugin(options: WeatherStationsPluginOptions): MapPlugin` with `{ id?: string
  /* "weather-stations" */; source: DataSource<WeatherStationProperties>; layerLabel: string }`;
  `weatherStationsOptions(map, { key?, readingKey?, icons? }) => { row: OptionCheckbox; defaults:
  OptionValues }`, defaults `{ weatherStations: false, "weatherStations:reading": "temperature" }`.
  The store also has `dispose()`, as every map-sdk store does (an addition, not a rename).
- `@sjvair/sdk` 5.1.0 API used: `getMonitors(entryType, { dataset }, { signal })`,
  `getWeatherMeta(options?)` → `{ scales: Record<string, Scale>; notes: Record<string, { key;
  text; applies_to: string[] }> }`, `getMonitorSummariesBulkDailyOpen({ entryType, type },
  { signal })`, `getDatasetCatalog()` (weather dataset's `monitor_types`).
- `package.json` at the end: `"version": "1.1.0"`, devDependency `"@sjvair/sdk":
  "npm:@jsr/sjvair__sdk@5.1.0"`, peer `"@sjvair/sdk": "npm:@jsr/sjvair__sdk@^5.1.0"`. Never commit
  a `file:`/local-path dependency or lock entry for the SDK.
- Hosts that use none of the new API see no change apart from the new message keys in
  `MessageKey`. `pointsPlugin` without `label`/`rotate` adds exactly the layers it adds today.
- `src/lib/presets/MonitorReadingBox.svelte` is not changed (the monitor, cluster, collocation and
  fire tooltips share it).
- Inactive stations use `MONITOR_INACTIVE_COLOR` (`#969696`) from `src/lib/presets/monitors.ts`;
  no other fixed colour. No hardcoded labels, units, scale bands or the string `"cimis"` in
  `src/lib` (the monitor types come from the catalog).
- Every UI string is a `mapsdk_*` key in `src/lib/data/messages/en.json`; no sentence is assembled
  from words. Times go through the `format` provider (Pacific).
- `./stores` and `./data` must not reach maplibre or MapTiler: run `npm run test:bundle` before
  committing any change under `src/lib`.
- Don't modify monitor-map, mobile, the dashboard, sdk-js or sjvair.com. The dashboard's message
  table break is stated in README "Changes" only.
- Before each commit: `npm run format`, `npm run check`. Commits are signed (the repo has
  `commit.gpgsign`); never `--no-gpg-sign`. No Claude/AI attribution, no `Co-Authored-By` or
  session trailers, in commits or the PR text.
- Each new test is seen failing before its code exists (or, for a guard, with the code under test
  undone for a moment), per `docs/working-notes.md`.
- No push, merge, tag, release or publish anywhere in this plan. Pushing this branch needs the
  user's own yes.

## Review Focus

1. **Readings switched quickly** (temperature → wind → humidity while requests are in flight):
   only humidity's features ever show, never wind arrows with humidity values, and the superseded
   requests resolve quietly. Test in Task 3.
2. **A reading of exactly zero** (0 °F, 0 % ... 0.00″ precipitation, 0 mph): drawn with its label
   ("0°", "0.00″", "0") and level, never treated as missing; −0.3 °F reads "0°", not "−0°". Tests
   in Tasks 3 and 6.
3. **Precipitation near midnight Pacific** (UTC already the next day): a summary row dated
   today in Pacific counts, yesterday's doesn't; a station that last reported yesterday shows no
   value, not 0. Test in Task 3.
4. **Odd wind directions** (0, 359, 360, 22.4 vs 22.5, a missing or non-numeric direction): the
   compass point wraps to north, a non-numeric direction is treated as none (round marker, no
   "from the" line). Tests in Tasks 3 and 5.
5. **Reading changed while paused, or store disposed mid-request**: a change while paused fetches
   once and doesn't restart polling; after `dispose()` nothing writes state and no timer is left.
   Test in Task 3.

---

### Task 1: Local `@sjvair/sdk` 5.1.0 and a clean baseline

No commit. `docs/working-notes.md` doesn't say how to test against an unreleased SDK (the 5.0
betas were published to JSR first); this task does it locally, and Task 9 records the method there.

**Files:** none in the repo. Script: `$SCRATCH/sdk-npm/build.ts` (`$SCRATCH` is the executing
session's scratchpad).

**Interfaces:** Produces: `node_modules/@sjvair/sdk` exporting `getWeatherMeta` and the
`MonitorsCurrentOptions` form of `getMonitors`, with `package.json` and `package-lock.json`
unchanged.

- [ ] **Step 1: Check the SDK branch is ready.** In
  `/home/alex/workspace/sjvair/sdk-js/.worktrees/weather-stations`, `grep -n getWeatherMeta mod.ts
  lib/monitors/mod.ts` and `grep -n MonitorsCurrentOptions lib/monitors/get_monitors.ts` each print
  a line. If not, stop: the sdk-js work comes first (tell the coordinator; don't edit sdk-js). If
  sdk-js's `docs/working-notes.md` now documents a local pack, use that in place of Steps 3–4.
- [ ] **Step 2:** In this worktree: `npm ci`.
- [ ] **Step 3: Build a JSR-shaped npm package with dnt.** Write `$SCRATCH/sdk-npm/build.ts`:
  `import { build, emptyDir } from "jsr:@deno/dnt"`; read the SDK's `deno.json`; entry points are
  every `exports` entry (`"."` as a plain path, the rest as `{ name, path }`); `outDir:
  "$SCRATCH/sdk-npm/out"`, `importMap: "<sdk>/deno.json"`, `shims: {}`, `test: false`,
  `typeCheck: false`, `scriptModule: false`, `declaration: "separate"`, `skipNpmInstall: true`,
  `compilerOptions: { lib: ["ES2022", "DOM"] }`, `package: { name: "@jsr/sjvair__sdk", version:
  "5.1.0", license: "MIT", type: "module" }` (the name keeps `scripts/check-licenses.mjs`'s
  exception). Run it with `deno run -A $SCRATCH/sdk-npm/build.ts` from the SDK worktree, then `npm
  pack --pack-destination $SCRATCH/sdk-npm` in `out/`. If dnt fails, stop and ask the user; never
  publish an SDK beta to get around it.
- [ ] **Step 4: Install it without saving.** `npm install --no-save
  "@sjvair/sdk@file:$SCRATCH/sdk-npm/jsr-sjvair__sdk-5.1.0.tgz"`, then `rm -rf node_modules/.vite`.
  Any later `npm ci`/`npm install` puts 5.0.0 back: repeat this step after one.
- [ ] **Step 5: Verify.** `node -e 'import("@sjvair/sdk").then(m => console.log(typeof
  m.getWeatherMeta, typeof m.getMonitorSummariesBulkDailyOpen))'` prints `function function`;
  `git diff --exit-code package.json package-lock.json` exits 0; `npm run check` reports 0 errors;
  `npm run test:unit` and `npm run test:client` pass (the baseline). Read `DEFERRED.md`'s
  "Before 1.1" section: those entries fall due with 1.1.0; don't do them here (Task 9 reports them).

---

### Task 2: Weather readings, station properties and the metadata provider

**Files:**
- Create: `src/lib/data/weather.ts`
- Modify: `src/lib/data/types.ts` (add `WeatherStationProperties`), `src/lib/data/metadata.ts`
- Modify: `tests/fixtures/scales.ts` (add `temperatureScale`, `windspeedScale`,
  `precipitationScale`, `humidityScale`, `dewpointScale` from the sjvair.com spec's tables, keys,
  labels, colours and bounds verbatim; widen the `range` helper's `min` to `number | null`)
- Test: `tests/unit/data/metadata.test.ts`

**Interfaces:**
- Produces (`src/lib/data/weather.ts`, re-exported by `./data` through `data/index.ts`'s `export *`):
  `type WeatherReading`; `WEATHER_READINGS: readonly WeatherReading[]`; `WEATHER_DATASET =
  "weather"`; `weatherEntryType(reading: WeatherReading): string` (`wind` → `"windspeed"`, others
  their own name).
- Produces (`types.ts`): `interface WeatherStationProperties extends MapFeatureProperties { id:
  string; device: string; value: number | null; direction: number | null; timestamp: string | null;
  isActive: boolean; reading: WeatherReading }` (`refKey`, `name` inherited).
- Produces (`MetadataProvider`): optional `datasetNote?(dataset: string, entryType: string,
  signal?: AbortSignal): Promise<string | "unavailable">`. The default provider adds `"weather"` to
  `SCALE_DATASETS`, backed by `memoize(() => getWeatherMeta())`; `datasetNote` returns the `text`
  of the first `notes` entry whose `applies_to` includes `entryType`, else `"unavailable"`; only
  the caller's abort rejects (`guarded`).

- [ ] **Step 1: Write the failing tests** in `metadata.test.ts` (add `getWeatherMeta` to the
  `vi.mock`; a `weatherMeta()` builder with the five fixture scales and the siting note
  `applies_to: ["temperature", "humidity", "dewpoint"]`):
  - `"reads the weather dataset's scales from its meta"`: `scale({ dataset: "weather", entryType:
    "windspeed" })` is `windspeedScale`; `"winddirection"` is `"unavailable"`.
  - `"gives weather label and units from the scale, precision from the catalog"`: `entryType` for
    temperature → `{ label: "Temperature", units: "°F", precision: 1 }` with a catalog whose weather
    temperature has `display.precision: 1`.
  - `"weather meta failing is unavailable and is fetched again next time"`: first call rejects →
    `"unavailable"`; second resolves → the scale; `getWeatherMeta` called twice.
  - `"datasetNote gives the siting text for the entry types it applies to"`: temperature → the
    text; precipitation → `"unavailable"`; meta failure → `"unavailable"`; an aborted signal
    rejects.
  - `"one weather meta fetch serves scales and notes"`: `getWeatherMeta` called once.
- [ ] **Step 2:** `npx vitest run --project unit tests/unit/data/metadata.test.ts` → the new tests
  fail (`getWeatherMeta` not called / `datasetNote` not a function).
- [ ] **Step 3: Implement** `weather.ts`, `WeatherStationProperties`, and the provider changes.
- [ ] **Step 4:** Re-run the file → passes. `npm run check` → 0 errors.
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then
  `git add src/lib/data tests/fixtures/scales.ts tests/unit/data/metadata.test.ts && git commit -m
  "feat: weather readings and the weather dataset in the default metadata"`

---

### Task 3: `createWeatherStationsStore`

**Files:**
- Create: `src/lib/stores/weather-stations-store.svelte.ts`
- Modify: `src/lib/stores/index.ts` (export `createWeatherStationsStore`,
  `WeatherStationsStore`, `WeatherStationsStoreOptions`, and re-export `WEATHER_READINGS`,
  `type WeatherReading`, `type WeatherStationProperties`)
- Test: `tests/client/stores/weather-stations-store.test.ts` (client project, as the spec asks;
  mock `@sjvair/sdk` with `vi.hoisted` as `tests/unit/stores/monitors-store.test.ts` does)

**Interfaces:**
- Consumes: Task 2's `WeatherReading`, `weatherEntryType`, `WEATHER_DATASET`,
  `WeatherStationProperties`; `anySignal`, `untilAborted` from `src/lib/stores/abort.ts`.
- Produces: the fixed `WeatherStationsStore` (Global Constraints) plus `dispose()`.
  `dataSource.scale` is a `ScaleRef` `{ dataset: "weather", entryType: weatherEntryType(reading) }`,
  one stable object per reading (Task 4 replaces it on recovery). Features: `refKey:
  encodeRef({ kind: "feature", id })`, `name`, `id`, `device`, `value`, `direction`, `timestamp`,
  `isActive`, `reading`.

Rules (follow `monitors-store.svelte.ts`'s structure: `#status`/`#features` `$state.raw`, an
`InitRun` shared by overlapping `init` calls, an `#updateController` that supersedes):
- `init()`: overlapping calls share one run; a caller's aborted signal rejects with its reason; the
  run is cancelled only when every waiting caller passed a signal and all aborted. The run loads
  the current reading, then sets `initialized = true` and starts polling every `pollIntervalMs`.
  A no-op once initialized or disposed. (Task 4 makes a failed load resolve too.)
- Monitor types: `getDatasetCatalog()`'s `weather` dataset `monitor_types`, fetched once per store
  and forgotten on failure.
- Per reading: temperature/humidity/dewpoint: `getMonitors(t, { dataset: "weather" }, { signal })`.
  Wind: `windspeed` and `winddirection` in parallel, joined by `id`; `direction` is the direction
  row's numeric value when that row exists, `is_active`, and numeric, else `null`; `value`,
  `isActive`, `timestamp` from the speed row. Precipitation: after the monitor types are known,
  `getMonitors("precipitation", { dataset: "weather" })` and
  `getMonitorSummariesBulkDailyOpen({ entryType: "precipitation", type: monitorTypes })` in
  parallel; `value` is the `sum` of the station's row whose `timestamp` falls on today's date in
  America/Los_Angeles; with no such row, `0` if `is_active` and the station's `latest.timestamp` is
  today (Pacific), else `null`; `timestamp` is `latest.timestamp`. Numeric parsing as
  `readingValue` in the monitors store (`""`, null, non-finite → null; `0` stays `0`).
- `setReading(r)`: same reading → nothing. Otherwise `reading = r`; before init, nothing else.
  After init: features → `null`, status `loading`, and an update starts at once (superseding any in
  flight). Polling is left as it is (paused stays paused).
- Updates: a superseded update resolves quietly and writes nothing; a result for a reading that is
  no longer current is dropped; a failed poll keeps the shown features (status stays `ready`);
  errors from unawaited updates go to `console.error`, as in the monitors store.
- `pauseAutoUpdate()`/`resumeAutoUpdate()`: as the monitors store (resume refreshes first; no-op
  before init, while polling, or disposed). `dispose()`: stops polling, aborts in-flight work;
  nothing writes state afterwards.

- [ ] **Step 1: Write the failing tests** (fake `setInterval`/`clearInterval`/`Date`,
  `vi.setSystemTime`; fixture rows with `type: "cimis"`, `device: "CIMIS Weather Station"`, and a
  catalog whose weather dataset has `monitor_types: ["cimis"]`):
  - `"loads the default reading, temperature, with the weather dataset"`: `getMonitors` called
    with `("temperature", { dataset: "weather" }, { signal })`; features carry `value`,
    `timestamp`, `isActive`, `device`, `reading: "temperature"`; `dataSource.scale` equals
    `{ dataset: "weather", entryType: "temperature" }`; `status` ready; `initialized` true.
  - `it.each(["humidity", "dewpoint"])` the same entry-type mapping.
  - `"wind joins speed and direction by station"`: three stations: both rows (direction 270 →
    `direction: 270`), speed only (→ `null`), direction row inactive (→ `null`); `scale.entryType`
    `"windspeed"`; a direction of `""` → `null`.
  - `"precipitation sums today's Pacific row"`: system time `2026-12-15T07:30:00Z` (23:30 Dec 14
    PST); a row `2026-12-14T00:00:00-08:00` with `sum: 0.15` → `0.15`; a station whose only row is
    `2026-12-13T00:00:00-08:00` and that reported today → `0`; one that last reported
    `2026-12-13T23:00:00-08:00` → `null`; `getMonitorSummariesBulkDailyOpen` called with
    `{ entryType: "precipitation", type: ["cimis"] }`.
  - `"keeps a zero reading as 0"`: temperature `"0"` → `value: 0`.
  - `"a reading change blanks, refetches at once and cancels the old request"`: after init,
    `setReading("wind")` → features `null`, status loading, the temperature request's signal
    aborted, wind fetched; scale object changes.
  - Review Focus 1: `"rapid changes show only the last reading"`: temperature → wind → humidity
    with deferred responses resolved in reverse order; final features are humidity's and no wind
    features were ever set (record `dataSource.features` after each flush).
  - `"polls every 10 minutes by default and with pollIntervalMs"`; `"pause stops and resume
    refreshes then polls"`.
  - Review Focus 5: `"a change while paused fetches once and stays paused"`; `"dispose mid-request
    writes nothing and leaves no timer"`.
  - `"an aborted caller rejects with its reason; the run continues for an unsignalled caller"`
    and `"the run is cancelled when every signalled caller aborts"`.
  - `"a failed poll keeps the shown stations"`.
- [ ] **Step 2:** `npx vitest run --project client tests/client/stores/weather-stations-store.test.ts`
  → fails (module not found).
- [ ] **Step 3: Implement** the store and the `stores/index.ts` exports.
- [ ] **Step 4:** Re-run the file → passes. `npm run check` → 0 errors.
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle` (the store stays engine-free),
  then `git add src/lib/stores tests/client/stores/weather-stations-store.test.ts && git commit -m
  "feat: weather stations store"`

---

### Task 4: The old-server guard

Against today's server `?dataset=` is ignored and `monitors/weather/meta/` is a 404. This task
makes the store never show air monitors as stations, report unavailable, and recover.

**Files:**
- Modify: `src/lib/stores/weather-stations-store.svelte.ts`
- Test: `tests/client/stores/weather-stations-old-server.test.ts` (its own file, per the spec)

**Interfaces:**
- Consumes: Task 3's store.
- Produces: `status` `{ state: "unavailable", reason: "weather-data" }` (no `message`: the preset
  adds the text, Task 6). After an unavailable state, the next successful load sets a **new**
  `ScaleRef` object for the reading, so scale resolvers that cached `"unavailable"` resolve again.

Rules:
- Each load also awaits `getWeatherMeta({ signal })` (memoized per store, forgotten on failure) and
  requires its `scales` to hold the reading's entry type.
- Only features whose `type` is in the catalog's weather `monitor_types` are kept. A catalog with
  no weather dataset, or `monitor_types` null or empty, keeps nothing.
- A load that fails (network error, non-2xx, catalog or weather meta failing) or keeps no features,
  with nothing shown: features `null`, status unavailable, the error to `console.error`. `init()`
  resolves after its first load whether it succeeded or not (only a caller's abort rejects),
  `initialized` turns true, and polling starts, so a later poll can recover.

- [ ] **Step 1: Write the failing tests:**
  - `"PurpleAir rows from a server that ignores ?dataset= give no features"`: `getMonitors`
    resolves rows with `type: "purpleair"` → `features` null, status unavailable `weather-data`,
    `init()` resolved.
  - `"a catalog without weather monitor_types keeps nothing"`: `monitor_types: null` → unavailable.
  - `"a 404 from monitors/weather/meta/ is unavailable, and a later poll recovers"`:
    `getWeatherMeta` rejects with an error carrying `status: 404` → unavailable, no features; then
    resolves; advance `pollIntervalMs` → features present, status ready, `dataSource.scale` is a new
    object equal to the old.
  - `"a network error is unavailable, and a later poll recovers"`: `getMonitors` rejects with
    `TypeError("Failed to fetch")` once.
  - `"init never rejects for a failed load; an aborted caller still rejects"`.
  - `"a failed poll after stations were shown keeps them"` (unchanged from Task 3, kept here as the
    contrast).
- [ ] **Step 2:** Run the file in the client project → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run this file and Task 3's file → both pass.
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then `git add
  src/lib/stores/weather-stations-store.svelte.ts
  tests/client/stores/weather-stations-old-server.test.ts && git commit -m "feat: keep only weather
  stations and report an unavailable weather server"`

---

### Task 5: `pointsPlugin` `label` and `rotate`, and the scale in `icon.category`

**Files:**
- Modify: `src/lib/plugins/points.svelte.ts`
- Test: `tests/client/plugins/points.test.ts` (fake GL; evaluate expressions with
  `createExpression`, as `tests/client/presets/monitors.test.ts`'s `evaluate` does)

**Interfaces:**
- Produces, on `PointsOptions<P>`:
  - `icon.category(props: P, scale: Scale | null): string`: the resolved scale is passed (null
    while it resolves or when unavailable); existing one-argument categories are unaffected.
  - `label?: { property: string; format?(value: number, env: PointsTooltipEnv, props: P): string;
    beside?(props: P): [number, number] | null }`: text per feature from `props[property]`
    (`numericValue`); default text `formatValue(value, env.precision, env.format)`. No label for a
    muted feature or one without a numeric value. `beside` gives a `text-offset` in ems and draws
    that feature's text off the marker: `theme.foreground` with a 1.5px `theme.countMarkerText`
    halo; otherwise the text is on the marker in black or white by level
    (`readableTextExpression(scale, "value", theme.neutral)`). Works with `icon` or circles;
    throws `"map-sdk: label and count both draw text"` with `count`.
  - `rotate?: { property: string; offset?: number }`: icons only (throws `"map-sdk: rotate needs
    icon markers"` without `icon`); `icon-rotate` is `props[property] + offset` when the property
    is a number, else `0`; `icon-rotation-alignment: "map"`.
- Implementation notes: `groupData` adds `mapsdk:label`, `mapsdk:labelOffset` (`[0, 0]` unless
  `beside`) and `mapsdk:labelBeside` from `tooltipEnv()`; the data effect also reads
  `scales.precision()` when `label` is set, so the text follows the precision once it loads. The
  label layer (local `label`, or `label:<group>`) goes after the points and before `selected`:
  `symbol`, filter unclustered and `["!=", ["get", "mapsdk:label"], ""]`, `text-font: ["Roboto
  Bold", "Noto Sans Bold"]` (the basemap's, `docs/working-notes.md`), `text-size: 11`,
  `text-allow-overlap` and `text-ignore-placement` true, the sort key as the points; never
  interactive.

- [ ] **Step 1: Write the failing tests:**
  - `"a plugin without label or rotate adds the same layers as before"`: for an icon plugin and a
    circle plugin, the added layer ids are exactly today's (`points`, `selected`) and the point
    layer's layout keys are exactly today's set (no `icon-rotate`, no `text-field`).
  - `"label draws the formatted value above the icons"`: layer order `points`, `label`,
    `selected`; `text-field` reads `mapsdk:label`; default text at the precision (`12.3` at
    precision 1 → `"12.3"`); `format` receives `(value, env, props)`.
  - `"label text is black or white by the level colour, and foreground with a halo beside"`:
    evaluate `text-color`/`text-halo-width` for an on-marker and a `beside` feature.
  - `"no label for muted features or features without a numeric value; zero is labelled"`:
    `value: null` and muted → `""`; `value: 0` → `"0"`.
  - `"label follows the display precision once it loads"`: precision 0 then 2 → text `"0"` then
    `"0.15"` for `0.15`.
  - `"rotate turns icons by the property plus offset, map-aligned"`: evaluate with `direction: 90,
    offset 180` → `270`; missing property → `0`; `"90"` (a string) → `0`.
  - `"category gets the resolved scale, null while it resolves"`.
  - `"rotate without icon and label with count throw"`.
- [ ] **Step 2:** `npx vitest run --project client tests/client/plugins/points.test.ts` → the new
  tests fail; the existing ones pass.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `tests/client/plugins/points.test.ts`, `tests/client/presets/monitors.test.ts`,
  `tests/client/presets/schools.test.ts`, `tests/client/presets/collocation.test.ts`,
  `tests/client/presets/hms.test.ts` → all pass (hosts that set neither option unchanged).
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then `git add
  src/lib/plugins/points.svelte.ts tests/client/plugins/points.test.ts && git commit -m "feat:
  pointsPlugin label and rotate options"`

---

### Task 6: `WeatherStationTooltip`, the compass, and their message keys

**Files:**
- Create: `src/lib/presets/WeatherStationTooltip.svelte`, `src/lib/presets/wind-direction.ts`
- Modify: `src/lib/data/messages/en.json`
- Test: `tests/unit/presets/wind-direction.test.ts`,
  `tests/browser/weather-station-tooltip.browser.test.ts`

**Interfaces:**
- Consumes: `MonitorReadingBox` (unchanged), `formatValue`, `levelFor`/`NO_LEVEL`,
  `WeatherStationProperties`.
- Produces: `compassPoint(degrees: number): CompassPoint`, `type CompassPoint = "n" | "ne" | "e" |
  "se" | "s" | "sw" | "w" | "nw"` (45° sectors centred on north; any finite degrees, wrapped).
  `WeatherStationTooltip` props: `{ item: FeatureListItem; station: WeatherStationProperties;
  scale: Scale | null; messages: MessageProvider; format: FormatProvider }`.
- New keys (exact copy):
  `"mapsdk_weather_value": "{value} {units} · {level}"`,
  `"mapsdk_weather_value_no_level": "{value} {units}"`,
  `"mapsdk_weather_as_of": "as of {time}"`,
  `"mapsdk_weather_today_since_midnight": "Today since midnight · as of {time}"`,
  `"mapsdk_weather_no_recent_reading": "No recent reading"`,
  `"mapsdk_weather_last_reading": "Last reading {time}"`,
  `"mapsdk_weather_wind_from_n": "{speed} {units} from the north"` and `_ne` "northeast", `_e`
  "east", `_se` "southeast", `_s` "south", `_sw` "southwest", `_w` "west", `_nw` "northwest" (same
  pattern).

Tooltip content, in `MonitorReadingBox`: `color` the level colour (active with a level only);
`header` the station name; `subheading` `station.device`. Active with a value: `value`
`mapsdk_weather_value` (value at `item.precision`, units from the scale, level label) or `_no_level`,
`large`. Figure: precipitation `mapsdk_weather_today_since_midnight`; wind with a direction and a
level other than `calm`: `mapsdk_weather_wind_from_<point>` (speed at `item.precision`), and the
`as of` line under the box; otherwise `mapsdk_weather_as_of`. Active with no value:
`mapsdk_no_reading`, not large, figure `as of`. Inactive: `mapsdk_weather_no_recent_reading`, not
large, neutral box, figure `mapsdk_weather_last_reading` (left out without a timestamp). `{time}` is
`format.dateTime`, with `mapsdk_time_with_zone` when `format.zoneLabel()` gives one (as
`MonitorTooltip`).

- [ ] **Step 1: Write the failing tests.**
  - `wind-direction.test.ts`: `0`, `360`, `359`, `-10` → `"n"`; `22.4` → `"n"`; `22.5` → `"ne"`;
    `180` → `"s"`; `270` → `"w"`; `315` → `"nw"`.
  - `weather-station-tooltip.browser.test.ts` (render with `createDefaultFormat("America/
    Los_Angeles")` and `defaultMessages`, Task 2's fixture scales):
    `"temperature: name, value with units and level, as of, device"` → texts `"Fresno State"`,
    `"72.4 °F · Mild"`, `"as of 4:00 pm Monday Dec 14, 2026"`, `"CIMIS Weather Station"`;
    `"zero degrees reads 0.0 °F · Freezing"`;
    `"precipitation: today since midnight"`;
    `"wind: speed from the compass point"` (270° → `"12.6 mph from the west"`);
    `"calm wind or no direction: no direction line"`;
    `"inactive: no recent reading and the last reading time, neutral box"`;
    `"no scale yet: value with units, neutral box"`; and axe on the tooltip root.
- [ ] **Step 2:** `npx vitest run --project unit tests/unit/presets/wind-direction.test.ts` and
  `npx vitest run --project browser tests/browser/weather-station-tooltip.browser.test.ts` → fail.
- [ ] **Step 3: Implement** the compass, the keys, the tooltip.
- [ ] **Step 4:** Re-run both → pass. **`MonitorReadingBox` regression:** `git diff --exit-code
  main -- src/lib/presets/MonitorReadingBox.svelte` exits 0, and `npx vitest run --project browser
  tests/browser/monitor-tooltips.browser.test.ts tests/browser/hms-fire-tooltip.browser.test.ts`
  passes (monitor, cluster, collocation and fire tooltips unchanged).
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then `git add
  src/lib/presets/WeatherStationTooltip.svelte src/lib/presets/wind-direction.ts
  src/lib/data/messages/en.json tests/unit/presets/wind-direction.test.ts
  tests/browser/weather-station-tooltip.browser.test.ts && git commit -m "feat: weather station
  tooltip"`

---

### Task 7: `weatherStationsPlugin`

**Files:**
- Create: `src/lib/presets/weather-stations.svelte.ts` (`.svelte.ts`, not the spec's `.ts`: it
  holds the siting note in `$state`, as `schools.svelte.ts` does)
- Modify: `src/lib/index.ts` (export `weatherStationsPlugin`, `WeatherStationsPluginOptions`,
  `WEATHER_READINGS`, `type WeatherReading`, `type WeatherStationProperties`),
  `src/lib/data/messages/en.json`, `CLAUDE.md` (the colour exception)
- Test: `tests/client/presets/weather-stations.test.ts`, `tests/unit/presets/weather-legend.test.ts`

**Interfaces:**
- Consumes: Task 5's `label`/`rotate`/`category(props, scale)`; Task 6's tooltip; Task 4's
  `weather-data` status; Task 2's `datasetNote`; `MONITOR_INACTIVE_COLOR`, `componentSnippet`,
  `circle` from the existing modules.
- Produces: `weatherStationsPlugin(options: WeatherStationsPluginOptions): MapPlugin` and, exported
  from the module only (not the index), `weatherLegendNote(entryType: string, messages:
  MessageProvider, sitingNote: string | null): string | null` (windspeed → the wind key's text;
  temperature/humidity/dewpoint → `sitingNote`; others → null).
- New keys: `"mapsdk_weather_unavailable": "Weather station data isn't available right now"`,
  `"mapsdk_weather_legend_wind_note": "Arrows point the way the wind is blowing."`,
  `"mapsdk_weather_marker_temperature": "{value}°"`, `"mapsdk_weather_marker_dewpoint":
  "{value}°"`, `"mapsdk_weather_marker_humidity": "{value}%"`,
  `"mapsdk_weather_marker_precipitation": "{value}″"` (wind's marker text is the number alone).

The preset is `pointsPlugin` with: `id` default `"weather-stations"`, `selectable: false`,
`tooltipShowsName`, `marksPlaces`, `tooltipOnTouch: true`, no `cluster`, `legendDisplay:
"blocks"`, `legendTitle: "entry-type"`; `icon` with `size: 30`, categories `"round"` and
`"arrow"` (arrow when `reading` is wind, `direction` is a number and the value's level key is not
`calm`), `draw` round → `circle(color, 2)`, arrow → a private north-pointing arrow SVG (24 viewBox,
2px darker stroke as `icons.ts`'s `strokeFor` does); `muted: !isActive`, `mutedColor:
MONITOR_INACTIVE_COLOR`; `rotate: { property: "direction", offset: 180 }`; `label: { property:
"value", format, beside }` where `format` rounds to a whole number (`Math.round(v) || 0`, so no
"−0") through `mapsdk_weather_marker_<reading>` for temperature, dewpoint and humidity, uses
`env.precision` for precipitation, and the whole number alone for wind; `beside` gives `[1.6, 0]`
for arrows, null otherwise. The tooltip mounts `WeatherStationTooltip` through `componentSnippet`.
`legend()` wraps the inner one: an `unavailable` status gets `message:
messages("mapsdk_weather_unavailable")` (the store's `weather-data` and the resolver's `scale`
alike); a scale section gets `note` (a raw snippet setting its element's `textContent`) when
`weatherLegendNote` gives text. `setup` wraps the inner one to keep the providers and run a
`ctx.effect` that asks `metadata.datasetNote?.("weather", entryType)` per entry type into `$state`
(skipped when the provider lacks it; aborted on change).

- [ ] **Step 1: Write the failing tests.**
  - `weather-legend.test.ts`: windspeed → `"Arrows point the way the wind is blowing."`;
    temperature with a note → the note; temperature with `null` → null; precipitation → null.
  - `weather-stations.test.ts` (fake GL, `TestSource<WeatherStationProperties>` with a weather
    `ScaleRef` and a fake provider resolving Task 2's fixture scales):
    `"plugin flags: id, not selectable, no clusters, tooltip on touch, marks places"`;
    `"inactive stations are muted #969696 and unlabelled"`;
    `"arrows for wind with a direction, rotated direction + 180; circles when calm or without a
    direction"`;
    `"marker text per reading"`: 72.4 °F → `"72°"`, 0 → `"0°"`, −0.3 → `"0°"`, 45 % → `"45%"`,
    0.15 in at precision 2 → `"0.15″"`, 0 in → `"0.00″"`, 12.6 mph → `"13"` with offset `[1.6, 0]`;
    `"legend: blocks titled by the scale label, with the wind note or the siting note"`
    (`note` present for windspeed and temperature, absent for precipitation);
    `"a provider without datasetNote still draws, with no siting note"`;
    `"the store's unavailable status and an unavailable scale both read the weather message, with
    no layers"`; `"a pending scale shows loading"`.
- [ ] **Step 2:** Run both files (unit and client projects) → fail.
- [ ] **Step 3: Implement** the preset, keys and index exports. In `CLAUDE.md`'s fixed-colour
  exceptions, add: "And (2026-12-14) inactive weather stations use the inactive monitors'
  `#969696` (`MONITOR_INACTIVE_COLOR`)."
- [ ] **Step 4:** Re-run both → pass. `npm run check` → 0 errors.
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then `git add
  src/lib/presets/weather-stations.svelte.ts src/lib/index.ts src/lib/data/messages/en.json
  CLAUDE.md tests/client/presets/weather-stations.test.ts tests/unit/presets/weather-legend.test.ts
  && git commit -m "feat: weather stations preset"`

---

### Task 8: `weatherStationsOptions`

**Files:**
- Create: `src/lib/options/weather-stations-options.svelte.ts` (labels resolve into per-map
  `$state`, like `monitors-options.svelte.ts`; `presets.ts` stays plain)
- Modify: `src/lib/index.ts`, `src/lib/data/messages/en.json`
- Test: `tests/client/options/weather-stations-options.test.ts`, `tests/unit/options/values.test.ts`,
  `tests/browser/options-toolbar.browser.test.ts`

**Interfaces:**
- Consumes: `WEATHER_READINGS`, `weatherEntryType`, `MapContext.metadata.entryType`.
- Produces: `weatherStationsOptions(map: MapContext, options?: { key?: string; readingKey?: string;
  icons?: { row?: OptionIcon } & Partial<Record<WeatherReading, OptionIcon>> }): { row:
  OptionCheckbox; defaults: OptionValues }`. Row: `{ kind: "checkbox", id: key, label:
  messages("mapsdk_options_weather_stations"), icon?, children: [{ kind: "radio", id: readingKey,
  choices }] }`, one choice per `WEATHER_READINGS` entry (`value` the reading, `icon?`). Labels:
  the metadata's entry-type label for temperature, humidity, dewpoint and precipitation once
  resolved, else `mapsdk_weather_reading_<reading>`; wind is always
  `mapsdk_weather_reading_wind`. Answers are cached per map (a module `WeakMap<MapContext, ...>`
  of `SvelteMap`s, so two maps never share), requested once, outside the caller's tracking; call it
  in a `$derived`. Defaults `{ [key]: false, [readingKey]: "temperature" }`.
- New keys: `"mapsdk_options_weather_stations": "Weather Stations"`,
  `"mapsdk_weather_reading_temperature": "Temperature"`, `_humidity` "Humidity", `_dewpoint` "Dew
  Point", `_wind` "Wind", `_precipitation` "Precipitation".

- [ ] **Step 1: Write the failing tests.**
  - client: `"a Weather Stations checkbox with one radio child of five readings, in order"`;
    `"fallback labels until the metadata answers, then the scale labels; wind stays Wind"` (a
    provider answering `"Air Temperature"` for temperature: the choice reads it after a flush);
    `"an unavailable answer keeps the fallback"`; `"defaults, custom keys and icons"`;
    `"two maps don't share answers"`.
  - `values.test.ts`: `"reset puts the weather row's defaults back as one change"` (`applyReset`
    with on + wind → changed `["weatherStations", "weatherStations:reading"]`).
  - browser, `options-toolbar.browser.test.ts` (`parkPointer` in its `afterEach` already):
    `"a checkbox with a radio child: wide dropdown and narrow panel"`: in a Layers group, the
    radios are hidden while the row is off; on, five radios are drawn under the row, indented with
    the guide line (as checkbox children are); picking Wind calls `onchange` with
    `["weatherStations:reading"]`; the same in the narrow panel.
- [ ] **Step 2:** Run the three files in their projects → the new tests fail.
- [ ] **Step 3: Implement** (and fix `OptionRows` only if the browser test shows a radio child
  isn't drawn or indented; report what changed).
- [ ] **Step 4:** Re-run → pass; also `npx vitest run --project browser
  tests/browser/options-toolbar-layout.browser.test.ts` passes.
- [ ] **Step 5: Commit.** `npm run format && npm run test:bundle`, then `git add
  src/lib/options src/lib/index.ts src/lib/data/messages/en.json tests/client/options
  tests/unit/options/values.test.ts tests/browser/options-toolbar.browser.test.ts && git commit
  -m "feat: weather stations toolbar row"`

---

### Task 9: Demo row and e2e fixtures

**Files:**
- Modify: `demo/today-options.svelte.ts`, `demo/App.svelte`, `e2e/demo.spec.ts`,
  `e2e/fixtures/meta-datasets.json` (weather: `"monitor_types": ["cimis"]`, `"meta_url":
  "/api/2.0/monitors/weather/meta/"`)
- Create in `e2e/fixtures/`: `monitors-weather-meta.json` (the five scales and the siting note,
  verbatim from the sjvair.com spec, `{ "data": ... }`), `monitors-temperature-current-weather.json`,
  `monitors-windspeed-current-weather.json`, `monitors-winddirection-current-weather.json`,
  `monitors-humidity-current-weather.json`, `monitors-dewpoint-current-weather.json`,
  `monitors-precipitation-current-weather.json`,
  `monitors-precipitation-summaries-daily-open.json` (shape of
  `monitors-pm25-summaries-daily.json`): three CIMIS stations near Fixture Alpha (one inactive),
  `MonitorSerializer` rows with `type: "cimis"`, `device: "CIMIS Weather Station"`,
  `last_active_limit: 14400`.

**Interfaces:**
- Consumes: Tasks 3, 7, 8.
- Produces: `fixtureName` appends `-<dataset>` when the URL has `?dataset=` (so
  `monitors/temperature/current/?dataset=weather` → `monitors-temperature-current-weather`). The
  demo's monitor-map setup map gets the row in its Layers group; `apply` turns the plugin on with
  `store.init()`, sets `store.setReading(values["weatherStations:reading"])`, adds it on top (and
  re-adds monitors with `before: "weather-stations"` when it's on), and removes it when off.

- [ ] **Step 1: Write the failing e2e test** `"Weather Stations: the setup map's row shows the
  chosen reading"`: open the toolbar's Layers, check "Weather Stations" → the legend has a
  "Temperature" section and the siting note; choose "Wind" → "Wind Speed" and "Arrows point the
  way the wind is blowing."; the list shows the stations' names; `missing`, `pageErrors` and
  `expressionWarnings` stay empty. And `"the wind legend's blocks fit a phone"`: at a 375×700
  viewport the wind legend section's `scrollWidth <= clientWidth`.
- [ ] **Step 2:** `npx playwright test --project chromium -g "Weather Stations"` → fails (no row).
- [ ] **Step 3: Implement** the fixtures, `fixtureName`, and the demo wiring.
- [ ] **Step 4:** `npx playwright test --project chromium --project firefox` → all pass (WebKit
  runs in CI only).
- [ ] **Step 5: Commit.** `npm run format`, then `git add demo e2e && git commit -m "test: weather
  stations in the demo and e2e"`

---

### Task 10: Docs, version, SDK pin, full checks, PR text

**Files:**
- Modify: `README.md` (a "Weather stations" section after "Schools and child care", with an
  example of the store, plugin and row; `pointsPlugin`'s `label`/`rotate`/`category(props, scale)`
  under "Writing a plugin"; `datasetNote` under "Providers"; "Changes" `### 1.1.0`),
  `tests/unit/readme-examples.test.ts` (the new example), `CLAUDE.md` (Architecture: the store
  under Stores, the preset under Presets, `label`/`rotate` under Plugins, `datasetNote` under Data,
  the row under Options), `DEFERRED.md`, `docs/working-notes.md`, `package.json`,
  `package-lock.json`

- [ ] **Step 1: README "Changes" `### 1.1.0`**, from this repo's side only: the new API (store,
  plugin, row, `pointsPlugin` `label` and `rotate`, `icon.category`'s scale argument,
  `MetadataProvider.datasetNote`, the `weather` dataset in the default provider); "New message
  keys:" listing every key added in Tasks 6–8; "A host that supplies a full message table must add
  these keys."; "Requires `@sjvair/sdk` 5.1.0 or later." (peer `^5.1.0`; 5.1.0 is additive, so a
  host on 5.0 upgrades without code changes); nothing removed. Write the example and add it to
  `readme-examples.test.ts`; `npx vitest run --project unit tests/unit/readme-examples.test.ts` and
  `npm run check` pass.
- [ ] **Step 2: Records.** `DEFERRED.md` under "Layers and data": "**Other CIMIS readings** (soil
  temperature, radiation, ETo). _Deferred 2026-12-14._ Why: not asked for. **Revisit** on
  request." `docs/working-notes.md`: under a new "SDK" heading, how Task 1 tested against an
  unreleased `@sjvair/sdk` (dnt build named `@jsr/sjvair__sdk`, `npm install --no-save
  @sjvair/sdk@file:...`, redo after `npm ci`, never commit it), plus any lesson from Tasks 2–9 that
  cost time. `CLAUDE.md` Architecture entries as listed above.
- [ ] **Step 3: The SDK pin and version.** `npm view @jsr/sjvair__sdk@5.1.0 version
  --registry=https://npm.jsr.io --prefer-online`. If it prints `5.1.0`: set `"version": "1.1.0"`,
  the dev pin `npm:@jsr/sjvair__sdk@5.1.0` and the peer `npm:@jsr/sjvair__sdk@^5.1.0`, run `npm
  install`, and check `npm ls @sjvair/sdk` shows `5.1.0` from the registry and `git diff
  package-lock.json` has no `file:`. If it isn't published yet: make every other step, leave
  `package.json` as it is, and report that the pin waits for the SDK release (the branch isn't
  pushed until then).
- [ ] **Step 4: Full checks**, each reported in plain words: `npm run format`, `npm run lint`,
  `npm run check`, `npm test` (unit, client, browser), `npm run test:bundle`,
  `npm run test:licenses`, `npx playwright test --project chromium --project firefox`, and
  `grep -rn '"cimis"\|#969696' src/lib` shows only `MONITOR_INACTIVE_COLOR` and the existing
  monitors-options constant.
- [ ] **Step 5: Commit.** `git add README.md tests/unit/readme-examples.test.ts CLAUDE.md
  DEFERRED.md docs/working-notes.md package.json package-lock.json && git commit -m "Release 1.1.0
  on @sjvair/sdk 5.1.0: weather stations"` (without the SDK pin: "docs: weather stations").
- [ ] **Step 6: Draft the PR text** into `$SCRATCH/map-sdk-pr.md`, base `main`: what the layer does,
  the new API, the message-key break and SDK requirement (as in "Changes"), the checks run and
  their results, WebKit e2e left to CI, the deferral recorded. No attribution lines.
- [ ] **Step 7: Stop and ask the user before pushing the branch** (and before opening the PR).
  In the same message, say that `DEFERRED.md`'s "Before 1.1" entries fall due with 1.1.0 and ask
  whether to do, re-date or drop them; and, if Step 3 found 5.1.0 unpublished, that the pin is
  still to do.
