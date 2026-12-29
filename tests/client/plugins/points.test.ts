import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync, tick } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import { createDefaultFormat, type FormatProvider } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import { NO_LEVEL } from "../../../src/lib/data/scale.js";
import type { Scale, ScaleRef } from "../../../src/lib/data/scale-types.js";
import type { MapFeatureProperties } from "../../../src/lib/data/types.js";
import { pointsPlugin, type PointsOptions } from "../../../src/lib/plugins/points.svelte.js";
import {
	colorExpression,
	FALLBACK_THEME_COLORS,
	readableTextExpression,
	levelKeyExpression
} from "../../../src/lib/plugins/style.js";
import { focusAreaPlugin } from "../../../src/lib/presets/focus-area.svelte.js";
import { rootEffect } from "../../fixtures/effects.svelte.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { burnScale, fireScale, pm25Scale, smokeScale } from "../../fixtures/scales.js";
import { points, TestSource } from "../../fixtures/sources.svelte.js";

type Props = MapFeatureProperties & { type?: string };

const PM25_REF: ScaleRef = { dataset: "air-quality", entryType: "pm25" };

function metadata(result: Scale | "unavailable" | Promise<Scale | "unavailable">) {
	return {
		scale: vi.fn(() => Promise.resolve(result)),
		entryType: vi.fn(() => Promise.resolve("unavailable"))
	} as unknown as MetadataProvider & { scale: ReturnType<typeof vi.fn> };
}

async function setup(
	options: Partial<PointsOptions<Props>> & { source: TestSource<Props> },
	meta: MetadataProvider = metadata(pm25Scale),
	format: FormatProvider = {} as FormatProvider
) {
	const selected = new SvelteMap<string, ReadonlySet<string>>();
	const router = new InteractionRouter();
	const providers: Providers = {
		metadata: meta,
		messages: defaultMessages,
		format
	};
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router,
		selectedKeys: (pluginId) => selected.get(pluginId) ?? new Set()
	});
	const plugin = pointsPlugin<Props>({
		id: "pts",
		layerLabel: "Monitors",
		circle: { radius: 6 },
		...options
	});
	host.add(plugin);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	await tick();
	return { host, plugin, gl, selected, router };
}

/** Lets a resolved scale promise land, then runs effects. */
async function settle() {
	await Promise.resolve();
	await Promise.resolve();
	flushSync();
}

const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);
const layer = (gl: FakeGl, id: string) => gl.layers.find((l) => l.id === id)!;
const sourceData = (gl: FakeGl, id: string) =>
	(gl.sources.get(id) as GeoJSONSourceSpecification).data as GeoJSON.FeatureCollection;

const ROWS: Props[] = [
	{ refKey: "monitor:a", name: "Alpha", value: 4 },
	{ refKey: "monitor:b", name: "Bravo", value: 40 }
];

const stops: Array<() => void> = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
});

describe("pointsPlugin", () => {
	it("names its layer and the dataset of a ScaleRef source, none for a Scale", () => {
		const ref = new TestSource<Props>({ scale: PM25_REF });
		const refPlugin = pointsPlugin({
			id: "p",
			source: ref,
			layerLabel: "monitors",
			circle: { radius: 5 }
		});
		expect(refPlugin.label).toBe("monitors");
		expect(refPlugin.dataset).toBe("air-quality");
		const literal = new TestSource<Props>({ scale: pm25Scale });
		expect(
			pointsPlugin({ id: "p", source: literal, layerLabel: "m", circle: { radius: 5 } }).dataset
		).toBeUndefined();
	});

	it("passes showsTooltip on, and leaves it unset otherwise", () => {
		const source = new TestSource<Props>({ scale: pm25Scale });
		const base = { id: "p", source, layerLabel: "m", circle: { radius: 5 } };
		const showsTooltip = () => false;
		expect(pointsPlugin({ ...base, showsTooltip }).showsTooltip).toBe(showsTooltip);
		expect("showsTooltip" in pointsPlugin(base)).toBe(false);
	});

	it("passes tooltipOnTouch: false on, and leaves it unset otherwise", () => {
		const source = new TestSource<Props>({ scale: pm25Scale });
		const base = { id: "p", source, layerLabel: "m", circle: { radius: 5 } };
		expect(pointsPlugin({ ...base, tooltipOnTouch: false }).tooltipOnTouch).toBe(false);
		expect("tooltipOnTouch" in pointsPlugin(base)).toBe(false);
		expect("tooltipOnTouch" in pointsPlugin({ ...base, tooltipOnTouch: true })).toBe(false);
	});

	describe("a scale that can't be had yet", () => {
		beforeEach(() => void vi.useFakeTimers());
		afterEach(() => void vi.useRealTimers());

		it("is asked for again when the source becomes ready, and not by later polls", async () => {
			const source = new TestSource<Props>({ features: null, scale: PM25_REF });
			source.status = { state: "loading" };
			const meta = metadata("unavailable");
			const { gl, host } = await setup({ source }, meta);
			await settle();
			expect(meta.scale).toHaveBeenCalledTimes(1);
			meta.scale.mockResolvedValue(pm25Scale);
			source.features = points(ROWS);
			source.status = { state: "ready" };
			flushSync();
			await settle();
			expect(meta.scale).toHaveBeenCalledTimes(2);
			expect(layerIds(gl)).not.toEqual([]);
			source.status = { state: "ready" };
			flushSync();
			await vi.advanceTimersByTimeAsync(300_000);
			expect(meta.scale).toHaveBeenCalledTimes(2);
			host.detach();
		});

		it("is asked for after 15 seconds, then every minute, and never after a teardown", async () => {
			const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
			const meta = metadata("unavailable");
			const { gl, host } = await setup({ source }, meta);
			await settle();
			await vi.advanceTimersByTimeAsync(14_900);
			expect(meta.scale).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(200);
			expect(meta.scale).toHaveBeenCalledTimes(2);
			await vi.advanceTimersByTimeAsync(59_000);
			expect(meta.scale).toHaveBeenCalledTimes(2);
			await vi.advanceTimersByTimeAsync(61_000);
			expect(meta.scale).toHaveBeenCalledTimes(4);
			expect(layerIds(gl)).toEqual([]);
			host.detach();
			expect(vi.getTimerCount()).toBe(0);
		});

		it("draws the markers once a later answer comes", async () => {
			const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
			const meta = metadata("unavailable");
			const { gl, host } = await setup({ source }, meta);
			await settle();
			meta.scale.mockResolvedValue(pm25Scale);
			await vi.advanceTimersByTimeAsync(15_000);
			await settle();
			expect(layerIds(gl)).not.toEqual([]);
			host.detach();
		});
	});

	it("reads as loading until something has loaded, and keeps its scale through a reload", async () => {
		const source = new TestSource<Props>({ features: null, scale: pm25Scale });
		source.status = { state: "loading" };
		const { plugin } = await setup({ source });
		expect(plugin.legend!()).toEqual({ pluginId: "pts", status: { state: "loading" } });
		source.features = points(ROWS);
		source.status = { state: "ready" };
		expect(plugin.legend!()).toMatchObject({ scale: pm25Scale });
		expect(plugin.legend!()).not.toHaveProperty("loading");
		// A new pollutant or day: loading, with the features emptied (map-sdk's store) or null (a host's).
		for (const features of [points<Props>([]), null]) {
			source.features = features;
			source.status = { state: "loading" };
			expect(plugin.legend!()).toMatchObject({ scale: pm25Scale, loading: true });
		}
	});

	it("adds no layers and reports the status while the scale is unavailable", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
		const scale = Promise.withResolvers<"unavailable">();
		const meta = metadata(scale.promise);
		const { gl, plugin } = await setup({ source }, meta);
		expect(plugin.legend!()).toEqual({ pluginId: "pts", status: { state: "loading" } });
		scale.resolve("unavailable");
		await settle();
		expect(meta.scale).toHaveBeenCalledWith(PM25_REF, expect.any(AbortSignal));
		expect(gl.layers).toEqual([]);
		expect(plugin.legend!()).toEqual({
			pluginId: "pts",
			status: { state: "unavailable", reason: expect.any(String) }
		});
	});

	it("draws circles colored by the scale once it resolves", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
		const scale = Promise.withResolvers<Scale>();
		const { gl, plugin } = await setup({ source }, metadata(scale.promise));
		expect(gl.layers).toEqual([]);
		scale.resolve(pm25Scale);
		await settle();
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
		const circles = layer(gl, "m1:pts:points") as Extract<LayerSpecification, { type: "circle" }>;
		expect(circles.paint!["circle-color"]).toEqual(
			colorExpression(pm25Scale, "value", FALLBACK_THEME_COLORS.neutral)
		);
		expect(circles.paint!["circle-radius"]).toBe(6);
		expect(gl.sources.get("m1:pts:points")).toMatchObject({ type: "geojson", promoteId: "refKey" });
		expect(plugin.legend!()).toEqual({
			pluginId: "pts",
			title: "Monitors",
			units: "µg/m³",
			scale: pm25Scale,
			scaleRef: PM25_REF
		});
	});

	it("uses a Scale object as-is without asking the metadata provider", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const meta = metadata("unavailable");
		const { gl } = await setup({ source }, meta);
		expect(meta.scale).not.toHaveBeenCalled();
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
	});

	it("re-renders new features with setData on the same source, without re-adding layers", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { gl } = await setup({ source });
		const before = gl.calls.length;
		source.features = points([{ refKey: "monitor:c", name: "Charlie", value: 100 }]);
		flushSync();
		const after = gl.calls.slice(before);
		expect(after.filter((c) => c.startsWith("setData"))).toEqual(["setData:m1:pts:points"]);
		expect(after.filter((c) => /^(add|remove)(Layer|Source)/.test(c))).toEqual([]);
		const data = sourceData(gl, "m1:pts:points");
		expect(data.features.map((f) => f.properties!.refKey)).toEqual(["monitor:c"]);
	});

	it("sets feature-state selected for selected keys and clears it when deselected", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { gl, selected } = await setup({ source, selectable: true });
		selected.set("pts", new SvelteSet(["monitor:a"]));
		flushSync();
		expect(gl.featureStates.get("m1:pts:points/monitor:a")).toEqual({ selected: true });
		selected.set("pts", new SvelteSet(["monitor:b"]));
		flushSync();
		expect(gl.featureStates.get("m1:pts:points/monitor:a")?.selected).toBeUndefined();
		expect(gl.featureStates.get("m1:pts:points/monitor:b")).toEqual({ selected: true });
		const overlay = layer(gl, "m1:pts:selected") as Extract<LayerSpecification, { type: "symbol" }>;
		expect(overlay.type).toBe("symbol");
		expect(overlay.layout!["icon-image"]).toBe("m1:pts:selected");
		expect(overlay.paint!["icon-opacity"]).toEqual([
			"case",
			["boolean", ["feature-state", "selected"], false],
			1,
			0
		]);
	});

	it("shows data and selection replaced while detached once attached again", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { host, selected } = await setup({ source, selectable: true });
		host.detach();
		source.features = points([{ refKey: "monitor:z", name: "Zulu", value: 12 }]);
		selected.set("pts", new SvelteSet(["monitor:z"]));
		flushSync();
		const gl2 = createFakeGl({ styleLoaded: true });
		host.attach(gl2);
		await tick();
		const data = sourceData(gl2, "m1:pts:points");
		expect(data.features.map((f) => f.properties!.refKey)).toEqual(["monitor:z"]);
		expect(gl2.featureStates.get("m1:pts:points/monitor:z")).toEqual({ selected: true });
		expect(layerIds(gl2)).toEqual(["m1:pts:points", "m1:pts:selected"]);
	});

	it("lists features with their level, and NO_LEVEL for a null value", async () => {
		const source = new TestSource<Props>({
			features: points([
				{ refKey: "monitor:a", name: "Alpha", value: 4, lngLat: [-119.5, 36.2] },
				{ refKey: "monitor:n", name: "Nil", value: null }
			]),
			scale: pm25Scale
		});
		const { plugin } = await setup({ source, selectable: true });
		const items = plugin.features!();
		expect(items[0]).toEqual({
			refKey: "monitor:a",
			ref: { kind: "monitor", id: "a" },
			name: "Alpha",
			value: 4,
			level: pm25Scale.levels[0],
			units: "µg/m³",
			precision: 0,
			lngLat: [-119.5, 36.2],
			selectable: true
		});
		expect(items[1].level).toBe(NO_LEVEL);
	});

	it("gives items the metadata's display precision once known, else 0 for a range scale", async () => {
		const meta = {
			scale: vi.fn(() => Promise.resolve(pm25Scale)),
			entryType: vi.fn(() => Promise.resolve({ label: "PM2.5", units: "µg/m³", precision: 1 }))
		} as unknown as MetadataProvider;
		const source = new TestSource<Props>({
			features: points([{ refKey: "monitor:a", name: "Alpha", value: 7.971 }]),
			scale: PM25_REF
		});
		const { plugin } = await setup({ source }, meta);
		await settle();
		expect(plugin.features!()[0].precision).toBe(1);
		expect(meta.entryType).toHaveBeenCalledWith(PM25_REF, expect.any(AbortSignal));

		// A literal scale has no display hint: 0 for a range scale, 1 otherwise.
		source.scale = fireScale;
		expect(plugin.features!()[0].precision).toBe(0);
		source.scale = smokeScale;
		expect(plugin.features!()[0].precision).toBe(1);
	});

	it("an entry-type legend carries its ScaleRef and the label as scaleLabel", async () => {
		const meta = {
			scale: vi.fn(() => Promise.resolve(pm25Scale)),
			entryType: vi.fn(() => Promise.resolve({ label: "PM2.5", units: "µg/m³", precision: 1 }))
		} as unknown as MetadataProvider;
		const source = new TestSource<Props>({
			features: points([{ refKey: "monitor:a", name: "Alpha", value: 7.971 }]),
			scale: PM25_REF
		});
		const { plugin } = await setup({ source, legendTitle: "entry-type" }, meta);
		await settle();
		expect(plugin.legend!()).toMatchObject({
			title: "PM2.5",
			scaleRef: PM25_REF,
			scaleLabel: "PM2.5"
		});
	});

	// Shown by the camera zoom, not layer minzoom/maxzoom: on a globe, MapLibre uses the next
	// zoom's tiles a little before the camera reaches it and leaves a layer out of tiles at or
	// above its maxzoom, so two ranges meeting at 10 left a gap where neither drew.
	const visibility = (l: unknown) =>
		(l as { layout?: { visibility?: string } }).layout?.visibility ?? "visible";

	it("zoomRange shows every layer only while the camera zoom is in range", async () => {
		const source = new TestSource<Props>({
			features: points([
				{ refKey: "monitor:a", name: "A", value: 1 },
				{ refKey: "monitor:b", name: "B", value: 2 }
			]),
			scale: pm25Scale
		});
		const { gl } = await setup({
			source,
			cluster: { radius: 40, maxZoom: 9 },
			zoomRange: { min: 4, max: 10 }
		});
		expect(gl.layers.length).toBeGreaterThan(2);
		const shown = () => gl.layers.map(visibility);
		for (const l of gl.layers) {
			expect(l).not.toHaveProperty("minzoom");
			expect(l).not.toHaveProperty("maxzoom");
		}
		expect(new Set(shown())).toEqual(new Set(["visible"]));
		for (const [zoom, expected] of [
			[9.99, "visible"],
			[10, "none"],
			[12, "none"],
			[4, "visible"],
			[3.9, "none"]
		] as const) {
			gl.jumpTo({ zoom });
			gl.emit("zoom", {});
			expect(new Set(shown()), `zoom ${zoom}`).toEqual(new Set([expected]));
		}
	});

	it("zoomRange with one end limits only that end; none leaves layers alone", async () => {
		const make = async (zoomRange?: { min?: number; max?: number }) => {
			const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
			return (await setup({ source, zoomRange })).gl;
		};
		const capped = await make({ max: 10 });
		expect(new Set(capped.layers.map(visibility))).toEqual(new Set(["visible"]));
		capped.jumpTo({ zoom: 0 });
		capped.emit("zoom", {});
		expect(new Set(capped.layers.map(visibility))).toEqual(new Set(["visible"]));
		capped.jumpTo({ zoom: 10 });
		capped.emit("zoom", {});
		expect(new Set(capped.layers.map(visibility))).toEqual(new Set(["none"]));
		const open = await make();
		for (const l of open.layers) {
			expect(l).not.toHaveProperty("minzoom");
			expect(l).not.toHaveProperty("maxzoom");
			expect(visibility(l)).toBe("visible");
		}
		expect(open.listeners.filter((l) => l.type === "zoom")).toEqual([]);
	});

	it("zoomRange stops following the zoom once the plugin is removed", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { gl, host } = await setup({ source, zoomRange: { max: 10 } });
		expect(gl.listeners.filter((l) => l.type === "zoom")).toHaveLength(1);
		host.remove("pts");
		expect(gl.listeners.filter((l) => l.type === "zoom")).toEqual([]);
	});

	it("detail feeds each listed feature", async () => {
		const source = new TestSource<Props>({
			features: points([
				{ refKey: "monitor:a", name: "A", value: 1 },
				{ refKey: "monitor:b", name: "B", value: 2 }
			]),
			scale: pm25Scale
		});
		const { plugin } = await setup({ source, detail: (p) => `detail ${p.name}` });
		expect(plugin.features!().map((f) => f.detail)).toEqual(["detail A", "detail B"]);
	});

	it("truncateValues marks every listed item to be cut off; without it, none are", async () => {
		const make = async (truncateValues?: boolean) =>
			(
				await setup({
					source: new TestSource<Props>({ features: points(ROWS), scale: pm25Scale }),
					truncateValues
				})
			).plugin.features!();
		for (const f of await make(true)) expect(f.truncate).toBe(true);
		for (const f of await make()) expect(f).not.toHaveProperty("truncate");
	});

	it("no detail option, or an empty one, gives no detail", async () => {
		const make = async (detail?: (p: Props) => string | undefined) =>
			(
				await setup({
					source: new TestSource<Props>({ features: points(ROWS), scale: pm25Scale }),
					detail
				})
			).plugin.features!();
		for (const f of await make()) expect(f).not.toHaveProperty("detail");
		for (const f of await make(() => "")) expect(f).not.toHaveProperty("detail");
		for (const f of await make(() => "   ")) expect(f).not.toHaveProperty("detail");
	});

	it("creates one clustered source per group", async () => {
		const source = new TestSource<Props>({
			features: points([
				{ refKey: "monitor:a", name: "A", value: 1, type: "purple" },
				{ refKey: "monitor:b", name: "B", value: 2, type: "airnow" },
				{ refKey: "monitor:c", name: "C", value: 3, type: "purple" }
			]),
			scale: pm25Scale
		});
		const { gl } = await setup({
			source,
			cluster: { radius: 40, maxZoom: 9, groupBy: (p) => p.type ?? "" }
		});
		const purple = gl.sources.get("m1:pts:points:purple") as GeoJSONSourceSpecification;
		const airnow = gl.sources.get("m1:pts:points:airnow") as GeoJSONSourceSpecification;
		expect(purple).toMatchObject({ cluster: true, clusterRadius: 40, clusterMaxZoom: 9 });
		expect(airnow).toMatchObject({ cluster: true, clusterRadius: 40, clusterMaxZoom: 9 });
		expect(sourceData(gl, "m1:pts:points:purple").features).toHaveLength(2);
		expect(sourceData(gl, "m1:pts:points:airnow").features).toHaveLength(1);
		const unclustered = layer(gl, "m1:pts:points:purple") as Extract<
			LayerSpecification,
			{ type: "circle" }
		>;
		expect(unclustered.filter).toEqual(["!", ["has", "point_count"]]);
	});

	it("hides what is under a default bubble, shows no tooltip for it, and zooms on click", async () => {
		const source = new TestSource<Props>({
			features: points([
				{ refKey: "monitor:a", name: "A", value: 1 },
				{ refKey: "monitor:b", name: "B", value: 2 }
			]),
			scale: pm25Scale
		});
		const { gl, router, plugin } = await setup({ source, cluster: { radius: 40, maxZoom: 9 } });
		const expansionZoom = vi.fn(async () => 12);
		const getSource = gl.getSource.bind(gl);
		gl.getSource = (id: string) => {
			const found = getSource(id) as object | undefined;
			return found && { ...found, getClusterExpansionZoom: expansionZoom };
		};
		router.attach(gl);
		gl.setRenderedFeatures([
			{
				layer: { id: "m1:pts:clusters" },
				source: "m1:pts:points",
				properties: { cluster: true, cluster_id: 9, point_count: 2 },
				geometry: { type: "Point", coordinates: [-119, 36] }
			},
			{
				layer: { id: "m1:pts:points" },
				source: "m1:pts:points",
				properties: { refKey: "monitor:a", name: "A" },
				geometry: { type: "Point", coordinates: [-119, 36] }
			}
		]);
		gl.emit("mousemove", { point: { x: 1, y: 2 }, lngLat: { lng: -119, lat: 36 } });
		expect(router.hovered).toBeNull();
		expect(plugin.hoverTooltip).toBeUndefined();
		const picks = vi.fn();
		router.onPick(picks);
		gl.emit("click", { point: { x: 1, y: 2 }, lngLat: { lng: -119, lat: 36 } });
		await settle();
		expect(picks).not.toHaveBeenCalled();
		expect(expansionZoom).toHaveBeenCalledWith(9);
		expect(gl.getZoom()).toBe(12);
	});

	it("draws muted images in theme mutedForeground unless icon.mutedColor says otherwise", async () => {
		vi.stubGlobal(
			"Image",
			class {
				onload: (() => void) | null = null;
				set src(_v: string) {}
			}
		);
		try {
			const run = async (mutedColor?: string) => {
				const source = new TestSource<Props>({
					features: points([{ refKey: "monitor:a", name: "A", value: 1, type: "purple" }]),
					scale: pm25Scale
				});
				const draw = vi.fn((category: string, color: string) => `<svg>${category}${color}</svg>`);
				await setup({
					source,
					circle: undefined,
					icon: { category: (p) => p.type ?? "", draw, size: 24, muted: () => true, mutedColor }
				});
				return draw;
			};
			expect(await run()).toHaveBeenCalledWith(
				"purple",
				FALLBACK_THEME_COLORS.mutedForeground,
				FALLBACK_THEME_COLORS
			);
			expect(await run("#123456")).toHaveBeenCalledWith("purple", "#123456", FALLBACK_THEME_COLORS);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("picks icons by category and level key and registers their images", async () => {
		const images: string[] = [];
		class FakeImage {
			onload: (() => void) | null = null;
			constructor(
				public width: number,
				public height: number
			) {}
			set src(v: string) {
				images.push(v);
				queueMicrotask(() => this.onload?.());
			}
		}
		vi.stubGlobal("Image", FakeImage);
		try {
			const source = new TestSource<Props>({
				features: points([{ refKey: "monitor:a", name: "A", value: 1, type: "purple" }]),
				scale: pm25Scale
			});
			const draw = vi.fn((category: string, color: string) => `<svg>${category}${color}</svg>`);
			const { gl } = await setup({
				source,
				circle: undefined,
				icon: { category: (p) => p.type ?? "", draw, size: 24 }
			});
			const icons = layer(gl, "m1:pts:points") as Extract<LayerSpecification, { type: "symbol" }>;
			expect(icons.layout!["icon-image"]).toEqual([
				"concat",
				"m1:pts:icon:0:",
				["get", "mapsdk:category"],
				":",
				levelKeyExpression(pm25Scale, "value")
			]);
			// One image per level of the category, plus the neutral one.
			expect(draw).toHaveBeenCalledWith("purple", "#00e400", FALLBACK_THEME_COLORS, 0);
			expect(draw).toHaveBeenCalledWith(
				"purple",
				FALLBACK_THEME_COLORS.neutral,
				FALLBACK_THEME_COLORS,
				-1
			);
			expect(draw).toHaveBeenCalledTimes(pm25Scale.levels.length + 1);
			await settle();
			expect(gl.images.has("m1:pts:icon:0:purple:good")).toBe(true);
			expect(gl.images.has("m1:pts:icon:0:purple:")).toBe(true);
			expect(gl.images.has("m1:pts:selected")).toBe(true);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("makes hits from the refKey and name", async () => {
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { gl, router } = await setup({ source });
		router.attach(gl);
		gl.setRenderedFeatures([
			{
				layer: { id: "m1:pts:points" },
				source: "m1:pts:points",
				properties: { refKey: "monitor:a", name: "Alpha", value: 4 },
				geometry: { type: "Point", coordinates: [0, 0] }
			}
		]);
		expect(router.hitsAt([0, 0])).toEqual([
			{ pluginId: "pts", ref: { kind: "monitor", id: "a" }, refKey: "monitor:a", name: "Alpha" }
		]);
	});

	it("ignores a scale that resolves after teardown", async () => {
		let resolve!: (s: Scale) => void;
		const meta = {
			scale: vi.fn(() => new Promise<Scale>((r) => (resolve = r))),
			entryType: () => Promise.resolve("unavailable")
		} as unknown as MetadataProvider;
		const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
		const { host, gl, plugin } = await setup({ source }, meta);
		host.detach();
		resolve(pm25Scale);
		await settle();
		expect(gl.layers).toEqual([]);
		expect(plugin.legend!()).toEqual({ pluginId: "pts", status: { state: "loading" } });
	});

	it("re-resolves and redraws when the source's scale changes", async () => {
		const meta = {
			scale: vi.fn((ref: ScaleRef) =>
				Promise.resolve(ref.entryType === "pm25" ? pm25Scale : fireScale)
			),
			entryType: () => Promise.resolve("unavailable")
		} as unknown as MetadataProvider;
		const source = new TestSource<Props>({ features: points(ROWS), scale: PM25_REF });
		const { gl, plugin } = await setup({ source }, meta);
		await settle();
		source.scale = { dataset: "hms-fire", entryType: "fire-frp" };
		flushSync();
		await settle();
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
		const circles = layer(gl, "m1:pts:points") as Extract<LayerSpecification, { type: "circle" }>;
		expect(circles.paint!["circle-color"]).toEqual(
			colorExpression(fireScale, "value", FALLBACK_THEME_COLORS.neutral)
		);
		expect(plugin.legend!()).toMatchObject({ units: "MW", scale: fireScale });
	});

	it("draws a level with an empty color in the neutral color", async () => {
		vi.stubGlobal(
			"Image",
			class {
				set src(_: string) {}
			}
		);
		try {
			const source = new TestSource<Props>({
				features: points([{ refKey: "feature:x", name: "X", value: "discouraged" }]),
				scale: burnScale
			});
			const draw = vi.fn(() => "<svg/>");
			await setup({ source, circle: undefined, icon: { category: () => "burn", draw, size: 16 } });
			expect(draw.mock.calls).toEqual([
				["burn", FALLBACK_THEME_COLORS.neutral, FALLBACK_THEME_COLORS, 0],
				["burn", FALLBACK_THEME_COLORS.neutral, FALLBACK_THEME_COLORS, -1]
			]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("keeps layers and images when the source hands over an equal fresh scale", async () => {
		vi.stubGlobal(
			"Image",
			class {
				set src(_: string) {}
			}
		);
		try {
			const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
			const draw = vi.fn(() => "<svg/>");
			const { gl } = await setup({
				source,
				circle: undefined,
				icon: { category: () => "c", draw, size: 16 }
			});
			const drawn = draw.mock.calls.length;
			const before = gl.calls.length;
			source.scale = structuredClone(pm25Scale);
			flushSync();
			const after = gl.calls.slice(before);
			expect(after.filter((c) => /^(add|remove)Layer/.test(c))).toEqual([]);
			expect(draw.mock.calls.length).toBe(drawn);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("shows a selected key that appears later in a group as selected", async () => {
		const source = new TestSource<Props>({
			features: points([{ refKey: "monitor:a", name: "A", value: 1, type: "purple" }]),
			scale: pm25Scale
		});
		const { gl, selected } = await setup({
			source,
			selectable: true,
			cluster: { radius: 40, maxZoom: 9, groupBy: (p) => p.type ?? "" }
		});
		selected.set("pts", new SvelteSet(["monitor:late"]));
		flushSync();
		expect(gl.featureStates.get("m1:pts:points:purple/monitor:late")).toBeUndefined();
		source.features = points([
			{ refKey: "monitor:a", name: "A", value: 1, type: "purple" },
			{ refKey: "monitor:late", name: "Late", value: 2, type: "airnow" }
		]);
		flushSync();
		expect(gl.featureStates.get("m1:pts:points:airnow/monitor:late")).toEqual({ selected: true });
	});
});

describe("pointsPlugin selectedStyle", () => {
	const A = { refKey: "monitor:a", name: "A", value: 1, type: "purple" };
	const B = { refKey: "monitor:b", name: "B", value: 2, type: "purple" };
	const draw = (category: string, color: string) => `<svg>${category}${color}</svg>`;

	async function enlargeSetup(selectedStyle?: "ring" | "enlarge") {
		const source = new TestSource<Props>({ features: points([A, B]), scale: pm25Scale });
		const result = await setup({
			source,
			selectable: true,
			selectedStyle,
			circle: undefined,
			icon: { category: (p) => p.type ?? "", draw, size: 24 }
		});
		return { source, ...result };
	}
	const iconSize = (gl: FakeGl) =>
		(layer(gl, "m1:pts:points") as Extract<LayerSpecification, { type: "symbol" }>).layout![
			"icon-size"
		];
	const sizeFor = (keys: string[]) => [
		"case",
		["in", ["get", "refKey"], ["literal", keys]],
		1.3 / 2,
		1 / 2
	];

	it("enlarge adds no selected overlay layers", async () => {
		const { gl } = await enlargeSetup("enlarge");
		expect(layerIds(gl)).toEqual(["m1:pts:points"]);
		expect(gl.images.has("m1:pts:selected")).toBe(false);
	});

	it("enlarge sets icon-size 1.3x for the selected key", async () => {
		const { gl, selected } = await enlargeSetup("enlarge");
		expect(iconSize(gl)).toBe(1 / 2);
		selected.set("pts", new SvelteSet(["monitor:a"]));
		flushSync();
		expect(iconSize(gl)).toEqual(sizeFor(["monitor:a"]));
	});

	it("enlarge follows selection changes", async () => {
		const { gl, selected } = await enlargeSetup("enlarge");
		selected.set("pts", new SvelteSet(["monitor:a"]));
		flushSync();
		selected.set("pts", new SvelteSet(["monitor:b"]));
		flushSync();
		expect(iconSize(gl)).toEqual(sizeFor(["monitor:b"]));
		selected.set("pts", new SvelteSet());
		flushSync();
		expect(iconSize(gl)).toBe(1 / 2);
	});

	it("enlarge keeps the selected size after a data refresh", async () => {
		const { gl, source, selected } = await enlargeSetup("enlarge");
		selected.set("pts", new SvelteSet(["monitor:a"]));
		flushSync();
		// A refresh with new values, as the 2-minute poll does.
		source.features = points([{ ...A, value: 200 }, B]);
		flushSync();
		expect(iconSize(gl)).toEqual(sizeFor(["monitor:a"]));
		// Selection changes, then data refreshes again: still the new key, no ring layer.
		selected.set("pts", new SvelteSet(["monitor:b"]));
		flushSync();
		source.features = points([A, { ...B, value: 300 }]);
		flushSync();
		expect(iconSize(gl)).toEqual(sizeFor(["monitor:b"]));
		expect(layerIds(gl)).toEqual(["m1:pts:points"]);
	});

	it("enlarge re-applies the size when the layers are rebuilt", async () => {
		const { gl, source, selected } = await enlargeSetup("enlarge");
		selected.set("pts", new SvelteSet(["monitor:a"]));
		flushSync();
		// A new group forces a rebuild only when clustered; a new scale rebuilds either way.
		source.scale = { ...pm25Scale, levels: pm25Scale.levels.slice(0, 2) };
		flushSync();
		expect(iconSize(gl)).toEqual(sizeFor(["monitor:a"]));
	});

	it("ring default unchanged", async () => {
		for (const style of [undefined, "ring" as const]) {
			const { gl, selected } = await enlargeSetup(style);
			expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
			selected.set("pts", new SvelteSet(["monitor:a"]));
			flushSync();
			expect(iconSize(gl)).toBe(1 / 2);
			expect(gl.calls).not.toContain("setLayoutProperty:m1:pts:points");
			expect(gl.featureStates.get("m1:pts:points/monitor:a")).toEqual({ selected: true });
		}
	});
});

describe("pointsPlugin drawnAt (marksPlaces)", () => {
	const AT: [number, number] = [-119.5, 36.5];
	const renderedAt = (refKey: string) => ({
		layer: { id: "m1:pts:points" },
		source: "m1:pts:points",
		properties: { refKey },
		geometry: { type: "Point" as const, coordinates: AT }
	});
	const at = (rows: Array<Props & { lngLat?: [number, number] }>) =>
		new TestSource<Props>({ features: points<Props>(rows), scale: pm25Scale });

	it("has no drawnAt without marksPlaces", async () => {
		const { plugin } = await setup({ source: at([]) });
		expect(plugin.drawnAt).toBeUndefined();
	});

	it("is false before setup", () => {
		const plugin = pointsPlugin<Props>({
			id: "pts",
			layerLabel: "Schools",
			marksPlaces: true,
			source: at([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }])
		});
		expect(plugin.drawnAt!(AT)).toBe(false);
	});

	it("is true while a feature at exactly that point is rendered", async () => {
		const { plugin, gl } = await setup({
			marksPlaces: true,
			source: at([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }])
		});
		await settle();
		gl.setRenderedFeatures([renderedAt("feature:s")]);
		gl.emit("idle", {});
		flushSync();
		expect(plugin.drawnAt!(AT)).toBe(true);
		expect(plugin.drawnAt!([AT[0] + 1e-7, AT[1]])).toBe(false);
	});

	it("is false while nothing of it is rendered there (clustered, or out of range)", async () => {
		const { plugin, gl } = await setup({
			marksPlaces: true,
			source: at([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }])
		});
		await settle();
		gl.setRenderedFeatures([]);
		gl.emit("idle", {});
		expect(plugin.drawnAt!(AT)).toBe(false);
	});

	it("is true when either of two features sharing the point is rendered", async () => {
		const { plugin, gl } = await setup({
			marksPlaces: true,
			source: at([
				{ refKey: "feature:a", name: "A", value: null, lngLat: AT },
				{ refKey: "feature:b", name: "B", value: null, lngLat: AT }
			])
		});
		await settle();
		gl.setRenderedFeatures([renderedAt("feature:b")]);
		gl.emit("idle", {});
		expect(plugin.drawnAt!(AT)).toBe(true);
	});
});

describe("pointsPlugin drawnAt between idles", () => {
	const AT: [number, number] = [-119.5, 36.5];
	const hit = {
		layer: { id: "m1:pts:points" },
		source: "m1:pts:points",
		properties: { refKey: "feature:s" },
		geometry: { type: "Point" as const, coordinates: AT }
	};

	async function marked() {
		const source = new TestSource<Props>({
			features: points<Props>([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }]),
			scale: pm25Scale
		});
		const ctx = await setup({ marksPlaces: true, source });
		await settle();
		ctx.gl.setRenderedFeatures([hit]);
		ctx.gl.emit("idle", {});
		return { ...ctx, source };
	}

	it("keeps its answer while the map is between idles (a data refresh not yet drawn)", async () => {
		const { plugin, gl, source } = await marked();
		expect(plugin.drawnAt!(AT)).toBe(true);
		// The refresh is set but not drawn yet: nothing is rendered until the next idle.
		gl.setRenderedFeatures([]);
		source.features = points<Props>([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }]);
		await settle();
		expect(plugin.drawnAt!(AT)).toBe(true);
		gl.setRenderedFeatures([hit]);
		gl.emit("idle", {});
		expect(plugin.drawnAt!(AT)).toBe(true);
	});

	it("changes its answer at the next idle", async () => {
		const { plugin, gl } = await marked();
		expect(plugin.drawnAt!(AT)).toBe(true);
		gl.setRenderedFeatures([]);
		expect(plugin.drawnAt!(AT)).toBe(true);
		gl.emit("idle", {});
		expect(plugin.drawnAt!(AT)).toBe(false);
	});

	it("re-runs dependents only when an answer changes", async () => {
		const { plugin, gl } = await marked();
		let runs = 0;
		const stop = rootEffect(() => {
			plugin.drawnAt!(AT);
			runs++;
		});
		flushSync();
		gl.emit("idle", {});
		flushSync();
		expect(runs).toBe(1);
		gl.setRenderedFeatures([]);
		gl.emit("idle", {});
		flushSync();
		stop();
		expect(runs).toBe(2);
	});
});

describe("a real marksPlaces plugin and a focus point", () => {
	it("drops the focus row while the marker is drawn and brings it back when it leaves the data", async () => {
		const AT: [number, number] = [-119.5, 36.5];
		const source = new TestSource<Props>({
			features: points<Props>([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }]),
			scale: pm25Scale
		});
		const { host, gl } = await setup({ marksPlaces: true, source });
		const focus = focusAreaPlugin({
			id: "focus",
			layerLabel: "Places",
			geometry: { type: "Point", coordinates: AT }
		});
		host.add(focus, "pts");
		await settle();
		gl.setRenderedFeatures([
			{
				layer: { id: "m1:pts:points" },
				source: "m1:pts:points",
				properties: { refKey: "feature:s" },
				geometry: { type: "Point", coordinates: AT }
			}
		]);
		gl.emit("idle", {});
		expect(focus.features!()).toEqual([]);
		source.features = points<Props>([]);
		gl.setRenderedFeatures([]);
		await settle();
		gl.emit("idle", {});
		expect(focus.features!()).toHaveLength(1);
		host.remove("pts");
		expect(focus.features!()).toHaveLength(1);
	});
});

describe("a focus point under a marker, reactively", () => {
	const AT: [number, number] = [-119.5, 36.5];
	const rendered = {
		layer: { id: "m1:pts:points" },
		source: "m1:pts:points",
		properties: { refKey: "feature:s" },
		geometry: { type: "Point" as const, coordinates: AT }
	};

	async function focusFirst() {
		const { host, gl } = await setup({
			source: new TestSource<Props>({ features: points<Props>([]), scale: pm25Scale })
		});
		host.remove("pts");
		const focus = focusAreaPlugin({
			id: "focus",
			layerLabel: "Places",
			geometry: { type: "Point", coordinates: AT }
		});
		host.add(focus);
		await settle();
		const lengths: number[] = [];
		stops.push(rootEffect(() => lengths.push(focus.features!().length)));
		flushSync();
		return { host, gl, lengths };
	}

	const marked = () =>
		pointsPlugin<Props>({
			id: "schools",
			layerLabel: "Schools",
			marksPlaces: true,
			source: new TestSource<Props>({
				features: points<Props>([{ refKey: "feature:s", name: "S", value: null, lngLat: AT }]),
				scale: pm25Scale
			})
		});

	it("drops the row when the marker's plugin is added at a still view", async () => {
		const { host, gl, lengths } = await focusFirst();
		host.add(marked());
		await settle();
		gl.setRenderedFeatures([{ ...rendered, layer: { id: "m1:schools:points" } }]);
		gl.emit("idle", {});
		flushSync();
		expect(lengths.at(-1)).toBe(0);
	});

	it("drops the row again after a restyle at a still view", async () => {
		const { host, gl, lengths } = await focusFirst();
		host.add(marked());
		await settle();
		gl.setRenderedFeatures([{ ...rendered, layer: { id: "m1:schools:points" } }]);
		gl.emit("idle", {});
		flushSync();
		host.restyle(true);
		await settle();
		gl.emit("idle", {});
		flushSync();
		expect(lengths.at(-1)).toBe(0);
	});
});

describe("pointsPlugin legendUnits and legendNote", () => {
	it("the legend carries them", async () => {
		const note = (() => {}) as unknown as import("svelte").Snippet;
		const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
		const { plugin } = await setup({ source, legendUnits: "notices", legendNote: note });
		await settle();
		const data = plugin.legend!();
		expect(data && "scale" in data && data.unitsLine).toBe("notices");
		expect(data && "scale" in data && data.note).toBe(note);
	});
});

describe("pointsPlugin count", () => {
	type Counted = Props & { notices: number };
	const counted = (): TestSource<Counted> =>
		new TestSource<Counted>({
			features: points<Counted>([
				{ refKey: "feature:s1", name: "S1", value: null, notices: 1 },
				{ refKey: "feature:s2", name: "S2", value: null, notices: 3 }
			]),
			scale: pm25Scale
		});
	const byId = (gl: FakeGl, suffix: string) =>
		gl.layers.find((l) => l.id.endsWith(suffix)) as unknown as {
			filter?: unknown;
			layout?: Record<string, unknown>;
			paint?: Record<string, unknown>;
		};
	async function countSetup(extra: Partial<PointsOptions<Counted>> = {}) {
		return setup({ source: counted(), count: { property: "notices" }, ...extra } as never);
	}

	it("draws a dot for 1 and a numbered circle from 2", async () => {
		const { gl } = await countSetup();
		await settle();
		const dots = byId(gl, ":points");
		const count = ["coalesce", ["to-number", ["get", "notices"], 1], 1];
		expect(dots.paint!["circle-radius"]).toEqual(["case", [">=", count, 2], 11, 7]);
		expect(dots.paint!["circle-stroke-width"]).toBe(1.5);
		expect(dots.paint!["circle-stroke-color"]).toBe(FALLBACK_THEME_COLORS.countMarkerText);
		const label = byId(gl, ":count");
		expect(label.filter).toEqual(["all", ["!", ["has", "point_count"]], [">=", count, 2]]);
		expect(label.layout!["text-field"]).toEqual(["to-string", ["get", "notices"]]);
		// Black or white by the level's color (WCAG 1.4.3); the edge stays --background.
		expect(label.paint!["text-color"]).toEqual(
			readableTextExpression(pm25Scale, "value", FALLBACK_THEME_COLORS.neutral)
		);
	});

	it("sums in clusters and labels the sum in the same look", async () => {
		const { gl } = await countSetup({
			cluster: { radius: 40, maxZoom: 9, properties: { other: ["max", ["get", "value"]] } }
		});
		await settle();
		const spec = [...gl.sources.values()].find(
			(s) => (s as { cluster?: boolean }).cluster
		) as unknown as {
			clusterProperties: Record<string, unknown>;
		};
		expect(spec.clusterProperties).toEqual({
			other: ["max", ["get", "value"]],
			"mapsdk:count": ["+", ["coalesce", ["to-number", ["get", "notices"], 1], 1]]
		});
		const bubbles = byId(gl, ":clusters");
		expect(bubbles.paint!["circle-radius"]).toBe(15);
		expect(bubbles.paint!["circle-stroke-color"]).toBe(FALLBACK_THEME_COLORS.countMarkerText);
		const sum = byId(gl, ":cluster-count");
		// pm25's first level is a light green: a black number.
		expect(sum.paint!["text-color"]).toBe("#000");
		expect(sum.layout!["text-field"]).toEqual(["to-string", ["get", "mapsdk:count"]]);
	});

	it("a host cluster.layers wins over the count bubbles", async () => {
		const { gl } = await countSetup({
			cluster: {
				radius: 40,
				maxZoom: 9,
				layers: ({ sourceId }) => [
					{
						local: "mine",
						spec: { type: "circle", source: sourceId, filter: ["has", "point_count"] }
					}
				]
			}
		});
		await settle();
		expect(gl.layers.some((l) => l.id.includes(":mine"))).toBe(true);
		expect(gl.layers.some((l) => l.id.includes(":cluster-count"))).toBe(false);
	});

	it("count with icon throws", () => {
		expect(() =>
			pointsPlugin<Counted>({
				id: "x",
				layerLabel: "X",
				source: counted(),
				count: { property: "notices" },
				icon: { category: () => "a", draw: () => "", size: 10 }
			})
		).toThrow("map-sdk: count needs circle markers");
	});

	it("without count, circles and bubbles are unchanged", async () => {
		const { gl } = await setup({
			source: new TestSource<Props>({ features: points(ROWS), scale: pm25Scale }),
			cluster: { radius: 40, maxZoom: 9 }
		});
		await settle();
		expect(byId(gl, ":points").paint!["circle-radius"]).toBe(6);
		expect(byId(gl, ":points").paint!["circle-stroke-width"]).toBe(1);
		expect(gl.layers.some((l) => l.id.includes(":count"))).toBe(false);
		expect(byId(gl, ":cluster-count").layout!["text-field"]).toEqual([
			"get",
			"point_count_abbreviated"
		]);
	});
});

describe("pointsPlugin label and rotate", () => {
	type Station = Props & { direction?: unknown };
	type Sym = Extract<LayerSpecification, { type: "symbol" }>;
	const draw = (category: string, color: string) => `<svg>${category}${color}</svg>`;
	const icon = { category: (p: Station) => p.type ?? "", draw, size: 24 };
	const format = createDefaultFormat("America/Los_Angeles");

	/** Evaluates a data expression for a feature with `properties`. */
	function evaluate(expr: unknown, properties: Record<string, unknown>, type = "string"): unknown {
		const result = createExpression(expr, { type } as never);
		if (result.result !== "success") throw new Error(JSON.stringify(result.value));
		return result.value.evaluate({ zoom: 0 }, { type: 1, properties } as never);
	}
	const props = (gl: FakeGl, refKey: string) =>
		sourceData(gl, "m1:pts:points").features.find((f) => f.properties!.refKey === refKey)!
			.properties!;
	function precisionMeta(precision: number | Promise<number>) {
		return {
			scale: vi.fn(() => Promise.resolve(pm25Scale)),
			entryType: vi.fn(async () => ({ label: "PM2.5", units: "µg/m³", precision: await precision }))
		} as unknown as MetadataProvider;
	}
	async function labelSetup(
		rows: Station[],
		extra: Partial<PointsOptions<Station>>,
		meta: MetadataProvider = precisionMeta(1)
	) {
		const source = new TestSource<Station>({ features: points(rows), scale: PM25_REF });
		const result = await setup({ source, ...extra } as never, meta, format);
		await settle();
		return { source, ...result };
	}

	it("a plugin without label or rotate adds the same layers as before", async () => {
		const today = {
			icon: ["icon-image", "icon-size", "icon-allow-overlap", "icon-ignore-placement"],
			circle: [] as string[]
		};
		for (const kind of ["icon", "circle"] as const) {
			const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
			const { gl } = await setup(
				kind === "icon" ? { source, circle: undefined, icon } : { source, circle: { radius: 6 } }
			);
			await settle();
			expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
			const layout = (layer(gl, "m1:pts:points") as Sym).layout ?? {};
			expect(Object.keys(layout).sort()).toEqual([...today[kind]].sort());
			expect(layout).not.toHaveProperty("icon-rotate");
			expect(layout).not.toHaveProperty("text-field");
			const data = sourceData(gl, "m1:pts:points").features[0].properties!;
			expect(Object.keys(data).filter((k) => k.startsWith("mapsdk:label"))).toEqual([]);
		}
	});

	it("label draws the formatted value above the icons", async () => {
		const formatLabel = vi.fn((value: number) => `${value}°`);
		const rows = [
			{ refKey: "monitor:a", name: "A", value: 12.34, type: "t" },
			{ refKey: "monitor:b", name: "B", value: 5, type: "t" }
		];
		const { gl } = await labelSetup(rows, {
			circle: undefined,
			icon,
			label: { property: "value" }
		});
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:label", "m1:pts:selected"]);
		const label = layer(gl, "m1:pts:label") as Sym;
		expect(label.type).toBe("symbol");
		expect(label.layout!["text-field"]).toEqual(["get", "mapsdk:label"]);
		expect(label.layout!["text-font"]).toEqual(["Roboto Bold", "Noto Sans Bold"]);
		expect(label.layout!["text-size"]).toBe(11);
		expect(label.layout!["text-allow-overlap"]).toBe(true);
		expect(label.layout!["text-ignore-placement"]).toBe(true);
		expect(label.filter).toEqual([
			"all",
			["!", ["has", "point_count"]],
			["!=", ["get", "mapsdk:label"], ""]
		]);
		expect(props(gl, "monitor:a")["mapsdk:label"]).toBe("12.3");
		expect(props(gl, "monitor:a")["mapsdk:labelOffset"]).toEqual([0, 0]);

		const custom = await labelSetup(rows, {
			label: { property: "value", format: formatLabel }
		});
		expect(layerIds(custom.gl)).toEqual(["m1:pts:points", "m1:pts:label", "m1:pts:selected"]);
		expect(props(custom.gl, "monitor:b")["mapsdk:label"]).toBe("5°");
		expect(formatLabel).toHaveBeenCalledWith(
			5,
			expect.objectContaining({ precision: 1, scale: pm25Scale, format }),
			expect.objectContaining({ refKey: "monitor:b" })
		);
	});

	it("label text is black or white by the level colour, and foreground with a halo beside", async () => {
		const rows = [
			{ refKey: "monitor:on", name: "On", value: 4, type: "round" },
			{ refKey: "monitor:off", name: "Off", value: 4, type: "arrow" }
		];
		const scales: unknown[] = [];
		const { gl } = await labelSetup(rows, {
			circle: undefined,
			icon,
			label: {
				property: "value",
				beside: (p, scale) => {
					scales.push(scale);
					return p.type === "arrow" ? [1.6, 0] : null;
				}
			}
		});
		// `beside` gets the resolved scale, as `icon.category` does.
		expect(scales.at(-1)).toBe(pm25Scale);
		const label = layer(gl, "m1:pts:label") as Sym;
		const on = props(gl, "monitor:on");
		const off = props(gl, "monitor:off");
		expect(on["mapsdk:labelOffset"]).toEqual([0, 0]);
		expect(off["mapsdk:labelOffset"]).toEqual([1.6, 0]);
		const readable = readableTextExpression(pm25Scale, "value", FALLBACK_THEME_COLORS.neutral);
		const color = (p: Record<string, unknown>) => evaluate(label.paint!["text-color"], p, "color");
		const rgba = (c: unknown) => (c as { toString(): string }).toString();
		expect(rgba(color(on))).toBe(rgba(evaluate(readable, on, "color")));
		expect(rgba(color(off))).toBe(rgba(evaluate(FALLBACK_THEME_COLORS.foreground, {}, "color")));
		expect(evaluate(label.paint!["text-halo-width"], on, "number")).toBe(0);
		expect(evaluate(label.paint!["text-halo-width"], off, "number")).toBe(1.5);
		expect(rgba(evaluate(label.paint!["text-halo-color"], off, "color"))).toBe(
			rgba(evaluate(FALLBACK_THEME_COLORS.countMarkerText, {}, "color"))
		);
		expect(
			evaluate(label.layout!["text-offset"], off, { type: "array", value: "number" } as never)
		).toEqual([1.6, 0]);
	});

	it("no label for muted features or features without a numeric value; zero is labelled", async () => {
		const rows = [
			{ refKey: "monitor:null", name: "N", value: null, type: "t" },
			{ refKey: "monitor:muted", name: "M", value: 30, type: "off" },
			{ refKey: "monitor:zero", name: "Z", value: 0, type: "t" }
		];
		const { gl } = await labelSetup(rows, {
			circle: undefined,
			icon: { ...icon, muted: (p) => p.type === "off" },
			label: { property: "value" }
		});
		expect(props(gl, "monitor:null")["mapsdk:label"]).toBe("");
		expect(props(gl, "monitor:muted")["mapsdk:label"]).toBe("");
		expect(props(gl, "monitor:zero")["mapsdk:label"]).toBe("0.0");
		const zero = await labelSetup([rows[2]], { label: { property: "value" } }, precisionMeta(0));
		expect(props(zero.gl, "monitor:zero")["mapsdk:label"]).toBe("0");
	});

	it("label follows the display precision once it loads", async () => {
		const precision = Promise.withResolvers<number>();
		const { gl } = await labelSetup(
			[{ refKey: "monitor:a", name: "A", value: 0.15 }],
			{ label: { property: "value" } },
			precisionMeta(precision.promise)
		);
		// A range scale shows 0 decimals until the metadata's precision is known.
		expect(props(gl, "monitor:a")["mapsdk:label"]).toBe("0");
		precision.resolve(2);
		await settle();
		await settle();
		expect(props(gl, "monitor:a")["mapsdk:label"]).toBe("0.15");
	});

	it("rotate turns icons by the property plus offset, map-aligned", async () => {
		const { gl } = await labelSetup([{ refKey: "monitor:a", name: "A", value: 1, type: "t" }], {
			circle: undefined,
			icon,
			rotate: { property: "direction", offset: 180 }
		});
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
		const points = layer(gl, "m1:pts:points") as Sym;
		expect(points.layout!["icon-rotation-alignment"]).toBe("map");
		const rotate = points.layout!["icon-rotate"];
		expect(evaluate(rotate, { direction: 90 }, "number")).toBe(270);
		expect(evaluate(rotate, {}, "number")).toBe(0);
		expect(evaluate(rotate, { direction: "90" }, "number")).toBe(0);

		const plain = await labelSetup([{ refKey: "monitor:a", name: "A", value: 1, type: "t" }], {
			circle: undefined,
			icon,
			rotate: { property: "direction" }
		});
		const plainRotate = (layer(plain.gl, "m1:pts:points") as Sym).layout!["icon-rotate"];
		expect(evaluate(plainRotate, { direction: 90 }, "number")).toBe(90);
	});

	it("category gets the resolved scale, null while it resolves", async () => {
		const scale = Promise.withResolvers<Scale>();
		const category = vi.fn<(p: Station, scale: Scale | null) => string>((p) => p.type ?? "");
		const source = new TestSource<Station>({
			features: points([{ refKey: "monitor:a", name: "A", value: 1, type: "t" }]),
			scale: PM25_REF
		});
		await setup(
			{ source, circle: undefined, icon: { ...icon, category } } as never,
			{
				scale: vi.fn(() => scale.promise),
				entryType: vi.fn(() => Promise.resolve("unavailable"))
			} as unknown as MetadataProvider
		);
		expect(category).toHaveBeenCalled();
		expect(category.mock.calls.every(([, s]) => s === null)).toBe(true);
		category.mockClear();
		scale.resolve(pm25Scale);
		await settle();
		expect(category).toHaveBeenCalled();
		expect(category.mock.calls.every(([, s]) => s === pm25Scale)).toBe(true);
	});

	it("rotate without icon and label with count throw", () => {
		const source = new TestSource<Station>({ scale: pm25Scale });
		expect(() =>
			pointsPlugin<Station>({
				id: "x",
				layerLabel: "X",
				source,
				circle: { radius: 5 },
				rotate: { property: "direction" }
			})
		).toThrow("map-sdk: rotate needs icon markers");
		expect(() =>
			pointsPlugin<Station>({
				id: "x",
				layerLabel: "X",
				source,
				count: { property: "value" },
				label: { property: "value" }
			})
		).toThrow("map-sdk: label and count both draw text");
	});
});
