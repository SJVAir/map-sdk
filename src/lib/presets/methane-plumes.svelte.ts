import { untrack } from "svelte";
import type { ExpressionSpecification, SourceSpecification } from "@maptiler/sdk";
import type { MethaneMeta } from "@sjvair/sdk";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { FeatureListItem, LegendData, MapPlugin, PluginContext } from "../core/plugin.js";
import { calendarDateOf, createDefaultFormat, type FormatProvider } from "../data/format.js";
import { defaultMessages, type MessageProvider } from "../data/messages.js";
import type { MethanePlumeProperties } from "../data/methane.js";
import { decodeRef } from "../data/refs.js";
import { NO_LEVEL } from "../data/scale.js";
import type { DataSource } from "../data/types.js";
import { hitFromProps } from "../plugins/shared.js";
import { themeColors } from "../plugins/style.js";
import { legendNotes } from "./legend-note.js";
import MethanePlumeCard from "./MethanePlumeCard.svelte";
import { componentSnippet } from "./monitors.js";
import {
	boxCenter,
	MIN_PLUME_PX,
	plumeCorners,
	sizeAtZoom0,
	trimBox,
	type Box,
	type Corners
} from "./plume-geometry.js";
import { PlumeImages } from "./plume-images.svelte.js";

export interface MethanePlumesPluginOptions {
	/** Default "methane-plumes". */
	id?: string;
	/** The sources and their newest plumes: the methane plumes store's `dataSource`. */
	source: DataSource<MethanePlumeProperties>;
	/** The sectors' colors, the credit, the window and the explorer's link, read live: the store's `meta`. */
	meta: () => MethaneMeta | null;
	/** Already-translated layer name for the list, summary, and legend title. */
	layerLabel: string;
	/** False where a tap opens the host's own card (see `MapPlugin.tooltipOnTouch`). Default true. */
	tooltipOnTouch?: boolean;
}

const PLUME_OPACITY = 0.9;
const DOT_RADIUS = 5;
/** The last zoom the targets' size is worked out for; every plume is larger than a target there. */
const MAX_ZOOM = 22;
/** Decorative, in the plume images' own colors. */
const PLUME_SWATCH =
	'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M1.5 13C2 8 7 2 13 1.5c2.5 0 2 3.5 0 5.5-3 3.5-8 7-11.5 6z" fill="#39a2fc"/><path d="M2 13C3 9 6.5 5 10 4c2 0 1.5 2 0 3.5C7.5 10 4.5 12.5 2 13z" fill="#4145ab"/><path d="M2.5 12.5C3.5 10 5 8 7 7.5c1 .5.5 1.5-.5 2.5-1 1-2.5 2-4 2.5z" fill="#30123b"/></svg>';
const DOT_SWATCH =
	'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="5" style="fill: var(--muted); stroke: var(--swatch-outline-color, var(--foreground)); stroke-width: 1"/></svg>';

/**
 * An invisible circle that makes a small plume (or a dot) easy to hit. It goes once the plume's own
 * box, the other target, is as large: from there the circle would only reach past the plume.
 */
const TARGET_RADIUS = [
	"step",
	["zoom"],
	targetAt(0),
	...Array.from({ length: MAX_ZOOM }, (_, i) => [i + 1, targetAt(i + 1)]).flat()
] as unknown as ExpressionSpecification;

function targetAt(zoom: number): ExpressionSpecification {
	return ["case", [">=", ["*", ["get", "size"], 2 ** zoom], MIN_PLUME_PX], 0, MIN_PLUME_PX / 2];
}

const collection = (features: Feature[]): FeatureCollection => ({
	type: "FeatureCollection",
	features
});

/** Oldest plume first, so the newest is drawn and picked on top; then by id, to stay put. */
function byDate(a: MethanePlumeProperties, b: MethanePlumeProperties): number {
	const [x, y] = a.plume.date === b.plume.date ? [a.id, b.id] : [a.plume.date, b.plume.date];
	return x < y ? -1 : x > y ? 1 : 0;
}

function sourceName(source: MethanePlumeProperties, messages: MessageProvider): string {
	const sector = source.sector?.trim();
	const county = source.county?.trim();
	if (sector && county) return messages("mapsdk_methane_name", { sector, county });
	if (sector) return messages("mapsdk_methane_name_no_county", { sector });
	if (county) return messages("mapsdk_methane_name_no_sector", { county });
	return messages("mapsdk_methane_title_no_sector");
}

/** The legend note's lines: the window, how to read the shading, and when there are no plumes. */
export function methaneLegendNoteLines(
	meta: MethaneMeta | null,
	empty: boolean,
	messages: MessageProvider
): string[] {
	const window = meta?.recent?.label?.trim();
	return [
		...(window ? [window] : []),
		messages("mapsdk_methane_legend_note"),
		...(empty ? [messages("mapsdk_methane_none")] : [])
	];
}

/**
 * Methane plumes (Carbon Mapper's data): each source's newest plume, as its own image at its true
 * place, trimmed to its shading and drawn at least 24 px long, so it can be seen and picked zoomed
 * out; zoomed in, at its true size. A source with no image is a dot in its sector's color, and so
 * is one whose image is still loading. The hover (and tap) card gives the newest plume's rate and
 * the source's average. A click never selects; `featureclick` carries the source's properties, for
 * a host's own card (`MethanePlumeCard`). It carries its own credit (`MapPlugin.credit`), and its
 * legend reads "Methane plumes couldn't be loaded." when the store can't load them.
 *
 * It downloads the plume images itself, with `fetch`, only while it is on a map.
 */
export function methanePlumesPlugin(options: MethanePlumesPluginOptions): MapPlugin {
	const pluginId = options.id ?? "methane-plumes";
	const { source, meta, layerLabel } = options;

	/** The running setup's providers; the defaults before setup. */
	let messages = $state.raw<MessageProvider>(defaultMessages);
	let format = $state.raw<FormatProvider>(createDefaultFormat());
	/** The running setup's context, for the pinned card. */
	let context = $state.raw<PluginContext | null>(null);

	const images = new PlumeImages();
	const sources = $derived(
		(source.features?.features ?? []).map((feature) => feature.properties).sort(byDate)
	);
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole, never changed
	const byKey = $derived(new Map(sources.map((s) => [s.refKey, s])));

	/** The part of the map the source's shading covers, once its image is there. */
	function plumeBox(s: MethanePlumeProperties): Box | null {
		const trim = s.plume.image_url ? images.get(s.plume.image_url)?.trim : null;
		return trim ? trimBox(s.plume.bbox, trim) : null;
	}
	function place(s: MethanePlumeProperties): [number, number] {
		const box = plumeBox(s);
		return box ? boxCenter(box) : [s.lng, s.lat];
	}
	const lacksImage = (s: MethanePlumeProperties) =>
		!s.plume.image_url || images.get(s.plume.image_url)?.state === "failed";

	function setup(ctx: PluginContext): () => void {
		const { gl } = ctx;
		messages = ctx.messages;
		format = ctx.format;
		context = ctx;
		const theme = themeColors(gl.getCanvas().closest?.("[data-mapsdk-map]") ?? null);

		// The targets are invisible, so they can sit below the plumes. They are the layers that stay,
		// and the plugin's lowest must be added first for others to be placed around it.
		const areas = ctx.addSource("areas", { type: "geojson", data: collection([]) });
		const points = ctx.addSource("points", { type: "geojson", data: collection([]) });
		const targets = [
			ctx.addLayer("areas", { type: "fill", source: areas, paint: { "fill-opacity": 0 } }),
			ctx.addLayer("targets", {
				type: "circle",
				source: points,
				paint: { "circle-opacity": 0, "circle-radius": TARGET_RADIUS }
			})
		];
		ctx.interactive(targets, (props) => hitFromProps(pluginId, props));

		/** The drawn images' addresses, in order; `drawn` has each one's source and box. */
		let shown: string | null = null;
		let drawn: Array<{ sourceId: string; box: Box | null; trueSize: boolean }> = [];
		let layers: string[] = [];

		/**
		 * One canvas and raster layer per image, blank until it arrives, then the dots. All again
		 * when the images change: a layer can only be added on top.
		 */
		function draw(urls: string[]): void {
			for (const id of layers) gl.removeLayer(id);
			for (const { sourceId } of drawn) gl.removeSource(sourceId);
			layers = [];
			drawn = urls.map((url, i) => {
				const local = `plume-${i}`;
				const sourceId = ctx.addSource(local, {
					type: "canvas",
					canvas: images.get(url)!.canvas,
					animate: false,
					// Nowhere in particular: it is blank until it is placed.
					coordinates: plumeCorners([-0.001, -0.001, 0.001, 0.001], 0)
					// The style spec leaves canvas sources out; MapLibre takes them.
				} as unknown as SourceSpecification);
				layers.push(
					ctx.addLayer(local, {
						type: "raster",
						source: sourceId,
						paint: { "raster-opacity": PLUME_OPACITY, "raster-fade-duration": 0 }
					})
				);
				return { sourceId, box: null, trueSize: false };
			});
			layers.push(
				ctx.addLayer("dots", {
					type: "circle",
					source: points,
					filter: ["==", ["get", "dot"], true],
					paint: {
						"circle-radius": DOT_RADIUS,
						// A group this server's meta doesn't have, or a color MapLibre can't read.
						"circle-color": ["to-color", ["get", "color"], theme.neutral],
						"circle-stroke-width": 1,
						"circle-stroke-color": theme.countMarkerText
					}
				})
			);
		}

		function resize(): void {
			const zoom = gl.getZoom();
			for (const plume of drawn) {
				if (!plume.box) continue;
				const trueSize = sizeAtZoom0(plume.box) * 2 ** zoom >= MIN_PLUME_PX;
				if (trueSize && plume.trueSize) continue;
				plume.trueSize = trueSize;
				const canvas = gl.getSource(plume.sourceId) as {
					setCoordinates(corners: Corners): void;
				};
				canvas.setCoordinates(plumeCorners(plume.box, zoom));
			}
		}

		const setData = (id: string, features: Feature[]) =>
			(gl.getSource(id) as { setData(data: FeatureCollection): void }).setData(
				collection(features)
			);

		let synced: MethanePlumeProperties[] | null = null;
		// One effect, in order: which images are wanted, their layers, then where everything goes.
		ctx.effect(() => {
			const list = sources;
			const withImage = list.filter((s) => s.plume.image_url);
			const urls = withImage.map((s) => s.plume.image_url!);
			untrack(() => {
				// Only for new data: this also runs as each image arrives, and asking again then
				// would retry a failed one without end.
				if (list !== synced) images.sync(urls);
				synced = list;
				const key = JSON.stringify(urls);
				if (key !== shown) draw(urls);
				shown = key;
			});

			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local, not reactive
			const colors = new Map(meta()?.groups?.map((group) => [group.key as string, group.color]));
			const areaFeatures: Feature[] = [];
			const pointFeatures = list.map((s): Feature => {
				const box = plumeBox(s);
				const properties = { refKey: s.refKey, name: sourceName(s, messages) };
				if (box) {
					const [a, b, c, d] = plumeCorners(box, MAX_ZOOM, 0);
					const geometry: Geometry = { type: "Polygon", coordinates: [[a, b, c, d, a]] };
					areaFeatures.push({ type: "Feature", geometry, properties });
				}
				return {
					type: "Feature",
					geometry: { type: "Point", coordinates: place(s) },
					properties: {
						...properties,
						dot: box === null,
						size: box ? sizeAtZoom0(box) : 0,
						color: colors.get(s.group) ?? null
					}
				};
			});
			withImage.forEach((s, i) => {
				drawn[i].box = plumeBox(s);
				drawn[i].trueSize = false;
			});
			untrack(() => {
				setData(points, pointFeatures);
				setData(areas, areaFeatures);
				resize();
			});
		});

		gl.on("zoom", resize);
		images.start();
		return () => {
			gl.off("zoom", resize);
			images.stop();
			context = null;
		};
	}

	function features(): FeatureListItem[] {
		return sources.map((s) => ({
			refKey: s.refKey,
			ref: decodeRef(s.refKey)!,
			name: sourceName(s, messages),
			value: null,
			level: NO_LEVEL,
			units: "",
			lngLat: place(s),
			selectable: false,
			detail: messages("mapsdk_methane_seen_on", { date: calendarDateOf(format, s.plume.date) })
		}));
	}

	const noteFor = legendNotes();
	function legend(): LegendData {
		const { status } = source;
		if (status.state === "unavailable") {
			const message = status.message ?? messages("mapsdk_methane_unavailable");
			return { pluginId, status: { ...status, message } };
		}
		if (status.state !== "ready") return { pluginId, status };
		const note = noteFor(methaneLegendNoteLines(meta(), sources.length === 0, messages));
		const symbols = [{ label: messages("mapsdk_methane_legend_plume"), markup: PLUME_SWATCH }];
		if (sources.some(lacksImage)) {
			symbols.push({ label: messages("mapsdk_methane_legend_no_image"), markup: DOT_SWATCH });
		}
		return { pluginId, title: layerLabel, symbols, note };
	}

	return {
		id: pluginId,
		label: layerLabel,
		selectable: false,
		tooltipShowsName: true,
		tooltipOnTouch: options.tooltipOnTouch ?? true,
		get credit() {
			if (source.status.state !== "ready") return null;
			const attribution = meta()?.attribution;
			if (!attribution?.text) return { text: messages("mapsdk_methane_credit") };
			return { text: attribution.text, url: attribution.url };
		},
		setup,
		features,
		legend,
		properties(refKey) {
			const plume = byKey.get(refKey);
			return plume && { ...plume };
		},
		tooltip(item) {
			const plume = byKey.get(item.refKey);
			if (!plume) return undefined;
			const pinned = context?.pinned?.hit;
			return componentSnippet(MethanePlumeCard, {
				source: plume,
				meta: meta(),
				messages,
				format,
				// The hover card can't be clicked; the pinned one can.
				link: pinned?.pluginId === pluginId && pinned.refKey === item.refKey
			});
		}
	};
}
