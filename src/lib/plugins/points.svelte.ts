import type {
	ExpressionSpecification,
	FilterSpecification,
	GeoJSONSourceSpecification
} from "@maptiler/sdk";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { GlMapLike } from "../core/gl.js";
import { untrack, type Snippet } from "svelte";
import type {
	FeatureHit,
	FeatureListItem,
	LegendData,
	LayerSpecWithoutId,
	MapPlugin,
	PluginContext,
	Providers
} from "../core/plugin.js";
import { decodeRef, selectionId } from "../data/refs.js";
import { levelFor, NO_LEVEL, numericValue } from "../data/scale.js";
import type { Scale } from "../data/scale-types.js";
import type { DataSource, MapFeatureProperties } from "../data/types.js";
import { formatValue } from "../ui/value-format.js";
import { SELECTED_OVERLAY_PADDING, selectedOverlay } from "./icons.js";
import { IMAGE_RATIO, MarkerImages } from "./marker-images.svelte.js";
import {
	clusterHit,
	clusterLeaves,
	COUNT_DOT_RADIUS,
	COUNT_RADIUS,
	COUNT_SUM,
	countClusterLayers,
	defaultClusterLayers,
	parseClusterHit,
	zoomIntoCluster,
	type ClusterInfo,
	type ClusterLayerArgs,
	type ClusterLayers
} from "./points-clusters.js";
import { hitFromProps, hostLegend, SELECTED_OPACITY } from "./shared.js";
import { zoomRanged, type ZoomRange } from "./zoom-range.svelte.js";
import {
	createScaleResolver,
	datasetOf,
	scaleKey,
	type Resolved
} from "./scale-resolution.svelte.js";
import {
	colorExpression,
	levelKeyExpression,
	opacityExpression,
	readableTextExpression,
	themeColors,
	type ThemeColors
} from "./style.js";

export type { ClusterInfo, ClusterLayerArgs } from "./points-clusters.js";

/** What tooltip content gets: the map's providers and the plugin's resolved scale. */
export interface PointsTooltipEnv extends Providers {
	/** Null while it resolves or when unavailable. */
	scale: Scale | null;
	/** Decimal places for values, as the list items carry it. */
	precision: number;
}

export interface PointsOptions<P extends MapFeatureProperties> {
	id: string;
	source: DataSource<P>;
	/** Already-translated layer name for the list and summary. */
	layerLabel: string;
	selectable?: boolean;
	/**
	 * How a selected feature shows. "ring" (default): a highlight ring and check mark over it.
	 * "enlarge": the icon draws at 1.3x with no ring (icons only; circles are unchanged).
	 */
	selectedStyle?: "ring" | "enlarge";
	icon?: {
		/** `scale` is the resolved scale: null while it resolves or when unavailable. */
		category(props: P, scale: Scale | null): string;
		/**
		 * An SVG `size` pixels square, filled with `color`; `theme` for outlines. `levelIndex` is the
		 * level's position in the scale, or -1 for the neutral image.
		 */
		draw(category: string, color: string, theme: ThemeColors, levelIndex?: number): string;
		size: number;
		/** Draws in `mutedColor` whatever the value (e.g. an inactive monitor). */
		muted?(props: P): boolean;
		/** The color of muted images. Default: the theme's `--muted-foreground`. */
		mutedColor?: string;
	};
	/** Used when there is no `icon`. */
	circle?: { radius: number };
	/**
	 * One clustered source per group. Cluster bubbles hide what is beneath them from clicks and
	 * hovers; clicking one zooms in to expand it.
	 */
	cluster?: {
		radius: number;
		maxZoom: number;
		groupBy?(props: P): string;
		/** MapLibre `clusterProperties`: aggregates the layers and tooltip can read. */
		properties?: GeoJSONSourceSpecification["clusterProperties"];
		/** Replaces the neutral count bubbles. Local ids get the group appended. */
		layers?(args: ClusterLayerArgs): ClusterLayers;
		/** Tooltip content for a hovered cluster. Without it, hovering a bubble shows nothing. */
		tooltip?(cluster: ClusterInfo<P>, env: PointsTooltipEnv): Snippet | undefined;
	};
	/** Higher draws on top (and, clustered, a group with a higher key draws above the others). */
	sortKey?(props: P): number;
	/**
	 * Limits every layer the plugin draws (points, clusters, selection) to a zoom range: visible
	 * from `min` (inclusive) up to `max` (exclusive) of the camera zoom, switching live while
	 * zooming (layer visibility, not layer zoom ranges, so ranges that meet leave no gap on a
	 * globe). Default: all zooms.
	 */
	zoomRange?: ZoomRange;
	/** How the legend shows a range scale: a gradient (default) or labeled blocks. */
	legendDisplay?: "gradient" | "blocks";
	/**
	 * What titles the legend section: `layerLabel` (default) or, for a source with a `ScaleRef`,
	 * the entry type's label from the metadata provider (e.g. "PM2.5"), with `layerLabel` until
	 * it loads.
	 */
	legendTitle?: "layer" | "entry-type";
	/** Already-translated unit line under the legend section's title, e.g. "notices". */
	legendUnits?: string;
	/** Host content at the foot of the plugin's legend section. */
	legendNote?: Snippet;
	/**
	 * A number on each marker from a property (e.g. notices per section): a count of 1 is a plain
	 * dot, 2 or more a larger circle with the number in it (`--background` number and outline).
	 * Clustered, the bubbles sum it and show the sum the same way, larger, in the scale's first
	 * level's color; a host `cluster.layers` still wins. Circle markers only (not with `icon`).
	 */
	count?: { property: string };
	/**
	 * Text on each marker from a numeric property: by default the value at the display precision
	 * (`format` replaces it). None for a muted feature or one without a numeric value. On the marker
	 * the text is black or white by its level's color; a feature `beside` gives an offset (in ems)
	 * has it drawn off the marker in `--foreground` with a `--background` halo. `beside` gets the
	 * same resolved scale as `icon.category` (null while it resolves or when it is unavailable).
	 * Not with `count`.
	 */
	label?: {
		property: string;
		format?(value: number, env: PointsTooltipEnv, props: P): string;
		beside?(props: P, scale: Scale | null): [number, number] | null;
	};
	/**
	 * An integer count from a property, in a small white pill (black text and edge) at each icon's
	 * top-right, where the count is 2 or more (e.g. notices held by one badge); none below 2 or for
	 * a muted feature. It overlaps like the icons, follows `zoomRange` and moves out with an
	 * enlarged selected icon; clustered, only unclustered points get one (a host `cluster.layers`
	 * shows the bubbles' own sums). The default "ring" selection's check badge draws over the chip
	 * at the same corner: use `selectedStyle: "enlarge"` or `selectable: false` with it. Icon
	 * markers only; not with `count` or `label`.
	 */
	countChip?: { property: string };
	/**
	 * Turns each icon by a numeric property plus `offset` degrees (0 where it isn't a number),
	 * aligned to the map. Icon markers only.
	 */
	rotate?: { property: string; offset?: number };
	/**
	 * A short text for a feature with no level (e.g. "Level 2 charger"), shown in the feature list,
	 * its accessible name, and the generic tooltip where "No level" would be. Ignored for a
	 * feature with a level.
	 */
	detail?(props: P): string | undefined;
	/**
	 * Cut values off at the display precision instead of rounding them, in the list, its
	 * accessible names, and the generic tooltip (`FeatureListItem.truncate`). Default false.
	 */
	truncateValues?: boolean;
	/** Whether `features()` lists this plugin's features. Default true. */
	listed?: boolean;
	/**
	 * A focus point at one of its features gives way to it: the plugin gets `drawnAt`, so the focus
	 * area leaves out its own row while the feature's marker is drawn there. Default false.
	 */
	marksPlaces?: boolean;
	/** Tooltip content for a feature, below its name; `props` are its source properties. */
	tooltip?(item: FeatureListItem, props: P, env: PointsTooltipEnv): Snippet | undefined;
	/**
	 * The `tooltip` content shows the feature's name itself, so no name header is drawn above
	 * it.
	 */
	tooltipShowsName?: boolean;
	/**
	 * False: a touch tap on one of its features leaves no hover tooltip (a phone has no
	 * pointer to move off it, so it would stay until the next tap). A mouse hover still shows one,
	 * and a pinned card (`MapView`'s `card`), list focus and clicks are unchanged. Default true.
	 */
	tooltipOnTouch?: boolean;
	/** False while a feature's hover tooltip should stay away (see `MapPlugin.showsTooltip`). */
	showsTooltip?: (refKey: string) => boolean;
}

/** Properties the plugin adds to each feature it hands MapLibre. */
const CATEGORY_PROP = "mapsdk:category";
const SORT_KEY_PROP = "mapsdk:sortKey";
const MUTED_PROP = "mapsdk:muted";
const LABEL_PROP = "mapsdk:label";
const LABEL_OFFSET_PROP = "mapsdk:labelOffset";
const LABEL_BESIDE_PROP = "mapsdk:labelBeside";
/** The basemap's bold font (MapTiler styles ship these glyphs). */
const LABEL_FONT = ["Roboto Bold", "Noto Sans Bold"];
const LABEL_HALO_WIDTH = 1.5;
/** The icon image suffix for muted features; no scale level key starts with "mapsdk:". */
const MUTED_IMAGE = "mapsdk:muted";

/** The icon scale of a selected feature with `selectedStyle: "enlarge"`. */
const ENLARGE = 1.3;
const DEFAULT_RADIUS = 6;
/** The count chip: fixed colours, legible over any badge. */
const CHIP_FILL = "#ffffff";
const CHIP_INK = "#000000";
const CHIP_TEXT_SIZE = 10;
const CHIP_HEIGHT = 14;
/** Pill images exist for 1 to this many digits; longer numbers take the widest. */
const CHIP_MAX_DIGITS = 4;
/** The chip's centre sits this fraction of `icon.size` right of and above the icon's centre. */
const CHIP_OFFSET = 0.4;
/** A pill `digits` wide, drawn at `IMAGE_RATIO`. */
function chipWidth(digits: number): number {
	return Math.max(CHIP_HEIGHT, 6 * digits + 8);
}
function chipSvg(digits: number): string {
	const w = chipWidth(digits) * IMAGE_RATIO;
	const h = CHIP_HEIGHT * IMAGE_RATIO;
	const edge = IMAGE_RATIO;
	return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <rect x="${edge / 2}" y="${edge / 2}" width="${w - edge}" height="${h - edge}" rx="${(h - edge) / 2}" fill="${CHIP_FILL}" stroke="${CHIP_INK}" stroke-width="${edge}"/>
  </svg>`;
}
const UNCLUSTERED: FilterSpecification = ["!", ["has", "point_count"]];
/** A count property, 1 where a feature has none (a marker with no count is one). */
const countOf = (property: string): ExpressionSpecification => [
	"coalesce",
	["to-number", ["get", property], 1],
	1
];
/** `icon-rotate` from a numeric property plus an offset (0 where it isn't a number). */
function rotateLayout(rotate: { property: string; offset?: number }) {
	const value: ExpressionSpecification = ["get", rotate.property];
	return {
		"icon-rotate": [
			"case",
			["==", ["typeof", value], "number"],
			["+", value, rotate.offset ?? 0],
			0
		] as ExpressionSpecification,
		"icon-rotation-alignment": "map" as const
	};
}

/**
 * Points with value-based color: anything with coordinates. Draws circles, or icons by
 * category (one image per category and level color), optionally clustered per group, with a
 * highlight ring and check mark over selected features.
 */
export function pointsPlugin<P extends MapFeatureProperties>(options: PointsOptions<P>): MapPlugin {
	const { id: pluginId, source, layerLabel, icon, cluster, countChip } = options;
	if (countChip && options.count) {
		throw new Error("map-sdk: countChip and count both number markers");
	}
	if (countChip && options.label) throw new Error("map-sdk: countChip and label both draw text");
	if (countChip && !icon) throw new Error("map-sdk: countChip needs icon markers");
	if (options.count && icon) throw new Error("map-sdk: count needs circle markers");
	if (options.rotate && !icon) throw new Error("map-sdk: rotate needs icon markers");
	if (options.label && options.count) throw new Error("map-sdk: label and count both draw text");
	const label = options.label;
	const countProp = options.count?.property ?? null;
	const selectable = options.selectable ?? false;
	const enlarge = options.selectedStyle === "enlarge";
	const groupOf = cluster?.groupBy ?? (() => "");
	const range = zoomRanged(options.zoomRange);
	const withHostLegend = hostLegend(options.legendUnits, options.legendNote);

	const scales = createScaleResolver(
		pluginId,
		layerLabel,
		source,
		options.legendTitle === "entry-type"
	);
	const currentScale = scales.current;
	const legend = (): LegendData | null => {
		const data = withHostLegend(scales.legend());
		return data && "scale" in data && options.legendDisplay
			? { ...data, display: options.legendDisplay }
			: data;
	};

	/** The providers of the running setup, for tooltips; null while not set up. */
	let providers: Providers | null = null;
	/** The running setup's map and cluster sources, for cluster tooltips; null while not set up. */
	let live: { gl: GlMapLike; sourceOf(group: string): string | undefined; dead(): boolean } | null =
		null;
	/** Bumped on every data render: cluster ids from older data name nothing. Reactive. */
	let dataGeneration = $state(0);
	/** Bumped when an answer `drawnAt` gave changes (checked at `idle`). Reactive. */
	let settled = $state(0);
	/** The running setup's map and point layers, for `drawnAt`; null while not set up. */
	let drawn: { gl: GlMapLike; layers(): string[] } | null = null;
	/**
	 * Each point `drawnAt` was asked about and its answer, kept until the map settles again, so a
	 * refresh or zoom that isn't drawn yet doesn't flip it back and forth. Not reactive (`settled`
	 * is).
	 */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, see `settled`
	const answers = new Map<string, { at: [number, number]; drawn: boolean }>();

	/** Whether a feature at exactly `at` is rendered as its own marker right now. */
	function rendersAt(running: { gl: GlMapLike; layers(): string[] }, at: [number, number]) {
		// Source coordinates, exact: rendered tile geometry is quantized.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local, not reactive
		const keys = new Set<string>();
		for (const feature of source.features?.features ?? []) {
			const g = feature.geometry;
			if (g?.type !== "Point" || !feature.properties) continue;
			if (g.coordinates[0] === at[0] && g.coordinates[1] === at[1]) {
				keys.add(feature.properties.refKey);
			}
		}
		const layers = running.layers();
		if (keys.size === 0 || layers.length === 0) return false;
		const { x, y } = running.gl.project(at);
		return running.gl
			.queryRenderedFeatures([x, y], { layers })
			.some((f) => keys.has(f.properties.refKey as string));
	}

	/** Whether a feature at exactly `lngLat` is drawn as its own marker (see `marksPlaces`). */
	function drawnAt(lngLat: [number, number]): boolean {
		void settled;
		const running = drawn;
		if (!running) return false;
		const key = `${lngLat[0]},${lngLat[1]}`;
		let known = answers.get(key);
		if (!known) {
			known = { at: [lngLat[0], lngLat[1]], drawn: untrack(() => rendersAt(running, lngLat)) };
			answers.set(key, known);
		}
		return known.drawn;
	}

	function tooltipEnv(): PointsTooltipEnv | null {
		if (!providers) return null;
		const resolved = currentScale();
		const scale = resolved === null || resolved === "unavailable" ? null : resolved;
		return { ...providers, scale, precision: scales.precision() };
	}

	function featureTooltip(item: FeatureListItem): Snippet | undefined {
		const env = tooltipEnv();
		const props = source.features?.features.find(
			(f) => f.properties?.refKey === item.refKey
		)?.properties;
		if (!env || !props) return undefined;
		return options.tooltip?.(item, props, env);
	}

	/** A hovered bubble's content, from the hit alone; none once its data was replaced. */
	function clusterTooltip(hit: FeatureHit): Snippet | undefined {
		const named = parseClusterHit(hit);
		if (!named || named.generation !== dataGeneration) return undefined;
		const env = tooltipEnv();
		const running = live;
		const sourceId = running?.sourceOf(named.group);
		if (!env || !running || !sourceId || !cluster?.tooltip) return undefined;
		const properties = hit.properties ?? {};
		const pointCount = typeof properties.point_count === "number" ? properties.point_count : 0;
		const info: ClusterInfo<P> = {
			group: named.group,
			pointCount,
			properties,
			leaves: () =>
				clusterLeaves<P>(running.gl, sourceId, named.clusterId, pointCount, running.dead)
		};
		return cluster.tooltip(info, env);
	}

	function features(): FeatureListItem[] {
		const collection = source.features;
		if (!collection) return [];
		const resolved = currentScale();
		const scale = resolved === null || resolved === "unavailable" ? null : resolved;
		const precision = scales.precision();
		const items: FeatureListItem[] = [];
		for (const feature of collection.features) {
			const props = feature.properties;
			const geometry = feature.geometry;
			if (!props || geometry?.type !== "Point") continue;
			const ref = decodeRef(props.refKey);
			if (!ref) continue;
			const [lng, lat] = geometry.coordinates;
			const detail = options.detail?.(props)?.trim();
			items.push({
				refKey: props.refKey,
				ref,
				name: props.name,
				value: props.value,
				level: scale ? levelFor(props.value, scale) : NO_LEVEL,
				units: scale?.units ?? "",
				precision,
				lngLat: [lng, lat],
				selectable: selectable && selectionId(ref) !== null,
				...(detail ? { detail } : {}),
				...(options.truncateValues ? { truncate: true } : {})
			});
		}
		return items;
	}

	function setup(ctx: PluginContext): () => void {
		let dead = false;
		const { gl } = ctx;
		providers = { metadata: ctx.metadata, messages: ctx.messages, format: ctx.format };
		live = { gl, sourceOf: (group) => sources.get(group), dead: () => dead };
		const container = gl.getCanvas().closest?.("[data-mapsdk-map]") ?? null;
		const theme: ThemeColors = themeColors(container);
		const grouped = cluster?.groupBy !== undefined;
		const sourceLocal = (group: string) => (grouped ? `points:${group}` : "points");
		const layerLocal = (base: string, group: string) => (grouped ? `${base}:${group}` : base);

		// Bookkeeping for this setup only; nothing reads these reactively.
		/* eslint-disable svelte/prefer-svelte-reactivity */
		/** Group → namespaced source id. Sources stay until teardown (emptied when unused). */
		const sources = new Map<string, string>();
		/** Namespaced ids of the layers currently on the map, in draw order. */
		let layers: string[] = [];
		/** The subset of `layers` that draw the points themselves. */
		let pointLayerIds: string[] = [];
		/** The subset of `layers` that draw count chips. */
		let chipLayerIds: string[] = [];
		const interactiveLayers = new Set<string>();
		const clusterLayerIds = new Set<string>();
		/** Group → highest sort key seen, for drawing groups in order. */
		const groupRank = new Map<string, number>();
		/** Source id → refKeys whose `selected` state is set there. */
		const applied = new Map<string, Set<string>>();
		/** refKey → group, from the latest data. */
		let groupByKey = new Map<string, string>();
		/* eslint-enable svelte/prefer-svelte-reactivity */
		/** What the layers on the map were built for: the scale by its generation. */
		let built: { generation: number; groups: string[] } | null = null;
		/** Bumped per distinct scale, so a new scale's icon images never collide with the old. */
		let scaleGeneration = -1;
		let generationKey: string | null = null;

		const markerSize = icon
			? icon.size
			: (countProp ? COUNT_RADIUS : (options.circle?.radius ?? DEFAULT_RADIUS)) * 2;

		const images = new MarkerImages((local, image) => ctx.addImage(local, image));

		function iconPrefix(): string {
			return `icon:${scaleGeneration}:`;
		}

		function ensureIcons(scale: Scale, categories: Iterable<string>): void {
			if (!icon) return;
			for (const category of categories) {
				// Every level of the scale, plus the neutral image for values no level covers.
				for (const [index, level] of [...scale.levels, null].entries()) {
					const local = `${iconPrefix()}${category}:${level?.key ?? ""}`;
					if (images.has(local)) continue;
					const color = level?.color || theme.neutral;
					images.load(local, icon.draw(category, color, theme, level ? index : -1), icon.size);
				}
				const muted = `${iconPrefix()}${category}:${MUTED_IMAGE}`;
				if (icon.muted && !images.has(muted)) {
					images.load(
						muted,
						icon.draw(category, icon.mutedColor ?? theme.mutedForeground, theme),
						icon.size
					);
				}
			}
		}

		function iconImage(category: string | ExpressionSpecification, levelKey: unknown) {
			return ["concat", ctx.id(iconPrefix()), category, ":", levelKey] as ExpressionSpecification;
		}

		/** A feature's label text: "" when muted or without a numeric value. */
		function labelText(
			spec: NonNullable<PointsOptions<P>["label"]>,
			props: P,
			muted: boolean,
			env: PointsTooltipEnv | null
		): string {
			const value = numericValue(
				(props as Record<string, unknown>)[spec.property] as number | string | null | undefined
			);
			if (muted || value === null || !env) return "";
			return spec.format
				? spec.format(value, env, props)
				: formatValue(value, env.precision, env.format);
		}

		/** The plain feature collection for one group, with the properties layers read. */
		function groupData(
			collection: FeatureCollection<Geometry, P> | null,
			group: string,
			scale: Scale | null = null
		): FeatureCollection {
			const out: Feature[] = [];
			const env = label ? tooltipEnv() : null;
			for (const feature of collection?.features ?? []) {
				const props = feature.properties;
				if (!props || groupOf(props) !== group) continue;
				const extra: Record<string, unknown> = {};
				const muted = icon?.muted?.(props) ?? false;
				if (icon) extra[CATEGORY_PROP] = icon.category(props, scale);
				if (icon?.muted) extra[MUTED_PROP] = muted;
				if (options.sortKey) extra[SORT_KEY_PROP] = options.sortKey(props);
				if (label) {
					const beside = label.beside?.(props, scale) ?? null;
					extra[LABEL_PROP] = labelText(label, props, muted, env);
					extra[LABEL_OFFSET_PROP] = beside ?? [0, 0];
					extra[LABEL_BESIDE_PROP] = beside !== null;
				}
				out.push({
					type: "Feature",
					geometry: feature.geometry,
					properties: { ...props, ...extra }
				});
			}
			return { type: "FeatureCollection", features: out };
		}

		function sourceSpec(data: FeatureCollection): GeoJSONSourceSpecification {
			const spec: GeoJSONSourceSpecification = { type: "geojson", data, promoteId: "refKey" };
			if (cluster) {
				spec.cluster = true;
				spec.clusterRadius = cluster.radius;
				spec.clusterMaxZoom = cluster.maxZoom;
				const properties: Record<string, unknown> = { ...(cluster.properties ?? {}) };
				if (countProp) properties[COUNT_SUM] = ["+", countOf(countProp)];
				if (cluster.properties || countProp) {
					spec.clusterProperties = properties as GeoJSONSourceSpecification["clusterProperties"];
				}
			}
			return spec;
		}

		const zoomed = range.zoomed;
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
			pointLayerIds = [];
			chipLayerIds = [];
			built = null;
		}

		function pointLayer(scale: Scale, sourceId: string): LayerSpecWithoutId {
			const filter = cluster ? { filter: UNCLUSTERED } : {};
			const sortKey = options.sortKey ? ["get", SORT_KEY_PROP] : undefined;
			if (icon) {
				const levelKey = levelKeyExpression(scale, "value");
				return {
					type: "symbol",
					source: sourceId,
					...filter,
					layout: {
						"icon-image": iconImage(
							["get", CATEGORY_PROP],
							icon.muted
								? ["case", ["==", ["get", MUTED_PROP], true], MUTED_IMAGE, levelKey]
								: levelKey
						),
						"icon-size": 1 / IMAGE_RATIO,
						"icon-allow-overlap": true,
						"icon-ignore-placement": true,
						...(sortKey ? { "symbol-sort-key": sortKey as ExpressionSpecification } : {}),
						...(options.rotate ? rotateLayout(options.rotate) : {})
					}
				};
			}
			return {
				type: "circle",
				source: sourceId,
				...filter,
				layout: sortKey ? { "circle-sort-key": sortKey as ExpressionSpecification } : {},
				paint: {
					"circle-radius": countProp
						? ["case", [">=", countOf(countProp), 2], COUNT_RADIUS, COUNT_DOT_RADIUS]
						: (options.circle?.radius ?? DEFAULT_RADIUS),
					"circle-color": colorExpression(scale, "value", theme.neutral),
					"circle-opacity": opacityExpression(scale, "value", 1),
					"circle-stroke-color": countProp ? theme.countMarkerText : theme.foreground,
					"circle-stroke-width": countProp ? 1.5 : 1
				}
			};
		}

		/** The `label` text; never interactive (the marker takes the hit). */
		function labelLayer(scale: Scale, sourceId: string): LayerSpecWithoutId {
			const sortKey = options.sortKey ? ["get", SORT_KEY_PROP] : undefined;
			const beside: ExpressionSpecification = ["==", ["get", LABEL_BESIDE_PROP], true];
			return {
				type: "symbol",
				source: sourceId,
				filter: ["all", UNCLUSTERED, ["!=", ["get", LABEL_PROP], ""]] as FilterSpecification,
				layout: {
					"text-field": ["get", LABEL_PROP],
					"text-font": LABEL_FONT,
					"text-size": 11,
					"text-offset": ["array", "number", 2, ["get", LABEL_OFFSET_PROP]],
					"text-allow-overlap": true,
					"text-ignore-placement": true,
					...(sortKey ? { "symbol-sort-key": sortKey as ExpressionSpecification } : {})
				},
				paint: {
					// On the marker: black or white by the level's color (WCAG 1.4.3).
					"text-color": [
						"case",
						beside,
						theme.foreground,
						readableTextExpression(scale, "value", theme.neutral)
					],
					"text-halo-color": theme.countMarkerText,
					"text-halo-width": ["case", beside, LABEL_HALO_WIDTH, 0]
				}
			};
		}

		/** The number on count markers of 2 or more; never interactive (the circle takes the hit). */
		function countLabelLayer(property: string, scale: Scale, sourceId: string): LayerSpecWithoutId {
			return {
				type: "symbol",
				source: sourceId,
				filter: ["all", UNCLUSTERED, [">=", countOf(property), 2]] as FilterSpecification,
				layout: {
					"text-field": ["to-string", ["get", property]],
					"text-size": 11,
					"text-allow-overlap": true,
					"text-ignore-placement": true
				},
				// Black or white by the level's color (WCAG 1.4.3); the edge stays --background.
				paint: { "text-color": readableTextExpression(scale, "value", theme.neutral) }
			};
		}

		/** The chip's `icon-offset` (image pixels) and `text-offset` (ems), times `factor`. */
		function chipOffsets(factor: number): { icon: [number, number]; text: [number, number] } {
			// Construction throws without `icon`.
			const px = icon!.size * CHIP_OFFSET;
			const iconPx = px * IMAGE_RATIO;
			const em = px / CHIP_TEXT_SIZE;
			return { icon: [iconPx * factor, -iconPx * factor], text: [em * factor, -em * factor] };
		}

		/** The `countChip` pill and number; never interactive (the icon takes the hit). */
		function chipLayer(property: string, sourceId: string): LayerSpecWithoutId {
			const sortKey = options.sortKey ? ["get", SORT_KEY_PROP] : undefined;
			const count = countOf(property);
			const offsets = chipOffsets(1);
			const filter: unknown[] = ["all", [">=", count, 2]];
			if (cluster) filter.push(UNCLUSTERED);
			if (icon?.muted) filter.push(["!=", ["get", MUTED_PROP], true]);
			return {
				type: "symbol",
				source: sourceId,
				filter: filter as FilterSpecification,
				layout: {
					"icon-image": [
						"concat",
						ctx.id("chip:"),
						["to-string", ["min", ["length", ["to-string", count]], CHIP_MAX_DIGITS]]
					],
					"icon-size": 1 / IMAGE_RATIO,
					"icon-offset": offsets.icon,
					"icon-allow-overlap": true,
					"icon-ignore-placement": true,
					"text-field": ["to-string", count],
					"text-font": LABEL_FONT,
					"text-size": CHIP_TEXT_SIZE,
					"text-offset": offsets.text,
					"text-allow-overlap": true,
					"text-ignore-placement": true,
					...(sortKey ? { "symbol-sort-key": sortKey as ExpressionSpecification } : {})
				},
				paint: { "text-color": CHIP_INK }
			};
		}

		function overlayLayer(sourceId: string): LayerSpecWithoutId {
			const sortKey = options.sortKey ? ["get", SORT_KEY_PROP] : undefined;
			return {
				type: "symbol",
				source: sourceId,
				...(cluster ? { filter: UNCLUSTERED } : {}),
				layout: {
					"icon-image": ctx.id("selected"),
					"icon-size": 1 / IMAGE_RATIO,
					"icon-allow-overlap": true,
					"icon-ignore-placement": true,
					...(sortKey ? { "symbol-sort-key": sortKey as ExpressionSpecification } : {})
				},
				paint: { "icon-opacity": SELECTED_OPACITY }
			};
		}

		/** A group's cluster layer specs. Asks for the images they use. */
		function clusterSpecs(scale: Scale, group: string, sourceId: string) {
			const args: ClusterLayerArgs = {
				group,
				sourceId,
				scale,
				theme,
				iconSizeScale: 1 / IMAGE_RATIO,
				iconImage(category, levelKey) {
					ensureIcons(scale, [category]);
					return iconImage(category, levelKey);
				}
			};
			const make = cluster?.layers ?? (countProp ? countClusterLayers : defaultClusterLayers);
			return make(args);
		}

		/** Adds a group's cluster layers; they block what is beneath them and zoom in on click. */
		function clusterLayers(scale: Scale, group: string, sourceId: string): void {
			const added: string[] = [];
			for (const { local, spec } of clusterSpecs(scale, group, sourceId)) {
				added.push(ctx.addLayer(layerLocal(local, group), zoomed(spec)));
			}
			layers.push(...added);
			const fresh = added.filter((layerId) => !clusterLayerIds.has(layerId));
			if (fresh.length === 0) return;
			for (const layerId of fresh) clusterLayerIds.add(layerId);
			const isDead = () => dead;
			ctx.blocking(
				fresh,
				// A hover hit only when there is content to show for it.
				cluster?.tooltip
					? (props) =>
							clusterHit(
								pluginId,
								untrack(() => dataGeneration),
								group,
								props
							)
					: undefined,
				(feature) => zoomIntoCluster(gl, sourceId, feature, isDead, pluginId)
			);
		}

		/** Adds every layer for `groups` in draw order: clusters, then points, then selection. */
		function buildLayers(scale: Scale, groups: string[]): void {
			removeLayers();
			if (cluster) for (const group of groups) clusterLayers(scale, group, sources.get(group)!);
			const pointIds: string[] = [];
			for (const group of groups) {
				const layerId = ctx.addLayer(
					layerLocal("points", group),
					zoomed(pointLayer(scale, sources.get(group)!))
				);
				layers.push(layerId);
				pointIds.push(layerId);
			}
			if (countProp) {
				for (const group of groups) {
					layers.push(
						ctx.addLayer(
							layerLocal("count", group),
							zoomed(countLabelLayer(countProp, scale, sources.get(group)!))
						)
					);
				}
			}
			if (label) {
				for (const group of groups) {
					layers.push(
						ctx.addLayer(layerLocal("label", group), zoomed(labelLayer(scale, sources.get(group)!)))
					);
				}
			}
			if (countChip) {
				const chipIds: string[] = [];
				for (const group of groups) {
					chipIds.push(
						ctx.addLayer(
							layerLocal("chip", group),
							zoomed(chipLayer(countChip.property, sources.get(group)!))
						)
					);
				}
				layers.push(...chipIds);
				chipLayerIds = chipIds;
			}
			pointLayerIds = pointIds;
			if (!enlarge) {
				for (const group of groups) {
					layers.push(
						ctx.addLayer(layerLocal("selected", group), zoomed(overlayLayer(sources.get(group)!)))
					);
				}
			}
			const fresh = pointIds.filter((layerId) => !interactiveLayers.has(layerId));
			if (fresh.length) {
				for (const layerId of fresh) interactiveLayers.add(layerId);
				ctx.interactive(fresh, toHit);
			}
			built = { generation: scaleGeneration, groups };
		}

		const toHit = (props: Record<string, unknown>) => hitFromProps(pluginId, props);

		/** Sets `selected` feature-state for `keys` and clears it for everything else. */
		function applySelection(keys: ReadonlySet<string>): void {
			for (const [group, sourceId] of sources) {
				// Ungrouped, a key not in the data is set anyway: it shows when the feature appears.
				/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping, not reactive */
				const want = new Set([...keys].filter((key) => !grouped || groupByKey.get(key) === group));
				const had = applied.get(sourceId) ?? new Set<string>();
				/* eslint-enable svelte/prefer-svelte-reactivity */
				for (const key of had) {
					if (!want.has(key)) gl.removeFeatureState({ source: sourceId, id: key }, "selected");
				}
				for (const key of want) {
					if (!had.has(key)) gl.setFeatureState({ source: sourceId, id: key }, { selected: true });
				}
				applied.set(sourceId, want);
			}
			if (enlarge && icon) enlargeSelected(keys);
		}

		/**
		 * Sizes the selected keys' icons up. `icon-size` is a layout property: no feature-state.
		 */
		function enlargeSelected(keys: ReadonlySet<string>): void {
			const size =
				keys.size === 0
					? 1 / IMAGE_RATIO
					: [
							"case",
							["in", ["get", "refKey"], ["literal", [...keys]]],
							ENLARGE / IMAGE_RATIO,
							1 / IMAGE_RATIO
						];
			for (const layerId of pointLayerIds) gl.setLayoutProperty(layerId, "icon-size", size);
			if (chipLayerIds.length === 0) return;
			// The chips stay at the corner of an enlarged icon.
			const normal = chipOffsets(1);
			const large = chipOffsets(ENLARGE);
			const picked = ["in", ["get", "refKey"], ["literal", [...keys]]];
			for (const name of ["icon", "text"] as const) {
				const offset =
					keys.size === 0
						? normal[name]
						: ["case", picked, ["literal", large[name]], ["literal", normal[name]]];
				for (const layerId of chipLayerIds) {
					gl.setLayoutProperty(layerId, `${name}-offset`, offset);
				}
			}
		}

		function render(reactive: FeatureCollection<Geometry, P> | null, scale: Resolved | null): void {
			// Plain objects: MapLibre structured-clones the data to its worker, which a proxy fails.
			const collection = $state.snapshot(reactive) as FeatureCollection<Geometry, P> | null;
			// Sources: one per group present, kept (and emptied) when a group disappears.
			/* eslint-disable svelte/prefer-svelte-reactivity -- locals for one render */
			const present = new Set<string>(grouped ? [] : [""]);
			const categories = new Set<string>();
			const byKey = new Map<string, string>();
			const rank = new Map<string, number>();
			/* eslint-enable svelte/prefer-svelte-reactivity */
			const usable = scale === null || scale === "unavailable" ? null : scale;
			for (const feature of collection?.features ?? []) {
				const props = feature.properties;
				if (!props) continue;
				const group = groupOf(props);
				present.add(group);
				byKey.set(props.refKey, group);
				if (icon) categories.add(icon.category(props, usable));
				if (options.sortKey) {
					rank.set(group, Math.max(rank.get(group) ?? -Infinity, options.sortKey(props)));
				}
			}
			if (usable) {
				// By value: a host may hand over an equal fresh Scale on every poll.
				const key = scaleKey(usable);
				if (key !== generationKey) {
					images.drop(iconPrefix());
					generationKey = key;
					scaleGeneration++;
				}
				ensureIcons(usable, categories);
				if (cluster) {
					for (const group of present) {
						if (built?.generation === scaleGeneration && built.groups.includes(group)) continue;
						clusterSpecs(usable, group, ctx.id(sourceLocal(group)));
					}
				}
				// Images first (see `MarkerImages`): the effect runs again once they are on the map.
				if (images.waiting) return;
			}
			for (const [group, max] of rank) groupRank.set(group, max);
			groupByKey = byKey;
			dataGeneration++;
			for (const group of present) {
				const data = groupData(collection, group, usable);
				const existing = sources.get(group);
				if (existing) {
					(gl.getSource(existing) as { setData(d: FeatureCollection): void }).setData(data);
				} else {
					sources.set(group, ctx.addSource(sourceLocal(group), sourceSpec(data)));
				}
			}
			for (const [group, sourceId] of sources) {
				if (present.has(group)) continue;
				(gl.getSource(sourceId) as { setData(d: FeatureCollection): void }).setData(
					groupData(null, group)
				);
			}

			// Layers: only with a usable scale; rebuilt only for a new scale or a new group.
			if (scale === null || scale === "unavailable") {
				removeLayers();
			} else {
				// Lowest rank first, so the group with the highest sort key draws on top.
				const groups = [...sources.keys()].sort(
					(a, b) => (groupRank.get(a) ?? -Infinity) - (groupRank.get(b) ?? -Infinity)
				);
				if (
					!built ||
					built.generation !== scaleGeneration ||
					built.groups.join("\n") !== groups.join("\n")
				) {
					buildLayers(scale, groups);
				}
			}
			applySelection(untrack(() => ctx.selectedKeys));
		}

		if (countChip) {
			for (let digits = 1; digits <= CHIP_MAX_DIGITS; digits++) {
				images.load(`chip:${digits}`, chipSvg(digits), chipWidth(digits), CHIP_HEIGHT);
			}
		}

		if (!enlarge) {
			images.load(
				"selected",
				selectedOverlay(theme.highlight, theme.highlightForeground, markerSize),
				markerSize + 2 * SELECTED_OVERLAY_PADDING
			);
		}

		scales.track(ctx, () => dead);

		const onIdle = () => {
			const running = drawn;
			if (dead || !running) return;
			let changed = false;
			for (const known of answers.values()) {
				const now = untrack(() => rendersAt(running, known.at));
				if (now !== known.drawn) {
					known.drawn = now;
					changed = true;
				}
			}
			if (changed) settled++;
		};
		if (options.marksPlaces) {
			answers.clear();
			drawn = { gl, layers: () => pointLayerIds };
			gl.on("idle", onIdle);
			// Answers given while not set up (false) weren't kept: ask again now.
			settled++;
		}

		ctx.effect(() => {
			const collection = source.features;
			const scale = currentScale();
			// The label text follows the display precision once it loads.
			if (label) scales.precision();
			void images.settled;
			untrack(() => render(collection, scale));
		});

		ctx.effect(() => {
			const keys = ctx.selectedKeys;
			untrack(() => applySelection(keys));
		});

		return () => {
			dead = true;
			images.dispose();
			stopRange();
			if (options.marksPlaces) gl.off("idle", onIdle);
			providers = null;
			live = null;
			drawn = null;
			answers.clear();
			settled++;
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
	if (options.marksPlaces) plugin.drawnAt = drawnAt;
	if (options.tooltip) plugin.tooltip = featureTooltip;
	if (options.tooltipShowsName) plugin.tooltipShowsName = true;
	if (options.tooltipOnTouch === false) plugin.tooltipOnTouch = false;
	if (options.showsTooltip) plugin.showsTooltip = options.showsTooltip;
	if (cluster?.tooltip) plugin.hoverTooltip = clusterTooltip;
	return plugin;
}
