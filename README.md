# @sjvair/map-sdk

Svelte 5 map components for SJVAir air-quality data, built on the MapTiler SDK. A map is a
`createMap()` context, shown with `<MapView>`, with data drawn by plugins (monitors, region fills,
CalHeatScore, forecast zones, HMS smoke and fire, or your own GeoJSON). It ships a legend, a
feature list, a selection bar, tooltips, and zoom controls, all themed from the host's tokens.

Supported browsers: Chrome/Edge 111+, Safari 16.4+, Firefox 128+. MIT licensed.

## Install

```bash
npm install @sjvair/map-sdk
```

Peer dependencies: `svelte` (^5.57) and `@sjvair/sdk`, which is published to
JSR and installed through npm's JSR registry as an alias:

```json
{
	"dependencies": {
		"@sjvair/sdk": "npm:@jsr/sjvair__sdk@^5.6.0"
	}
}
```

and in the host's `.npmrc` (npm 12 refuses the JSR registry's tarball URLs unless
`allow-remote` lets the root project fetch them):

```ini
@jsr:registry=https://npm.jsr.io
allow-remote=root
```

Tailwind CSS v4 is required in the host. Its stylesheet must scan this package for classes and
import the theme (the path in `@source` is relative to the stylesheet; this one is in `src/`):

```css
@import "tailwindcss";
@source "../node_modules/@sjvair/map-sdk/dist";
@import "@sjvair/map-sdk/theme.css";
```

Without the `@source` line the components are unstyled: their type sizes and spacing are Tailwind
classes in the markup.

MapTiler needs a key: pass it as `config.maptilerKey`. The key is added to each map's own requests,
so two maps can use different keys. The MapTiler SDK also logs an "API key is not set" warning to
the console when the host has not set its global key (`config.apiKey` from `@maptiler/sdk`). That is
only a console message (nothing shows on the map) and can be ignored, or silenced by setting the
global key too. map-sdk leaves the global
key alone on purpose: it is page-wide, so the SDK's telemetry and helpers would use it for every
map on the page, whatever their own keys.

## Theme tokens

Components use only the host's tokens and never assume a `.dark` class; dark mode follows
`prefers-color-scheme` and `[data-theme]`/`.dark` changes on `<html>` (the map re-reads its colors
when they change). A token the host does not define falls back as below. Define the shadcn names
at least; the family tokens are optional.

Standard (no fallback, must exist): `--background`, `--foreground`, `--card`, `--card-foreground`,
`--primary`, `--primary-foreground`, `--muted`, `--muted-foreground`, `--border`, `--ring`,
`--radius`. Read with a fallback: `--popover` (`--background`), `--popover-foreground`
(`--foreground`), `--accent` (`--muted`).

| Family token             | Fallback                     | Used for                                                     |
| ------------------------ | ---------------------------- | ------------------------------------------------------------ |
| `--highlight`            | `--primary`                  | Selection ring, active fills (never text)                    |
| `--highlight-subtle`     | `--muted`                    | Selected-item fill                                           |
| `--highlight-foreground` | `--primary-foreground`       | Text on the selected fill                                    |
| `--card-border`          | `--border`                   | Panel and control borders                                    |
| `--shadow-card`          | `none`                       | Panels and controls                                          |
| `--shadow-lifted`        | `--shadow-card`, then `none` | Raised panels                                                |
| `--radius-control`       | `--radius`                   | Buttons and inputs                                           |
| `--overlay`              | `--background`               | Credits and map overlays                                     |
| `--link`                 | `--primary`                  | Links (credits)                                              |
| `--ring-edge`            | `--background`               | Edge of the focus ring (2px `--ring` outline plus this edge) |
| `--swatch-outline-width` | `1px`                        | Legend swatch outline                                        |
| `--swatch-outline-color` | a mix of `--foreground`      | Legend swatch outline                                        |
| `--motion-duration-fast` | `120ms`                      | Control transitions (0 under reduced motion)                 |
| `--motion-ease-standard` | `ease`                       | Control transitions                                          |
| `--focus-area`           | `#1f2d3d` (fixed)            | The focus area's line, point ring, and label                 |
| `--focus-area-casing`    | `#ffffff` (fixed)            | The casing under them, and the label's halo                  |
| `--focus-area-wash`      | `#ffffff` (fixed)            | The wash outside a focus area                                |
| `--school-marker`        | `#5a6b7b` (fixed)            | School badges and count bubbles                              |
| `--child-care-marker`    | `#15747c` (fixed)            | Child care badges and count bubbles                          |

The focus area's and the school markers' tokens fall back to fixed colors, not to theme tokens:
they're drawn on a basemap, which doesn't follow the page's theme. Set them only to override the
defaults.

`theme.css` exposes the family tokens as Tailwind utilities (`bg-highlight`, `border-card-border`,
`text-link`, `ring-ring-edge`, `shadow-card`, `rounded-control`, `shadow-lifted`).

## A map

```svelte
<script lang="ts">
	import { createMap, Legend, MapView, monitorsPlugin } from "@sjvair/map-sdk";
	import { createMonitorsStore } from "@sjvair/map-sdk/stores";
	import { onDestroy, onMount } from "svelte";

	const store = createMonitorsStore();
	const map = createMap({ config: { maptilerKey: import.meta.env.VITE_MAPTILER_KEY } });
	map.addPlugin(
		monitorsPlugin({ source: store.dataSource, layerLabel: "Monitors", selectable: true }),
		{ selectionMode: "multiple" }
	);

	onMount(() => void store.init("pm25"));
	onDestroy(() => {
		store.dispose();
		map.destroy();
	});
</script>

<MapView {map} class="h-[600px]">
	{#snippet overlays()}
		<Legend {map} />
	{/snippet}
</MapView>
```

`createMap(options)` returns the map's state and services (`MapContext`) with no GL map yet;
`MapView` creates the GL map when it mounts. `MapView` draws the tooltip, selection bar, view
summary, zoom buttons, and the List button with its feature list, and the engine draws the
credits. `featureList={false}` leaves out the List button and its panel, and `selectionBar={false}`
the selection bar. `featureList` also takes options (type `FeatureListOptions`): `position` puts the
button in any corner (`"top-left"`, the default, `"top-right"`, `"bottom-left"`, `"bottom-right"`),
stacked below the controls in that corner (above them in a bottom corner), and the open panel
stops short of the controls and credits at the far end of its side. `reveal: "focus"` shows the
button only while it or its open panel has keyboard focus, and the whole time the panel is open;
otherwise it's visually hidden but stays in the Tab order and the accessibility tree, like a skip
link. monitor-map uses `featureList={{ position: "top-right", reveal: "focus" }}` with
`controls="engine"`. The List button and its open panel are `z-index: 2` inside the map, so a
host's own menus over the map can sit above them. `controls` picks the zoom controls: `"mapsdk"` (default) draws map-sdk's zoom
buttons, `"engine"` the MapTiler SDK's default zoom/compass and locate-me controls (top right, as
monitor-map uses today), and `"none"` none; the credits show in every case. Choose `controls` up
front: changing it after mount recreates the map. `tooltip` is `"pinned"` (default: anchored to the
feature) or `"pointer"` (shown at the pointer, as sjvair.com's map does, and hidden on zoom until
the pointer moves again); a feature focused from the list is always pinned. `card` (default
`false`) pins the reading card on a click or tap: the card takes the pointer, has a Close button,
and closes with Esc, Close, or a click elsewhere on the map; focusing a feature-list row shows the
same card, and Tab from the row reaches it. Esc closes the card of the map that has focus; with
focus nowhere, it closes the page's most recently pinned card. One card shows at a time, and no hover card shows while
one is pinned. Selection and `featureclick` are unchanged: a click still selects as before and
also pins. `map.pinned` is the pinned feature (reactive), and `map.unpin()` closes it.
`map.pin(pluginId, refKey)` pins a listed feature's card from your own code, such as a button on
another card: it replaces the open card, and stays exactly where that card was when that point
lies on the new feature's shape (a section's card swapped for its township's); otherwise it goes
to the feature's point in view, as a click on the feature would place it. Pinning the feature
already pinned changes nothing. It moves no camera and leaves the list focus,
selection and `featureclick` alone, and returns `false`, changing nothing, while `card` is off,
for a plugin not on the map or with `hoverable: false`, or for a feature its plugin doesn't list.
If a click or key inside the card caused the swap (a button on the card), focus moves to the new
card, which is labelled with the feature's name; Close and Esc still return it to where it was
before the card. Only a `pin` made synchronously inside the card's click or key handler counts:
one from elsewhere, or after an `await`, leaves focus where it is. A card kept in place goes to its
feature's point in view once a pan takes that place out of view.
`card={{ actions }}` also puts your buttons in a row at the card's foot: `actions` is a snippet
given a `CardContext` (`pluginId`, `ref`, `refKey`, the listed `item` (or a hover lens's drawn section's, through `itemFor`) or `null`, reactive
`selectable` and `selected`, and `toggle()`, which is `map.togglePick` for that feature). Show
Select/Remove only when `selectable` is true: a fire hotspot, a smoke plume, or a layer in mode
`"none"` can't be selected, and `toggle()` then does nothing. Anything else goes in
the `overlays` snippet, where `getMapContext()` returns the map. `config.basemaps` replaces the
default MapTiler basemaps (build on `defaultBasemaps()`, which `createMap` uses: today's
sjvair.com setup is `defaultBasemaps({ keepPoiLabels: true })`); `config.initialView` and
`config.cooperativeGestures` set the camera and gesture handling (see "Cooperative gestures"
under Camera). `config.projection` (`"mercator"`
by default, or `"globe"`) and `config.space` (`false` by default, or `{ preset: "milkyway" }` for a
space background behind the globe) are passed to MapTiler only when set. `config.telemetry: false`
turns off MapTiler's telemetry (a usage report of the SDK version, API key, and session id, sent
about 2 s after each map is created) before the map is created. It is a page-wide setting in
MapTiler's SDK: once one map turns it off, it stays off for every map on the page. MapTiler's
session id (`mtsid`) stays on either way, since MapTiler bills SDK maps by session (without one,
every tile request counts on its own) and its tile cache needs it. By default (`true`) MapTiler's
own default applies.

Without `createMonitorsStore`, build a `DataSource` yourself (below).

### Hiding the map (the WebGL release)

Browsers cap WebGL contexts. `<MapView {map} active={false} />` releases the map's context, and
`active` back to `true` rebuilds it with the same camera, basemap, selection, and the latest data.
Use it for a map on a hidden tab.

### Plugins and draw order

Plugins draw in the order they were added, later on top. `addPlugin(plugin, { before: "id" })` draws
just below another plugin, and `map.movePlugin(id, { before? })` moves an added plugin and its
layers to the top, or just below the plugin `before` names. A plugin object belongs to one map:
create one per map (adding an object that is set up on another map throws). The presets are
`monitorsPlugin`, `regionsPlugin`, `calHeatScorePlugin`, `forecastZonesPlugin`, `hmsSmokePlugin`,
`hmsFirePlugin`, `collocationSitesPlugin`, and `focusAreaPlugin`; `pointsPlugin` and `shapesPlugin` are the general
ones they are built on. Presets don't fetch: the host supplies a `DataSource`. `monitorsPlugin` is
selectable by default, like the shape presets.

An added plugin is in `map.plugins` (and the legend and selection state) as soon as `addPlugin`
returns. On a map that is already showing, its `setup` runs just after the current code finishes,
so its layers aren't there yet on the next line. Code that must see them uses `await tick()`;
`flushSync()` does not run setup.

Selected points show a highlight ring and check mark by default. `selectedStyle: "enlarge"` on
`pointsPlugin` or `monitorsPlugin` instead draws the selected icon at 1.3x with no ring (icon
points only), as sjvair.com's map does today.

Two `monitorsPlugin` options, both unset by default: `detail(props)` gives a monitor with no
level a short text (e.g. "Not enough data") shown in the list, its accessible name, and the
tooltip where "No level" would be; `figureLabel` names what the figure is (e.g.
"24-hour average") in the tooltip, under the value, in place of the "(1 hour avg)" note, and in a
cluster's tooltip above "(cluster avg)". To name
it in the list too, pass it as `MapView`'s `featureList={{ note }}`, which screen readers hear
once, with the list:

```ts
map.addPlugin(
	monitorsPlugin({
		source: monitors.dataSource,
		layerLabel: "Monitors",
		detail: (props) => (props.value === null ? "Not enough data" : undefined),
		figureLabel: "24-hour average"
	})
);
```

`figureLabel` never reaches the legend. To name the figure there, pass `legendUnits` (and
`legendNote`) to `monitorsPlugin`, as on `pointsPlugin` (below): the line under the section's
title, in place of "(µg/m³)". Unset, the section is as before. With no scale (a `null` source
scale) there is no section, so neither shows. A section shared with a region fill on the same
pollutant shows the line once, for both:

```ts
map.addPlugin(
	monitorsPlugin({
		source: monitors.dataSource,
		layerLabel: "Monitors",
		figureLabel: "Average of daily highest 1-hour averages",
		legendUnits: "ppb · Average of daily highest 1-hour averages"
	})
);
```

`outline` on `shapesPlugin` is `"theme"` (default, a 1px `--foreground` edge), `"level"` (the edge
in each level's color at the fill's opacity; choropleth only), or `"none"` (no outline layer).
`hmsSmokePlugin` uses `"level"`. `hoverable: false` on `shapesPlugin` sets the plugin's
`hoverable` (see [Writing a plugin](#writing-a-plugin)): hovering a shape shows no tooltip and
doesn't hide what is beneath it, while focusing it from the feature list still pins its tooltip.
`hmsSmokePlugin` uses it, so a plume, which can cover much of the map, never pops up a tooltip.

Further options on `shapesPlugin`, all unset by default (a host that sets none sees no change):

- `style: "outline"` (choropleth only) draws no fill: each shape's edge is in its level's color at
  full opacity, and the legend's swatches are drawn as outlines to match. `outline` and
  `fillOpacity` are ignored under it. A shape drawn as an outline is still hit anywhere inside it,
  not only on its edge. A shape with no level gets a 2px neutral edge by default (see `noFigure`),
  so pass only the features you want outlined.
- `legendThresholds: false` (with `legendDisplay: "blocks"`) shows each level's label alone,
  without the "from {value}" threshold text that follows it. Use it when the labels already state
  their range (a label such as "Healthier than 20–40% of California tracts" on a 0–1 scale would
  otherwise read "… from 0.2"). Default `true`; `pointsPlugin` has no such option.
- `pickable: false` registers none of the plugin's layers for input: clicks, hover, the pointer
  cursor and `featuresAt` go to whatever is drawn beneath, as if the layer weren't there. Listing,
  focusing and pinning from the list, selection by the host, and the legend are unchanged; pass
  `listed: false` for a layer that repeats another's features.
- `valueText(props)` returns already-translated text shown in place of a feature's value and
  units: in its list row, the row's accessible name and the generic tooltip (also
  `FeatureListItem.valueText`). It applies only to a feature with a level; trimmed, and empty or
  `undefined` keeps the value. Sorting by value still uses `value`.

`regionsPlugin` doesn't pass them through; use `shapesPlugin`.

```ts
// Shaded layer: listed, hoverable, with its own value text.
map.addPlugin(
	shapesPlugin({
		id: "tract-hpi",
		source: tracts,
		layerLabel: "Healthy Places Index",
		mode: "choropleth",
		valueText: (props) => `Healthier than ${props.value}% of California tracts`
	})
);
// Outline layer: draws the least healthy tracts' edges over it and takes no input.
map.addPlugin(
	shapesPlugin({
		id: "tract-hpi-edge",
		source: leastHealthy,
		layerLabel: "Least healthy tracts",
		mode: "choropleth",
		style: "outline",
		pickable: false,
		listed: false
	})
);
```

`noFigure` on `shapesPlugin` sets how a feature with no figure (no level on the scale, as the
list's "No level") draws in choropleth mode: `"neutral"` (default) fills it in the neutral color
like the rest; `"outline"` draws no fill and a 1px `--foreground` edge, whatever `outline` is (with
`"none"`, a line layer for those features alone), so an empty region doesn't read as a figure. It
is still hovered, clicked and selected like the others. While any shows, the legend section ends
with a "No data" row: an outlined swatch with no fill, and those features read "No data" where
"No level" would be: in the feature list (with the same unfilled swatch), the row's accessible
name ("Fresno, No data"), the tooltip and the view summary. A no-figure LineString keeps its level
line and "No level". `regionsPlugin` passes `noFigure`,
`fillOpacity` (default 0.6) and `outline` (default `"theme"`) through:

```ts
map.addPlugin(regionsPlugin({ source, layerLabel: "Counties", noFigure: "outline" }));
```

Two more options, on `shapesPlugin` and passed through by `regionsPlugin`, both unset by default:
`noFigureLabel` (already-translated text) replaces "No data" for the whole layer under
`noFigure: "outline"`, in every place above, legend row included; `detail(props)` gives a
no-figure feature its reason, beside the label in the row's accessible name and under the
tooltip's and pinned card's chip, given only to a drawn no-figure outline (not while the scale is
loading or unavailable). The visible list row shows the label alone. Both are trimmed,
and empty means unset; `noFigureLabel` is ignored under `"neutral"`, where `detail` stands in for
"No level" as on `pointsPlugin`. A shared legend section takes its first member's
`noFigureLabel` that is set. `regionsPlugin` passes `legendUnits` and `legendNote` through too.

| Where                | Unset           | `noFigureLabel`         | and `detail`                                            |
| -------------------- | --------------- | ----------------------- | ------------------------------------------------------- |
| Legend row, list row | No data         | Not enough data         | Not enough data                                         |
| Accessible name      | Fresno, No data | Fresno, Not enough data | Fresno, Not enough data, Only 3 of 30 days had a figure |
| Tooltip and card     | "No data" chip  | "Not enough data" chip  | the chip, the reason under it                           |
| View summary         | 3 No data       | 3 Not enough data       | 3 Not enough data                                       |

A no-figure feature with a value keeps "Fresno, 5 µg/m³, Not enough data" as its accessible name;
its reason shows in the tooltip and card.

```ts
map.addPlugin(
	regionsPlugin({
		source,
		layerLabel: "Counties",
		noFigure: "outline",
		noFigureLabel: "Not enough data",
		detail: (props) => (props.value === null ? "Only 3 of 30 days had a figure" : undefined)
	})
);
```

```ts
map.addPlugin(
	shapesPlugin({
		id: "plumes",
		source: staticSource(plumes, { dataset: "hms-smoke", entryType: "smoke-density" }),
		layerLabel: "Plumes",
		mode: "choropleth",
		hoverable: false
	})
);
```

`zoomRange: { min?, max? }` on `pointsPlugin` limits every layer it draws (points, clusters,
selection) to camera zooms from `min` (inclusive) up to `max` (exclusive), switching live while
zooming. Two plugins whose ranges meet hand over with no gap, on the globe too.
`shapesPlugin` takes the same `zoomRange`. Out of its range a shapes plugin also lists no
features and gives no legend, so townships below zoom 11 and sections from 11 swap in the list,
the summary and the legend too (`pointsPlugin` keeps listing out of range, as before).

`tooltip(item, props, env)` and `tooltipShowsName` on `shapesPlugin` work as on `pointsPlugin`:
the snippet is the shape's tooltip and pinned card body (`props` are its source properties; `env`,
`ShapesTooltipEnv`, has the providers, the resolved `scale` and `precision`). In a pinned card
(`MapView`'s `card`) its links and buttons work; `card.actions` still adds the host's buttons.

`legendUnits` (already-translated text) and `legendNote` (a `Snippet`) on `shapesPlugin` and
`pointsPlugin` (and `monitorsPlugin` and `regionsPlugin`, which pass them through) add a unit
line under the legend section's title ("lbs per township"), in place of the "(units)" after it,
and host content at the section's foot, below "No data". A shared section takes its first
member's that is set. Without them the section is as before.

`count: { property }` on `pointsPlugin` puts a number on each circle marker (e.g. notices per
section): a count of 1 is a plain dot, 2 or more a larger circle with the number in it, in
black or white, whichever reads better on the level's color (WCAG 1.4.3), with a `--background`
edge (white without it). Clustered, the bubbles sum the
property (a `clusterProperties` sum named `mapsdk:count`, merged with the host's own) and show the
sum the same way, larger, in the scale's first level's color; a host `cluster.layers` still wins.
The list, its accessible names and the generic tooltip are unchanged. Circle markers only: `count`
with `icon` throws. The number is drawn text, so the basemap style needs glyphs.

```ts
map.addPlugin(
	pointsPlugin({
		id: "notices",
		source: notices,
		layerLabel: "Spray notices",
		count: { property: "count" },
		cluster: { radius: 40, maxZoom: 8 }
	})
);
```

### Townships that open into sections: `shapesLens`

`shapesLens({ id, parents, source, block, parentOf, layerLabel, ... })` is a plugin of its own,
added right after a choropleth `shapesPlugin` (the parents, e.g. townships). Hovering a parent
draws its block's children (e.g. its 3×3 neighbourhood as sections) over the parents, which hide
where their children are drawn. `block(refKey)` names the parents of a centre's block (itself
included), `parentOf(props)` a child's parent refKey, and `source` holds the children: the host
fills it for `lens.center` (map-sdk never fetches), and may keep other blocks in it, since only
the current block's children are drawn. Until a parent's children arrive it keeps its fill.
A host that keeps other blocks may already hold a few of a parent's children (edge sections a
neighbouring block's query also returned): `childrenLoaded(parentKey)` says whether it holds all
of them, and a parent hides only once it says so (by default, as soon as one child is drawn).
The lens reads it reactively, so it must read reactive state (a `SvelteSet`, `$state`): a plain
`Set` is asked again only when the children change, and a block marked loaded after its data
arrived would never hide its townships.

- **Hover:** the lens centres on the parent under the pointer, recentres as soon as the pointer is
  over a neighbour's child, and drops 120 ms after the pointer leaves both. A marker of another
  plugin on top (a notice inside the block) doesn't drop it, nor does moving onto the card. Esc
  drops it until the pointer moves to another parent. Hover from touch is ignored.
- **Pinning:** `lens.pin(refKey)` centres and pins it (a township card's "Show square miles", the
  keyboard and touch path); hover then doesn't move it. `lens.release()`, Esc, or the pinned card
  closing or moving outside the block lets it go. A click or tap on a parent opens its card only.
  While a child's card, or a card on another plugin's feature inside the block (a notice), is
  pinned, the lens holds where it is, and it stays held when that card is swapped for the centre
  parent's (`map.pin`, below) for as long as that card is open. Moving through the feature list
  never releases a pinned lens, so keyboard users reach its rows.
- **`lens.center`** and **`lens.pinned`** are reactive. The children are listed (never
  selectable) only while the lens is pinned, but a drawn child's tooltip and card show its
  `tooltip` content either way, and the lens's legend section shows only while
  children are drawn; with the same `ScaleRef` as a zoomed-in sections plugin, they share one.
- Options: `fillOpacity`, `outline`, `noFigure`, `noFigureLabel`, `detail`, `tooltip`,
  `tooltipShowsName`, `legendUnits`, `legendNote` and `legendDisplay`, as on `shapesPlugin`. The
  centre parent gets a 2px `--foreground` outline over its children. It throws when `parents`
  isn't a choropleth `shapesPlugin`.

```ts
const townships = shapesPlugin({
	id: "townships",
	source: townshipSource,
	layerLabel: "Townships",
	mode: "choropleth",
	zoomRange: { max: 11 },
	legendUnits: "lbs per township"
});
const lens = shapesLens({
	id: "lens",
	parents: townships,
	source: lensSource,
	block: (refKey) => neighbourhood(refKey),
	parentOf: (props) => townshipOf(props),
	// The host's loaded blocks (a SvelteSet, so the lens sees each one added): a township is
	// complete once a block that holds it has loaded.
	childrenLoaded: (key) => [...loadedBlocks].some((centre) => neighbourhood(centre).includes(key)),
	layerLabel: "Sections",
	legendUnits: "lbs per section"
});
const sections = shapesPlugin({
	id: "sections",
	source: sectionSource,
	layerLabel: "Sections",
	mode: "choropleth",
	zoomRange: { min: 11 }
});
for (const plugin of [townships, lens, sections]) map.addPlugin(plugin);
```

Under a hover lens the mouse always lands on a section, so a section's card can offer its
township's card through `map.pin`, in place and with the lens held (`MapView`'s `card` actions):

```svelte
{#snippet actions(card: CardContext)}
	{#if card.pluginId === "lens"}
		<button type="button" onclick={() => map.pin("townships", townshipOfSection(card.refKey))}>
			In township
		</button>
	{/if}
{/snippet}
```

`hmsFirePlugin({ id?, source, hotspots?, layerLabel })` draws fires as flame icons sized and
colored by FRP. With `hotspots`, it switches by itself while zooming, as sjvair.com's map does:
`source` (the fire store's `groups`) below zoom 10 and `hotspots` from zoom 10. It stays one
layer: one legend section, one feature list (the groups, so keyboard users reach every fire;
hotspots aren't listed), and tooltips for both. The tooltip is the monitors' reading box: "Fire
(MW)", the power in its level's color, beside the name ("3 fire detections", "1 fire detection"
for a group, "Fire detection" for one detection) and the level ("50–149 MW"); a group of two or
more says "Average". A feature with a `count` (`FireFeatureProperties`, which the fire store's
groups carry) is a group. Fire values are cut off at the display precision, not rounded, in the
tooltip, the list and its accessible names, so 9.96 MW reads "9.9" beside "<10".

`legendDisplay: "gradient" | "blocks"` on `pointsPlugin`, `shapesPlugin` and `shapesLens` sets
how the legend draws a range scale
(default a gradient; `hmsFirePlugin` uses `"blocks"`, labeled with the levels' own labels). A blocks
legend (also every category scale, such as smoke) is one outlined bar of contiguous segments with
each level's label under its segment; long labels wrap. `legendTitle: "layer" | "entry-type"` sets
the legend section's title: `layerLabel` (default) or the entry type's label from the metadata
provider (`monitorsPlugin` uses the latter, so its section reads "PM2.5"; `layerLabel` still names
the layer in the list, selection bar and summary). Plugins whose data sources have the same
`ScaleRef` as their `scale` (the same `dataset` and `entryType`, such as monitors and a region fill
of one pollutant) share one legend section, at the first one's place, titled with the entry type's
label once the metadata gives it. A source with a literal `Scale` never shares: two plugins with
literal scales show two sections, even when the scales are equal. `Legend` takes `order` (`"bottom-first"`,
default, or `"top-first"`) and `framed` (`true`, default, draws its own card; `false` draws no
border, background, padding or fixed width, so a host's own card frames it). The framed legend
and the feature list panel are 21rem wide at most, and never wider than the map less 2rem (the
window less 2rem outside a `MapView`), so they fit a small map on a wide screen. Without a frame,
translucent swatches blend over the nearest ancestor with an opaque background (a see-through
card is skipped), else `--background`; that color is read on mount, when `framed` changes, and on
a theme change, but not when the card changes color through its own class or style.

```svelte
<div class="w-84 rounded-md bg-white shadow">
	<h3>Legend</h3>
	<Legend {map} framed={false} />
</div>
```

`detail?(props)` on `pointsPlugin` gives a feature with no level a short text (such as "Level 2
charger") shown where "No level" would be: in the feature list (plain text, no swatch), the row's
accessible name ("Fresno Station, Level 2 charger"), and the tooltip. A feature with a level
always shows its level. A plugin of your own sets the same `detail` on its `FeatureListItem`s.
`noFigure: true` on a `FeatureListItem` (set by `shapesPlugin` under `noFigure: "outline"`) reads
"No data" there instead (or the item's `noFigureLabel`), with its `detail` beside it in the
accessible name and the tooltip; a level still wins.

`truncateValues: true` on `pointsPlugin` cuts values off at the display precision instead of
rounding them (`truncate` on each `FeatureListItem`), in the list, its accessible names, and the
generic tooltip, so a value never reads as the next level up. `hmsFirePlugin` uses it.

`collocationSitesPlugin({ id?, source, layerLabel })` draws collocation sites as sjvair.com does:
each at its reference monitor, in that monitor's shape and level color (inactive gray, inside
outlined), wrapped in a crosshair of `COLLOCATION_CROSSHAIR_COLOR` (`#4A5FC6`, a fixed color on
every theme). Its tooltip shows the reference and collocated monitors' readings side by side, each
with its time and level. It isn't selectable and adds no legend section (the monitors' scale is
shown by `monitorsPlugin`). Add it before `monitorsPlugin` so it draws under the monitors; its
`hoverPriority` is `Number.MAX_SAFE_INTEGER`, so its tooltip still wins over a monitor drawn above
it (clicks go to the topmost feature).

The monitor marker shapes are exported for your own plugins: `circle`, `square`, and
`triangle(color, borderWidth, borderColor?)` return a 24px SVG, and `withCrosshair(svg, color)`
wraps one in the crosshair (`CROSSHAIR_ICON_SIZE`, 56px, square). Pass the size to
`pointsPlugin`'s `icon.size`.

### The focus area

`focusAreaPlugin({ id?, layerLabel, geometry?, label? })` marks the place a map is about. Add it
first (or `before` the first data plugin), so the data draws over it.

- **An area** (`Polygon` or `MultiPolygon`) gets a two-tone outline (a slate line over a white
  casing) and a white wash over everything outside it. It isn't listed, clicked, or hovered.
- **A place** (`Point`) gets a two-tone ring with `label` beside it. It is one feature-list row
  named by the label (`layerLabel` without one), and clicking the ring (or focusing the row) pins a
  card with the label alone. It's never selectable, and a feature drawn above it (a monitor at the
  same spot) takes the click. The label is drawn on the map's canvas, so screen readers hear the
  row instead. A map with `featureList={false}` should name the place in `MapView`'s `label`.
- **`plugin.set({ geometry, label })`** changes the focus in place; `geometry: null` clears it.
  `plugin.focus` is the current one. Any other geometry type throws, from `set` or the options.
  The focus is kept across `active` off and on, basemap switches, and theme changes.

```ts
const focus = focusAreaPlugin({ layerLabel: "Places" });
map.addPlugin(focus, { before: "monitors" });
focus.set({ geometry: { type: "Point", coordinates: [-119.79, 36.74] }, label: "Your location" });
```

A list item's `noReading: true` (set on the focus point's) shows the item by its name alone: no
value, level, or "No level" in its row, its accessible name, or its card.

### Schools and child care

`schoolsPlugin({ id?, source, layerLabel, types?, zoomRange? })` draws public schools, private
schools, and child care sites as school-house badges: a school glyph in `--school-marker` for both
kinds of school, a baby glyph in `--child-care-marker` for child care. Zoomed out, each kind
gathers into school-house count bubbles; clicking one zooms in. It's never selectable.

- **`source`** is `{ status, features }`, with `features` exactly what `@sjvair/sdk`'s
  `getPesticideLocations` returns, passed through unchanged (a `SchoolsSource`). The preset never
  fetches: the host picks the area (a `bbox`, or a `region`), never a person's own location.
  A plain `{ status: { state: "ready" }, features }` works, as does any `DataSource` holding these
  features. Each feature's properties (`SchoolLocationProperties`, from `./data`):

  | Property                                                              | Used for                                          |
  | --------------------------------------------------------------------- | ------------------------------------------------- |
  | `id`                                                                  | Its ref, `{ kind: "feature", id }`                |
  | `name`                                                                | The list row and card                             |
  | `type`                                                                | `public_school`, `private_school`, `child_care`   |
  | `type_label`                                                          | The type's label until the metadata has one       |
  | `address`, `city`                                                     | The card                                          |
  | `school_district`, `grade_span`                                       | The card                                          |
  | `source`, `external_id`                                               | Not shown: `featureclick`'s `properties` has them |
  | `school_district_id`, `school_district_url`, `enrollment`, `capacity` | Not shown                                         |

  A null, missing, or blank value leaves its card line out.

- **`types`** is the types to draw (an allow-list); all three by default.
- **`zoomRange`**: every zoom by default.
- **Labels:** each type's label comes from the metadata provider's optional
  `locationTypeLabel(type, signal?)` (the default reads `getRegionsMeta`'s `location_types`), then
  the feature's `type_label`, then "Location". The legend has a "School" row (both kinds of
  school share a badge) and a "Child care" row; with a filter that keeps one school type, that
  row has its label.
- **Clicks:** `featureclick` carries the site's own `properties`, so a host can resolve it as a
  place with `getLocationsByCode(source, [external_id])`. Card buttons work as on any card.
- **On the focus point:** when the focus point sits at exactly a site's coordinates (take them
  from the feature itself), the site's badge stays inside the focus ring and takes the click, and
  the focus point's own list row is left out while the badge is drawn, so the place is listed
  once. Inside a count bubble, it isn't drawn on its own, so the row is back until it splits.

```ts
const schools = schoolsPlugin({
	source: { status: { state: "ready" }, features: await getPesticideLocations({ region }) },
	layerLabel: "Schools and child care",
	types: ["public_school", "private_school"]
});
map.addPlugin(schools, { before: "monitors" });
map.on("featureclick", (e) => {
	if (e.pluginId === "schools") console.log(e.properties?.external_id);
});
```

The badges' glyphs are Lucide's `school` and `baby` icons (lucide.dev, ISC license).

### Weather stations

`weatherStationsPlugin({ id?, source, layerLabel })` draws the SJVAir network's weather stations
(`@sjvair/sdk` 5.1.0's `weather` dataset), coloured by one reading at a time: temperature, humidity,
dew point, wind or precipitation. Each marker carries the value as text, wind's as an arrow that
points the way the wind blows with its speed beside it. A station with no recent reading is drawn
in the inactive grey. The stations are listed and have a tooltip laid out as a monitor's: the
reading's name, value and units in the level-coloured box, and beside it when it was read, the
station's name, the level, for wind the compass direction and for precipitation "Since midnight",
and how long ago. They are never selectable. Scales, levels, units and
the siting note all come from the metadata provider (the default reads `getWeatherMeta`).

- **`createWeatherStationsStore({ pollIntervalMs? })`** (from `@sjvair/map-sdk/stores`) loads the
  stations and the chosen reading's latest values, polling every 10 minutes by default. It has
  the monitors store's `init({ signal? })`, `pauseAutoUpdate()`, `resumeAutoUpdate()`, `status`,
  `initialized`, `dataSource` and `dispose()`, plus `reading` and `setReading(reading)`.
  `setReading` blanks the markers at once, so they never show the previous reading's numbers, and
  fetches the new one. A failed load, or a server with no weather stations, leaves the status
  `{ state: "unavailable", reason: "weather-data" }` and the legend says so; polling tries again. A
  `pauseAutoUpdate()` during the first load holds: the load finishes, but polling waits for
  `resumeAutoUpdate()`.
- **`WEATHER_READINGS`** is `["temperature", "humidity", "dewpoint", "wind", "precipitation"]`
  (`WeatherReading`).
- **`weatherStationsOptions(map, { key?, readingKey?, icons? })`** gives the toolbar row, a checkbox
  (`weatherStations`, off by default) with a radio child choosing the reading
  (`weatherStations:reading`, `"temperature"` by default), and the `defaults` for both keys. Call it
  in a `$derived`, like `monitorsOptions(...).groups()`.
- **`WEATHER_DATASET`** (`"weather"`, the catalog dataset id) and **`weatherEntryType(reading)`**
  (the entry type a reading is stored under: `"windspeed"` for wind, else the reading itself) come
  from `@sjvair/map-sdk/data`, for a host building a `ScaleRef` or asking the metadata provider.

```ts
import { createMap, weatherStationsOptions, weatherStationsPlugin } from "@sjvair/map-sdk";
import { createWeatherStationsStore } from "@sjvair/map-sdk/stores";

const map = createMap({ config: { maptilerKey: "…" } });
const weather = createWeatherStationsStore();
await weather.init();
map.addPlugin(
	weatherStationsPlugin({ source: weather.dataSource, layerLabel: "Weather stations" })
);

// Layers group: values["weatherStations"] shows it, values["weatherStations:reading"] picks it.
const { row, defaults } = weatherStationsOptions(map);
// onchange: weather.setReading(String(values["weatherStations:reading"]) as WeatherReading)
// and, when the row is turned off, weather.pauseAutoUpdate(); back on, weather.resumeAutoUpdate().
```

### Spray notices

`sprayNoticesPlugin({ id?, source, meta, layerLabel, cluster? })` draws the SprayDays notices of
intent that are open or coming up: a grower's notice that they plan to apply a California-restricted
pesticide in a square-mile section. Each section with notices gets one badge (a rounded square in
the scale's colour with Lucide's paint gun glyph) at the section's centre, which is not the field,
and a count chip when it holds more than one notice. With `cluster`, sections gather into bubbles
at the monitors' radius and zoom that sum their notices ("12 spray notices in 5 sections").

The hover (and tap) card names the county and section and lists the notices, each tagged "Window
open" or "Upcoming": one notice in full (scheduled time, how long it may begin, method, amount,
products, chemicals with those of concern marked), or up to five compact rows and a summary line
for the rest. Its foot has the source (the explainer is in the legend). Sections are listed
one row each, the count in the name ("2 spray notices, MDM-T20S-R18E-14, Fresno County"); they are
never selectable and mark no places. The legend shows the layer's title and one badge row reading
"Numbered: how many notices", then the explainer's summary, "No spray notices right now" when there are none, and
"Spray notices couldn't be loaded." when the store can't get them. The colour, labels, method
names, source and explainer all come from the server; times are Pacific through the `format`
provider. The plugin id is `spray-notices` by default.

- **`createSprayNoticesStore({ refreshIntervalMs?, now? })`** (from `@sjvair/map-sdk/stores`) loads
  every notice scheduled from four days ago on (`@sjvair/sdk`'s `getActivePesticideNotices()`) and
  the pesticides meta (`getPesticidesMeta()`), then refetches every 6 hours by default (the server
  imports once a day), and on a return to the tab once the interval has passed. It has the weather
  stations store's `init({ signal? })`, `pauseAutoUpdate()`, `resumeAutoUpdate()`, `status`,
  `initialized`, `dataSource` and `dispose()`, plus `meta` (method labels by code and the explainer,
  `SprayNoticesMeta`, or null; the notices never wait for it, and a failed meta is asked for again
  a minute later, on the next refresh and on a return to the tab). Each notice's state follows the
  clock with no request: "upcoming" before its scheduled time, "open" until its window ends, then
  it drops off; one timer waits for the next change. A failed load (including the server's
  2,000-notice cap) is `{ state: "unavailable", reason: "spray-notices", retry }` and the next refresh
  tries again; a failed refresh keeps the notices it had. No notices is `ready` with an empty
  collection.
- **`sprayNoticesOptions(map, { key?, icons? })`** gives the toolbar row, a "Pesticide Sprays"
  checkbox (`sprayNotices`, off by default), and its `defaults`. The host brings the icon.
- **`SPRAY_NOTICES_SCALE`** (`{ dataset: "pesticide-notices", entryType: "spray-notice" }`),
  **`SPRAY_NOTICES_DATASET`** and **`SPRAY_NOTICE_ENTRY_TYPE`** come from `@sjvair/map-sdk/data`;
  the default metadata provider resolves that ref to the server's `spray-notice` scale.

Each feature of the store's `dataSource` is a section (`SprayNoticeGroupProperties`):

| Property            | Holds                                                                     |
| ------------------- | ------------------------------------------------------------------------- |
| `refKey`            | `{ kind: "feature", id }`: the section's id, or `notice:<id>` without one |
| `name`              | Empty in the store; the plugin names it through the map's messages        |
| `value`             | `"notice"`, the scale's one level                                         |
| `section`, `county` | The MTRS section and the county name, or null                             |
| `sectionId`         | The section's id, or null                                                 |
| `count`             | How many notices                                                          |
| `notices`           | The server's notice properties, soonest first, each with its `state`      |

`featureclick` carries these properties. A notice with no point is left out.

```ts
import { createMap, sprayNoticesOptions, sprayNoticesPlugin } from "@sjvair/map-sdk";
import { createSprayNoticesStore } from "@sjvair/map-sdk/stores";

const map = createMap({ config: { maptilerKey: "…" } });
const notices = createSprayNoticesStore();
// On the row's first turn-on:
await notices.init();
map.addPlugin(
	sprayNoticesPlugin({
		source: notices.dataSource,
		meta: () => notices.meta,
		layerLabel: map.messages("mapsdk_spray_notices_row"),
		cluster: true
	}),
	{ before: "monitors" }
);

// Layers group: values["sprayNotices"] shows it.
const { row, defaults } = sprayNoticesOptions(map);
// Off: notices.pauseAutoUpdate() and remove the plugin; back on: notices.resumeAutoUpdate().
```

The badge's glyph is Lucide's `paint-gun` icon (lucide.dev, ISC license). The data-dashboard's
Map widget draws the same notices with its own code; this preset can draw them there too.

### Methane plumes

`methanePlumesPlugin({ id?, source, meta, layerLabel, tooltipOnTouch?, showsTooltip? })` draws Carbon Mapper's
methane sources: each source's newest plume in the server's recent window, as its own image at its
true place. The image is trimmed to its shading and drawn at least 24 px long, about its own center,
so it can be seen and picked zoomed out; zoomed in, it is at its true size. A source with no image
(or whose image can't be loaded or is empty) is a small dot in its sector's color, and so is one
whose image is still loading. The hover card gives the newest plume's date and rate, and the
source's average rate and the days it was seen on. The list has a row per source ("Oil & gas methane
source, Kern County"). Never selectable. The legend shows the server's window, says how to read the
shading and "No plumes seen in this period" when there are none, and reads "Methane plumes couldn't
be loaded." when the store can't get them. The plugin id is `methane-plumes` by default.

Carbon Mapper's credit goes in the map's credits by itself, linked, while the plumes are loaded.

- **`createMethanePlumesStore({ refreshIntervalMs?, now? })`** (from `@sjvair/map-sdk/stores`) loads
  every recent source and the emissions metadata. `init()`, `pauseAutoUpdate()`,
  `resumeAutoUpdate()` and `dispose()` work as the spray notices store's do, it refetches every 6
  hours, and `meta` is the server's `methane` metadata or null; the plumes never wait for it. A
  failed first load (a server without the data answers 404) is
  `{ state: "unavailable", reason: "methane-plumes", retry }` and the next refresh tries again; a failed
  refresh keeps the plumes shown.
- **`MethanePlumeCard`** is the card, for a host's own popup: props `source` (`featureclick`'s
  `properties`), `meta`, `messages`, `format` and `link`. With `link`, it adds "See this area in the
  explorer" (its `title` says "Sign-in required") and links the credit. The hover card has no links, since it can't be
  clicked; `MapView`'s pinned `card` has them. A host that opens a popup on a tap sets the plugin's
  `tooltipOnTouch: false`.
- **`methanePlumesOptions(map, { key?, icons? })`** gives the toolbar row, a "Methane Plumes"
  checkbox (`methanePlumes`, off by default), and its `defaults`. The host brings the icon.

**The images.** The plugin downloads them itself, with `fetch`, while it is on a map, and reads their
pixels, so the page's origin must be one the image server allows: in production
`https://www.sjvair.com` and `https://sjvair.com`. Elsewhere (a local dev server on production
images) proxy them, or every source is a dot. An app whose `fetch` is native (Capacitor's native HTTP)
isn't bound by origins, so it needs neither.

The features are the server's (`MethanePlumeProperties`, from `@sjvair/map-sdk/data`) plus `lng` and
`lat`. `rate` and `rate_text` are the source's average; `plume.rate` and `plume.rate_text` are the
newest plume's own. `featureclick` carries them all.

```ts
import { mount, unmount } from "svelte";
import { Popup } from "@maptiler/sdk";
import {
	createMap,
	maptilerMap,
	MethanePlumeCard,
	methanePlumesOptions,
	methanePlumesPlugin
} from "@sjvair/map-sdk";
import type { MethanePlumeProperties } from "@sjvair/map-sdk/data";
import { createMethanePlumesStore } from "@sjvair/map-sdk/stores";

const map = createMap({ config: { maptilerKey: "…" } });
const plumes = createMethanePlumesStore();
let popup: Popup | undefined;
let openKey = $state<string | null>(null);
// On the row's first turn-on:
await plumes.init();
map.addPlugin(
	methanePlumesPlugin({
		source: plumes.dataSource,
		meta: () => plumes.meta,
		layerLabel: map.messages("mapsdk_methane_row"),
		tooltipOnTouch: false,
		// The popup below shows this source: no hover card over it.
		showsTooltip: (refKey) => refKey !== openKey
	}),
	{ before: "monitors" }
);

// Layers group: values["methanePlumes"] shows it.
const { row, defaults } = methanePlumesOptions(map);
// Off: plumes.pauseAutoUpdate(), remove the plugin and popup?.remove(); back on:
// plumes.resumeAutoUpdate().

// A click opens the card with its links.
map.on("featureclick", ({ pluginId, properties, lngLat }) => {
	const gl = maptilerMap(map);
	if (pluginId !== "methane-plumes" || !properties || !gl) return;
	popup?.remove();
	const source = properties as unknown as MethanePlumeProperties;
	const target = document.createElement("div");
	const card = mount(MethanePlumeCard, {
		target,
		props: {
			source,
			// Live: the explorer's link comes with the meta, which can arrive after the click.
			get meta() {
				return plumes.meta;
			},
			messages: map.messages,
			format: map.format,
			link: true
		}
	});
	popup = new Popup({ className: "plume-popup", closeOnClick: false, maxWidth: "none" })
		.setLngLat(lngLat)
		.setDOMContent(target);
	popup.on("close", () => {
		openKey = null;
		void unmount(card);
	});
	popup.addTo(gl);
	openKey = source.refKey;
});
```

The card takes the page's text colors, but MapLibre's popup is always white, so give the popup your
theme's colors, or its text can't be read in a dark theme:

```css
.plume-popup .maplibregl-popup-content {
	background: var(--popover);
	color: var(--popover-foreground);
}
.plume-popup .maplibregl-popup-close-button {
	display: grid;
	place-items: center;
	top: 0.25rem;
	right: 0.25rem;
	width: 1.75rem;
	height: 1.75rem;
	padding: 0;
	border-radius: var(--radius);
	color: inherit;
	font-size: 1.375rem;
	line-height: 1;
}
.plume-popup .maplibregl-popup-close-button:hover {
	background: var(--muted);
}
/* A long title wraps before the close button. */
.plume-popup .mapsdk-methane-title {
	padding-right: 1.75rem;
}
.plume-popup .maplibregl-popup-tip {
	/* Drawn in white; or color its border for each position. */
	display: none;
}
```

### The options toolbar

`OptionsToolbar` is monitor-map 5.0's toolbar, shared: the same groups (Pollutant, Monitors,
Layers, Overlays, Settings), rows, words, and sizes. Pass it as `MapView`'s `toolbar` snippet:
it sits top-left and runs to 0.5rem short of the controls at top-right (1rem from the edge with
`controls: "none"`), the List button stacks below it, and the map's box gets
`--mapsdk-toolbar-height` (px from the map's top to the toolbar's bottom) for your own overlays.
A map at least 48rem wide (the map's box, or the `layoutRoot` you pass; never the window) shows
a row of joined dropdown buttons; a narrower one shows one options button that opens a "Map
Options" panel over the map, with each group a section. Crossing the line closes everything. It uses the disclosure pattern (buttons
with `aria-expanded` over ordinary checkboxes, radios, and a select); a mouse opens a dropdown on
hover (wide only); Esc closes it and returns focus; dropdowns stay inside the map (capped and
scrolling, aligned to whichever edge fits); the panel slides in only without reduced motion, and
the map's other pieces are inert while it's open.

**You own the values.** `values` is a flat record (`OptionValues`, `Record<string, boolean |
string>`) keyed by row id. `onchange(values, changed)` is called once per user action with the
whole new record and the keys that changed: a select-all that flips several rows, or Reset, is one
call. Setting `values` yourself (undo, another tab) never calls it. `defaults` enables Reset rows
and is what they put back. `readonly` keeps every row focusable and readable (`aria-disabled`)
and the dropdowns opening, but changes nothing. To hide the toolbar, don't render it.

**You declare the groups.** `groups` is plain data (`OptionGroup[]`): each group has an `id`,
`label`, optional `icon` (a snippet, such as a Lucide icon with its tint, or `{ svg }` markup),
`iconOnly` (the wide toolbar shows the icon alone, when there is one), `align: "end"`, `disabled`,
a `cluster` key (groups with the same one join into one button row), and `rows`. Row kinds
(`OptionRow`): `checkbox` (with `children` shown while it's on), `group` (a select-all over its
checkbox `children`: checked, unchecked, or partly checked; hidden with none; a dropdown, see
below), `radio` (one key;
`choices` with `label`, `unit`, `help`, `icon`; `closesMenu`), `select` (a choice's `matches`
also show it as chosen; a choice's `group`, already-translated, sets the `<optgroup>` heading it
sits under: consecutive choices with the same `group` share one, a choice without one sits outside
any, and radio rows ignore it), `action` (your button), `reset`, and `separator`. Group and row ids
are single tokens (no spaces), and a key appears in one row per toolbar (the Map Style select and
the Theme radios share theirs by design). Pass a new array to change them; whatever is open stays
open. Rows that show only in some states, or a trigger that
follows a value, are you recomputing `groups`.

**A `group` row is a dropdown.** Its chevron is its own button (`aria-expanded`, named
"{label} choices" by `mapsdk_options_group_toggle`) that opens and closes the list. The list
starts open if one of its children is on when its menu first opens, and then stays as the person
leaves it: the toolbar keeps that per menu and group id while the page is open (across closing the menu,
in the wide dropdown and the narrow panel alike), never in `values`, and Reset doesn't change it.
The checkbox, and a click on the row's words, turns every child on (from unchecked or partly
checked), which also opens the list, or off (from checked), which leaves the list open. A
`checkbox` row's `children` still show only while it is on.

**Layout.** In every row the control comes first, then the icon, then the text. A `select`'s or
labelled `radio`'s heading has no control: its icon sits in the rows' icon column (its text there
when it has none), and its choices start where its text starts. Nested rows start where their
parent's text starts, whatever their kind, with a guide line under the parent's checkbox.

A select with grouped choices:

```ts
const row: OptionRow = {
	kind: "select",
	id: "indicator",
	label: "Indicator",
	choices: [
		{ value: "hpi", label: "Overall", group: "Healthy Places Index" },
		{ value: "economic", label: "Economic", group: "Healthy Places Index" },
		{ value: "pm25", label: "PM2.5", group: "Air quality" },
		{ value: "none", label: "None" }
	]
};
```

**Presets** return declarations and their defaults; they don't wire values to plugins (you do,
as one row can drive two plugins):

- `monitorsOptions(map).groups({ types, pollutants, pollutant, defaultPollutant?, hasInactive?,
hasInside?, collocation?, none?, icons?, keys?, cluster? })`: monitor-map's Pollutant group
  (left out with fewer than two choices; `none` adds "None" and disables Monitors while it's
  chosen) and Monitors group. `types` and `pollutants` are the tile's; types that don't report the
  pollutant are left out (the metadata's `published`). When the types span two groups, the
  metadata's group headings (Reference-grade, Low-cost sensors, in their `order`) select all of
  their types; otherwise it's a flat list, each row with its group's marker; a type with no group
  goes last. The rows' markers take the pollutant's lowest level color from its scale (the
  theme's `--muted` until it arrives, or with None chosen). Inactive and Inside show only when `hasInactive`/`hasInside`; Collocation Sites only
  for PM2.5. Create `monitorsOptions(map)` once per map (it keeps what the metadata provider
  answers) and call `.groups(...)` in a `$derived`: labels, units, and help text arrive after the
  first call. Default keys: `pollutant`, `` `type:${type}` ``, `inactive`, `inside`,
  `collocationSites`.
- `settingsGroup(map, { icon?, cluster?, clusters?, basemap?, reset? })`: monitor-map's Settings
  (Marker Clusters, Map Style and Theme, Reset Map Options), icon-only and end-aligned. Marker
  Clusters is one checkbox on `clusters.key` (default `clustered`), on, unless `clusters.types`
  lists the layers that cluster: then it's a `group` (id `clusters.key`) with a checkbox per type
  on `` `${key}:${id}` ``, each on. map-sdk names its own types, `{ id: "monitors" }` (Monitors)
  and `{ id: "sprayNotices" }` (Pesticide Sprays); your own layer gives `{ id, label }` with an
  already-translated label (`ClusterType`; declare a list kept in a variable as `ClusterType[]`,
  or TypeScript widens `id` and asks for a label). Each takes an optional `icon`; a type listed
  twice throws. You pass each key to
  its layer: `monitorsPlugin`'s `clustered`, `sprayNoticesPlugin`'s `cluster`, your own.
- `carryClustered(values, settings, key?)`: values saved before you passed `types` hold one
  boolean at the clusters key (`settingsGroup`'s own Marker Clusters row, found in `settings`
  even among your other groups, so a custom `clusters.key` needs no `key`);
  this sets every type's key in `settings.defaults` to it (keeping a type's own saved value) and
  drops the old key. Call it on saved values before checking them
  against the defaults; values without the old key come back unchanged.
- `basemapOptions(map, { key?, icons? })`: the Map Style select (one choice per basemap, landing on
  its default variant) and the Theme radios (the current basemap's variants), on one key holding
  the variant id. Pass the key as `basemapKey`: those rows then show what the map draws
  (`map.basemap.current`). A basemap that fails to load, or a saved id that isn't listed, never
  calls `onchange`; listen on `map.basemap.onFallback(id => …)` if you want to save it.
- `hmsOptions(map)` (Fire & Smoke, `fireAndSmoke`) and `schoolsOptions(map)` (Schools & Child
  Care, `schools`) give one row each for your Layers group.
- `weatherStationsOptions(map, { key?, readingKey?, icons? })` (Weather Stations, `weatherStations`
  with a reading radio, see "Weather stations") gives the row and its `defaults`.

```svelte
<script lang="ts">
	// Once per map: it keeps the labels the metadata provider resolves.
	const monitors = monitorsOptions(map);
	let values = $state<OptionValues>({ pollutant: "pm25", clustered: true, basemap: "streets-v4" });
	// In $derived: the rows follow the data, the values, and what the map draws.
	const forMonitors = $derived(
		monitors.groups({ types, pollutants: ["pm25", "o3"], pollutant: String(values.pollutant) })
	);
	const settings = $derived(settingsGroup(map));
	const groups = $derived([...forMonitors.groups, ...settings.groups]);
	const defaults = $derived({ ...forMonitors.defaults, ...settings.defaults });
	function onchange(next: OptionValues, changed: string[]) {
		values = next;
		if (changed.includes("basemap")) map.basemap.select(String(next.basemap));
		// …and the plugins each key drives.
	}
</script>

<MapView {map}>
	{#snippet toolbar()}
		<OptionsToolbar {groups} {values} {onchange} {defaults} basemapKey="basemap" />
	{/snippet}
</MapView>
```

Marker Clusters per layer, with values saved before it:

```ts
const settings = settingsGroup(map, {
	clusters: {
		types: [{ id: "monitors" }, { id: "sprayNotices" }, { id: "ev", label: "EV Chargers" }]
	}
});
// `saved` held `clustered: false`: now every type's key is false.
const values = { ...settings.defaults, ...carryClustered(saved, settings) };
map.addPlugin(
	monitorsPlugin({
		source,
		layerLabel: "Monitors",
		clustered: values["clustered:monitors"] !== false
	})
);
```

**`layoutRoot`** (a `MapView` prop) takes an element whose width decides wide or narrow instead
of the map's: usually a box holding the map and a side panel, so opening the panel doesn't flip the
toolbar. Only that decision moves: dropdowns and the narrow panel still stay inside the map, and
`--mapsdk-toolbar-height` is the map's. Unset or null (as before `bind:this` fills it in, or after
the element unmounts), the map measures its own box. A root that measures 0 wide (`display: none`)
counts as wide. Declare the element with `$state`: a plain `let` isn't reactive, so `MapView`
would never see it.

```svelte
<script lang="ts">
	let shell = $state<HTMLElement>();
</script>

<div bind:this={shell} class="flex">
	<MapView {map} layoutRoot={shell} class="flex-1">…</MapView>
	<aside class="w-1/3">…</aside>
</div>
```

`search` (a snippet) sits last on the wide toolbar and beside the options button on the narrow
one. On the narrow bar its slot fills the rest of the bar, so it has a definite width: a field caps
itself to the room left with `max-width: 100%` (Tailwind `max-w-full`) beside its own maximum. The
slot's empty part lets the pointer through to the map. The toolbar's own glyphs (chevron, sliders, close) are Lucide's (ISC; `chevron-down` and `x`
derive from Feather, MIT).

## Data sources

A `DataSource` is `{ status, features, scale }`: a load status (`loading`, `ready`, `error` with
`retry()`, or `unavailable`), a GeoJSON `FeatureCollection` whose features carry
`{ refKey, name, value }` properties, and a scale. The scale is either a `ScaleRef`
(`{ dataset, entryType }`, resolved by the metadata provider and used for the legend, tooltips,
and level labels) or a full `Scale`. A value the scale doesn't cover (null, negative) draws neutral
and reads "No level"; a level with an empty color draws neutral with its own label. While a
source loads, fails, or is unavailable, the legend says so (a failure offers "Try again", which
calls `status.retry()`). An unavailable status's `reason` is a code for your own logic; give it an
already-translated `message` (`{ state: "unavailable", reason: "filter-gone", message }`) and the
legend shows it under the layer's name in place of the generic "Isn't available right now", with
the plugin's `legendNote` below. With a `retry()` it offers "Try again" too. Values are shown with the metadata's display precision, except in the
monitor, cluster, and collocation tooltips, which match monitor-map: the reading and a cluster's
average are whole numbers, and a cluster's max and min are as reported. Fire values are cut off
rather than rounded (see `truncateValues`). On a category scale, a value that is its level's code
(smoke's `"light"`, the heat score's `2`) isn't shown: the list row, the tooltip, and the row's
accessible name give only the level label. Times in the tooltips read like sjvair.com's map, in
Pacific time: "4:00 pm Friday Nov 06, 2026", with " PT" after them on a device in another zone.
The monitor cluster tooltip's count line gives the area the monitors are within, "3 monitors
within a 22.619 mi² area": the area of their convex hull, left out when it would read 0.000 (two
monitors, or all on one line or one spot).

`createMonitorsStore()` (from `@sjvair/map-sdk/stores`) loads the monitors list and latest readings
for an entry type, polls every two minutes, and exposes `dataSource`. `init()`, `update()`,
`entryTypeFor()`, `pauseAutoUpdate()`, `resumeAutoUpdate()`, and `dispose()` are its controls. A
dashboard that has its own date-range data builds a `DataSource` itself instead.
Every store's `dispose()` cancels what is in flight; a store still loading then reports
`{ state: "unavailable", reason: "disposed" }`, and one that loaded keeps its status.
`meta` is the read-only monitors meta (the SDK's `MonitorsMeta`), null until `init()` resolves.

A request the server doesn't answer within 45 seconds counts as a failed load: `init()` rejects with
a `TimeoutError` and `status` becomes `error` with a `retry()`, as for any other failure. Show it if
the app has a load screen. The same goes for the reload after `entryTypeFor()`. A refresh that fails
while readings are shown keeps them.

`createHmsSmokeStore()` and `createHmsFireStore()` (also from `@sjvair/map-sdk/stores`) load today's
NOAA HMS smoke and fire once, with no polling. Each has `status`, `init({ signal })`, and
`dispose()`; overlapping `init()` calls share one request, a failed load reports `error` with
`retry()` (on `status` and on every source), and a caller's abort rejects only that caller. A day
with no data is `ready` with an empty collection, so the legend still shows. The smoke store has one
`dataSource` for `hmsSmokePlugin` (scale `hms-smoke` / `smoke-density`, value the density). The fire
store has `groups` (nearby detections merged by `groupFires`, value the mean FRP) and `hotspots`
(each detection after `cleanFires`, value its FRP), for `hmsFirePlugin`'s `source` and `hotspots`
(scale `hms-fire` / `fire-frp`). Pass `{ messages }` to name the features with your own provider.

```ts
const smoke = createHmsSmokeStore();
const fires = createHmsFireStore();
await Promise.all([smoke.init(), fires.init()]);
map.addPlugin(hmsSmokePlugin({ source: smoke.dataSource, layerLabel: "Smoke" }));
map.addPlugin(
	hmsFirePlugin({ source: fires.groups, hotspots: fires.hotspots, layerLabel: "Fires" })
);
```

`createCollocationSitesStore({ monitors })` (also from `@sjvair/map-sdk/stores`) loads the
collocation sites once and joins each to a monitors store: `dataSource` follows that store's
readings as it polls and uses its scale. A site whose reference or collocated monitor isn't in the
monitors store (inactive, filtered out, or not loaded yet) still draws at its own position, in the
neutral color with "No reading". It has `status`, `init({ signal })`, and `dispose()`, like the
HMS stores; `init()` doesn't load the monitors store.

```ts
const monitors = createMonitorsStore();
const collocations = createCollocationSitesStore({ monitors });
await Promise.all([monitors.init("pm25"), collocations.init()]);
map.addPlugin(
	collocationSitesPlugin({ source: collocations.dataSource, layerLabel: "Collocation sites" })
);
map.addPlugin(monitorsPlugin({ source: monitors.dataSource, layerLabel: "Monitors" }));
```

### Plain GeoJSON: `staticSource`

```ts
import { createMap, shapesPlugin } from "@sjvair/map-sdk";
import { staticSource } from "@sjvair/map-sdk/data";
import type { FeatureCollection, Polygon } from "geojson";

declare const zones: FeatureCollection<Polygon, { refKey: string; name: string; value: number }>;

const map = createMap({ config: { maptilerKey: "…" } });
map.addPlugin(
	shapesPlugin({
		id: "zones",
		source: staticSource(zones, { dataset: "air-quality", entryType: "pm25" }),
		layerLabel: "Zones",
		mode: "choropleth" // "plain" is neutral, with no legend
	})
);
```

Pass `null` as the scale for features with no values. A feature's `refKey` is `monitor:<id>`,
`region:<type>:<code>` (the region's `external_id`, never its sqid), or `feature:<id>` (shown but
not selectable). `encodeRef`/`decodeRef` convert between refs and keys.

### Writing a plugin

A plugin is an object with an `id` and a `setup(ctx)` that adds sources, layers, and images
through its `PluginContext` and returns a teardown. The host runs `setup` once the map's style is
ready and again after a basemap or theme change. For a plugin added to a ready map, `setup` runs
just after the current code finishes (a microtask), never inside the caller's code, so adding and
removing plugins from an `$effect` is safe. Everything added through `ctx` is removed on teardown,
and ids are namespaced per map. `features()` feeds the feature list, tooltip, and
summary; `legend()` the legend. `itemFor(refKey)` gives the item for a feature the plugin draws
but doesn't list (a hover lens's sections), so its tooltip and card still show its content and
value. A plugin's `tooltip` content sits under the feature's name; set
`tooltipShowsName` when the content shows the name itself (the monitor and collocation tooltips
do), and the name header is left out. A plugin whose data has no metadata dataset can carry its own
`credit` (`{ text, url? }`, reactive), shown in the map's credits.

```ts
import type { FeatureListItem, MapPlugin, PluginContext } from "@sjvair/map-sdk";
import { decodeRef, NO_LEVEL } from "@sjvair/map-sdk/data";
import type { FeatureCollection, Point } from "geojson";

type Sites = FeatureCollection<Point, { refKey: string; name: string }>;

function sitesPlugin(sites: Sites): MapPlugin {
	return {
		id: "sites",
		label: "Sites",
		setup(ctx: PluginContext) {
			const source = ctx.addSource("sites", { type: "geojson", data: sites });
			const layer = ctx.addLayer("dots", { type: "circle", source, paint: { "circle-radius": 5 } });
			ctx.interactive([layer], (props) => {
				const ref = decodeRef(String(props.refKey));
				const name = String(props.name);
				return ref && { pluginId: "sites", ref, refKey: String(props.refKey), name };
			});
			return () => {};
		},
		features: (): FeatureListItem[] =>
			sites.features.flatMap(({ properties: { refKey, name }, geometry }) => {
				const ref = decodeRef(refKey);
				const [lng, lat] = geometry.coordinates;
				if (!ref) return [];
				const lngLat: [number, number] = [lng, lat];
				return [
					{ refKey, ref, name, value: null, level: NO_LEVEL, units: "", lngLat, selectable: false }
				];
			})
	};
}
```

An item for a shape (a polygon or line) can carry its `geometry` and, optionally, its `bbox`
(`[west, south, east, north]`, from `geometryBbox(geometry)`). The list and the summary then count
it as in view when the shape overlaps the view, not only when its `lngLat` is inside it: a smoke
plume that fills the screen is listed even though its center is off-screen. Measure `bbox` once per
data load (both are tested on every move); without it the box is computed each time. Focusing such
a shape from the list while its `lngLat` is off-screen leaves the camera where it is, and its
tooltip pins at a point of the shape in view: the view's center (beside the list panel) when the
shape covers it, else a point inside its visible part. `map.focusedAnchor` is where the focused
tooltip pins, and `map.anchorFor(item)` gives that point for any item without moving the camera
(the hover tooltip uses it). `intersectsBounds(item, bounds)` is the in-view test. `shapesPlugin`
and the presets built on it set `geometry` and `bbox` already. Bounds across the antimeridian are
not handled.

A plugin can also add a MapLibre custom layer, such as a wind layer from a library you add
yourself, with `ctx.addCustomLayer(local, create)`. The host calls `create` with the namespaced id
(the layer must use it) and adds the object it returns as is, in the plugin's draw-order slot. It is
removed on teardown, `create` runs again after a basemap or theme change (return a fresh layer each
time), and `movePlugin` moves it with the plugin's other layers.

The cursor is a pointer over any interactive feature or cluster bubble. Where several plugins'
features are under the pointer, the hover tooltip shows the one whose plugin has the highest
`hoverPriority` (default 0), the topmost on a tie. Over a cluster bubble, the bubble's tooltip
shows unless a feature beneath belongs to a plugin with a higher `hoverPriority` than the
bubble's (collocation sites under monitor clusters). Clicks always go to the topmost, so a click
on a bubble still zooms into it. A plugin with `hoverable: false` never takes the hover: its
features show no hover tooltip or pointer cursor and are passed over as if they weren't drawn, so
whatever is beneath gets the hover. They are still clicked, returned by `featuresAt`, and pin
their tooltip when focused from the feature list. A plugin with `tooltipOnTouch: false`
(`pointsPlugin` and `monitorsPlugin` take it too) shows no hover tooltip when one of its features
is tapped on a touch screen: a phone has no pointer to move off it, so the tooltip would stay over
whatever the host opens for that tap until the next one. A mouse hover still shows it, and the
pinned card, list focus and clicks are unchanged. Where features overlap, the plugin that wins the
hover (by `hoverPriority`) decides. Another preset's plugin opts out when you set the field on it
(`plugin.tooltipOnTouch = false`) before adding it. A plugin's `showsTooltip(refKey)` (reactive;
`pointsPlugin` and `methanePlumesPlugin` take it) returns false while a feature's hover tooltip
should stay away, such as while your own popup shows that feature: the pointer still rests on it
after the click, and the tooltip would cover the popup. A plugin with `summarizeEmpty: false` has no
line in the view summary (the map's live region) while none of its features is in view, instead
of "0 <layer>"; `focusAreaPlugin` uses it.

A plugin's optional `drawnAt(lngLat)` says whether one of its markers is drawn exactly there (in
its zoom range and not in a cluster); `pointsPlugin({ marksPlaces: true })` provides it, and
`ctx.coveredAt(lngLat)` asks every other plugin on the map. The focus area uses it to leave out
its row under a school. `legend()` may also return `{ pluginId, title, symbols }`, a row per
symbol: `markup` (map-sdk's own inline SVG) beside its `label`, with an optional `unitsLine`
under the title and a `note` snippet at the foot.

```ts
import type { CustomLayerInterface, MapPlugin, PluginContext } from "@sjvair/map-sdk";

class WindLayer implements CustomLayerInterface {
	readonly type = "custom";
	constructor(readonly id: string) {}
	onAdd() {} // set up the library's renderer
	render() {} // draw one frame
	onRemove() {} // release it
}

const windPlugin: MapPlugin = {
	id: "wind",
	label: "Wind",
	setup(ctx: PluginContext) {
		ctx.addCustomLayer("particles", (id) => new WindLayer(id));
		return () => {};
	}
};
```

`pointsPlugin` can put text on each marker and turn icons:

- `label: { property, format?, beside? }` draws a number from a numeric property (at the display
  precision, or what `format(value, env, props)` returns), none for a muted feature or one with no
  numeric value. On the marker it is black or white by the level's colour; `beside(props, scale)`
  returns an offset in ems (or `null`) that draws it beside the marker in `--foreground` with a
  `--background` halo instead. It gets the same resolved scale as `icon.category` (`null` while
  it resolves or when unavailable). Not with `count`.
- `rotate: { property, offset? }` turns each icon by a numeric property plus `offset` degrees,
  aligned to the map. Icon markers only.
- `countChip: { property }` puts an integer count in a small white pill (black text and edge) at
  each icon's top-right where it is 2 or more, none for a muted feature; clustered, only on
  unclustered points. The default "ring" selection's check mark sits at the same corner, so use
  it with `selectedStyle: "enlarge"` or `selectable: false`. Icon markers only; not with `count`
  or `label`.
- `icon.category(props, scale)` now receives the resolved scale (`null` while it resolves or when
  unavailable), so a marker can depend on its level.

Without them the plugin adds exactly the layers it did.

The root entry exports the types a plugin needs (`MapPlugin`, `PluginContext`, `FeatureHit`,
`FeatureListItem`, `LegendData`, `Providers`, `GlMapLike`, `CustomLayerInterface`,
`LayerSpecWithoutId`, `ThemeColors`, `ClusterLayers`, `ClusterLayerArgs`, `BlockingClick`,
`Hovered`) and the scale expressions the built-in plugins use (`colorExpression`,
`opacityExpression`, `levelKeyExpression`).

## Selection

Each plugin has a mode: `none`, `single`, or `multiple` (set it with `addPlugin`'s
`selectionMode` or `map.setSelectionMode(id, mode)`). Click or tap picks; in `multiple`,
Cmd/Ctrl-click adds or removes, and a tap does the same on touch, on the map or on a list row.
Shift-click does too on a list row, but on the map only with `pickWith: "modifier"` (below). The
selection is a `SpatialSelection`,
`{ kind: "monitors" | "regions", ids: string[] }` (region ids are `<type>:<code>`), and the host
owns it:

```ts
map.setSelection("monitors", { kind: "monitors", ids: ["abc123"] }); // host -> map
map.addPlugin(plugin, {
	selectionMode: "multiple",
	selection: { kind: "monitors", ids: ["abc123"] },
	onselectionchange: (selection) => save(selection) // map -> host (user picks only)
});
```

`setSelection` does not call `onselectionchange`. Ids that match no feature are kept and counted
in the selection bar, and a feature that appears later shows as selected. `map.getSelection(id)`
and `getSelectionMode(id)` are reactive.

`pickWith: "modifier"` (an `addPlugin` option; default `"click"`) is for maps where a click should
only show the reading: a plain click or tap pins the card (use it with `MapView`'s `card`), and
Shift/Cmd/Ctrl-click, or the list's Space or Shift+Enter, toggles the feature in the selection (in
`single` mode it selects, or clears it when it's already selected). A tap never selects; the card's
own buttons do (below). Shift-click goes through MapLibre's box zoom, which takes every Shift press:
map-sdk turns a Shift release in place into the pick for `"modifier"` plugins only, and Shift-drag
still zooms to a box. With `pickWith: "click"`, a Shift-click still does nothing on the map.

`canSelect(next, ref)` (also an `addPlugin` option) refuses a user's pick before it shows: it gets
the selection the pick would produce and returns `true` to let it through or a message to refuse
it. A refused pick changes nothing and calls no `onselectionchange`; the map shows the message for
4 s and announces it to screen readers (`map.notice` holds it). It isn't asked for `setSelection`
or the selection bar's Clear.

```ts
map.addPlugin(plugin, {
	selectionMode: "multiple",
	pickWith: "modifier",
	canSelect: (next) => (next?.ids.length ?? 0) <= 3 || "Up to 3 monitors"
});
```

`map.togglePick(pluginId, ref)` is a user's toggle for your own controls (the card's Select or
Remove): the same rule, `canSelect`, and `onselectionchange` as a modifier-click.

`map.on("featureclick", ({ pluginId, ref, lngLat, properties, touch }) => …)` fires for every
click on a feature,
whatever the mode, and also for a pick in the feature list, so keyboard users get the same event;
`lngLat` is the click point. For a list pick it's where the item's tooltip pins: the item's
position, or for a shape whose label point is off-screen, a point of the shape in view.
`properties` is the feature's own data when its plugin gives it (`MapPlugin.properties(refKey)`;
`schoolsPlugin` does), and absent otherwise. `touch` is `true` when the click was a touch tap
(for a list pick, when the row was tapped; a mouse click or Enter on a row gives `false`), so a host
can, say, let a tap elsewhere close what a tapped feature opened while a click keeps it open. It
returns an unsubscribe function. For your own context menu, `map.featuresAt({ x, y })`
returns the hits under
a canvas point, topmost first, and `map.featureForElement(element)` returns the hit for a row of
the feature list (an element with `data-mapsdk-ref`). Both return nothing while the map is
detached.

## Camera

`map.easeTo({ center, zoom?, minZoom? })` and `map.flyTo(...)` move the camera; `minZoom` means
"zoom in to at least this" (`max(current zoom, minZoom)`), and `zoom` wins when both are given.
`map.fitBounds({ west, south, east, north }, { padding?, maxZoom? })` fits a box. All three do
nothing while the map is detached or destroyed, and use no animation under `prefers-reduced-motion`.

```ts
map.flyTo({ center: [-119.7, 36.7], zoom: 16 });
map.easeTo({ center: monitor.lngLat, minZoom: 12 });
```

### Cooperative gestures

With cooperative gestures on, a plain scroll over the map scrolls the page and Ctrl + scroll (⌘ +
scroll on a Mac) zooms; on touch, one finger scrolls the page and two fingers pan the map. A blocked
gesture briefly shows the engine's hint (how to zoom, or to pan with two fingers).
`config.cooperativeGestures` (default `false`) is the starting value, and
`map.setCooperativeGestures(on)` changes it while the map runs: at once on the attached map, and
on any map attached later, so a call made before `MapView` creates its map is kept. Calling it from
an effect doesn't make the effect depend on the setting. Off, a plain scroll zooms and one finger
pans. Turning off within 0.1 s of a blocked gesture (a trackpad's scroll momentum) waits out that
0.1 s, while the engine hides its hint. `map.cooperativeGestures` is the setting asked for,
reactive; `config.cooperativeGestures` stays the starting value. It is not the engine's live state:
a MapLibre `FullscreenControl` added through `maptilerMap()` turns gestures off in fullscreen on its
own.

```ts
const map = createMap({ config: { maptilerKey, cooperativeGestures: true } });
// A fullscreen view zooms with a plain scroll; back in the page, Ctrl + scroll again.
$effect(() => map.setCooperativeGestures(!fullscreen));
```

## Ready, and reaching the GL map

`map.ready` is reactive: true once the attached map's style has loaded, the map has gone idle
for the first time, and any queued plugin setups have run; false again on detach and while a
basemap switch reloads the style. Adding a plugin to a ready map leaves it true. Show a load screen
until it is true, or until `map.basemap.failed` is: the basemap couldn't be loaded, so `ready` stays
false until it is loaded again. `map.gl` is the attached GL map (or `null`), reactive.

`map.basemap.failed` is reactive too. It turns true when the first basemap fails to load (the map was
opened offline, for example) or has no answer after 45 seconds, and when a later basemap and the one
the map goes back to both fail. `map.basemap.select(map.basemap.current)` loads it again, as often as
needed; `failed` is false while it loads. A basemap that arrives after the 45 seconds is still used,
and clears `failed` by itself. When the server says the first basemap doesn't exist (a 404 or 410),
trying again can't help: the map opens on the default basemap instead and reports it through
`map.basemap.onFallback`. A basemap whose `style` is an object, not a URL, never sets it.

```svelte
{#if map.basemap.failed}
	<p>The map couldn't be loaded.</p>
	<button onclick={() => map.basemap.select(map.basemap.current)}>Try again</button>
{:else if !map.ready}
	<p>Loading…</p>
{/if}
```

`maptilerMap(map)` returns it as a MapTiler `Map` (or `null` while detached). It is an escape hatch
for markers and popups only: never add sources or layers through it, because plugins own those.

```ts
import { maptilerMap } from "@sjvair/map-sdk";

const gl = maptilerMap(map);
if (gl) new Marker().setLngLat(lngLat).addTo(gl);
```

## Providers

`createMap` takes three optional providers, so a host controls where its labels and metadata come
from:

- `metadata`: scales, entry-type labels and units, monitor type labels, location type labels
  (optional `locationTypeLabel`), and dataset attribution. Four optional methods feed the
  options toolbar's Monitors and Pollutant rows: `monitorGroups()` (`MonitorGroup[]`, sorted by
  `order`), `monitorTypeGroup(type)` (a group key), `monitorTypeReports(type, entryType)` (the
  metadata's `published`), and `entryTypeHelp(ref)` (its `description`); without them the rows
  are one flat list with no help text. The default reads the SJVAir API
  through `@sjvair/sdk`. `datasetNote(ref, signal?)` is an optional method giving a dataset's
  note for a `ScaleRef`'s entry type (the default's weather siting note, from `getWeatherMeta`),
  or `"unavailable"` when none applies; the weather stations legend shows it under the scale.
  `monitorTypeInterval(type)` is an optional method returning how often a monitor type reports
  (e.g. `"2 min"`); the monitor tooltip shows "(2 min avg)" under the entry-type label when it
  exists, and omits the note when a host's provider lacks it.
- `messages`: `(key, params) => string`. The default is the English catalog,
  `@sjvair/map-sdk/messages/en.json`, with `{name}`-style parameters and `_one`/`_other` plurals
  selected by `count`.
- `format`: numbers, date-times in America/Los_Angeles, a "PT" zone label when the device is
  elsewhere, and `relativeTime(date, now?)` ("5 minutes ago"). The optional `shortDateTime`
  ("Mon Dec 14, 7:30 am") and `shortDate` ("Dec 13") are the spray card's compact forms; without
  them it uses `dateTime`. `shortDateTimeOf(format, value)` and `shortDateOf(format, value)` (from
  `@sjvair/map-sdk/data`) call them with that fallback. The optional `calendarDate(day)` ("Sep 13,
  2026") writes a `YYYY-MM-DD` day that has no time, as given, for the methane card;
  `calendarDateOf(format, day)` uses the default form without it.

Every UI string is a `mapsdk_*` key. To translate them in a Paraglide project, add
`node_modules/@sjvair/map-sdk/dist/data/messages/en.json` (exported as
`@sjvair/map-sdk/messages/en.json`) to the project's message sources, translate the keys, and
adapt the generated functions:

```ts
import * as m from "$lib/paraglide/messages.js";
import type { MessageKey, MessageParams } from "@sjvair/map-sdk/data";

const messages = (key: MessageKey, params?: MessageParams) =>
	(m as unknown as Record<string, (p?: MessageParams) => string>)[key]?.(params) ?? key;

const map = createMap({ config: { maptilerKey: "…" }, messages });
```

A key that is a plural base (for example `mapsdk_selected_count`) arrives with `params.count`;
the catalog stores it as `<key>_one` and `<key>_other`, so a provider over a different catalog
maps it to its own plural form. Layer names (`layerLabel`) are passed already translated.

## Examples are checked

`tests/unit/readme-examples.test.ts` repeats the TypeScript examples above (the map setup, plain
GeoJSON, writing a plugin, selection, weather stations, spray notices, methane plumes, the options
toolbar's presets, and a message provider) against the real exports: `npm run check` type-checks them and `npm test` runs
them. The Svelte markup isn't mounted there. Update it with the README.

## Demo and the local stack

`npm run dev` serves the demo page (`demo/`): two maps on one page, one fed from date-range
sources like the dashboard and one from the live monitors store, with the presets, selection
modes, and theme toggles. It calls the API on its own origin, and Vite proxies `/api/` and `/media/` to the
local sjvair.com stack at `http://localhost:8000`.

1. Copy `.env.example` to `.env` and set `VITE_MAPTILER_KEY`. Never commit `.env`.
2. Start the sjvair.com stack on port 8000.
3. A fresh database has no calibrations; load them once:

   ```bash
   podman exec sjvaircom_web_1 python manage.py loaddata default-calibrations.yaml
   ```

## Changes

### 1.7.0

- **The map comes back whole after Try again.** When requests had gone unanswered or failed while the
  map opened, tapping Try again brought the monitors back without the rest: no markers for up to 15
  seconds, or none at all until the map was reopened, raw names in the toolbar, and no
  "Reference-grade" and "Low-cost sensors" headings in the Monitors menu. All of it now follows the
  retry.
- **The default metadata provider asks again for a new question.** A question that joins a request
  still unanswered after 2 seconds sends another. A first load whose metadata takes longer than that may
  therefore ask for it more than once.
- **A layer whose scale is `"unavailable"` asks for it again** when its source becomes ready, after 15
  seconds, and then every minute. It used to keep that answer until the map or the basemap changed.
  `monitorsOptions` does the same for its names and headings while the toolbar is shown. A host's own
  `MetadataProvider` is asked at that pace for as long as it answers `"unavailable"`.
- **`monitorsOptions` asks for the groups only once it is given `types`.**
- **New: `map.basemap.failed`,** true while the map has no basemap because it couldn't be loaded.
  Before, a map opened offline stayed not `ready` for good, and nothing said so. Now
  `map.basemap.select(map.basemap.current)` loads it again (see "Ready, and reaching the GL map").
- **MapTiler's own fallback is off.** When the first basemap failed, its SDK loaded the default Streets
  style in its place, whatever basemap was chosen. The map now stays without one, with `failed` true.
- **A map that opens on a basemap MapTiler has removed** (a 404 or 410) shows the default one, and
  reports it through `map.basemap.onFallback`.
- **A basemap request has 45 seconds.** With no answer by then, a later switch goes back to the
  basemap that was showing, as it does when the request fails.
- **Smoke, fire and the other layers read "Loading" until their data first arrives.** The legend showed
  the full scale and the spoken summary said "0 Fires", as if there were none. Later loads (a new
  pollutant or day) keep the scale. The summary no longer counts an empty layer that is loading or
  failed; a scale's `LegendData` has an optional `loading` for that (a
  layer with no legend is still counted).
- **Smoke, fire, collocation sites, spray notices and methane plumes have a time limit too:** 45 seconds
  without an answer counts as a failed load, where they used to wait for good.
- **Spray notices and methane plumes have a Try again** in the legend after a failed load. Before, the
  next attempt could be 6 hours away. A `DataStatus` of `unavailable` takes an optional `retry()`,
  which shows the button for a host's own source too.
- **Markers that were drawn but took no hover, click or tap.** When a marker's images loaded slowly, one
  by one, some markers could ignore the pointer until the data next reloaded. A layer's markers now go
  on the map once their images are there (a failed image doesn't hold them back, and a stuck one for 5
  seconds at most). Until then a new pollutant's or data's markers wait, usually for a few milliseconds.
- No new message keys. Nothing removed.

### 1.6.1

- **A map no longer waits forever for a server that stops answering.** The monitors store had no time
  limit, so a request that got no answer (a dropped connection, for example) left it `loading` for
  good, and every later `init()` joined the same stuck load. Each request now has 45 seconds. After
  that `status` becomes `error` with a working `retry()`, and `init()` rejects with a `TimeoutError`,
  where both used to wait forever. A host that already handles a failed load needs no change.
- **An entry type change** whose requests go unanswered also becomes `error`, where the markers used
  to stay blank. Readings already on the map stay when a background refresh gets no answer.
- **Markers no longer go missing after such a retry.** The map's default metadata provider also kept
  an unanswered request forever, and markers aren't drawn without their color scale. It now asks a
  second time after 15 seconds and takes whichever answers first, until one does or the map is
  destroyed.
- No new options or message keys. Nothing removed.

### 1.6.0

- **Methane plumes.** `createMethanePlumesStore` (`@sjvair/map-sdk/stores`, with the types
  `MethanePlumesStore`, `MethanePlumesStoreOptions` and `MethanePlumeProperties`),
  `methanePlumesPlugin` (`MethanePlumesPluginOptions`), `MethanePlumeCard` and
  `methanePlumesOptions` (`MethanePlumesOptionsOptions`) from the root entry (see "Methane plumes").
- **Needs `@sjvair/sdk` `^5.6.0`** (it was `^5.1.0`). A host must have one copy of it.
- **Needs sjvair.com #377 on the server** for the plumes. Until it is deployed, the layer reads
  "Methane plumes couldn't be loaded." and everything else works as before.
- **Plume images load only on origins the image server allows:** in production
  `https://www.sjvair.com` and `https://sjvair.com`. On other origins each source is a dot, except in
  an app whose `fetch` is native (Capacitor's native HTTP), where origins don't apply.
- **`MapPlugin.credit`** (`PluginCredit`, `{ text, url? }`): a plugin can carry its own credit,
  linked, shown in the map's credits. Credits from datasets are unchanged.
- **`MapPlugin.showsTooltip(refKey)`** (`pointsPlugin` and `methanePlumesPlugin` take it) keeps a
  feature's hover tooltip away while it returns false, such as while a host's own popup shows it.
- **`FormatProvider.calendarDate(day)`** ("Sep 13, 2026", for a `YYYY-MM-DD` day with no time) is a
  new optional method. `calendarDateOf(format, day)` from `@sjvair/map-sdk/data` uses the default
  form when a host's provider lacks it.
- **New message keys:** `mapsdk_methane_row`, `mapsdk_methane_name`,
  `mapsdk_methane_name_no_county`, `mapsdk_methane_title`, `mapsdk_methane_title_no_sector`,
  `mapsdk_methane_name_no_sector`, `mapsdk_methane_seen_on`, `mapsdk_methane_newest`,
  `mapsdk_methane_rate`, `mapsdk_methane_all`, `mapsdk_methane_average`,
  `mapsdk_methane_average_help`, `mapsdk_methane_detected`, `mapsdk_methane_days`,
  `mapsdk_methane_link`, `mapsdk_methane_link_title`, `mapsdk_methane_credit`, `mapsdk_methane_legend_plume`,
  `mapsdk_methane_legend_no_image`, `mapsdk_methane_legend_note`, `mapsdk_methane_none` and
  `mapsdk_methane_unavailable`. A host that supplies a full message table must add them.
- Nothing removed.

### 1.5.1

- **`carryClustered` finds the right clusters key.** Given a toolbar's whole preset, it could take
  another `group` row whose children are on `` `${id}:…` `` keys (an EV Chargers group over
  `ev:lvl2`/`ev:lvl3`) for Marker Clusters, so a saved `clustered` was not carried. It now reads
  only the row `settingsGroup` made, wherever it sits; without one, the key is `"clustered"`.
  Nothing else changed.

### 1.5.0

- **The options menus are restyled, in every toolbar.** Headings (the Map Style select's, a
  labelled radio group's) are no longer bold; a heading's icon sits in the same column as the
  checkbox rows' icons, or its text does when it has none; the choices under a heading, and every
  nested row, start where the parent's text starts. Colors are unchanged. No host CSS needed.
- **"Basemap" now reads "Map Style".** Only the text of `mapsdk_options_basemap` changed; the key
  and `basemapOptions`, `basemapKey` and `map.basemap` are as they were. A host that supplies its
  own copy of the text changes it there to match.
- **A `group` row is a dropdown** (the Monitors menu's Reference-grade and Low-cost groups, and
  per-type Marker Clusters). A chevron button opens and closes its list; it starts open if a child
  is on when its menu first opens, then stays as the person leaves it while the page is open.
  Ticking it opens the list; unticking, or turning the last child off, leaves the list open (it
  used to fold away). The checkbox and a click on the words still select or clear every child.
  `checkbox` rows with `children` are unchanged.
- **Marker Clusters per layer:** `settingsGroup`'s `clusters.types` (`ClusterType`, from the root
  entry) makes Marker Clusters a group with a checkbox per layer, on `` `${key}:${id}` ``
  (`clustered:monitors`, `clustered:sprayNotices`, your own), each on. Without `types`, it is the
  one `clustered` checkbox, as before. **`carryClustered(values, settings, key?)`** carries a saved
  `clustered` over to the per-type keys.
- **New message keys:** `mapsdk_options_group_toggle` ("{label} choices", the chevron button's
  name), `mapsdk_options_clusters_monitors` ("Monitors") and
  `mapsdk_options_clusters_spray_notices` ("Pesticide Sprays"). A host that supplies a full
  message table must add them.
- Nothing removed. Still needs `@sjvair/sdk` `^5.1.0`.

### 1.4.0

- **Spray notices.** `createSprayNoticesStore` (`@sjvair/map-sdk/stores`, with the types
  `SprayNoticesStore`, `SprayNoticesStoreOptions`, `SprayNotice`, `SprayNoticeGroupProperties`,
  `SprayNoticeState` and `SprayNoticesMeta`), `sprayNoticesPlugin` (`SprayNoticesPluginOptions`)
  and `sprayNoticesOptions` (`SprayNoticesOptionsOptions`) from the root entry, and
  `SPRAY_NOTICES_SCALE`, `SPRAY_NOTICES_DATASET` and `SPRAY_NOTICE_ENTRY_TYPE` from
  `@sjvair/map-sdk/data` (see "Spray notices"). The default metadata provider knows the
  `pesticide-notices` dataset's scale, from `getPesticidesMeta`.
- **`pointsPlugin` `countChip: { property }`:** an opt-in count in a small white pill at each
  icon's top-right where the count is 2 or more. Icon markers only; not with `count` or `label`.
  Without it the plugin adds exactly the layers it did.
- **`FormatProvider.shortDateTime(value)`** ("Mon Dec 14, 7:30 am") and **`shortDate(value)`**
  ("Dec 13") are new optional methods; the default provider has both, and the spray card falls
  back to `dateTime` when a host's provider lacks them. `shortDateTimeOf(format, value)` and
  `shortDateOf(format, value)` from `@sjvair/map-sdk/data` apply that fallback.
- **`symbols` legends** (`LegendData`) take an optional `unitsLine` and `note`, as the other
  legend forms do.
- **New message keys:** `mapsdk_spray_notices_row`, `mapsdk_spray_notice_count_one`, `_other`,
  `mapsdk_spray_section_count_one`, `_other`, `mapsdk_spray_cluster`, `mapsdk_spray_name`,
  `mapsdk_spray_name_section`, `mapsdk_spray_name_county`, `mapsdk_spray_section`,
  `mapsdk_spray_no_section`, `mapsdk_spray_no_county`, `mapsdk_spray_open`,
  `mapsdk_spray_upcoming`, `mapsdk_spray_scheduled`, `mapsdk_spray_through`,
  `mapsdk_spray_method`, `mapsdk_spray_treated`, `mapsdk_spray_amount`, `mapsdk_spray_not_given`,
  `mapsdk_spray_products_one`, `_other`, `mapsdk_spray_chemicals_one`, `_other`,
  `mapsdk_spray_of_concern`, `mapsdk_spray_none_listed`, `mapsdk_spray_row_detail`,
  `mapsdk_spray_row_chemicals`, `mapsdk_spray_summary`, `mapsdk_spray_summary_no_chemicals`,
  `mapsdk_spray_summary_method`, `mapsdk_spray_date_range`, `mapsdk_spray_list_separator`,
  `mapsdk_spray_source`, `mapsdk_spray_unavailable`, `mapsdk_spray_none_now` and
  `mapsdk_spray_legend_units`. A host that supplies a full message table must add these keys.
- The data-dashboard's own spray notice layer could use `sprayNoticesPlugin` and
  `createSprayNoticesStore`; nothing in this release depends on it.
- Nothing removed. Still needs `@sjvair/sdk` `^5.1.0`.

### 1.3.0

- **`shapesPlugin` `legendThresholds: false`:** a blocks legend shows each level's label without
  its threshold text (`LegendData` and `LegendSection` `thresholds`). Additive; no new message
  keys; nothing removed; still needs `@sjvair/sdk` `^5.1.0`.

### 1.2.0

- **`shapesPlugin` `style: "outline"`:** no fill, edges in the level's color at full opacity,
  legend swatches drawn as outlines (`LegendData` and `LegendSection` `swatch`).
- **`shapesPlugin` `pickable: false`:** clicks, hover and `featuresAt` go to what is beneath.
- **`shapesPlugin` `valueText(props)`** and **`FeatureListItem.valueText`:** text in place of the
  value and units in list rows, their accessible names and the generic tooltip.
- **`OptionChoice.group`:** a `select` row's choices in `<optgroup>`s.
- `regionsPlugin` is unchanged. No new message keys; nothing removed. Still needs `@sjvair/sdk`
  `^5.1.0`.

### 1.1.2

- **Fix:** a store disposed while it is still loading (its first load, or a monitors entry type
  or weather reading change) reports `{ state: "unavailable", reason: "disposed" }` instead of
  staying `loading`. This covers the HMS smoke and fire, collocation, monitors and weather stations
  stores. A store that had loaded keeps its status. A monitors store's error `retry()` does nothing
  after `dispose()`.
- **Fix:** a collocation site whose collocated monitor isn't in the monitors store names it by its
  id (`colocatedId`) in the tooltip, where it showed no name. `colocatedName` stays null.
- No API or message keys added or removed.

### 1.1.1

- **Fix:** a weather stations store's `pauseAutoUpdate()` during the first load holds: the load
  finishes, but polling waits for `resumeAutoUpdate()`. Before, turning the row off (or a layout
  going away) during the first load left it polling.
- **Fix:** legend labels under a blocks bar never split a word. When a word is wider than its
  column (many levels, or a narrow legend), the bar stays and the labels show as a swatch list
  under it.
- **Wording:** the collocation tooltip's age line reads "Updated 2 hours ago", as the monitor
  tooltip's does. The key (`mapsdk_collocation_updated`) is unchanged.
- No API or message keys added or removed.

### 1.1.0

- **Weather stations.** `createWeatherStationsStore` (`@sjvair/map-sdk/stores`),
  `weatherStationsPlugin`, `weatherStationsOptions` and `WEATHER_READINGS` (see "Weather
  stations"). The default metadata provider knows the `weather` dataset: its scales, labels and
  siting notes.
- **`pointsPlugin`** takes `label` (with `beside(props, scale)`) and `rotate`, and `icon.category`
  is called as `category(props, scale)`. Without them it adds exactly the layers it did.
- **`MetadataProvider.datasetNote(ref, signal?)`** is a new optional method, taking a `ScaleRef`
  like `scale`, `entryType` and `entryTypeHelp`.
- **`WEATHER_DATASET`** and **`weatherEntryType(reading)`** are exported from
  `@sjvair/map-sdk/data`.
- **Fix:** `levelFor` and the range colour step now treat a level with no lower bound as unbounded
  below. It only affects a scale that has such a level (the weather scales' "Freezing").
- **New message keys:** `mapsdk_options_weather_stations`, `mapsdk_weather_reading_temperature`,
  `mapsdk_weather_reading_humidity`, `mapsdk_weather_reading_dewpoint`,
  `mapsdk_weather_reading_wind`, `mapsdk_weather_reading_precipitation`,
  `mapsdk_weather_value`, `mapsdk_weather_since_midnight`, `mapsdk_weather_no_recent_reading`,
  `mapsdk_weather_wind_from_n`, `_ne`, `_e`, `_se`, `_s`, `_sw`,
  `_w` and `_nw` (each `mapsdk_weather_wind_from_*`), `mapsdk_weather_unavailable`,
  `mapsdk_weather_legend_wind_note`, `mapsdk_weather_marker_temperature`,
  `mapsdk_weather_marker_dewpoint`, `mapsdk_weather_marker_humidity` and
  `mapsdk_weather_marker_precipitation`. A host that supplies a full message table must add these
  keys.
- **Wording:** the monitor tooltip's age line (`mapsdk_monitor_updated`) reads "Updated 2 hours
  ago", not "Last updated 2 hours ago". The weather station tooltip uses the same line.
- **Requires `@sjvair/sdk` 5.1.0 or later** (the peer range is `^5.1.0`). 5.1.0 is additive, so a
  host on 5.0 upgrades without code changes.
- Nothing removed.

### 1.0.0

- **The first stable release.** Its API is `0.1.0-beta.26`'s; nothing is added or removed.
- **Needs `@sjvair/sdk` `5.0.0`**: the peer range is `^5.0.0` (was `^5.0.0-beta.2`), so a host
  on an `@sjvair/sdk` beta moves to `5.0.0`. No code changed for it.
- Published under npm's `latest` tag; betas were under `next`.
- No new message keys; nothing removed.

### 0.1.0-beta.26

- **Cooperative gestures can change while the map runs.** `map.setCooperativeGestures(on)`
  turns them on or off at once on the attached map (turning off within 0.1 s of a blocked gesture
  waits out that 0.1 s), and is kept for a map attached later (a call
  before `MapView` creates its map applies to it). `map.cooperativeGestures` is the current
  setting, reactive, starting from `config.cooperativeGestures`, which stays the starting value.
  Off, a plain scroll zooms and one finger pans. A host that never calls it sees no change.
- **`MapContext` has two new members**, `cooperativeGestures` and `setCooperativeGestures`: a
  hand-written fake of `MapContext` needs them to type-check. `GlMapLike` gains an optional
  `cooperativeGestures` (the engine's handler), so fakes of it are unaffected.
- No new message keys; nothing removed.

### 0.1.0-beta.25

- **The options toolbar's bar is wider and its triggers narrower**, so monitor-map's row and a
  search button fit one row of a 683px map (a 1024px page with its side panel open); before, the
  search button wrapped onto a second row.
  - The bar's right edge stops 0.5rem short of the controls at top-right, measured (map-sdk's
    zoom buttons, the engine's with `controls: "engine"`, and any control a host adds to that
    corner), instead of a fixed 4rem from the map's edge: about 6px more room with map-sdk's
    buttons, about 13px with the engine's. With the engine's, it keeps 4rem until they're drawn
    (on the map's `load`), and while a host hides them. With map-sdk's buttons hidden, or
    `controls: "none"`, it's 1rem; under `"none"` a host's own top-right control isn't measured.
  - Each dropdown trigger has 0.625rem of side padding instead of 0.75rem, 4px narrower; an
    icon-only trigger is a 40×40px square. Height (40px), type, colours and contrast are
    unchanged, so every trigger stays a full target. Every host's toolbar (data-dashboard's Map
    widget too) is that much tighter. The narrow panel's section headers keep 0.75rem.
- **No more "ResizeObserver loop" errors with the engine's controls.** With `controls: "engine"`
  and the feature list on, the list panel's measuring raised one on each page load and whenever
  the engine's controls changed size; a page's `window.onerror` and error trackers saw it. The
  panel now measures a frame later, as the toolbar does.
- No new API or message keys; nothing removed.

### 0.1.0-beta.24

- **A tapped list row adds to the selection in `multiple` mode**, as a tapped map feature does (a
  phone has no Shift key); before, it replaced the selection. A mouse click on a row still
  replaces, and Space, Shift+Enter or a modifier-click still add. Under `pickWith: "modifier"` a
  tapped row only opens the card, as on the map.
- **New API: `featureclick`'s `touch`.** `true` when the feature was tapped on a touch screen,
  `false` for a mouse or pen click. A pick in the feature list gives `true` only when the row was
  tapped; a mouse click on a row, Enter or Space gives `false`. It reads the press
  (`pointerdown`, anywhere in the map's canvas container, a host's Marker included), not the
  click, which iOS Safari reports as a mouse. A click with no pointer (`pointerType: ""`, as
  Chrome and Firefox send for `element.click()` and keyboard activation) is never a tap. Handlers
  that don't read it see no change; a test fake that builds these events itself needs `touch`.
- **Taps on iPhone toggle again in `multiple` mode.** iOS Safari since 18.2 reports a tap's click
  as a mouse click, so a tap replaced the selection there instead of adding to it as on other touch
  screens. The press's own type now decides, for the selection as for `featureclick`.
- **`MapContext.pickFromList`** (internal, for `FeatureList`) takes an optional fourth argument,
  `touch` (default `false`). A hand-written fake of `MapContext` still type-checks without it.
- **New API: `tooltipOnTouch: false`** on `MapPlugin`, `pointsPlugin` and `monitorsPlugin` (a
  monitor and its cluster bubbles): a feature tapped on a touch screen leaves no hover tooltip.
  A tap's emulated mouse move hovered the feature, and with no pointer to move off it the tooltip
  stayed, covering what the host opened for the tap. A mouse hover still shows the tooltip; the
  pinned card, list focus and clicks are unchanged. Where features overlap, the plugin that wins
  the hover decides. Unset, nothing changes.
- **`map.hovered`** has `touch: true` when the hover came from a tap: the latest pointer was a
  touch, or the mouse move lands where a touch press was, within a second of it (iOS Safari has
  sent stray mouse pointer events around a tap). It's left out otherwise, so a mouse hover's object
  is as before.
- No new message keys; nothing removed.

### 0.1.0-beta.23

- **Options dropdowns stay open on a press inside them.** With the map inside a focusable element
  (`<main tabindex="-1">`, a focusable dashboard tile), a press on a row's label text moved focus
  to that element and closed the wide dropdown before the click landed. A press that starts inside
  a dropdown no longer closes it; Tab past its last row, Esc and a click outside still do.
- **Options child rows line up with their parent:** a child's checkbox is centred under the parent
  row's icon, or starts at its label when it has none (about 5px and 4px further right than
  before). The guide line under the parent's checkbox always takes its 1px (transparent when a
  host sets no `--border`), so the alignment is the same on every host.
- **New API: `shapesLens`'s `childrenLoaded(parentKey)`.** A parent hides under its children only
  once it says the source holds all of them, so a township with just a few cached edge sections
  drawn no longer shows clear around them on a block's first visit. Without it, nothing changes.
- **`shapesLens`:** a township the lens leaves shows again on the frame its sections go (the first
  reloaded tile over it), not a frame or more later when the whole new set of sections has loaded.
  A township across two tiles can show a tint for one frame in the slower one. Hiding still waits
  for the whole load.
- No new message keys; nothing removed.

### 0.1.0-beta.22

- **Built on `@sjvair/sdk` `5.0.0-beta.15`** (dev pin). `NO_SCALE` lists its two new `Scale` keys,
  `period_statistic` and `period_statistic_label`, as `null`. The peer range is unchanged
  (`^5.0.0-beta.2`).
- **New API: `monitorsPlugin`'s `legendUnits` and `legendNote`**, as on `pointsPlugin`: a line
  under the legend section's title (e.g. the figure's name) and host content at its foot.
  `figureLabel` still never shows in the legend.
- **New API: a no-figure region's label and reason.** `shapesPlugin` and `regionsPlugin` take
  `noFigureLabel` (in place of "No data" for the layer, under `noFigure: "outline"`) and
  `detail(props)` (the reason, in the row's accessible name and under the tooltip's and card's
  chip). `regionsPlugin` also passes `legendUnits` and `legendNote` through, and `shapesLens`
  passes `noFigureLabel` and `detail` to its children. New optional
  fields: `FeatureListItem.noFigureLabel` and `LegendData`'s `noFigureLabel`; `levelText` gives a
  no-figure item's `detail` beside its label.
- **New message key `mapsdk_list_row_level_detail`** (`"{name}, {level}, {detail}"`, a no-figure
  row's accessible name with its reason). A host that types its messages as
  `Record<MessageKey, …>` adds it when it moves to this beta; nothing else changes for a host that
  sets none of the new options. A host's own plugin that sets both `noFigure` and `detail` on a
  `FeatureListItem` now gets the detail in the row's accessible name and under the tooltip's chip
  (until beta.21, `noFigure` hid it).

### 0.1.0-beta.21

- **`shapesLens`:** recentring no longer flashes the newly covered townships clear for a frame
  or two, and the townships the lens leaves (all of them on release) no longer show through the
  old sections for those frames. The lens hides and shows its townships together, once its
  sections' tiles have loaded; a recentre during a load applies only the latest, and a failed
  load applies it as before. Hosts see no other change. When the view spans several tiles that
  finish in different frames, a township can still show through its new sections, as a tint,
  for one frame.
- **`GlMapLike.isSourceLoaded(id)`**, as MapLibre's `Map` has it (for hosts that wrap the GL map).

### 0.1.0-beta.20

- **New API: `MapContext.pin(pluginId, refKey)`** pins a listed feature's card from host code (a
  section card's "In township"), replacing the open card: exactly in place when the open card's
  point lies on the new feature's shape, else at the feature's point. No camera move, no list
  focus, no selection change, no `featureclick`; `false` when refused; the same feature again
  changes nothing. `pinned.inPlace` marks a card kept in place. Hosts that don't call it see no
  change.
- **`shapesLens`:** a drawn section's tooltip and pinned card show the lens's `tooltip` content
  under a hover lens too (until beta.19, only the section's name and the card's actions showed
  until the lens was pinned). The sections are still listed only while the lens is pinned. New
  optional `MapPlugin.itemFor(refKey)` gives an unlisted drawn feature's item. With an item, a
  hovered section's tooltip and a clicked section's card sit at the section's point in view, as
  a listed shape's do, instead of at the pointer or the click.
- **`shapesLens`:** a hover lens held by a section's or notice's card stays held when the card is
  swapped for its centre township's, until that card closes or moves on. A township's card pinned
  any other way still doesn't hold it.
- **`legendDisplay`** on `shapesPlugin` and `shapesLens`, as on `pointsPlugin`: `"blocks"` draws
  a range scale as labeled blocks (a gradient's tick labels run together with many classes).
  Default unchanged. Plugins that share a legend section take the first one's display.
- **The legend's unavailable row:** the layer's name as its heading, then the source's new
  optional `message` (`DataStatus` `unavailable`), else "Isn't available right now" (new message
  key `mapsdk_unavailable_line`, so the name is read once), then the plugin's `legendNote` (hidden
  until beta.19). Every unavailable row gains the heading; an error row is unchanged.
- **The card:** when a click or key inside the card swaps it, focus moves to the card itself (labelled with the new name, with a focus ring; focusable only then), so the swap is
  announced; Close and Esc still hand focus back to where it was before the card.

### 0.1.0-beta.19

- **Count numbers read on every level color:** `pointsPlugin`'s `count` markers and count cluster
  bubbles draw their number in black or white, whichever contrasts more with the marker's color
  (color2k's `readableColor`, as the level chips use; for a feature with no level, the neutral
  color), instead of `--background`. On the spray notices' pink (`#e64980`), `--background` gave
  3.43:1 in the light theme; black gives 5.63:1 in both. The `--background` edge stays.
  `readableTextExpression(scale, "value", neutral)`, the expression it uses, is exported beside
  `colorExpression` for a plugin's own text on level colors.

### 0.1.0-beta.18

- **`shapesLens`:** a pinned card on another plugin's feature inside the lens's block (a spray
  notice) holds an unpinned hover lens where it is, as a section's card does; in beta.17 only a
  section's card held it. A township's card still doesn't. No API change.

### 0.1.0-beta.17

- **`shapesLens`**, a new plugin: townships that open into sections around the one under the
  pointer, with hover, recentring, a grace before it drops, Esc, and `pin`/`release`, for the
  keyboard and touch. `ShapesLens` (`center`, `pinned`, `pin`, `release`) and
  `ShapesLensOptions` are exported. See "Townships that open into sections".
- **`shapesPlugin`:** `zoomRange` (as `pointsPlugin`'s; out of range it also lists nothing and has
  no legend), `tooltip` and `tooltipShowsName` (the type `ShapesTooltipEnv` is exported),
  `legendUnits` and `legendNote`.
- **`pointsPlugin`:** `count: { property }` (numbered markers, summed in clusters as
  `mapsdk:count`), `legendUnits` and `legendNote`.
- **Legend:** `LegendData` (scale) and `LegendSection` gain `unitsLine` and `note`; a section with
  a unit line draws it under the title in place of "(units)", and the note at its foot.
- **`PluginContext`:** `hoverOf(pluginId)` (a plugin's own feature under the pointer, even beneath
  another plugin's, with `touch`; watched only once asked, so other maps' moves cost nothing new),
  `pinned`, `focusedKey` and `pointerInCard`. Writing a plugin's own `PluginContext` wrapper needs
  them too.
- `ThemeColors` gains `countMarkerText` (`--background`, white without it), read only by count
  markers; code that builds its own `ThemeColors` needs it.
- Nothing changes for a host that sets none of these. No new message keys.

### 0.1.0-beta.16

- **"No data" for no-figure regions:** under `noFigure: "outline"`, a feature drawn as a no-figure
  outline reads "No data" (`mapsdk_legend_no_figure`) where it read "No level": in the feature
  list, the row's accessible name ("Fresno, No data", not "Fresno, no reading"), the generic
  tooltip and the view summary ("2 No data", before any "No level"). Its list swatch is unfilled,
  like the Legend's. A level's label still wins, and lines keep "No level". `FeatureListItem` gains
  an optional `noFigure`, which `shapesPlugin` sets. Under `noFigure: "neutral"` (the default),
  nothing changes. No new message keys or tokens, and the exports are otherwise unchanged.
- The Legend's "No data" swatch takes its edge from `--swatch-outline-width` and
  `--swatch-outline-color` (falling back to 1px `--foreground`, as before), like the list's
  swatches.

### 0.1.0-beta.15

- **Regions with no figure:** `noFigure` on `shapesPlugin` (`"neutral"`, default, today's look, or
  `"outline"`: no fill and a `--foreground` edge). `regionsPlugin` gains `noFigure` (default
  `"neutral"`), `fillOpacity` (default 0.6) and `outline` (default `"theme"`), passed through to
  `shapesPlugin`. See "Plugins and draw order".
- **One legend section per shared scale.** Sections share only when each plugin's data source has a
  `ScaleRef` (`{ dataset, entryType }`) as its `scale`, and the two are equal; the shared section is
  titled with the entry type's label. If either source has a literal `Scale`, the legend shows two
  sections, as before. Hosts don't build this: the plugins take the reference from the source. A
  "No data" row ends a section while a member draws no-figure features as outlines.
- **`monitorsPlugin`'s `detail` and `figureLabel`**, both unset by default (today's look):
  `detail(props)` stands where "No level" would be, in the list and the tooltip; `figureLabel`
  replaces the tooltip's "(N avg)" note and names the figure in a cluster's tooltip. The list gets
  nothing new: pass the label as `featureList={{ note }}`. See "Plugins and draw order".
- **Screen readers hear a pause in the reading box** between the value and each line under it
  ("12, 24-hour average"; "20, (cluster avg)"), from the new message key `mapsdk_reading_pause`
  (", "). Nothing changes on screen.
- **`LegendData`** (for plugin authors): the scale form gains the optional `scaleRef`,
  `scaleLabel` (the entry type's metadata label) and `noFigure`.
- **The credits start folded on narrow maps.** The engine opened its compact credits when a narrow
  map first showed them (and again whenever the dataset credits changed), covering what a host
  draws in that corner. Now they start folded; the ⓘ button opens them (by touch or keyboard), and
  a change of dataset credits keeps them as the person left them. A drag still folds them. Wide
  maps are unchanged.
- **The options toolbar:** a checkbox row with children shows the group row's chevron (closed while
  off). On the narrow bar the `search` slot fills the rest of the bar, so a field can cap itself
  with `max-width: 100%`. The wide bar is unchanged.
- **New message keys:** `mapsdk_legend_no_figure` ("No data") and `mapsdk_reading_pause` (", ").
- Nothing is removed or renamed, and there are no new theme tokens.

### 0.1.0-beta.14

- **`MapView`'s `layoutRoot`:** the toolbar's wide/narrow switch can measure a box larger than the
  map (monitor-map's map plus its detail panel). Hosts that pass nothing see no change. See "The
  options toolbar".

### 0.1.0-beta.13

- **The options toolbar.** `OptionsToolbar` (monitor-map 5.0's, shared), placed by `MapView`'s new
  `toolbar` snippet, with the presets `monitorsOptions`, `settingsGroup`, `basemapOptions`,
  `hmsOptions`, and `schoolsOptions`. See "The options toolbar".
- **Basemaps.** `defaultBasemaps()` lists every MapTiler basemap at its newest version (14 today;
  MapTiler's deprecated Basic, Toner, and Voyager are left out), each style with `basemap`,
  `name`, and `isDefault`. The map still opens on Streets v4 with the POI layers removed, now from
  the Streets v4 styles only (`excludedLayers` per style); `defaultBasemaps({ keepPoiLabels: true
})` keeps them (the old `{ ...defaultBasemaps(), excludedLayers: [] }` no longer does).
  `map.basemap.select` now resolves an unlisted id to its basemap's default variant, or the
  default basemap, instead of ignoring it, and reports that and a load failure's revert through
  `map.basemap.onFallback`. New: `map.basemap.styles`, `defaultId`, `resolve(id)`.
- **Fix: a modifier pick doesn't pin.** On a `pickWith: "modifier"` plugin, Shift/⌘/Ctrl-click
  marks or unmarks without opening (or closing) the card.
- **Fix: the spoken view summary follows the data.** It also re-counts when a plugin's features
  change or a plugin is added or removed at a still view.
- **The feature list's note:** `featureList={{ note }}` (text or a snippet) shows above the rows
  and describes the list.
- **The child-care color** is darker, `#15747c`, so the white bubble count passes 4.5:1.
- **`@sjvair/sdk` `5.0.0-beta.10`** in development. `Scale` (the SDK's) gains required
  `averaging_hours`, `daily_statistic`, and `daily_statistic_label`; code that builds a `Scale`
  sets them (`null` is fine). The SDK's `getMonitorsMeta` needs a server with `monitor_groups`.
- **New message keys:** `mapsdk_options_toolbar_label`, `mapsdk_options_open`,
  `mapsdk_options_close`, `mapsdk_options_title`, `mapsdk_options_monitors`,
  `mapsdk_options_layers`, `mapsdk_options_overlays`, `mapsdk_options_settings`,
  `mapsdk_options_inactive`, `mapsdk_options_inside`, `mapsdk_options_collocation_sites`,
  `mapsdk_options_fire_smoke`, `mapsdk_options_schools`, `mapsdk_options_marker_clusters`,
  `mapsdk_options_basemap`, `mapsdk_options_theme`, `mapsdk_options_reset`, `mapsdk_options_none`.
- **New API:** `OptionsToolbar`; the types `OptionValues`, `OptionGroup`, `OptionRow`,
  `OptionCheckbox`, `OptionChoice`, `OptionIcon`, `OptionsPreset`, `MonitorsOptions`,
  `MonitorsOptionsInput`, `BasemapOptionsOptions`, `SettingsGroupOptions`, `BasemapStyle`;
  `MapView`'s `toolbar`; `FeatureListOptions.note` and `FeatureList`'s `note`;
  `defaultBasemaps(options)`; `BasemapState.styles`, `defaultId`, `resolve`, `onFallback`; in
  `./data`, `MonitorGroup` and the optional `MetadataProvider.monitorGroups`,
  `monitorTypeGroup`, `monitorTypeReports`, `entryTypeHelp`.

### 0.1.0-beta.12

- **Schools and child care.** `schoolsPlugin` draws public schools, private schools, and child
  care sites from `getPesticideLocations`' features, passed through as they are: school-house
  badges with Lucide's school and baby glyphs, school-house count bubbles when zoomed out, a card
  (type, address, district, grades), a legend, and a `types` filter. Never selectable.
- **A focus point on a school** gives way to it: the school's badge stays inside the ring, and
  the focus point's list row is left out while the badge is drawn.
- **`featureclick`** carries `properties` when the clicked feature's plugin gives them
  (`schoolsPlugin`: the site's own, with `source` and `external_id`). Other plugins' events are
  unchanged.
- **New theme tokens:** `--school-marker` and `--child-care-marker`, fixed colors like the focus
  area's.
- **New message keys:** `mapsdk_location_type_unknown`, `mapsdk_school_address`,
  `mapsdk_school_district`, `mapsdk_school_grades`, `mapsdk_schools_cluster_line`,
  `mapsdk_schools_legend_school`.
- **New API:** `schoolsPlugin`, `SchoolsPluginOptions`, and in `./data` `SchoolsSource`,
  `SchoolLocationProperties`, `LocationType`; `MetadataProvider.locationTypeLabel` (optional);
  `MapPlugin.properties`, `MapPlugin.drawnAt`, `PointsOptions.marksPlaces`,
  `PluginContext.coveredAt`; a `symbols` form of `LegendData`; and two new `ThemeColors` keys
  (`schoolMarker`, `childCareMarker`). Code that builds a `ThemeColors` or a `PluginContext`
  object needs them.

### 0.1.0-beta.11

- **The focus area.** `focusAreaPlugin` marks the place a map is about: an area gets a two-tone
  outline and a wash outside it, and a place gets a two-tone ring with its label, listed as one row
  and clickable for a card with the label alone. `set()` changes it in place.
- **New theme tokens:** `--focus-area`, `--focus-area-casing`, and `--focus-area-wash`. They default
  to fixed colors (a slate line, a white casing and wash), since they sit on the basemap, which
  doesn't follow the page's theme.
- **New API:** `focusAreaPlugin`, `FocusAreaPlugin`, `FocusAreaPluginOptions`, `FocusGeometry`,
  `FeatureListItem.noReading`, `MapPlugin.summarizeEmpty`, and three new `ThemeColors` keys (`focusArea`, `focusAreaCasing`,
  `focusAreaWash`); code that builds a `ThemeColors` object needs them.

### 0.1.0-beta.10

- **Buttons on the pinned card.** `card={{ actions }}`: a snippet of the host's own buttons, given
  the card's feature, whether it's selected, and `toggle()` (the dashboard's Select and Remove).
- **Pick with a modifier.** `pickWith: "modifier"`: a plain click or tap only pins the card, and
  Shift/Cmd/Ctrl-click (or the list's Space or Shift+Enter) toggles the selection. Shift-click now
  reaches the map through MapLibre's box zoom for these plugins; Shift-drag still zooms to a box.
- **Refuse a pick before it shows.** `canSelect(next, ref)` returns `true` or a message: a refused
  pick changes nothing and calls no `onselectionchange`, and the map shows and announces the
  message for 4 s (`map.notice`). An empty message refuses quietly.
- **The feature list's Shift+Enter now picks additively**, as Shift-click on a row does (Enter
  alone replaces, Space adds or removes, as before). This applies with any `pickWith`.
- **New API:** `pickWith`, `canSelect`, `MapContext.togglePick`, `getPickWith`, `notice`,
  `CardOptions`, `CardContext`, and `GlMapLike.unproject` (for hosts that wrap the GL map).
- **Every `MapView` now has a `role="status"` element** (empty unless a pick is refused), so a host
  test that finds "the" status by role inside a map may need to narrow it.

### 0.1.0-beta.9

- **A map with `tooltip="pointer"` comes back after releasing WebGL.** Setting `MapView`'s
  `active` to `false` threw "Cannot read properties of null (reading 'off')" from the tooltip's
  zoom listener, and the map never drew again until a reload. It now releases and rebuilds cleanly.
  In 0.1.0-beta.7 and 0.1.0-beta.8; maps with the default `tooltip="pinned"` weren't affected.

### 0.1.0-beta.8

- **The pinned reading card.** `MapView`'s new `card` prop: a click or tap on a feature pins its
  card, which takes the pointer, has a Close button, and closes with Esc, Close, or a click
  elsewhere on the map. Focusing a feature-list row shows the same card, and Tab reaches it; closing
  it returns focus where it came from. With `card`, a tap always shows the reading: without
  it, a tap's emulated `mouseout` (Chromium, WebKit) still hides the hover card right after the
  tap, as before. Nothing changes without `card`, and with it, selection and `featureclick` behave
  as before.
- **New API:** `MapView`'s `card`, `MapContext.pinned` and `unpin()`. New message key for hosts
  with their own catalog: `mapsdk_card_close` ("Close").

### 0.1.0-beta.7

- **Plugins come back at once after a basemap switch.** After picking another basemap, monitors,
  fire, smoke and the other layers were missing until every tile of the new basemap had loaded
  and drawn (4–10 s on a slow connection). They are now added as soon as the new style loads, as
  sjvair.com's map does. A theme change while tiles are loading no longer waits either.
- **`config.telemetry: false`** turns off MapTiler's telemetry (its usage report) for the page,
  before the map is created. Sessions stay on, so billing by session and the tile cache are
  unchanged. By default nothing changes.
- **The feature list panel and the framed legend fit the map.** They were capped at the window's
  width less 2rem; inside a `MapView` they are now capped at the map's width less 2rem, so a small
  map on a wide screen doesn't overflow. MapView sets `--mapsdk-map-width` for this.

### 0.1.0-beta.6

- **A category reading is shown once.** When a feature's value is its category level's code, the
  list row, the tooltip, and the row's accessible name show only the level label. Smoke rows read
  "Smoke, Light" (was "light Light"), burn status "Burning Discouraged", and heat score
  "Moderate" (the 0–4 number is no longer shown). Number scales such as PM2.5 and fire power are
  unchanged, and a category value that matches no level is still shown.
- **New message key for hosts with their own catalog:** `mapsdk_list_row_level`
  (`"{name}, {level}"`).

### 0.1.0-beta.5

- **Shapes that cover the view are in view.** The feature list and the view summary count a shape
  when it overlaps the view, not only when its center (label point) is inside it. A smoke plume or
  a big region that fills the screen, with its center off-screen, now has a list row and is
  counted. Points are unchanged.
- **Focusing such a shape doesn't move the map.** Before, focusing a row panned to center the
  shape's label point (a plume's could be off Baja). Now the camera stays, and the tooltip pins at
  a point of the shape in view, with no move event. A shape whose label point is on screen still
  pans to it.
- **Hover tooltips** in `"pinned"` mode follow the same rule: a hovered shape whose label point is
  off-screen pins its tooltip inside the view instead of at the map's edge. If the map moves while
  the pointer rests on the shape, the pin is found again when the map settles.
- **`featureclick` from the list** (Enter on a row) reports that same in-view point for such a
  shape, instead of its off-screen label point. A handler that pans to `lngLat` no longer sends
  the map off to the shape's far-away center. Points and on-screen label points report their
  position, as before.
- **New API (all optional):** `FeatureListItem.geometry` and `.bbox`, `MapContext.focusedAnchor`
  and `.anchorFor(item)`, `geometryBbox`, `intersectsBounds`, and the `Bbox` type.

### 0.1.0-beta.4

Defaults from monitor-map 5.0's parity review against sjvair.com's map (4.3.0). Every map gets
them; none is an option.

- **Tooltip times** read like sjvair.com's map, in Pacific time: "4:00 pm Friday Nov 06, 2026"
  (was "Nov 6, 2026, 4:00 PM"). A device in another zone still gets " PT" after the time.
- **The cluster area line is back.** The monitor cluster tooltip's count line reads "3 monitors
  within a 22.619 mi² area". This reverses the 2026-11-04 parity decision of "no area line". The
  wording is new (sjvair.com said "covering"), and the area is the convex hull of the cluster's
  monitors, so clusters of four or more can differ from sjvair.com's number, which followed the
  monitors' order and could cross itself. No line when the area would read 0.000.
- **Fire tooltips are the reading box**: "Fire (MW)", the power in its level's color, beside the
  name and level; "Average" for a group of two or more. Fire values are cut off, not rounded, in
  the tooltip, the list and its accessible names. Every group names its count, a group of 1
  included ("1 fire detection").
- **Smoke plumes show no hover tooltip** and never take the hover from what is beneath them;
  focusing a plume from the feature list still pins its tooltip. This reverses part of milestone
  2's accessibility additions ("tooltips on smoke and fire"): fire keeps a tooltip.
- **Breaking for hosts with their own message catalog:** `mapsdk_hms_fire_detections` is now
  `mapsdk_hms_fire_detections_one` / `_other`. New keys: `mapsdk_hms_fire_box_header`,
  `mapsdk_hms_fire_box_header_no_units`, `mapsdk_hms_fire_average`, `mapsdk_level_with_units`,
  and `mapsdk_monitor_cluster_count_area_one` / `_other`.
- **New API:** `MapPlugin.hoverable`, `shapesPlugin`'s `hoverable`, `pointsPlugin`'s
  `truncateValues`, `FeatureListItem.truncate`, and `FireFeatureProperties`.

## Development

```bash
npm run lint           # Prettier check + ESLint
npm run check          # svelte-check
npm test               # unit, client, and browser (Vitest) projects
npm run test:bundle    # build, then check the light entries stay off the map engine
npm run test:licenses  # build, then check bundled dependencies' licenses
npm run test:e2e       # Playwright on the demo (Chromium, Firefox, WebKit)
npm run build          # svelte-package into dist/
```

See `CLAUDE.md` for the architecture.
