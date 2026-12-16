# Spray Notices Layer (map-sdk 1.4.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A spray-notices preset in map-sdk: store, badge markers with a count chip, card, legend and toolbar row, released as 1.4.0.

**Architecture:** `createSprayNoticesStore` (`./stores`) fetches `getActivePesticideNotices()` and `getPesticidesMeta()`, groups notices per section and keeps each notice's state by a single next-transition timer. `sprayNoticesPlugin` draws the groups with `pointsPlugin` (badge icon, a new opt-in `countChip`, clusters), `SprayNoticeTooltip` shows them, and `sprayNoticesOptions` gives the row. Two small, opt-in core additions: a short date format and a note/units line on `symbols` legends.

**Tech Stack:** Svelte 5 runes, TypeScript, MapLibre via `@maptiler/sdk` ~4.2.0, `@sjvair/sdk` 5.1.0, Vitest (unit / client / browser), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-16-spray-notices-layer-design.md`. monitor-map's plan (`../monitor-map/.worktrees/pesticide-sprays/docs/superpowers/plans/2026-12-16-pesticide-sprays-row.md`) follows this one.

## Global Constraints

- Work in `/home/alex/workspace/sjvair/map-sdk/.worktrees/spray-notices`, branch `feature/spray-notices`. **Never push without the user's yes.** Commits carry no AI attribution.
- Every UI string is a `mapsdk_*` key in `src/lib/data/messages/en.json`; no concatenated sentences; plural forms as the existing keys do them.
- Labels, the colour, the source and the explainer come from the server (`scales["spray-notice"]`, `methods`, `notes.noi_meaning`); nothing hardcoded but the fixed badge colours: white outline and glyph, chip `#ffffff` with `#000000` text.
- Dates and times in America/Los_Angeles through the `format` provider.
- `./stores` and `./data` never reach maplibre or MapTiler (`npm run test:bundle`).
- New `pointsPlugin`, legend and `FormatProvider` members are optional: no existing output changes.
- Lucide `paint-gun` path data (ISC, `@lucide/svelte` 1.75.0+) is copied with its licence notice, as `school-icons.ts` does.
- Refresh interval default `21_600_000` ms (6 h). Card rows max `5`. Plugin id `spray-notices`. Values key `sprayNotices`.
- Run each task's touched spec files; run `npm run check`, `npm run lint`, `npm test`, `npm run test:bundle`, `npm run test:licenses` and the chromium/firefox e2e once at the end.

## Review Focus

- **A laptop that slept for hours:** on wake the tab must not show "Upcoming" for notices that started, or notices whose window ended. Covered in Task 3 (`visibilitychange` recomputes states and refetches when the interval passed).
- **Notices already expired when fetched** (scheduled 4+ days ago but returned by a cached answer): dropped at load, not drawn until the first timer. Task 3.
- **A transition further away than `setTimeout`'s limit (2^31−1 ms) or none at all:** no overflowed timer firing at once in a loop. Task 3.
- **The 2,000-notice 400 ("bbox too large")** or any non-2xx: unavailable with the "couldn't be loaded" message, never an empty "No spray notices right now". Task 3 and Task 6.
- **Crowded section summary:** the same chemical across several summarised notices appears once; method counts sum to the summarised count. Task 6.

---

### Task 1: Short date formats

**Files:**
- Modify: `src/lib/data/format.ts`
- Test: `tests/unit/data/format.test.ts` (create if absent; follow the existing format spec if there is one)

**Interfaces:**
- Produces: `FormatProvider.shortDateTime?(value: Date | string): string` → `"Mon Dec 14, 7:30 am"`; `FormatProvider.shortDate?(value: Date | string): string` → `"Dec 13"`. Both optional on the interface; `createDefaultFormat()` implements both. Also export `shortDateTimeOf(format: FormatProvider, v)` and `shortDateOf(format, v)` in the same file, falling back to `format.dateTime(v)` when the method is missing.

- [ ] **Step 1: Write the failing tests**

```ts
const f = createDefaultFormat("America/Los_Angeles");
expect(f.shortDateTime!("2026-12-14T15:30:00Z")).toBe("Mon Dec 14, 7:30 am");
expect(f.shortDate!("2026-12-13T15:00:00Z")).toBe("Dec 13");
expect(f.shortDateTime!("2026-07-01T07:05:00Z")).toBe("Wed Jul 1, 12:05 am"); // PDT, no zero pad
const host: FormatProvider = { ...f, shortDateTime: undefined, shortDate: undefined };
expect(shortDateTimeOf(host, "2026-12-14T15:30:00Z")).toBe(f.dateTime("2026-12-14T15:30:00Z"));
```

- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/data/format.test.ts`. Expected: fails (no `shortDateTime`).
- [ ] **Step 3: Implement** with `Intl.DateTimeFormat("en-US", { timeZone: PACIFIC, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })` assembled from parts, lower-case day period.
- [ ] **Step 4: Run the spec again.** Expected: passes.
- [ ] **Step 5: Commit** `feat(format): optional short date and date-time`

### Task 2: Spray notice types, scale ref and metadata

**Files:**
- Modify: `src/lib/data/types.ts`, `src/lib/data/metadata.ts`, `src/lib/data/index.ts`
- Create: `src/lib/data/spray-notices.ts`
- Test: `tests/unit/data/metadata.test.ts` (extend)

**Interfaces:**
- Produces (in `data/spray-notices.ts`, exported from `./data`):
  - `SPRAY_NOTICES_DATASET = "pesticide-notices"`, `SPRAY_NOTICE_ENTRY_TYPE = "spray-notice"`, `SPRAY_NOTICES_SCALE: ScaleRef` (one frozen constant).
  - `type SprayNoticeState = "upcoming" | "open"`.
  - `interface SprayNotice` = the SDK's `ActivePesticideNoticeFeature["properties"]` plus `state: SprayNoticeState`.
  - `interface SprayNoticeGroupProperties extends MapFeatureProperties { section: string | null; sectionId: string | null; county: string | null; count: number; notices: SprayNotice[] }` (`value` is the constant `"notice"`, the scale level's `value`).
  - `interface SprayNoticesMeta { methods: Record<string, string>; explainer: { title: string; summary: string; sourceUrl: string } | null }`.
- The default provider adds `"pesticide-notices"` to `SCALE_DATASETS`, backed by a memoized `getPesticidesMeta()`.

- [ ] **Step 1: Write the failing test:** with `getPesticidesMeta` mocked to the production shape (spec, "What the server gives"), `await provider.scale(SPRAY_NOTICES_SCALE)` has `levels[0]` `{ key: "notice", label: "Spray notice", color: "#e64980" }`; `provider.entryType(SPRAY_NOTICES_SCALE)` gives label `"Spray Notices"`; a failing meta gives `"unavailable"`.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/data/metadata.test.ts`. Expected: the new cases fail.
- [ ] **Step 3: Implement** the constants, types and the `SCALE_DATASETS` entry.
- [ ] **Step 4: Run the spec.** Expected: passes, old cases unchanged.
- [ ] **Step 5: Commit** `feat(data): spray notice types and the pesticide-notices scale`

### Task 3: `createSprayNoticesStore`

**Files:**
- Create: `src/lib/stores/spray-notices-store.svelte.ts`
- Modify: `src/lib/stores/index.ts`
- Test: `tests/client/stores/spray-notices-store.test.ts`

**Interfaces:**
- Consumes: Task 2's types; `SignalOptions`, `DISPOSED` and the helpers in `stores/abort.ts`.
- Produces:

```ts
export interface SprayNoticesStoreOptions { refreshIntervalMs?: number; now?: () => number }
export interface SprayNoticesStore {
	init(options?: SignalOptions): Promise<void>;
	pauseAutoUpdate(): void;
	resumeAutoUpdate(): void;
	readonly initialized: boolean;
	readonly status: DataStatus;          // unavailable reason "spray-notices"
	readonly meta: SprayNoticesMeta | null;
	readonly dataSource: DataSource<SprayNoticeGroupProperties>; // scale: SPRAY_NOTICES_SCALE
	dispose(): void;
}
export function createSprayNoticesStore(options?: SprayNoticesStoreOptions): SprayNoticesStore;
```

Rules (spec, "createSprayNoticesStore"): the weather store's init, pause, resume, dispose and abort semantics, copied in shape; one feature per `section_id` (no section: own feature keyed `notice:<id>`), notices sorted by `scheduled_application`, groups sorted by key; notices with null geometry dropped; `refKey = encodeRef({ kind: "feature", id: <group key> })`; `name` left empty (the preset names groups through messages); state recomputed from `now()`; one `setTimeout` to the next start or end across all notices, capped at `2_147_483_647` ms and re-armed on firing; `document.visibilitychange` to visible recomputes and refetches when `refreshIntervalMs` has passed (guard `typeof document`). A failed first load: `unavailable`; a failed refresh keeps features. Pause stops the refresh interval and the transition timer; resume refreshes first, as the weather store does.

- [ ] **Step 1: Write the failing tests** (mock `@sjvair/sdk` as the weather store spec does; fake timers; `now` injected):
  - `groups notices per section, soonest first` — 3 notices, 2 sharing `section_id` → 2 features, `count` 2 and 1, notices ordered.
  - `drops notices without geometry and already-expired notices`.
  - `tags upcoming then open, then removes` — notice at now+1h: state `upcoming`; advance 1h → `open`; advance to `scheduled_end` → gone; its group gone with it.
  - `arms one timer` — `vi.getTimerCount()` is 1 with several notices, and never a 0 ms loop when the next transition is 40 days away.
  - `refreshes every 6 hours, not sooner` — 1 fetch after init; at 5h59m still 1; at 6h, 2.
  - `refetches on becoming visible after the interval` and not before.
  - `failed first load is unavailable (reason spray-notices); a failed refresh keeps the notices`; a 400 response counts as failed.
  - `zero notices is ready with an empty collection`.
  - `paused store does not refresh; resume refreshes once`.
  - `meta`: `methods` map `{ G: "Ground", A: "Air", F: "Field fumigation", O: "Other", none: "Not reported" }` and the explainer.
- [ ] **Step 2: Run** `npx vitest run --project client tests/client/stores/spray-notices-store.test.ts`. Expected: fails (module missing).
- [ ] **Step 3: Implement** the store; export it and its types from `stores/index.ts`.
- [ ] **Step 4: Run the spec.** Expected: passes. Then `npm run test:bundle`: `./stores` still light.
- [ ] **Step 5: Commit** `feat(stores): spray notices store`

### Task 4: `pointsPlugin` `countChip`

**Files:**
- Modify: `src/lib/plugins/points.svelte.ts` (and `points-clusters.ts` only if needed)
- Test: `tests/client/plugins/points-count-chip.test.ts`

**Interfaces:**
- Produces: `PointsOptions.countChip?: { property: string }`. Icon markers only; not with `count` or `label`. For a feature whose property is ≥ 2, a symbol layer above the icons draws the number in `#000000` on a white pill (`#ffffff`, `#000000` 1px edge) at the icon's top-right; below 2 nothing. Muted features get none. The chip's layer follows `zoomRange` and the selection and cluster rules of the icon layer. How the pill is drawn (an image with `icon-text-fit`, or an SVG per digit count) is the builder's call.

- [ ] **Step 1: Write the failing tests** against the fake GL map used by the other plugin specs: with `countChip: { property: "count" }`, a symbol layer exists with a filter on `count >= 2` and `text-field` from `count`; without the option, the plugin's layers are exactly as before (snapshot of layer ids and specs); combining `countChip` with `count` throws a clear error at construction.
- [ ] **Step 2: Run** `npx vitest run --project client tests/client/plugins/points-count-chip.test.ts`. Expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the spec and the existing points specs** (`npx vitest run --project client tests/client/plugins`). Expected: all pass.
- [ ] **Step 5: Commit** `feat(points): opt-in count chip on icon markers`

### Task 5: `symbols` legends take a units line and a note

**Files:**
- Modify: `src/lib/core/plugin.ts`, `src/lib/ui/legend-data.ts`, the Legend component that renders `kind: "symbols"`
- Test: `tests/unit/ui/legend-data.test.ts`, `tests/browser/legend.browser.test.ts` (extend)

**Interfaces:**
- Produces: the `symbols` variant of `LegendData` and `LegendEntry` gain `unitsLine?: string` and `note?: Snippet`, drawn as a scale section draws them (units line under the title, note at the foot).

- [ ] **Step 1: Write the failing tests:** legend data passes both through; the browser legend shows the units line text and the note snippet's text for a symbols entry; a symbols entry without them renders as before.
- [ ] **Step 2: Run** both specs. Expected: new cases fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both specs.** Expected: pass.
- [ ] **Step 5: Commit** `feat(legend): units line and note on symbols legends`

### Task 6: `sprayNoticesPlugin`, badge and card

**Files:**
- Create: `src/lib/presets/spray-icons.ts` (badge and pink bubble SVG, `paint-gun` paths with the ISC notice), `src/lib/presets/spray-notices.svelte.ts`, `src/lib/presets/SprayNoticeTooltip.svelte`, `src/lib/presets/SprayNoticeClusterTooltip.svelte`, `src/lib/presets/spray-summary.ts`
- Modify: `src/lib/data/messages/en.json`, `src/lib/index.ts`
- Test: `tests/unit/presets/spray-summary.test.ts`, `tests/client/presets/spray-notices.test.ts`, `tests/browser/spray-notice-tooltip.browser.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:

```ts
export interface SprayNoticesPluginOptions {
	id?: string;                                   // default "spray-notices"
	source: DataSource<SprayNoticeGroupProperties>; // the store's dataSource
	meta: () => SprayNoticesMeta | null;            // the store's meta, read live
	layerLabel: string;
	cluster?: boolean;                              // monitors' CLUSTER_RADIUS / CLUSTER_MAX_ZOOM
}
export function sprayNoticesPlugin(options: SprayNoticesPluginOptions): MapPlugin;
// spray-summary.ts
export function summarize(notices: SprayNotice[], methods: Record<string, string>, shown = 5):
	{ rows: SprayNotice[]; rest: null | { count: number; first: string; last: string;
	  methods: Array<{ label: string; count: number }>; chemicals: Array<{ name: string; concern: boolean }> } };
```

Plugin settings (spec, "Markers"): `icon` badge 26px in the level colour (neutral without a level); `countChip: { property: "count" }`; `cluster` with `properties: { notices: ["+", ["get", "count"]] }`, pink bubble layers showing `notices`, and `SprayNoticeClusterTooltip` ("{n} spray notices in {m} sections"); `selectable: false`, `tooltipShowsName: true`, `tooltipOnTouch: true`, `marksPlaces: false`; list names and accessible names from messages ("3 spray notices, MDM-T29S-R25E-08, Kern County" and the missing-section/county variants); `legend()` returns a `symbols` entry titled `layerLabel`, one symbol (the badge, label = the scale level's label), `unitsLine` "Numbered: how many notices", `note` = the explainer summary plus "No spray notices right now" when ready and empty; an unavailable status shows "Spray notices couldn't be loaded." (message on the status, as the weather preset sets its own).

Card (spec, "The card"): single form and several form per the mockup; method label `methods[aerial_ground] ?? application_method`; concern = warning glyph plus "of concern"; tags "Window open" / "Upcoming"; foot = the explainer's first sentence and "Source: {scale.source.name}"; rows from `summarize`, summary line "+ {n} more, {first}–{last}: {method counts} · {chemicals}".

- [ ] **Step 1: Write the failing tests:**
  - unit `summarize`: 13 notices → 5 rows, `rest.count` 8; method counts sum to 8, largest first; a chemical on 3 summarised notices appears once, `concern` kept; ≤5 notices → `rest` null.
  - client preset: layers added with the plugin id prefix; `countChip` on `count`; cluster aggregate `notices`; legend entry is `symbols` with the badge, `unitsLine` and the empty note when the source is ready with no features; unavailable status carries the message.
  - browser tooltip: one notice shows "Window open", "Scheduled", "May begin through", "Field fumigation", "23.48 Acres", "K-PAM HL", "of concern" and the source line; several (3) shows 3 rows and no products; 13 shows 5 rows and "+ 8 more"; missing section and county read the variants; an `upcoming` notice reads "Upcoming".
- [ ] **Step 2: Run** the three specs. Expected: fail.
- [ ] **Step 3: Implement**, adding every string to `en.json`; export `sprayNoticesPlugin`, `SprayNoticesPluginOptions` from `index.ts`.
- [ ] **Step 4: Run the three specs, then `npm run check`.** Expected: pass.
- [ ] **Step 5: Commit** `feat(presets): spray notices plugin, badge and card`

### Task 7: `sprayNoticesOptions`

**Files:**
- Create: `src/lib/options/spray-notices-options.ts`
- Modify: `src/lib/index.ts`, `src/lib/data/messages/en.json`
- Test: `tests/unit/options/spray-notices-options.test.ts`

**Interfaces:**
- Produces: `sprayNoticesOptions(options?: { key?: string; icons?: { row?: OptionIcon }; help?: string }): { row: OptionCheckbox; defaults: OptionValues }`, row id = key (default `sprayNotices`), label `mapsdk_spray_notices_row` "Pesticide Sprays", `help` passed through (hosts pass the store's explainer summary), defaults `{ sprayNotices: false }`. No `MapContext` argument: nothing comes from the metadata provider.

- [ ] **Step 1: Write the failing test:** default row and defaults; custom key; icon and help passed through.
- [ ] **Step 2: Run** it. Expected: fails.
- [ ] **Step 3: Implement** and export.
- [ ] **Step 4: Run** it. Expected: passes.
- [ ] **Step 5: Commit** `feat(options): Pesticide Sprays row`

### Task 8: Demo, docs, release prep

**Files:**
- Modify: `demo/App.svelte` (the layer, fed by fixtures when the stack has no notices), `e2e/demo.spec.ts`, `e2e/fixtures/` (a notices fixture), `README.md` (a "Spray notices" section after "Weather stations", "Changes" → "1.4.0" listing new exports and message keys, the note that the dashboard's own notice code could use the preset), `tests/unit/readme-examples.test.ts`, `CLAUDE.md` (architecture lines; the fixed-colour exception for the badge and chip, 2026-12-16), `DEFERRED.md` (the five entries in the spec's "Deferred", dated 2026-12-16), `docs/working-notes.md` (what cost time), `package.json` + lockfile `version` 1.4.0

- [ ] **Step 1: Write the failing e2e:** the demo with the notices fixture routed shows a badge; hovering it shows "Spray notice"; turning the row off removes it.
- [ ] **Step 2: Run** `npx playwright test --project chromium e2e/demo.spec.ts`. Expected: the new case fails.
- [ ] **Step 3: Add the demo layer and the docs; bump to 1.4.0.**
- [ ] **Step 4: Run everything:** `npm run check && npm run lint && npm test && npm run test:bundle && npm run test:licenses && npx playwright test --project chromium --project firefox`. Expected: all pass. Report the exact output.
- [ ] **Step 5: Commit** `chore: 1.4.0` (docs in the same commit or the one before). Then stop: monitor-map tries it through `map-sdk:pack` before anything is pushed. Pushing, the PR, the merge and the release each need the user's yes.
