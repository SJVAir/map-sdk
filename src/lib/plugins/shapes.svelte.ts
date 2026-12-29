import type { ExpressionSpecification } from "@maptiler/sdk";
import type { Feature, FeatureCollection, Geometry, Position } from "geojson";
import { geometryBbox, type Bbox } from "../core/shape-view.js";
import { untrack } from "svelte";
import type { Snippet } from "svelte";
import type {
	FeatureListItem,
	LegendData,
	MapPlugin,
	PluginContext,
	Providers
} from "../core/plugin.js";
import type { PointsTooltipEnv } from "./points.svelte.js";
import { decodeRef, selectionId } from "../data/refs.js";
import { levelFor, NO_LEVEL } from "../data/scale.js";
import type { Scale } from "../data/scale-types.js";
import type { DataSource, MapFeatureProperties } from "../data/types.js";
import {
	createScaleResolver,
	NO_SCALE,
	datasetOf,
	scaleKey,
	type Resolved
} from "./scale-resolution.svelte.js";
import { hitFromProps, hostLegend, SELECTED_OPACITY } from "./shared.js";
import { zoomRanged, type ZoomRange } from "./zoom-range.svelte.js";
import { LENS_PARENT, type LensParentHooks } from "./lens-hooks.js";
import { asDataURI, SELECTED_OVERLAY_PADDING, selectedOverlay } from "./icons.js";
import {
	colorExpression,
	levelKeyExpression,
	opacityExpression,
	themeColors,
	type ThemeColors
} from "./style.js";

/** What shapes tooltip content gets: the same as points' (`PointsTooltipEnv`). */
export type ShapesTooltipEnv = PointsTooltipEnv;

export interface ShapesOptions<P extends MapFeatureProperties> {
	id: string;
	source: DataSource<P>;
	/** Already-translated layer name for the list and summary. */
	layerLabel: string;
	/** `choropleth` fills by the source's scale; `plain` is neutral with no legend. */
	mode: "plain" | "choropleth";
	selectable?: boolean;
	/** Whether `features()` lists this plugin's features. Default true. */
	listed?: boolean;
	/** Fill opacity where a level sets none. Default 0.6. */
	fillOpacity?: number;
	/**
	 * Edge of the shapes. `theme` (default) is a 1px `--foreground` line; `level` draws it in the
	 * level's color at the level's opacity (choropleth); `none` draws no outline layer
	 * (so LineString geometries are not drawn either).
	 */
	outline?: "theme" | "level" | "none";
	/**
	 * `fill` (default) shades the shapes by level. `outline` (choropleth only) draws no fill: each
	 * shape gets an edge 2px wide in its level's color at full line opacity. The `outline` option
	 * is ignored then, because the edge layer is always drawn, and so is `fillOpacity`. With the
	 * default `noFigure: "neutral"`, a shape with no level gets a 2px neutral edge, so pass only the
	 * features to outline. Under `noFigure: "outline"`, a shape with no level keeps a 1px
	 * `--foreground` edge.
	 */
	style?: "fill" | "outline";
	/**
	 * Whether this layer's features take hover and clicks. Default true. `false` registers none of
	 * its layers for interaction, so clicks and hover pass to whatever is beneath; the pointer
	 * cursor and `featuresAt` skip it too. List focus, selection and the legend are unchanged, and
	 * the features are still listed (see `listed`).
	 */
	pickable?: boolean;
	/**
	 * How a feature with no figure (no level on the scale, as the list's "No level") draws in
	 * choropleth mode. `neutral` (default) fills it in the neutral color like any other;
	 * `outline` draws no fill and a `--foreground` outline, whatever `outline` is (with `none`, a
	 * line layer for those features alone), and the legend gets a "No data" row while any shows.
	 */
	noFigure?: "neutral" | "outline";
	/**
	 * Already-translated text in place of "No data" for this layer's no-figure features (e.g.
	 * "Not enough data"): the legend's row, the list row, its accessible name, the tooltip's chip
	 * and the view summary. Only under `noFigure: "outline"`; trimmed, and empty means unset.
	 */
	noFigureLabel?: string;
	/**
	 * A short, already-translated text for a feature with no level, as `pointsPlugin`'s: under
	 * `noFigure: "outline"` the reason beside the no-figure label (the row's accessible name and
	 * under the tooltip's chip, not the visible row), given only to a drawn no-figure outline (not
	 * while the scale loads or is unavailable, nor to a line); else in place of "No level".
	 * Trimmed; empty or undefined means none. Ignored for a feature with a level.
	 */
	detail?(props: P): string | undefined;
	/**
	 * Already-translated text for a feature with a level, shown in place of its value and units in
	 * the list row, its accessible name and the tooltip. Trimmed; empty or undefined means none.
	 * Not called for a feature with no level (nor while the scale loads or is unavailable).
	 */
	valueText?(props: P): string | undefined;
	/**
	 * False: hovering a shape shows no tooltip and doesn't hide what is beneath it
	 * (`MapPlugin.hoverable`); list focus still shows it. Default true.
	 */
	hoverable?: boolean;
	/**
	 * Limits every layer the plugin draws to a zoom range, as `pointsPlugin`'s: visible from `min`
	 * (inclusive) up to `max` (exclusive) of the camera zoom, so ranges that meet leave no gap on a
	 * globe. Out of its range the plugin also lists no features and gives no legend. Default: all
	 * zooms.
	 */
	zoomRange?: ZoomRange;
	/**
	 * Content for a shape's tooltip and pinned card, below its name; `props` are its source
	 * properties. A pinned card's links and buttons work.
	 */
	tooltip?(item: FeatureListItem, props: P, env: ShapesTooltipEnv): Snippet | undefined;
	/** The `tooltip` content shows the shape's name itself, so no name header is drawn above it. */
	tooltipShowsName?: boolean;
	/** Already-translated unit line under the legend section's title, e.g. "lbs per township". */
	legendUnits?: string;
	/** Host content at the foot of the plugin's legend section, below "No data". */
	legendNote?: Snippet;
	/**
	 * How the legend shows a range scale: a gradient (default) or labeled blocks, as on
	 * `pointsPlugin` (blocks read better with many classes).
	 */
	legendDisplay?: "gradient" | "blocks";
	/**
	 * `false`: a blocks legend shows each level's label alone, without the "from {value}" threshold
	 * text, for levels whose labels already state their range. Default `true`.
	 */
	legendThresholds?: boolean;
}

/** The check image is drawn at this multiple of its size and scaled down, for sharp HiDPI. */
const IMAGE_RATIO = 2;
/** The check mark badge is sized for a marker this many pixels across. */
const CHECK_SIZE = 12;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const DEFAULT_FILL_OPACITY = 0.6;
const OUTLINE_WIDTH = 1;
/** Width of the edge under `style: "outline"`. */
const OUTLINE_STYLE_WIDTH = 2;
const LINE_WIDTH = 2;
const SELECTED_WIDTH = 3;
const LINE_TYPES = ["LineString", "MultiLineString"];
/** A parent under a lens (`shapesLens`): its fill draws transparent. */
const LENS_HIDDEN: ExpressionSpecification = ["boolean", ["feature-state", "lensHidden"], false];

/**
 * Drawn as a no-figure outline under `noFigure: "outline"`: a shape that isn't a line, with no level
 * on `scale`. Lines keep their level line. The legend's "No data" row and the items' `noFigure`.
 */
function drawnAsNoFigure(feature: Feature<Geometry | null>, scale: Scale): boolean {
	return (
		!!feature.geometry &&
		!LINE_TYPES.includes(feature.geometry.type) &&
		!!feature.properties &&
		levelFor(feature.properties.value, scale) === NO_LEVEL
	);
}

/** Twice the signed area of a ring, absolute. */
function ringArea(ring: Position[]): number {
	let sum = 0;
	for (let i = 0; i < ring.length - 1; i++) {
		sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
	}
	return Math.abs(sum);
}

/** Centroid of a ring (the area-weighted one; the vertex mean for a degenerate ring). */
function ringCentroid(ring: Position[]): [number, number] {
	let area = 0;
	let cx = 0;
	let cy = 0;
	for (let i = 0; i < ring.length - 1; i++) {
		const cross = ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
		area += cross;
		cx += (ring[i][0] + ring[i + 1][0]) * cross;
		cy += (ring[i][1] + ring[i + 1][1]) * cross;
	}
	if (area === 0) {
		const n = Math.max(ring.length - 1, 1);
		const sum = ring.slice(0, n).reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
		return [sum[0] / n, sum[1] / n];
	}
	return [cx / (3 * area), cy / (3 * area)];
}

/** The point used to place a feature in lists: its largest ring's centroid, or a line's midpoint. */
export function labelPoint(geometry: Geometry): [number, number] | null {
	switch (geometry.type) {
		case "Point":
			return [geometry.coordinates[0], geometry.coordinates[1]];
		case "Polygon":
		case "MultiPolygon": {
			const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
			let best: Position[] | null = null;
			let bestArea = -1;
			for (const polygon of polygons) {
				const outer = polygon[0];
				if (!outer?.length) continue;
				const area = ringArea(outer);
				if (area > bestArea) {
					best = outer;
					bestArea = area;
				}
			}
			return best ? ringCentroid(best) : null;
		}
		case "LineString":
		case "MultiLineString": {
			const lines = geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates;
			const longest = lines.reduce<Position[]>((a, b) => (b.length > a.length ? b : a), []);
			const mid = longest[Math.floor(longest.length / 2)];
			return mid ? [mid[0], mid[1]] : null;
		}
		default:
			return null;
	}
}

/**
 * Polygons and lines, plain (neutral) or filled by value from a scale (choropleth), with a
 * thin outline and a thicker highlight outline on selected features.
 */
export function shapesPlugin<P extends MapFeatureProperties>(options: ShapesOptions<P>): MapPlugin {
	const { id: pluginId, source, layerLabel, mode } = options;
	const selectable = options.selectable ?? false;
	const fillOpacity = options.fillOpacity ?? DEFAULT_FILL_OPACITY;
	const choropleth = mode === "choropleth";
	const outlineMode = options.outline ?? "theme";
	const outlineNoFigure = choropleth && options.noFigure === "outline";
	const outlineStyle = choropleth && options.style === "outline";
	const pickable = options.pickable ?? true;
	const range = zoomRanged(options.zoomRange);
	const withHostLegend = hostLegend(options.legendUnits, options.legendNote);
	const noFigureLabel = (outlineNoFigure && options.noFigureLabel?.trim()) || undefined;

	// A lens over these shapes (see `lens-hooks.ts`). Plugin-level, so it outlives restyles.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
	let lensHidden: ReadonlySet<string> = new Set();
	/** The paint has the lens case: set the first time a lens hides something. */
	let lensPaint = false;
	/** The current setup's way to apply the hidden set and rebuild its layers. */
	let lensLive: { apply(): void; rebuild(): void } | null = null;
	/** Set up on a map now, for a lens over these shapes. */
	let setUp = $state(false);
	const parentKeys = $derived(
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
		new Set(
			(source.features?.features ?? [])
				.map((f) => f.properties?.refKey)
				.filter((k): k is string => typeof k === "string")
		)
	);
	/** `paint` hidden under a lens, once a lens has hidden something. */
	const underLens = <T>(paint: ExpressionSpecification | T): ExpressionSpecification | T =>
		lensPaint ? (["case", LENS_HIDDEN, 0, paint] as ExpressionSpecification) : paint;

	const scales = createScaleResolver(pluginId, layerLabel, source);
	/** Plain mode ignores the source's scale. */
	const currentScale = (): Resolved | null => (choropleth ? scales.current() : NO_SCALE);
	const legend = (): LegendData | null => {
		if (!choropleth || !range.shown) return null;
		const hosted = withHostLegend(scales.legend());
		const data =
			hosted && "scale" in hosted && options.legendDisplay
				? { ...hosted, display: options.legendDisplay }
				: hosted;
		if (!data || !("scale" in data)) return data;
		const shown: LegendData =
			options.legendThresholds === false ? { ...data, thresholds: false } : data;
		if (outlineStyle) return withNoFigure({ ...shown, swatch: "outline" });
		if (!outlineNoFigure) return shown;
		return withNoFigure(shown);
	};
	const withNoFigure = (data: LegendData): LegendData => {
		if (!("scale" in data) || !outlineNoFigure) return data;
		const { scale } = data;
		// Lines are never drawn as outlines, so they never add the "No data" row.
		const some = source.features?.features.some((f) => drawnAsNoFigure(f, scale));
		return some ? { ...data, noFigure: true, ...(noFigureLabel && { noFigureLabel }) } : data;
	};

	// Each feature's label point and bbox, measured once per feature object (once per data load):
	// `features()` runs on every move. Per plugin instance, so two maps share nothing.
	const measured = new WeakMap<Feature, { lngLat: [number, number] | null; bbox: Bbox | null }>();
	const measure = (feature: Feature<Geometry>) => {
		let m = measured.get(feature);
		if (!m) {
			m = { lngLat: labelPoint(feature.geometry), bbox: geometryBbox(feature.geometry) };
			measured.set(feature, m);
		}
		return m;
	};

	function features(): FeatureListItem[] {
		const collection = source.features;
		if (!collection || !range.shown) return [];
		const resolved = currentScale();
		const scale = resolved === null || resolved === "unavailable" ? null : resolved;
		const precision = choropleth ? scales.precision() : 1;
		const items: FeatureListItem[] = [];
		for (const feature of collection.features) {
			const props = feature.properties;
			if (!props || !feature.geometry) continue;
			const ref = decodeRef(props.refKey);
			if (!ref) continue;
			const { lngLat, bbox } = measure(feature);
			if (!lngLat) continue;
			const level = scale ? levelFor(props.value, scale) : NO_LEVEL;
			const noFigure = outlineNoFigure && scale !== null && drawnAsNoFigure(feature, scale);
			// Under outline, the reason goes only with a drawn no-figure outline (never in the
			// visible row while the scale is loading or unavailable).
			const wantsDetail = level === NO_LEVEL && (noFigure || !outlineNoFigure);
			const detail = wantsDetail ? options.detail?.(props)?.trim() : undefined;
			const text = level !== NO_LEVEL ? options.valueText?.(props)?.trim() : undefined;
			items.push({
				refKey: props.refKey,
				ref,
				name: props.name,
				value: props.value,
				level,
				units: scale?.units ?? "",
				precision,
				lngLat,
				geometry: feature.geometry,
				...(bbox && { bbox }),
				selectable: selectable && selectionId(ref) !== null,
				...(detail && { detail }),
				...(text && { valueText: text }),
				...(noFigure && { noFigure: true, ...(noFigureLabel && { noFigureLabel }) })
			});
		}
		return items;
	}

	const toHit = (props: Record<string, unknown>) => hitFromProps(pluginId, props);

	/** The map's providers while set up; tooltips give nothing otherwise. */
	let providers: Providers | null = null;

	function featureTooltip(item: FeatureListItem): Snippet | undefined {
		if (!providers || !options.tooltip) return undefined;
		const props = source.features?.features.find(
			(f) => f.properties?.refKey === item.refKey
		)?.properties;
		if (!props) return undefined;
		const resolved = currentScale();
		const scale = resolved === null || resolved === "unavailable" ? null : resolved;
		const precision = choropleth ? scales.precision() : 1;
		return options.tooltip(item, props, { ...providers, scale, precision });
	}

	function setup(ctx: PluginContext): () => void {
		let dead = false;
		const { gl } = ctx;
		const container = gl.getCanvas().closest?.("[data-mapsdk-map]") ?? null;
		const theme: ThemeColors = themeColors(container);

		let sourceId: string | null = null;
		let checkSourceId: string | null = null;
		/** refKey → label point, from the latest data. */
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
		let labels = new Map<string, [number, number]>();
		/** Namespaced ids of the layers currently on the map, in draw order. */
		let layers: string[] = [];
		/** The scale (by `scaleKey`) the layers on the map were built for. */
		let builtKey: string | null = null;
		let interactiveDone = false;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
		let applied = new Set<string>();
		providers = { metadata: ctx.metadata, messages: ctx.messages, format: ctx.format };
		const stopRange = range.track(
			gl,
			() => layers,
			() => dead
		);

		function removeLayers(): void {
			for (const layerId of layers.toReversed()) {
				if (gl.getLayer(layerId)) gl.removeLayer(layerId);
			}
			layers = [];
			builtKey = null;
		}

		function buildLayers(scale: Scale, src: string): void {
			removeLayers();
			const isLine: ExpressionSpecification = ["match", ["geometry-type"], LINE_TYPES, true, false];
			const lineColor: ExpressionSpecification | string = choropleth
				? ([
						"case",
						isLine,
						colorExpression(scale, "value", theme.neutral),
						theme.foreground
					] as ExpressionSpecification)
				: theme.foreground;
			// A feature with no level: no fill and a foreground line under `noFigure: "outline"`.
			const noFig = ["==", levelKeyExpression(scale, "value"), ""] as ExpressionSpecification;
			// The outline's no-figure case: polygons only, so LineStrings keep their level line.
			const noFigShape = ["all", ["!", isLine], noFig] as ExpressionSpecification;
			const unlessNoFigure = <T>(
				figure: ExpressionSpecification | T,
				none: string | number,
				when: ExpressionSpecification = noFig
			): ExpressionSpecification | T =>
				outlineNoFigure ? (["case", when, none, figure] as ExpressionSpecification) : figure;
			const fill = ctx.addLayer(
				"fill",
				range.zoomed({
					type: "fill",
					source: src,
					paint: {
						"fill-color": choropleth
							? colorExpression(scale, "value", theme.neutral)
							: theme.neutral,
						"fill-opacity": choropleth
							? outlineStyle
								? underLens(0)
								: underLens(unlessNoFigure(opacityExpression(scale, "value", fillOpacity), 0))
							: fillOpacity
					}
				})
			);
			const byLevel = outlineMode === "level" && choropleth;
			const outline =
				outlineMode === "none" && !outlineStyle
					? null
					: ctx.addLayer(
							"outline",
							range.zoomed({
								type: "line",
								source: src,
								paint: outlineStyle
									? {
											"line-color": unlessNoFigure(
												colorExpression(scale, "value", theme.neutral),
												theme.foreground,
												noFigShape
											),
											"line-opacity": underLens(1),
											"line-width": unlessNoFigure(OUTLINE_STYLE_WIDTH, OUTLINE_WIDTH, noFigShape)
										}
									: {
											"line-color": byLevel
												? unlessNoFigure(
														colorExpression(scale, "value", theme.neutral),
														theme.foreground,
														noFigShape
													)
												: lineColor,
											...(byLevel
												? {
														"line-opacity": underLens(
															unlessNoFigure(
																opacityExpression(scale, "value", fillOpacity),
																1,
																noFigShape
															)
														)
													}
												: {}),
											"line-width": [
												"case",
												isLine,
												LINE_WIDTH,
												OUTLINE_WIDTH
											] as ExpressionSpecification
										}
							})
						);
			// With no outline layer, no-figure features still need their line to be seen.
			const noFigureLine =
				outlineNoFigure && outlineMode === "none" && !outlineStyle
					? ctx.addLayer(
							"no-figure",
							range.zoomed({
								type: "line",
								source: src,
								filter: noFigShape,
								paint: { "line-color": theme.foreground, "line-width": OUTLINE_WIDTH }
							})
						)
					: null;
			const selectedLayer = ctx.addLayer(
				"selected",
				range.zoomed({
					type: "line",
					source: src,
					paint: {
						"line-color": theme.highlight,
						"line-width": SELECTED_WIDTH,
						"line-opacity": SELECTED_OPACITY
					}
				})
			);
			const check = ctx.addLayer(
				"check",
				range.zoomed({
					type: "symbol",
					source: checkSourceId!,
					layout: {
						"icon-image": ctx.id("selected"),
						"icon-size": 1 / IMAGE_RATIO,
						"icon-allow-overlap": true,
						"icon-ignore-placement": true
					}
				})
			);
			layers = [fill, outline ?? noFigureLine, selectedLayer, check].filter(
				(id): id is string => id !== null
			);
			// Layer ids repeat across rebuilds; register them once.
			if (!interactiveDone && pickable) {
				interactiveDone = true;
				ctx.interactive(outline ? [fill, outline] : [fill], toHit);
			}
			builtKey = scaleKey(scale);
		}

		/** One check-mark point per selected feature present in the data. */
		function updateCheck(keys: ReadonlySet<string>): void {
			if (!checkSourceId) return;
			const out: Feature[] = [];
			for (const key of keys) {
				const at = labels.get(key);
				if (at)
					out.push({
						type: "Feature",
						geometry: { type: "Point", coordinates: at },
						properties: {}
					});
			}
			(gl.getSource(checkSourceId) as { setData(d: FeatureCollection): void }).setData({
				type: "FeatureCollection",
				features: out
			});
		}

		function applySelection(keys: ReadonlySet<string>): void {
			if (!sourceId) return;
			updateCheck(keys);
			for (const key of applied) {
				if (!keys.has(key)) gl.removeFeatureState({ source: sourceId, id: key }, "selected");
			}
			for (const key of keys) {
				if (!applied.has(key))
					gl.setFeatureState({ source: sourceId, id: key }, { selected: true });
			}
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
			applied = new Set(keys);
		}

		function render(reactive: FeatureCollection<Geometry, P> | null, scale: Resolved | null): void {
			// Plain objects: MapLibre structured-clones the data to its worker, which a proxy fails.
			const data = ($state.snapshot(reactive) ?? {
				type: "FeatureCollection",
				features: [] as Feature[]
			}) as FeatureCollection;
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
			labels = new Map();
			for (const feature of data.features) {
				const props = feature.properties as P | null;
				const at = props && feature.geometry ? labelPoint(feature.geometry) : null;
				if (props && at) labels.set(props.refKey, at);
			}
			if (sourceId) {
				(gl.getSource(sourceId) as { setData(d: FeatureCollection): void }).setData(data);
			} else {
				sourceId = ctx.addSource("shapes", { type: "geojson", data, promoteId: "refKey" });
				checkSourceId = ctx.addSource("check", { type: "geojson", data: EMPTY });
			}
			if (scale === null || scale === "unavailable") {
				removeLayers();
			} else if (builtKey !== scaleKey(scale)) {
				buildLayers(scale, sourceId);
			}
			applySelection(untrack(() => ctx.selectedKeys));
			applyLensHidden();
		}

		/** The `lensHidden` states this setup has set. */
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
		let lensApplied = new Set<string>();
		function applyLensHidden(): void {
			if (!sourceId) return;
			for (const key of lensApplied) {
				if (!lensHidden.has(key))
					gl.removeFeatureState({ source: sourceId, id: key }, "lensHidden");
			}
			for (const key of lensHidden) {
				if (!lensApplied.has(key)) {
					gl.setFeatureState({ source: sourceId, id: key }, { lensHidden: true });
				}
			}
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, not reactive
			lensApplied = new Set(lensHidden);
		}
		setUp = true;
		lensLive = {
			apply: applyLensHidden,
			rebuild() {
				const scale = untrack(currentScale);
				if (sourceId && scale !== null && scale !== "unavailable") buildLayers(scale, sourceId);
			}
		};

		if (typeof Image !== "undefined") {
			const total = CHECK_SIZE + 2 * SELECTED_OVERLAY_PADDING;
			const image = new Image(total * IMAGE_RATIO, total * IMAGE_RATIO);
			image.onload = () => {
				if (!dead) ctx.addImage("selected", image);
			};
			image.src = asDataURI(
				selectedOverlay(theme.highlight, theme.highlightForeground, CHECK_SIZE)
			);
		}

		if (choropleth) scales.track(ctx, () => dead);

		ctx.effect(() => {
			const collection = source.features;
			const scale = currentScale();
			untrack(() => render(collection, scale));
		});

		ctx.effect(() => {
			const keys = ctx.selectedKeys;
			untrack(() => applySelection(keys));
		});

		return () => {
			dead = true;
			stopRange();
			providers = null;
			lensLive = null;
			setUp = false;
		};
	}

	const plugin: MapPlugin = {
		id: pluginId,
		label: layerLabel,
		get dataset() {
			return datasetOf(source);
		},
		setup,
		legend,
		selectable
	};
	if (options.listed ?? true) plugin.features = features;
	if (options.hoverable === false) plugin.hoverable = false;
	if (options.tooltip) plugin.tooltip = featureTooltip;
	const hooks: LensParentHooks = {
		choropleth,
		get shown() {
			return range.shown;
		},
		get scaled() {
			const scale = currentScale();
			return scale !== null && scale !== "unavailable";
		},
		get live() {
			return setUp;
		},
		get keys() {
			return parentKeys;
		},
		geometryOf(refKey) {
			return (
				source.features?.features.find((f) => f.properties?.refKey === refKey)?.geometry ?? null
			);
		},
		setHidden(keys) {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
			lensHidden = new Set(keys);
			if (!lensPaint && keys.size > 0) {
				lensPaint = true;
				lensLive?.rebuild();
			}
			lensLive?.apply();
		}
	};
	(plugin as { [LENS_PARENT]?: LensParentHooks })[LENS_PARENT] = hooks;
	if (options.tooltipShowsName) plugin.tooltipShowsName = true;
	return plugin;
}
