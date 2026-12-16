import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync, tick } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import type { FeatureCollection, Geometry } from "geojson";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import type { FormatProvider } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import type { Scale, ScaleRef } from "../../../src/lib/data/scale-types.js";
import type { MapFeatureProperties } from "../../../src/lib/data/types.js";
import { geometryBbox } from "../../../src/lib/core/shape-view.js";
import { shapesPlugin, type ShapesOptions } from "../../../src/lib/plugins/shapes.svelte.js";
import { lensParentOf } from "../../../src/lib/plugins/lens-hooks.js";
import {
	colorExpression,
	FALLBACK_THEME_COLORS,
	levelKeyExpression,
	opacityExpression
} from "../../../src/lib/plugins/style.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { pm25Scale, smokeScale } from "../../fixtures/scales.js";
import { TestSource } from "../../fixtures/sources.svelte.js";
import { rootEffect } from "../../fixtures/effects.svelte.js";

type Props = MapFeatureProperties;

const SMOKE_REF: ScaleRef = { dataset: "smoke", entryType: "density" };

const metaSpy = vi.fn();
beforeEach(() => metaSpy.mockClear());

async function setup(
	options: Partial<ShapesOptions<Props>> & { source: TestSource<Props> },
	meta: Scale | "unavailable" | Promise<Scale> = smokeScale,
	spy = vi.fn(),
	entryType: () => Promise<unknown> = () => Promise.resolve("unavailable")
) {
	const selected = new SvelteMap<string, ReadonlySet<string>>();
	const router = new InteractionRouter();
	const providers: Providers = {
		metadata: {
			scale: spy.mockImplementation(() => Promise.resolve(meta)),
			entryType
		} as unknown as MetadataProvider,
		messages: defaultMessages,
		format: {} as FormatProvider
	};
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router,
		selectedKeys: (pluginId) => selected.get(pluginId) ?? new Set()
	});
	const plugin = shapesPlugin<Props>({
		id: "shp",
		layerLabel: "Smoke",
		mode: "choropleth",
		...options
	});
	host.add(plugin);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	await tick();
	return { host, plugin, gl, selected, router };
}

async function settle() {
	await Promise.resolve();
	await Promise.resolve();
	flushSync();
}

const layer = (gl: FakeGl, id: string) => gl.layers.find((l) => l.id === id)!;
const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);

function collection(
	rows: Array<{ props: Props; geometry: Geometry }>
): FeatureCollection<Geometry, Props> {
	return {
		type: "FeatureCollection",
		features: rows.map(({ props, geometry }) => ({
			type: "Feature",
			geometry,
			properties: props
		}))
	};
}

const square = (x: number, y: number, size: number): number[][] => [
	[x, y],
	[x + size, y],
	[x + size, y + size],
	[x, y + size],
	[x, y]
];

const POLYGONS = collection([
	{
		props: { refKey: "feature:a", name: "Alpha", value: 1 },
		geometry: { type: "Polygon", coordinates: [square(0, 0, 2)] }
	},
	{
		props: { refKey: "feature:b", name: "Bravo", value: "heavy" },
		geometry: { type: "Polygon", coordinates: [square(5, 5, 2)] }
	}
]);

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
});

describe("shapesPlugin", () => {
	it("legend carries the source's ScaleRef", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { plugin } = await setup({ source });
		await settle();
		expect(plugin.legend!()).toMatchObject({ scaleRef: SMOKE_REF });
	});

	it("legend has no scaleRef for a literal scale", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source });
		expect("scaleRef" in plugin.legend!()!).toBe(false);
		expect("scaleLabel" in plugin.legend!()!).toBe(false);
	});

	it("legend carries the entry type's label once known", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { plugin } = await setup({ source }, smokeScale, vi.fn(), () =>
			Promise.resolve({ label: "Smoke density", units: "", precision: 1 })
		);
		await settle();
		expect(plugin.legend!()).toMatchObject({ scaleLabel: "Smoke density", title: "Smoke" });
	});

	it("fills by the scale in choropleth mode, with per-level opacity", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const scale = Promise.withResolvers<Scale>();
		const { gl, plugin } = await setup({ source }, scale.promise);
		expect(gl.layers).toEqual([]);
		scale.resolve(smokeScale);
		await settle();
		expect(layerIds(gl)).toEqual([
			"m1:shp:fill",
			"m1:shp:outline",
			"m1:shp:selected",
			"m1:shp:check"
		]);
		const fill = layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>;
		expect(fill.paint!["fill-color"]).toEqual(
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral)
		);
		expect(fill.paint!["fill-opacity"]).toEqual(opacityExpression(smokeScale, "value", 0.6));
		expect(gl.sources.get("m1:shp:shapes")).toMatchObject({ type: "geojson", promoteId: "refKey" });
		expect(plugin.legend!()).toEqual({
			pluginId: "shp",
			title: "Smoke",
			units: "",
			scale: smokeScale,
			scaleRef: SMOKE_REF
		});
	});

	it("uses fillOpacity when no level sets an opacity", async () => {
		const flat: Scale = {
			...smokeScale,
			levels: smokeScale.levels.map((l) => ({ ...l, opacity: null }))
		};
		const source = new TestSource<Props>({ features: POLYGONS, scale: flat });
		const { gl } = await setup({ source, fillOpacity: 0.3 });
		const fill = layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>;
		expect(fill.paint!["fill-opacity"]).toBe(0.3);
	});

	it("draws neutral with no scale in plain mode, and has no legend", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl, plugin } = await setup({ source, mode: "plain" }, smokeScale, metaSpy);
		expect(layerIds(gl)).toEqual([
			"m1:shp:fill",
			"m1:shp:outline",
			"m1:shp:selected",
			"m1:shp:check"
		]);
		const fill = layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>;
		expect(fill.paint!["fill-color"]).toBe(FALLBACK_THEME_COLORS.neutral);
		expect(fill.paint!["fill-opacity"]).toBe(0.6);
		expect(plugin.legend!()).toBeNull();
		expect(metaSpy).not.toHaveBeenCalled();
	});

	it("sets the selected state and draws a thicker highlight outline", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, selected } = await setup({ source, selectable: true });
		selected.set("shp", new SvelteSet(["feature:a"]));
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")).toEqual({ selected: true });
		selected.set("shp", new SvelteSet());
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")?.selected).toBeUndefined();
		const outline = layer(gl, "m1:shp:outline") as Extract<LayerSpecification, { type: "line" }>;
		const sel = layer(gl, "m1:shp:selected") as Extract<LayerSpecification, { type: "line" }>;
		expect(sel.paint!["line-width"]).toBe(3);
		expect(sel.paint!["line-color"]).toBe(FALLBACK_THEME_COLORS.highlight);
		expect(sel.paint!["line-opacity"]).toEqual([
			"case",
			["boolean", ["feature-state", "selected"], false],
			1,
			0
		]);
		expect(outline.paint!["line-width"]).toEqual([
			"case",
			["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
			2,
			1
		]);
	});

	it("updates data without rebuilding layers", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source });
		const before = gl.layers.slice();
		source.features = collection([POLYGONS.features[0] as never]);
		flushSync();
		expect(gl.layers).toEqual(before);
		const data = (gl.sources.get("m1:shp:shapes") as GeoJSONSourceSpecification)
			.data as FeatureCollection;
		expect(data.features.length).toBe(1);
		expect(gl.calls).toContain("setData:m1:shp:shapes");
	});

	it("lists features with lngLat inside the largest part of a MultiPolygon", async () => {
		const multi = collection([
			{
				props: { refKey: "feature:m", name: "Multi", value: "light" },
				geometry: {
					type: "MultiPolygon",
					coordinates: [[square(0, 0, 1)], [square(10, 10, 4)]]
				}
			},
			{
				props: { refKey: "feature:l", name: "Line", value: "heavy" },
				geometry: {
					type: "LineString",
					coordinates: [
						[0, 0],
						[1, 1],
						[2, 2],
						[3, 3],
						[4, 4]
					]
				}
			}
		]);
		const source = new TestSource<Props>({ features: multi, scale: smokeScale });
		const { plugin } = await setup({ source, selectable: true });
		const items = plugin.features!();
		const [lng, lat] = items[0].lngLat;
		expect(lng).toBeGreaterThan(10);
		expect(lng).toBeLessThan(14);
		expect(lat).toBeGreaterThan(10);
		expect(lat).toBeLessThan(14);
		expect(items[1].lngLat).toEqual([2, 2]);
		expect(items[0]).toMatchObject({
			refKey: "feature:m",
			name: "Multi",
			level: smokeScale.levels[0],
			selectable: false
		});
	});

	it("items carry geometry and bbox", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source });
		const [first] = plugin.features!();
		expect(first.geometry).toBe(POLYGONS.features[0].geometry);
		expect(first.bbox).toEqual(geometryBbox(POLYGONS.features[0].geometry));
	});

	it("measures each feature once", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source });
		const [a] = plugin.features!();
		const [b] = plugin.features!();
		expect(b.bbox).toBe(a.bbox);
		expect(b.lngLat).toBe(a.lngLat);
	});

	it("a reload measures the new features", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source });
		expect(plugin.features!()[0].bbox).toEqual([0, 0, 2, 2]);
		source.features = collection([
			{
				props: { refKey: "feature:a", name: "Alpha", value: 1 },
				geometry: { type: "Polygon", coordinates: [square(5, 5, 1)] }
			}
		]);
		flushSync();
		expect(plugin.features!()[0].bbox).toEqual([5, 5, 6, 6]);
	});

	it("omits features() when not listed", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		expect((await setup({ source, listed: false })).plugin.features).toBeUndefined();
	});

	it("default theme outline unchanged", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl } = await setup({ source });
		await settle();
		const outline = layer(gl, "m1:shp:outline") as Extract<LayerSpecification, { type: "line" }>;
		expect(outline.paint!["line-color"]).toEqual([
			"case",
			["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral),
			FALLBACK_THEME_COLORS.foreground
		]);
		expect(outline.paint!["line-opacity"]).toBeUndefined();
	});

	it("outline level paints line-color from the scale", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl } = await setup({ source, outline: "level" });
		await settle();
		const outline = layer(gl, "m1:shp:outline") as Extract<LayerSpecification, { type: "line" }>;
		expect(outline.paint!["line-color"]).toEqual(
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral)
		);
		expect(outline.paint!["line-opacity"]).toEqual(opacityExpression(smokeScale, "value", 0.6));
		expect(outline.paint!["line-width"]).toEqual([
			"case",
			["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
			2,
			1
		]);
	});

	it("style outline: the legend asks for outline swatches; the default style adds no key", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { plugin } = await setup({ source, style: "outline" });
		await settle();
		expect(plugin.legend!()).toMatchObject({ swatch: "outline" });
		const plain = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF })
		});
		await settle();
		expect("swatch" in plain.plugin.legend!()!).toBe(false);
	});

	it("legendThresholds false asks the legend to omit thresholds; the default adds no key", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { plugin } = await setup({ source, legendThresholds: false });
		await settle();
		expect(plugin.legend!()).toMatchObject({ thresholds: false });
		const plain = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF })
		});
		await settle();
		expect("thresholds" in plain.plugin.legend!()!).toBe(false);
	});

	it("outline level in plain mode falls back to the theme outline", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl } = await setup({ source, mode: "plain", outline: "level" }, smokeScale, metaSpy);
		const outline = layer(gl, "m1:shp:outline") as Extract<LayerSpecification, { type: "line" }>;
		expect(outline.paint!["line-color"]).toBe(FALLBACK_THEME_COLORS.foreground);
		expect(outline.paint!["line-opacity"]).toBeUndefined();
	});

	it("outline none adds no outline layer and fill stays interactive", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl, router } = await setup({ source, outline: "none" });
		await settle();
		expect(layerIds(gl)).toEqual(["m1:shp:fill", "m1:shp:selected", "m1:shp:check"]);
		router.attach(gl);
		gl.setRenderedFeatures([
			{
				layer: { id: "m1:shp:fill" },
				source: "m1:shp:shapes",
				properties: { refKey: "feature:a", name: "Alpha" },
				geometry: { type: "Point", coordinates: [0, 0] }
			}
		]);
		expect(router.hitsAt([0, 0])).toHaveLength(1);
	});

	it("registers the fill and outline for interaction", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, router } = await setup({ source });
		router.attach(gl);
		gl.setRenderedFeatures([
			{
				layer: { id: "m1:shp:fill" },
				source: "m1:shp:shapes",
				properties: { refKey: "feature:a", name: "Alpha" },
				geometry: { type: "Point", coordinates: [0, 0] }
			}
		]);
		expect(router.hitsAt([0, 0])).toEqual([
			{ pluginId: "shp", ref: { kind: "feature", id: "a" }, refKey: "feature:a", name: "Alpha" }
		]);
	});

	const checkPoints = (gl: FakeGl) =>
		(
			(gl.sources.get("m1:shp:check") as GeoJSONSourceSpecification)
				.data as FeatureCollection<Geometry>
		).features.map((f) => (f.geometry as GeoJSON.Point).coordinates);

	it("draws a check mark at the label point of each selected feature", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, selected } = await setup({ source, selectable: true });
		const check = layer(gl, "m1:shp:check") as Extract<LayerSpecification, { type: "symbol" }>;
		expect(check.layout!["icon-image"]).toBe("m1:shp:selected");
		expect(checkPoints(gl)).toEqual([]);
		selected.set("shp", new SvelteSet(["feature:a"]));
		flushSync();
		expect(checkPoints(gl)).toEqual([[1, 1]]);
		selected.set("shp", new SvelteSet());
		flushSync();
		expect(checkPoints(gl)).toEqual([]);
	});

	it("moves the check to the new label point when data is replaced", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, selected } = await setup({ source, selectable: true });
		selected.set("shp", new SvelteSet(["feature:a"]));
		flushSync();
		source.features = collection([
			{
				props: { refKey: "feature:a", name: "Alpha", value: 1 },
				geometry: { type: "Polygon", coordinates: [square(10, 10, 2)] }
			}
		]);
		flushSync();
		expect(checkPoints(gl)).toEqual([[11, 11]]);
	});

	it("keeps a selected key absent from the data and shows it once it appears", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, selected } = await setup({ source, selectable: true });
		selected.set("shp", new SvelteSet(["feature:late"]));
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:late")).toEqual({ selected: true });
		expect(checkPoints(gl)).toEqual([]);
		source.features = collection([
			{
				props: { refKey: "feature:late", name: "Late", value: 1 },
				geometry: { type: "Polygon", coordinates: [square(20, 20, 2)] }
			}
		]);
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:late")).toEqual({ selected: true });
		expect(checkPoints(gl)).toEqual([[21, 21]]);
	});

	it("rebuilds the layers when the scale changes by value", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source });
		const fillColor = () =>
			(layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>).paint![
				"fill-color"
			];
		const first = fillColor();
		source.scale = { ...smokeScale, levels: smokeScale.levels.slice(0, 2) };
		flushSync();
		expect(layerIds(gl)).toEqual([
			"m1:shp:fill",
			"m1:shp:outline",
			"m1:shp:selected",
			"m1:shp:check"
		]);
		expect(fillColor()).not.toEqual(first);
		// An equal fresh scale does not rebuild.
		const calls = gl.calls.length;
		source.scale = { ...smokeScale, levels: smokeScale.levels.slice(0, 2) };
		flushSync();
		expect(gl.calls.slice(calls).some((c) => c.startsWith("addLayer"))).toBe(false);
	});

	it("adds no layers when the scale ref resolves to unavailable", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl, plugin } = await setup({ source }, "unavailable");
		await settle();
		expect(gl.layers).toEqual([]);
		expect(plugin.legend!()).toEqual({
			pluginId: "shp",
			status: { state: "unavailable", reason: expect.any(String) }
		});
	});

	it("shows current data and selection after being attached again", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { host, selected } = await setup({ source, selectable: true });
		host.detach();
		source.features = collection([
			{
				props: { refKey: "feature:z", name: "Zulu", value: 1 },
				geometry: { type: "Polygon", coordinates: [square(30, 30, 2)] }
			}
		]);
		selected.set("shp", new SvelteSet(["feature:z"]));
		flushSync();
		const gl2 = createFakeGl({ styleLoaded: true });
		host.attach(gl2);
		await tick();
		const data = (gl2.sources.get("m1:shp:shapes") as GeoJSONSourceSpecification)
			.data as FeatureCollection;
		expect(data.features.map((f) => f.properties!.refKey)).toEqual(["feature:z"]);
		expect(gl2.featureStates.get("m1:shp:shapes/feature:z")).toEqual({ selected: true });
		expect(checkPoints(gl2)).toEqual([[31, 31]]);
	});
});

describe("shapesPlugin noFigure", () => {
	// Alpha's value 1 has no level on the smoke category scale; Bravo's "heavy" has one.
	const noFig = ["==", levelKeyExpression(smokeScale, "value"), ""];
	const isLine = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
	const fillOf = (gl: FakeGl) =>
		layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>;
	const lineOf = (gl: FakeGl, id: string) =>
		layer(gl, id) as Extract<LayerSpecification, { type: "line" }>;
	const WITH_LEVELS = collection([
		{
			props: { refKey: "feature:b", name: "Bravo", value: "heavy" },
			geometry: { type: "Polygon", coordinates: [square(5, 5, 2)] }
		}
	]);

	it("noFigure outline zeroes the fill where there is no level", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, noFigure: "outline" });
		expect(fillOf(gl).paint!["fill-opacity"]).toEqual([
			"case",
			noFig,
			0,
			opacityExpression(smokeScale, "value", 0.6)
		]);
		expect(fillOf(gl).paint!["fill-color"]).toEqual(
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral)
		);
	});

	it("noFigure neutral (default) keeps today's paint", async () => {
		for (const noFigure of [undefined, "neutral"] as const) {
			const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
			const { gl, plugin } = await setup({ source, noFigure });
			expect(fillOf(gl).paint!["fill-opacity"]).toEqual(
				opacityExpression(smokeScale, "value", 0.6)
			);
			expect(layerIds(gl)).toEqual([
				"m1:shp:fill",
				"m1:shp:outline",
				"m1:shp:selected",
				"m1:shp:check"
			]);
			expect("noFigure" in plugin.legend!()!).toBe(false);
		}
	});

	it("noFigure outline with outline level draws no-figure lines in the foreground", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, noFigure: "outline", outline: "level" });
		const outline = lineOf(gl, "m1:shp:outline");
		// Only polygons: a no-figure LineString keeps its level-mode line.
		const noFigShape = ["all", ["!", isLine], noFig];
		expect(outline.paint!["line-color"]).toEqual([
			"case",
			noFigShape,
			FALLBACK_THEME_COLORS.foreground,
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral)
		]);
		expect(outline.paint!["line-opacity"]).toEqual([
			"case",
			noFigShape,
			1,
			opacityExpression(smokeScale, "value", 0.6)
		]);
	});

	it("noFigure outline with outline theme keeps today's outline", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, noFigure: "outline" });
		expect(lineOf(gl, "m1:shp:outline").paint!["line-color"]).toEqual([
			"case",
			isLine,
			colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral),
			FALLBACK_THEME_COLORS.foreground
		]);
	});

	it("noFigure outline with outline none adds a no-figure line layer", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, noFigure: "outline", outline: "none" });
		expect(layerIds(gl)).toEqual([
			"m1:shp:fill",
			"m1:shp:no-figure",
			"m1:shp:selected",
			"m1:shp:check"
		]);
		const line = lineOf(gl, "m1:shp:no-figure");
		expect(line.type).toBe("line");
		expect(line.filter).toEqual(["all", ["!", isLine], noFig]);
		expect(line.paint!["line-color"]).toBe(FALLBACK_THEME_COLORS.foreground);
		expect(line.paint!["line-width"]).toBe(1);
	});

	it("plain mode ignores noFigure", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { gl, plugin } = await setup(
			{ source, mode: "plain", noFigure: "outline", outline: "none" },
			smokeScale,
			metaSpy
		);
		expect(layerIds(gl)).toEqual(["m1:shp:fill", "m1:shp:selected", "m1:shp:check"]);
		expect(fillOf(gl).paint!["fill-opacity"]).toBe(0.6);
		expect(plugin.legend!()).toBeNull();
	});

	it("legend flags noFigure while a feature has no level", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect(plugin.legend!()).toMatchObject({ noFigure: true });
	});

	it("legend leaves no-figure lines out of the No data flag", async () => {
		const source = new TestSource<Props>({
			features: collection([
				...WITH_LEVELS.features.map((f) => ({ props: f.properties!, geometry: f.geometry })),
				{
					props: { refKey: "feature:l", name: "Line", value: 1 },
					geometry: {
						type: "LineString",
						coordinates: [
							[0, 0],
							[1, 1]
						]
					}
				}
			]),
			scale: smokeScale
		});
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect("noFigure" in plugin.legend!()!).toBe(false);
	});

	it("noFigure flag clears when every feature has a level", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, noFigure: "outline" });
		source.features = WITH_LEVELS;
		flushSync();
		expect("noFigure" in plugin.legend!()!).toBe(false);
	});

	const flags = (plugin: { features?: () => { name: string; noFigure?: boolean }[] }) =>
		Object.fromEntries(plugin.features!().map((i) => [i.name, i.noFigure]));
	const WITH_LINE = collection([
		...POLYGONS.features.map((f) => ({ props: f.properties!, geometry: f.geometry })),
		{
			props: { refKey: "feature:l", name: "Line", value: 1 },
			geometry: {
				type: "LineString",
				coordinates: [
					[0, 0],
					[1, 1]
				]
			}
		}
	]);

	it("features() flags outlined polygons with no level", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect(flags(plugin)).toEqual({ Alpha: true, Bravo: undefined });
		expect("noFigure" in plugin.features!().find((i) => i.name === "Bravo")!).toBe(false);
	});

	it("features() never flags lines", async () => {
		const source = new TestSource<Props>({ features: WITH_LINE, scale: smokeScale });
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect(flags(plugin)).toEqual({ Alpha: true, Bravo: undefined, Line: undefined });
	});

	it("features() flags nothing under neutral, unset or plain mode", async () => {
		const cases: Partial<ShapesOptions<Props>>[] = [
			{},
			{ noFigure: "neutral" },
			{ noFigure: "outline", mode: "plain" }
		];
		for (const options of cases) {
			const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
			const { plugin } = await setup({ source, ...options });
			expect(flags(plugin)).toEqual({ Alpha: undefined, Bravo: undefined });
		}
	});

	it("features() flags nothing while the scale is unavailable", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
		const { plugin } = await setup({ source, noFigure: "outline" }, "unavailable");
		expect(flags(plugin)).toEqual({ Alpha: undefined, Bravo: undefined });
	});

	it("features() drops the flag once the feature has a level", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect(flags(plugin)).toEqual({ Alpha: true, Bravo: undefined });
		// The same regions reloaded, with Alpha now at a level.
		source.features = collection(
			POLYGONS.features.map((f) => ({
				props:
					f.properties!.name === "Alpha" ? { ...f.properties!, value: "light" } : f.properties!,
				geometry: f.geometry
			}))
		);
		flushSync();
		expect(flags(plugin)).toEqual({ Alpha: undefined, Bravo: undefined });
	});

	it("features() flags every polygon when the source has no scale", async () => {
		// The map draws every region as an outline then (no level on an empty scale), and the
		// legend has no section, so it has no "No data" row either.
		const source = new TestSource<Props>({ features: WITH_LINE, scale: null });
		const { plugin } = await setup({ source, noFigure: "outline" });
		expect(flags(plugin)).toEqual({ Alpha: true, Bravo: true, Line: undefined });
		expect(plugin.legend!()).toBeNull();
	});

	it("rebuilt layers keep the no-figure paint", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, noFigure: "outline" });
		const next: Scale = { ...smokeScale, levels: smokeScale.levels.slice(0, 2) };
		source.scale = next;
		flushSync();
		expect(fillOf(gl).paint!["fill-opacity"]).toEqual([
			"case",
			["==", levelKeyExpression(next, "value"), ""],
			0,
			opacityExpression(next, "value", 0.6)
		]);
	});

	it("selected no-figure region keeps its ring", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, selected } = await setup({ source, noFigure: "outline", selectable: true });
		selected.set("shp", new SvelteSet(["feature:a"]));
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")).toEqual({ selected: true });
		const checks = (
			(gl.sources.get("m1:shp:check") as GeoJSONSourceSpecification)
				.data as FeatureCollection<Geometry>
		).features.map((f) => (f.geometry as GeoJSON.Point).coordinates);
		expect(checks).toEqual([[1, 1]]);
		expect(layerIds(gl)).toContain("m1:shp:selected");
	});
});

describe("shapesPlugin zoomRange", () => {
	const visibility = (l: unknown) =>
		(l as { layout?: { visibility?: string } }).layout?.visibility ?? "visible";
	const zoomTo = (gl: FakeGl, zoom: number) => {
		gl.jumpTo({ zoom });
		gl.emit("zoom", {});
	};

	it("hides the layers out of range and shows them in range", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, zoomRange: { max: 11 } });
		zoomTo(gl, 12);
		await settle();
		expect(gl.layers.length).toBeGreaterThan(1);
		expect(new Set(gl.layers.map(visibility))).toEqual(new Set(["none"]));
		zoomTo(gl, 10);
		expect(new Set(gl.layers.map(visibility))).toEqual(new Set(["visible"]));
		for (const l of gl.layers) {
			expect(l).not.toHaveProperty("minzoom");
			expect(l).not.toHaveProperty("maxzoom");
		}
	});

	it("builds its layers hidden when set up out of range", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, zoomRange: { min: 11 } });
		await settle();
		expect(new Set(gl.layers.map(visibility))).toEqual(new Set(["none"]));
	});

	it("out of its zoomRange, lists nothing and has no legend", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, plugin } = await setup({ source, zoomRange: { max: 11 } });
		await settle();
		const counts: number[] = [];
		const stop = rootEffect(() => void counts.push(plugin.features!().length));
		flushSync();
		expect(plugin.legend!()).not.toBeNull();
		zoomTo(gl, 12);
		flushSync();
		expect(plugin.features!()).toEqual([]);
		expect(plugin.legend!()).toBeNull();
		zoomTo(gl, 10);
		flushSync();
		expect(plugin.features!()).toHaveLength(2);
		expect(plugin.legend!()).not.toBeNull();
		expect(counts).toEqual([2, 0, 2]);
		stop();
	});

	it("without zoomRange, shapes are unchanged", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source });
		await settle();
		for (const l of gl.layers) expect(l).not.toHaveProperty("layout.visibility");
		expect(gl.listeners.filter((l) => l.type === "zoom")).toEqual([]);
	});
});

describe("shapesPlugin tooltip", () => {
	it("gets the item, its source props and the env", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const content = (() => {}) as unknown as import("svelte").Snippet;
		const tooltip = vi.fn(() => content);
		const { plugin } = await setup({ source, tooltip });
		await settle();
		const item = plugin.features!()[0];
		expect(plugin.tooltip!(item)).toBe(content);
		const [gotItem, props, env] = tooltip.mock.calls[0] as unknown as [
			unknown,
			Props,
			{ scale: unknown; precision: number; messages: unknown }
		];
		expect(gotItem).toBe(item);
		expect(props.refKey).toBe(item.refKey);
		expect(props.name).toBe("Alpha");
		expect(env.scale).toEqual(smokeScale);
		expect(env.messages).toBe(defaultMessages);
	});

	it("gives nothing once torn down", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const tooltip = vi.fn(() => (() => {}) as unknown as import("svelte").Snippet);
		const { plugin, host } = await setup({ source, tooltip });
		await settle();
		const item = plugin.features!()[0];
		host.remove("shp");
		expect(plugin.tooltip!(item)).toBeUndefined();
	});

	it("tooltipShowsName sets the plugin flag; without a tooltip there is none", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const named = await setup({ source, tooltip: () => undefined, tooltipShowsName: true });
		expect(named.plugin.tooltipShowsName).toBe(true);
		const bare = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: smokeScale })
		});
		expect(bare.plugin.tooltip).toBeUndefined();
		expect(bare.plugin.tooltipShowsName).toBeUndefined();
	});
});

describe("shapesPlugin legendUnits and legendNote", () => {
	it("the legend carries them", async () => {
		const note = (() => {}) as unknown as import("svelte").Snippet;
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, legendUnits: "lbs per township", legendNote: note });
		await settle();
		const data = plugin.legend!();
		expect(data && "scale" in data && data.unitsLine).toBe("lbs per township");
		expect(data && "scale" in data && data.note).toBe(note);
	});

	it("an unavailable source's status keeps the note (beta.20)", async () => {
		const note = (() => {}) as unknown as import("svelte").Snippet;
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source, legendNote: note });
		await settle();
		source.status = { state: "unavailable", reason: "filter-gone", message: "Gone." };
		flushSync();
		const data = plugin.legend!();
		expect(data && "status" in data && data.status).toEqual({
			state: "unavailable",
			reason: "filter-gone",
			message: "Gone."
		});
		expect(data && "status" in data && data.note).toBe(note);
	});
});

describe("shapesPlugin detail and noFigureLabel", () => {
	type Item = { name: string; noFigure?: boolean; noFigureLabel?: string; detail?: string };
	const items = (plugin: { features?: () => Item[] }) =>
		Object.fromEntries(
			plugin.features!().map((i) => [
				i.name,
				{ noFigure: i.noFigure, noFigureLabel: i.noFigureLabel, detail: i.detail }
			])
		);
	const why = (p: Props) => `why ${p.name}`;

	it("puts the label and detail on outlined no-figure items", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({
			source,
			noFigure: "outline",
			noFigureLabel: "Not enough data",
			detail: why
		});
		expect(items(plugin)).toEqual({
			Alpha: { noFigure: true, noFigureLabel: "Not enough data", detail: "why Alpha" },
			Bravo: { noFigure: undefined, noFigureLabel: undefined, detail: undefined }
		});
	});

	it("the legend's no-figure row carries the label", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({
			source,
			noFigure: "outline",
			noFigureLabel: "Not enough data"
		});
		expect(plugin.legend!()).toMatchObject({ noFigure: true, noFigureLabel: "Not enough data" });
	});

	it("ignores noFigureLabel under neutral, but still gives the detail", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({
			source,
			noFigure: "neutral",
			noFigureLabel: "Not enough data",
			detail: why
		});
		expect(items(plugin)).toEqual({
			Alpha: { noFigure: undefined, noFigureLabel: undefined, detail: "why Alpha" },
			Bravo: { noFigure: undefined, noFigureLabel: undefined, detail: undefined }
		});
		expect("noFigureLabel" in plugin.legend!()!).toBe(false);
	});

	it("trims, and a blank label or detail is unset", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({
			source,
			noFigure: "outline",
			noFigureLabel: " ",
			detail: () => "  "
		});
		const alpha = plugin.features!().find((i) => i.name === "Alpha")!;
		expect("noFigureLabel" in alpha).toBe(false);
		expect("detail" in alpha).toBe(false);
		expect("noFigureLabel" in plugin.legend!()!).toBe(false);
	});

	it("gives no reason under outline while the scale is loading or unavailable", async () => {
		const pending = new Promise<Scale>(() => {});
		for (const meta of [pending, "unavailable"] as const) {
			const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
			const { plugin } = await setup(
				{ source, noFigure: "outline", noFigureLabel: "Not enough data", detail: why },
				meta
			);
			await settle();
			expect(plugin.features!().some((i) => "detail" in i)).toBe(false);
		}
	});

	it("a null scale flags and labels every polygon, with no legend", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: null });
		const { plugin } = await setup({
			source,
			noFigure: "outline",
			noFigureLabel: "Not enough data",
			detail: why
		});
		expect(items(plugin)).toEqual({
			Alpha: { noFigure: true, noFigureLabel: "Not enough data", detail: "why Alpha" },
			Bravo: { noFigure: true, noFigureLabel: "Not enough data", detail: "why Bravo" }
		});
		expect(plugin.legend!()).toBeNull();
	});
});

describe("shapesPlugin legendDisplay", () => {
	// The user, 2026-11-17 (beta.20): pesticide use's 8 classes read as blocks, as pointsPlugin's can.
	it("passes blocks to the legend, and leaves the default alone", async () => {
		const blocks = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: pm25Scale }),
			legendDisplay: "blocks"
		});
		await settle();
		const data = blocks.plugin.legend!();
		expect(data && "scale" in data && data.display).toBe("blocks");
		const plain = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: pm25Scale })
		});
		await settle();
		const other = plain.plugin.legend!();
		expect(other && "scale" in other && "display" in other).toBe(false);
	});
});

describe("shapesPlugin lens hooks", () => {
	const fillPaint = (gl: FakeGl) =>
		(layer(gl, "m1:shp:fill") as { paint: Record<string, unknown> }).paint["fill-opacity"];

	it("are there for a shapes plugin, and not for another plugin", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin } = await setup({ source });
		const hooks = lensParentOf(plugin)!;
		expect(hooks.choropleth).toBe(true);
		expect(lensParentOf({ id: "x", setup: () => () => {} })).toBeNull();
	});

	it("setHidden sets lensHidden feature state and clears it", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin, gl } = await setup({ source });
		await settle();
		const hooks = lensParentOf(plugin)!;
		hooks.setHidden(new Set(["feature:a"]));
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")).toEqual({ lensHidden: true });
		expect(JSON.stringify(fillPaint(gl))).toContain("lensHidden");
		hooks.setHidden(new Set(["feature:b"]));
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")?.lensHidden).toBeUndefined();
		expect(gl.featureStates.get("m1:shp:shapes/feature:b")).toEqual({ lensHidden: true });
		hooks.setHidden(new Set());
		expect(gl.featureStates.get("m1:shp:shapes/feature:b")?.lensHidden).toBeUndefined();
	});

	it("before any setHidden the fill paint is today's", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source });
		await settle();
		expect(fillPaint(gl)).toEqual(opacityExpression(smokeScale, "value", 0.6));
	});

	it("hidden keys survive a data reload and a restyle", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin, gl, host } = await setup({ source });
		await settle();
		lensParentOf(plugin)!.setHidden(new Set(["feature:a"]));
		source.features = collection(
			POLYGONS.features.map((f) => ({ props: f.properties, geometry: f.geometry }))
		);
		flushSync();
		expect(gl.featureStates.get("m1:shp:shapes/feature:a")).toEqual({ lensHidden: true });
		const gl2 = createFakeGl({ styleLoaded: true });
		host.attach(gl2);
		await tick();
		await settle();
		expect(gl2.featureStates.get("m1:shp:shapes/feature:a")).toEqual({ lensHidden: true });
		expect(JSON.stringify(fillPaint(gl2))).toContain("lensHidden");
	});

	it("keys and shown are reactive", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { plugin, gl } = await setup({ source, zoomRange: { max: 11 } });
		await settle();
		const hooks = lensParentOf(plugin)!;
		const seen: string[] = [];
		const stop = rootEffect(() => void seen.push(`${[...hooks.keys].join(",")}|${hooks.shown}`));
		flushSync();
		source.features = collection(
			[POLYGONS.features[0]].map((f) => ({ props: f.properties, geometry: f.geometry }))
		);
		flushSync();
		gl.jumpTo({ zoom: 12 });
		gl.emit("zoom", {});
		flushSync();
		expect(seen).toEqual(["feature:a,feature:b|true", "feature:a|true", "feature:a|false"]);
		stop();
	});
});

describe("shapesPlugin style outline", () => {
	const lineOf = (gl: FakeGl, id: string) =>
		layer(gl, id) as Extract<LayerSpecification, { type: "line" }>;
	const fillOf = (gl: FakeGl) =>
		layer(gl, "m1:shp:fill") as Extract<LayerSpecification, { type: "fill" }>;
	const LAYERS = ["m1:shp:fill", "m1:shp:outline", "m1:shp:selected", "m1:shp:check"];
	const neutralColor = colorExpression(smokeScale, "value", FALLBACK_THEME_COLORS.neutral);
	const isLine = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
	const noFigShape = ["all", ["!", isLine], ["==", levelKeyExpression(smokeScale, "value"), ""]];

	it("draws fill, outline, selected and check layers, also with outline none", async () => {
		for (const outline of [undefined, "none"] as const) {
			const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
			const { gl } = await setup({ source, style: "outline", outline });
			expect(layerIds(gl)).toEqual(LAYERS);
		}
	});

	it("zeroes the fill and draws the edge in the level color at full opacity, 2px", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, style: "outline" });
		expect(fillOf(gl).paint!["fill-opacity"]).toBe(0);
		const paint = lineOf(gl, "m1:shp:outline").paint!;
		expect(paint["line-color"]).toEqual(neutralColor);
		expect(paint["line-opacity"]).toBe(1);
		expect(paint["line-width"]).toBe(2);
	});

	it("with noFigure outline, no-figure shapes get a thin foreground edge and no extra layer", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source, style: "outline", noFigure: "outline", outline: "none" });
		const paint = lineOf(gl, "m1:shp:outline").paint!;
		expect(paint["line-color"]).toEqual([
			"case",
			noFigShape,
			FALLBACK_THEME_COLORS.foreground,
			neutralColor
		]);
		expect(paint["line-width"]).toEqual(["case", noFigShape, 1, 2]);
		expect(paint["line-opacity"]).toBe(1);
		expect(layerIds(gl)).not.toContain("m1:shp:no-figure");
	});

	it("in plain mode the style has no effect", async () => {
		const a = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: smokeScale }),
			mode: "plain",
			style: "outline"
		});
		const b = await setup({
			source: new TestSource<Props>({ features: POLYGONS, scale: smokeScale }),
			mode: "plain"
		});
		expect(layerIds(a.gl)).toEqual(layerIds(b.gl));
		expect(a.gl.layers).toEqual(b.gl.layers);
	});

	it("without a style, layers and paint are today's", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl } = await setup({ source });
		expect(layerIds(gl)).toEqual(LAYERS);
		const level = [
			"match",
			["get", "value"],
			"light",
			"#bfc8c3",
			"medium",
			"#757b78",
			"heavy",
			"#333634",
			"#9ca3af"
		];
		expect(fillOf(gl).paint).toEqual({
			"fill-color": level,
			"fill-opacity": ["match", ["get", "value"], "light", 0.2, "medium", 0.3, "heavy", 0.4, 0.6]
		});
		expect(lineOf(gl, "m1:shp:outline").paint).toEqual({
			"line-color": ["case", isLine, level, "#111827"],
			"line-width": ["case", isLine, 2, 1]
		});
		expect(lineOf(gl, "m1:shp:selected").paint).toEqual({
			"line-color": "#2563eb",
			"line-width": 3,
			"line-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 1, 0]
		});
	});

	it("hides the edge under a lens", async () => {
		const source = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const { gl, plugin } = await setup({ source, style: "outline" });
		await settle();
		lensParentOf(plugin)!.setHidden(new Set(["feature:a"]));
		expect(lineOf(gl, "m1:shp:outline").paint!["line-opacity"]).toEqual([
			"case",
			["boolean", ["feature-state", "lensHidden"], false],
			0,
			1
		]);
	});
});

describe("shapesPlugin pickable", () => {
	function twoPlugins(topOptions: Partial<ShapesOptions<Props>>, withLow = true) {
		const router = new InteractionRouter();
		const providers: Providers = {
			metadata: {
				scale: () => Promise.resolve(smokeScale),
				entryType: () => Promise.resolve("unavailable")
			} as unknown as MetadataProvider,
			messages: defaultMessages,
			format: {} as FormatProvider
		};
		const host = new PluginHost({
			mapUid: "m1",
			providers,
			router,
			selectedKeys: () => new Set()
		});
		const lowSource = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const topSource = new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
		const low = shapesPlugin<Props>({
			id: "low",
			layerLabel: "Low",
			mode: "choropleth",
			source: lowSource
		});
		const top = shapesPlugin<Props>({
			id: "shp",
			layerLabel: "Top",
			mode: "choropleth",
			source: topSource,
			...topOptions
		});
		if (withLow) host.add(low);
		host.add(top);
		const gl = createFakeGl({ styleLoaded: true });
		host.attach(gl);
		router.attach(gl);
		return { host, router, gl, top, low, topSource };
	}

	const rendered = (pluginId: string, layerName: string) => ({
		layer: { id: `m1:${pluginId}:${layerName}` },
		source: `m1:${pluginId}:shapes`,
		properties: { refKey: "feature:a", name: "Alpha" },
		geometry: { type: "Point" as const, coordinates: [0, 0] }
	});
	const LOW_HIT = {
		pluginId: "low",
		ref: { kind: "feature", id: "a" },
		refKey: "feature:a",
		name: "Alpha"
	};
	const both = (gl: FakeGl) =>
		gl.setRenderedFeatures([rendered("shp", "fill"), rendered("low", "fill")]);

	it("leaves hits and hover to the layer beneath", async () => {
		const { gl, router } = twoPlugins({ pickable: false });
		await tick();
		both(gl);
		expect(router.hitsAt([0, 0])).toEqual([LOW_HIT]);
		gl.emit("mousemove", { point: { x: 0, y: 0 }, lngLat: { lng: 0, lat: 0 } });
		flushSync();
		expect(router.hovered?.hit.pluginId).toBe("low");
	});

	it("has no hits of its own", async () => {
		const { gl, router } = twoPlugins({ pickable: false }, false);
		await tick();
		gl.setRenderedFeatures([rendered("shp", "fill"), rendered("shp", "outline")]);
		expect(router.hitsAt([0, 0])).toEqual([]);
	});

	it("stays out of the way after the layers are rebuilt for a new scale", async () => {
		const { gl, router, topSource } = twoPlugins({ pickable: false });
		await tick();
		topSource.scale = pm25Scale;
		await settle();
		await tick();
		both(gl);
		expect(router.hitsAt([0, 0])).toEqual([LOW_HIT]);
	});

	it("stays out of the way after a detach and attach", async () => {
		const { host, router } = twoPlugins({ pickable: false });
		await tick();
		host.detach();
		const gl2 = createFakeGl({ styleLoaded: true });
		host.attach(gl2);
		router.attach(gl2);
		await tick();
		both(gl2);
		expect(router.hitsAt([0, 0])).toEqual([LOW_HIT]);
	});

	it("still lists its features", async () => {
		const { top } = twoPlugins({ pickable: false });
		await tick();
		expect(top.features!().map((f) => f.refKey)).toEqual(["feature:a", "feature:b"]);
	});

	it("without pickable, the top plugin's hit comes first", async () => {
		const { gl, router } = twoPlugins({});
		await tick();
		both(gl);
		expect(router.hitsAt([0, 0])[0].pluginId).toBe("shp");
	});
});

describe("shapesPlugin valueText", () => {
	const make = () => new TestSource<Props>({ features: POLYGONS, scale: smokeScale });
	const byName = (plugin: { features?: () => { name: string }[] }, name: string) =>
		plugin.features!().find((i) => i.name === name) as Record<string, unknown>;

	it("is on levelled items only, trimmed, and called only for them", async () => {
		const valueText = vi.fn((p: Props) => `  v=${p.value}  `);
		const { plugin } = await setup({ source: make(), noFigure: "outline", valueText });
		valueText.mockClear();
		expect(byName(plugin, "Bravo").valueText).toBe("v=heavy");
		expect("valueText" in byName(plugin, "Alpha")).toBe(false);
		// Two lookups above, each reads features() once: Bravo is the only levelled feature.
		expect(valueText).toHaveBeenCalledTimes(2);
		expect(valueText.mock.calls.every(([p]) => p.name === "Bravo")).toBe(true);
	});

	it("a blank text is unset", async () => {
		const { plugin } = await setup({ source: make(), valueText: () => "" });
		expect("valueText" in byName(plugin, "Bravo")).toBe(false);
	});

	it("is not given while the scale is loading or unavailable", async () => {
		const pending = new Promise<Scale>(() => {});
		for (const meta of [pending, "unavailable"] as const) {
			const source = new TestSource<Props>({ features: POLYGONS, scale: SMOKE_REF });
			const valueText = vi.fn(() => "x");
			const { plugin } = await setup({ source, valueText }, meta);
			await settle();
			expect(plugin.features!().some((i) => "valueText" in i)).toBe(false);
			expect(valueText).not.toHaveBeenCalled();
		}
	});
});
