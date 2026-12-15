# Shapes for context layers: outline style, not pickable, value text, grouped selects

_2026-12-15._ map-sdk **1.2.0**, additive, from branch `feature/hpi` (from `main` after `1.1.2` is
published), one PR into `main` carrying the version bump. No betas. The peer range for
`@sjvair/sdk` stays `^5.1.0`: nothing here needs the SDK's HPI module.

The first host is the dashboard's Map widget, which draws the California Healthy Places Index over
census tracts (its spec: data-dashboard
`docs/superpowers/specs/2026-12-15-hpi-spec-2-portal-and-map-design.md`, "map-sdk additions" and
"Drawing"). Nothing below names HPI: every addition is general.

## Deviations from the requested shape

1. **The view summary has no value text to replace.** `summaryText` (`src/lib/ui/view-summary.ts`)
   counts features per level ("Tracts: 120 Good, 4 No data"); it never composes a value with units.
   `valueText` therefore changes the list row, its accessible name and the generic tooltip, and
   leaves the view summary as it is.
2. **`regionsPlugin` is left as it is; the host uses `shapesPlugin` directly** (requirement 5's
   second option). Why: `regionsPlugin` is documented as "filled by a pollutant's level", defaults
   `selectable: true` and expects an `air-quality` scale ref; tracts shaded by a non-pollutant
   index aren't that. `shapesPlugin` is already exported, takes every option needed (`tooltip`,
   `hoverable`, `listed`, and the three new ones), and the dashboard already builds its pesticide
   layers on it (`UseLayers.svelte`). Passing six more options through would make the preset a
   second copy of `shapesPlugin`. Recorded in `DEFERRED.md` (below).
3. **`valueText` applies only to a feature with a level.** A feature with no level keeps today's
   text (its `detail`, "No data"/`noFigureLabel` or "No level"), as `detail` applies only without
   one. This keeps the two options from competing for the same place.

Everything else is as requested.

## 1. `style: "outline"` on `shapesPlugin`

```ts
interface ShapesOptions<P> {
	/**
	 * `"fill"` (default): today's drawing. `"outline"`: no fill, and each shape's edge in its
	 * level's color at full opacity, whatever the level's own opacity, 2px wide; the legend's
	 * swatches are drawn as that colored outline. Choropleth only (plain mode ignores it).
	 * `outline` and `fillOpacity` are ignored under it.
	 */
	style?: "fill" | "outline";
}
```

Drawing (in `buildLayers`, `src/lib/plugins/shapes.svelte.ts:350`):

- **Fill layer kept, `fill-opacity` 0** (literal, or under a lens `underLens(0)`). It stays so a
  pickable outline shape is hit inside, not only on its 2px edge, as a no-figure outline is today
  (`queryRenderedFeatures` returns fills at opacity 0, `docs/working-notes.md`). Its
  `fill-color` is unchanged.
- **Outline layer always added**, whatever `outline` says:
  - `line-color`: `colorExpression(scale, "value", theme.neutral)`; with `noFigure: "outline"`,
    `theme.foreground` where `noFigShape` (as `outline: "level"` does today).
  - `line-opacity`: `1`; under a lens, `underLens(1)`. No-figure edges are 1 too.
  - `line-width`: `OUTLINE_STYLE_WIDTH` (2) for levelled polygons and for lines (`LINE_WIDTH`, also
    2); with `noFigure: "outline"`, `OUTLINE_WIDTH` (1) where `noFigShape`, so "No data" still
    looks like today's No data edge.
- No `no-figure` layer (the outline layer covers it). `selected` and `check` unchanged.
- `noFigure: "neutral"` (default) under outline style: a no-level shape's edge is in the neutral
  color, as its fill would be.

Legend:

- `LegendData`'s scale member gains `swatch?: "outline"`; `shapesPlugin.legend()` sets it under
  `style: "outline"` (choropleth, in range, scale loaded).
- `LegendSection` (`src/lib/ui/legend-data.ts:15`) gains `swatch?: "outline"`, copied by
  `legendSection`. The `bar` is still built (blocks or gradient as today), so `LegendBarData`'s
  union is unchanged for hosts.
- `shareSections` shares two sections only when their `scaleRef`s are equal **and** their `swatch`
  is equal; an outline section never merges into a fill section of the same scale.
- `LegendBar.svelte` takes `swatch?: "outline"`. With it, it draws the swatch list
  (`ul.mapsdk-legend-items`, as when block labels don't fit), never the contiguous bar or the
  gradient, each swatch a `span.mapsdk-legend-swatch-outline`: 1rem × 0.75rem (the no-figure
  swatch's size), transparent, `border: 2px solid <level color>` (raw `level.color`, not mixed
  over the background, since the line is drawn at full opacity), empty color → `--muted-foreground`.
  Labels and screen-reader thresholds as the list already gives them. `Legend.svelte` passes
  `section.swatch` through.
- Distinct from the "No data" swatch (`.mapsdk-legend-nofigure-swatch`, 1px, `--foreground` via
  `--swatch-outline-color`): 2px, in the level's color, and always beside its level's label, so
  never told apart by color alone.

## 2. `pickable: false` on `shapesPlugin`

```ts
interface ShapesOptions<P> {
	/**
	 * False: the shapes never take a click, a hover, the pointer cursor or `featuresAt`; those go
	 * to whatever is drawn beneath, as if these weren't rendered. Listing, list focus and pinning
	 * from the list, selection by the host, and the legend are unchanged (pass `listed: false` for
	 * a layer that repeats another's features). Default true.
	 */
	pickable?: boolean;
}
```

How picking works today: `InteractionRouter` (`src/lib/core/interactions.svelte.ts`) listens on
the map itself and queries **only registered layers** (`#lookup`, lines 277–345: `byLayer` is
built from `#registrations`; `queryRenderedFeatures(point, { layers: [...byLayer.keys()] })`).
Clicks (`MapContext`'s pick handlers), hover (`#lookup(point, true)` and the own-hover watch at
line 413), the cursor and `featuresAt` (`create-map.svelte.ts:671` → `hitsAt`) all go through
it. A plugin registers through `PluginContext.interactive` (`plugin-host.svelte.ts:450` →
`router.register`); `shapesPlugin` does it once in `buildLayers`
(`shapes.svelte.ts:465–468`: `ctx.interactive(outline ? [fill, outline] : [fill], toHit)`).

So: **with `pickable: false`, `buildLayers` never calls `ctx.interactive`.** Its layers are then
unknown to the router: they're not queried, can't be topmost, can't block, and the feature
beneath (another plugin's registered layer) is the hit. `hoverable` is then moot (nothing
registers). `ctx.hoverOf(id)` for this plugin stays null. No change to `interactions.svelte.ts`,
`plugin.ts` or `create-map.svelte.ts`.

## 3. `valueText(props)` on `shapesPlugin`

```ts
interface ShapesOptions<P> {
	/**
	 * Already-translated text shown in place of a feature's value and units (e.g. "Healthier
	 * than 62% of California tracts"): in its list row, the row's accessible name and the generic
	 * tooltip. Only for a feature with a level; trimmed, and empty or undefined keeps the value.
	 * Sorting by value still uses `value`.
	 */
	valueText?(props: P): string | undefined;
}

interface FeatureListItem {
	/**
	 * Already-translated text in place of the value and units, wherever the item's value is
	 * shown. Ignored when the item has no level. Default: the value and units.
	 */
	valueText?: string;
}
```

Every place a shapes feature's value and units are put together today (origin/main):

| Where | File:line | Change |
| --- | --- | --- |
| The item's value and units are set | `src/lib/plugins/shapes.svelte.ts:285–287` (`features()`) | adds `valueText` when level ≠ `NO_LEVEL` and the trimmed text is non-empty |
| Row accessible name | `src/lib/ui/feature-list.ts:117–145` (`rowLabel`, `mapsdk_list_row` / `_no_units`) | through `shownReading` |
| Visible list row | `src/lib/ui/FeatureList.svelte:348` (`shownValue`) and `:376` (`{value} {units}`) | through `shownReading` |
| Generic tooltip / card body | `src/lib/ui/TooltipItem.svelte:30` and `:37` | through `shownReading` |
| View summary | `src/lib/ui/view-summary.ts:14–51` | none: it shows no values (Deviation 1) |

A plugin's own `tooltip` snippet gets the item (with `valueText`) and its props, and shows what it
likes. `MapTooltip`'s name header and the selection bar show no value.

New helper in `src/lib/ui/feature-list.ts`, the one place value text is chosen (beside
`shownValue`, which stays as is):

```ts
/**
 * The value as shown and its units: the item's `valueText` alone (no units) when it has a level
 * and the text isn't blank, else `shownValue` with `units`; null when neither shows a value.
 */
export function shownReading(
	item: FeatureListItem,
	format: FormatProvider
): { value: string; units: string } | null;
```

`rowLabel` uses it: with `valueText`, `mapsdk_list_row_no_units` (`"{name}, {value}, {level}"`).
**No new message keys.**

## 4. Grouped `select` choices

```ts
interface OptionChoice {
	/**
	 * Already-translated heading this choice sits under in a `select` row: consecutive choices
	 * with the same `group` form one `<optgroup>`, in choice order; a choice without one sits
	 * outside any group. Trimmed; empty means none. Radio rows ignore it.
	 */
	group?: string;
}
```

- Pure helper in `src/lib/options/values.ts`:
  `choiceRuns(choices: readonly OptionChoice[]): Array<{ group: string | null; choices: OptionChoice[] }>`
  (consecutive runs; a group that comes back later after another starts a new run with the same
  label: choice order wins, no reordering).
- `OptionRows.svelte:164–166` renders the runs: a run with a group as `<optgroup label={group}>`
  holding its `<option>`s, a run without one as bare `<option>`s. Keyed by run index. Value,
  `choiceFor`, read-only and the one-change-per-pick behaviour are unchanged.
- Native `<optgroup>` gives the keyboard and screen-reader group names for free (`role="group"`
  with the label as its name). Indenting inside a group isn't possible in a native select; a host
  that wants a field before its indicators puts it first in the group.

## 5. `regionsPlugin`

Unchanged (Deviation 2).

## Hosts that set nothing

No change: `style` defaults to `"fill"` (same layers and paint), `pickable` to true (same
registration), no `valueText` (same text), no `group` (same `<option>` list), no `swatch` (same
legend). `LegendSection`, `LegendData`, `FeatureListItem` and `OptionChoice` only gain optional
fields. No message keys added or removed, nothing removed.

## Non-goals

- `shapesLens` children don't take `style`, `pickable` or `valueText` (no lens host needs them).
- `pointsPlugin` doesn't take `valueText` or `pickable`.
- Grouped radio rows.
- A selectable group heading in a select (native `<optgroup>` labels aren't selectable).

## Deferred (added to `DEFERRED.md` in the same change)

- **`regionsPlugin` doesn't pass `style`, `pickable`, `valueText`, `tooltip`, `hoverable` or
  `listed` through.** _Deferred 2026-12-15 (HPI spec)._ Why: the only host that needs them uses
  `shapesPlugin` directly for a non-pollutant layer. **Revisit when** a host draws pollutant
  regions and wants one of them.
- **Outline swatches carry no outer contrast outline.** _Deferred 2026-12-15 (HPI spec)._ A legend
  outline swatch is a 2px border in the level's color, like the line on the map, with no
  `--swatch-outline` ring; a very light level color reads faintly on a light legend. Why: the one
  outline scale (HPI's least-healthy) is dark. **Revisit when** a host uses `style: "outline"` with
  a light level color.
- **Grouped radio choices.** _Deferred 2026-12-15 (HPI spec)._ `group` is read by `select` rows
  only. **Revisit when** a host wants headings in a radio list.

## Testing

- Client (`tests/client/plugins/shapes.test.ts`): outline-style paint (fill opacity 0, line color,
  opacity 1, width 2 / 1 for no-figure), outline layer present under `outline: "none"`, plain mode
  unchanged, the legend's `swatch`; `pickable: false` registers nothing and a plugin beneath gets
  the hit and the hover; `valueText` on items only with a level, trimmed.
- Unit: `shownReading`/`rowLabel` (`tests/unit/ui/feature-list.test.ts`), `legendSection` and
  `shareSections` with `swatch` (`tests/unit/ui/legend-data.test.ts`), `choiceRuns`
  (`tests/unit/options/values.test.ts`).
- Browser: list row and generic tooltip show `valueText` with no units
  (`feature-list.browser.test.ts`, `tooltip.browser.test.ts`); outline swatch drawn, no bar, axe
  clean (`legend.browser.test.ts`); optgroups in the toolbar select, a pick still one change, axe
  clean (`options-toolbar.browser.test.ts`).
- README examples (`tests/unit/readme-examples.test.ts`): one `shapesPlugin` example with
  `style`, `pickable` and `valueText`, and a grouped select row.
