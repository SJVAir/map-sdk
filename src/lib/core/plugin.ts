import type { CustomLayerInterface, LayerSpecification, SourceSpecification } from "@maptiler/sdk";
import type { Geometry } from "geojson";
import type { Snippet } from "svelte";
import type { FormatProvider } from "../data/format.js";
import type { MessageProvider } from "../data/messages.js";
import type { MetadataProvider } from "../data/metadata.js";
import type { NO_LEVEL } from "../data/scale.js";
import type { Level, Scale, ScaleRef } from "../data/scale-types.js";
import type { DataStatus, FeatureRef } from "../data/types.js";
import type { GlMapLike } from "./gl.js";
import type { Hovered, OwnHover } from "./interactions.svelte.js";

export type Providers = {
	metadata: MetadataProvider;
	messages: MessageProvider;
	format: FormatProvider;
};

/**
 * A layer spec without its id (the host assigns it). Distributive: `Omit` over the
 * `LayerSpecification` union would keep only the keys every layer type shares, losing `source`.
 */
export type LayerSpecWithoutId = LayerSpecification extends infer L
	? L extends unknown
		? Omit<L, "id">
		: never
	: never;

export interface FeatureHit {
	pluginId: string;
	ref: FeatureRef;
	refKey: string;
	name: string;
	/**
	 * The rendered feature's properties, for hover content of a hit no plugin lists (e.g. a
	 * cluster bubble's count and aggregates). Unset for ordinary hits.
	 */
	properties?: Readonly<Record<string, unknown>>;
}

/** The topmost feature of a blocking layer that was clicked. */
export interface BlockingClick {
	properties: Record<string, unknown>;
	geometry: Geometry;
}

export interface FeatureListItem {
	refKey: string;
	ref: FeatureRef;
	name: string;
	value: number | string | null;
	level: Level | typeof NO_LEVEL;
	units: string;
	/**
	 * Already-translated text shown in place of `value` and `units` (row, accessible name and
	 * tooltip). Ignored without a level, and when blank.
	 */
	valueText?: string;
	/**
	 * Decimal places to show a numeric `value` with (the built-in plugins take it from the
	 * metadata's display hint). Without it the value is formatted as given.
	 */
	precision?: number;
	/**
	 * Cut a numeric `value` off at `precision` instead of rounding it, so the number never reads
	 * as the next level (e.g. fire power: 9.96 MW shows "9.9", not "10.0", beside "<10"). Default
	 * false.
	 */
	truncate?: boolean;
	lngLat: [number, number];
	/**
	 * The feature's shape. When given, the item is in view (the feature list, the view summary)
	 * when the shape overlaps the view, not only when `lngLat` is inside it, and focusing or
	 * hovering it while `lngLat` is off-screen pins its tooltip at a point of the shape in view
	 * (focus then leaves the camera where it is).
	 */
	geometry?: Geometry;
	/**
	 * `geometry`'s bounding box, `[west, south, east, north]` (`geometryBbox`). Optional; computed
	 * from `geometry` when missing. A plugin listing many shapes should measure it once per data
	 * load, since the list and summary test every item on every move.
	 */
	bbox?: [number, number, number, number];
	selectable: boolean;
	/**
	 * A short text about a feature with no level (e.g. "Level 2 charger"), shown where its level
	 * would be: in the feature list, its row's accessible name, and the generic tooltip. Ignored
	 * when the item has a level. On a `noFigure` item it is the reason beside the "No data" label
	 * instead: in the row's accessible name (when the item has no value) and under the generic
	 * tooltip's chip, not in the visible row.
	 */
	detail?: string;
	/**
	 * Drawn as a no-figure outline (`shapesPlugin`'s `noFigure: "outline"`): where "No level" would
	 * be, its list row, the row's accessible name, the generic tooltip and the view summary read the
	 * Legend's "No data" (or `noFigureLabel`). Ignored when the item has a level. Default false.
	 */
	noFigure?: boolean;
	/**
	 * Already-translated text in place of "No data" on a `noFigure` item (e.g. "Not enough data"),
	 * as the Legend's row reads it. Ignored without `noFigure` or when the item has a level.
	 */
	noFigureLabel?: string;
	/**
	 * A place with no reading (a focus point): its row, accessible name, and tooltip show its name
	 * alone, with no value, level, or "No level". Default false.
	 */
	noReading?: boolean;
}

export type LegendData =
	| {
			pluginId: string;
			title: string;
			units: string;
			scale: Scale;
			/** The source is loading, a new pollutant say: nothing drawn doesn't mean there is none. */
			loading?: true;
			/**
			 * `"gradient"` or `"blocks"` (labeled swatches with the levels' own labels). Absent: a
			 * gradient for range scales and blocks for category scales.
			 */
			display?: "gradient" | "blocks";
			/**
			 * The source's scale reference, when its scale came from the metadata (absent for a
			 * literal `Scale`). The Legend shows one section for plugins with equal references.
			 */
			scaleRef?: ScaleRef;
			/** The entry type's label from the metadata once known: a shared section's title. */
			scaleLabel?: string;
			/** The plugin draws at least one feature with no figure as an outline (`noFigure`). */
			noFigure?: boolean;
			/** Already-translated text of the `noFigure` row in place of "No data". */
			noFigureLabel?: string;
			/**
			 * Already-translated unit line under the section's title (e.g. "lbs per township"), in
			 * place of `units` after the title.
			 */
			unitsLine?: string;
			/** Host content at the foot of the section, below "No data". */
			note?: Snippet;
			/**
			 * `"outline"`: the plugin draws its levels as edges with no fill (`style: "outline"`), so
			 * the legend shows each level as an outlined swatch in the level's color.
			 */
			swatch?: "outline";
			/** `false`: a blocks legend omits each level's threshold text (`legendThresholds: false`). */
			thresholds?: false;
	  }
	| {
			pluginId: string;
			title: string;
			/**
			 * One entry per kind of marker: decorative inline SVG (map-sdk's own presets' trusted
			 * markup, never host text) beside its label.
			 */
			symbols: Array<{ label: string; markup: string }>;
			/** Already-translated unit line under the section's title. */
			unitsLine?: string;
			/** Host content at the foot of the section, below the symbols. */
			note?: Snippet;
	  }
	| {
			pluginId: string;
			status: DataStatus;
			/** The plugin's `legendNote`, shown under an unavailable status. */
			note?: Snippet;
	  };

export interface ClickEvent {
	hits: FeatureHit[];
	/** `modifier || touch`: today's "add to the selection" in multiple mode. */
	additive: boolean;
	/** Shift, ⌘, or Ctrl was held. */
	modifier: boolean;
	/** A touch tap. */
	touch: boolean;
	/**
	 * A Shift-click that MapLibre's box zoom swallowed (it fires `boxzoomcancel` instead of
	 * `click`). Only `"modifier"` mode acts on it, so other maps behave as before.
	 */
	boxZoom?: boolean;
	lngLat: [number, number];
}

/**
 * What a plugin's `setup` gets. Everything added through it is removed automatically when the
 * plugin is torn down, whether or not the plugin's own teardown cleans up.
 */
export interface PluginContext {
	/**
	 * The GL map. Don't use it after teardown: do late async work (an image that finishes
	 * loading, a fetch) through the context's methods, which do nothing once torn down.
	 */
	readonly gl: GlMapLike;
	/** `${mapUid}:${pluginId}:${local}` */
	id(local: string): string;
	readonly metadata: MetadataProvider;
	readonly messages: MessageProvider;
	readonly format: FormatProvider;
	/** Returns the namespaced id; removed on teardown. */
	addSource(local: string, spec: SourceSpecification): string;
	/** Returns the namespaced id; removed on teardown, before sources. */
	addLayer(local: string, spec: LayerSpecWithoutId): string;
	/**
	 * Adds a MapLibre custom layer (e.g. a wind layer from a library the host adds) in the
	 * plugin's draw-order slot, with the same lifecycle as `addLayer`. `create` gets the
	 * namespaced id, which the layer must use; the object it returns is added as is, never copied,
	 * and `create` runs again on each restyle, so build a fresh layer every time. Returns the id.
	 */
	addCustomLayer(local: string, create: (id: string) => CustomLayerInterface): string;
	/** Adds the image as `id(local)`; removed on teardown. */
	addImage(local: string, image: HTMLImageElement | ImageData): void;
	/** Registers layers for click, hover, tooltip, and `featuresAt`. */
	interactive(
		layerIds: string[],
		toHit: (props: Record<string, unknown>) => FeatureHit | null
	): void;
	/**
	 * Layers that hide what is beneath them (e.g. cluster bubbles): where one is topmost, a click
	 * picks nothing and calls `onClick` with that feature, and the hover is `toHover`'s hit for it
	 * (for its tooltip), or nothing. `toHover` must have no side effects (lookups call it too).
	 */
	blocking(
		layerIds: string[],
		toHover?: (props: Record<string, unknown>) => FeatureHit | null,
		onClick?: (feature: BlockingClick) => void
	): void;
	/** A layer event listener (e.g. a cluster click), removed on teardown. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- MapLibre's event payloads vary
	on(type: string, layerId: string, listener: (e: any) => void): void;
	/** Reactive. */
	readonly selectedKeys: ReadonlySet<string>;
	/**
	 * True while another plugin on the map draws a marker at exactly `lngLat` (its `drawnAt`).
	 * Reactive.
	 */
	coveredAt(lngLat: [number, number]): boolean;
	/**
	 * Reactive. `pluginId`'s own topmost feature under the pointer and where the pointer entered
	 * it, whatever lies on top of it (another plugin's marker, a cluster bubble), hoverable or not,
	 * and whether the move came from touch. Changes only when the feature or `touch` changes. Null
	 * off its features. The first call starts watching that plugin until this plugin is torn down;
	 * moves query nothing extra for plugins nobody watches.
	 */
	hoverOf(pluginId: string): OwnHover | null;
	/** Reactive. The map's pinned card (`MapContext.pinned`). */
	readonly pinned: Hovered | null;
	/** Reactive. The map's keyboard-focused list item (`MapContext.focusedKey`). */
	readonly focusedKey: string | null;
	/** Reactive. The pointer is over this map's pinned card (the hover tooltip never takes it). */
	readonly pointerInCard: boolean;
	/** An `$effect.root` torn down with the plugin. */
	effect(fn: () => void | (() => void)): void;
}

/** A credit line for a plugin's data (`MapPlugin.credit`). */
export interface PluginCredit {
	/** Plain text. */
	text: string;
	/** Where the credit links to; anything but an http(s) address is left out. */
	url?: string;
}

/**
 * A layer of data on a map. A plugin object keeps per-map state, so it belongs to one map: create
 * one plugin per map (adding an object that is set up on another map throws).
 */
export interface MapPlugin {
	id: string;
	/** Already-translated layer name, for the selection bar and view summary. */
	label?: string;
	/** The metadata dataset the plugin's data comes from (for attribution); may change with its source. */
	readonly dataset?: string;
	/**
	 * A credit the plugin's data must carry, for data with no metadata dataset. Shown in the map's
	 * credits beside the datasets', once per text; null or unset for none. Reactive.
	 */
	readonly credit?: PluginCredit | null;
	/** Adds sources, layers, and icons; returns its teardown. Runs only once a style is loaded. */
	setup(ctx: PluginContext): () => void;
	legend?(): LegendData | null;
	features?(): FeatureListItem[];
	/**
	 * A feature's source properties by its `refKey`, for `featureclick` (e.g. a school's
	 * `external_id`); `undefined` when the plugin has none for it.
	 */
	properties?(refKey: string): Readonly<Record<string, unknown>> | undefined;
	/**
	 * True while one of the plugin's features at exactly `lngLat` is drawn as its own marker: in
	 * its zoom range and not gathered into a cluster. A focus point there gives way to it (see
	 * `PluginContext.coveredAt`). Reactive: re-runs as the map settles.
	 */
	drawnAt?(lngLat: [number, number]): boolean;
	selectable?: boolean;
	/**
	 * Which plugin's feature the hover tooltip shows where several are under the pointer: the
	 * highest wins, the topmost on a tie. Default 0. Over a blocking layer (a cluster bubble), a
	 * feature beneath shows only if its plugin's priority is higher than the blocking plugin's.
	 * Clicks ignore this (topmost first), and a blocking layer on top still blocks them.
	 */
	hoverPriority?: number;
	/**
	 * False: the plugin's features never take the hover (so no hover tooltip and no pointer
	 * cursor) and never hide a feature beneath from it, as if they weren't rendered. Clicks,
	 * `featuresAt`, and keyboard focus from the list are unchanged. Default true.
	 */
	hoverable?: boolean;
	/**
	 * False: the view summary (the map's live region) has no line for this plugin while none of
	 * its features is in view, instead of "0 <layer>" (the focus area, which is often an area or
	 * nothing). Default true.
	 */
	summarizeEmpty?: boolean;
	displayOptions?: Snippet;
	/** Richer tooltip content for one of this plugin's features, below its name. */
	tooltip?(item: FeatureListItem): Snippet | undefined;
	/**
	 * Set when this plugin's `tooltip` content shows the feature's name itself, so the generic
	 * tooltip leaves its name header out. Default false.
	 */
	tooltipShowsName?: boolean;
	/**
	 * False: a touch tap on one of this plugin's features leaves no hover tooltip (a phone has no
	 * pointer to move off it, so it would stay until the next tap). A mouse hover still shows one,
	 * and a pinned card (`MapView`'s `card`), list focus and clicks are unchanged. Where features
	 * overlap, the plugin whose hit wins the hover decides. Default true.
	 */
	tooltipOnTouch?: boolean;
	/**
	 * Reactive. False while the feature's hover tooltip should stay away, such as while the host's
	 * own popup shows that feature. Like `tooltipOnTouch`, it leaves a pinned card, list focus and
	 * clicks unchanged. Default: always shown.
	 */
	showsTooltip?(refKey: string): boolean;
	/**
	 * Tooltip content for a hovered hit that isn't a listed feature (e.g. a cluster bubble's hover
	 * hit from `PluginContext.blocking`).
	 */
	hoverTooltip?(hit: FeatureHit): Snippet | undefined;
	/**
	 * The item for a feature this plugin draws but doesn't list (a hover lens's sections), so its
	 * tooltip and card show its `tooltip` content and value. Not listed, never focused or selected.
	 */
	itemFor?(refKey: string): FeatureListItem | undefined;
}
