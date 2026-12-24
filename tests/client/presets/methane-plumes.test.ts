import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import type { MethaneMeta } from "@sjvair/sdk";
import type { FeatureCollection } from "geojson";
import { flushSync, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { LegendData, Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import { createDefaultFormat } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MethanePlumeProperties } from "../../../src/lib/data/methane.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import { NO_LEVEL } from "../../../src/lib/data/scale.js";
import {
	methaneLegendNoteLines,
	methanePlumesPlugin
} from "../../../src/lib/presets/methane-plumes.svelte.js";
import {
	boxCenter,
	plumeCorners,
	targetCorners,
	trimBox,
	type Box,
	type Trim
} from "../../../src/lib/presets/plume-geometry.js";
import { FALLBACK_THEME_COLORS } from "../../../src/lib/plugins/style.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { METHANE_META, methaneFeatures, methaneSource } from "../../fixtures/methane.js";
import { TestSource } from "../../fixtures/sources.svelte.js";
import { MetaBox } from "../../fixtures/methane-meta.svelte.js";

const image = vi.hoisted(() => ({ drawPlume: vi.fn(), createPlumeCanvas: vi.fn() }));
vi.mock("../../../src/lib/presets/plume-image.js", () => image);

const TRIM: Trim = [0.25, 0.25, 0.5, 0.75];
const PREFIX = "m1:methane-plumes:";
let downloads: Map<string, PromiseWithResolvers<Trim | null>>;
let starts: string[];
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	downloads = new Map();
	starts = [];
	image.createPlumeCanvas.mockImplementation(() => ({ width: 1, height: 1 }));
	image.drawPlume.mockImplementation((url: string, _canvas: unknown, signal: AbortSignal) => {
		const download = Promise.withResolvers<Trim | null>();
		downloads.set(url, download);
		starts.push(url);
		signal.addEventListener("abort", () => download.reject(signal.reason));
		return download.promise;
	});
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	vi.restoreAllMocks();
});

async function settle() {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	flushSync();
	for (let i = 0; i < 6; i++) await Promise.resolve();
	flushSync();
}
const url = (id: string) => `https://example.org/${id}.png`;
async function arrive(id: string, trim: Trim | null = TRIM) {
	downloads.get(url(id))!.resolve(trim);
	await settle();
}

const older = () => methaneSource("a", { plume: { date: "2026-03-01" } });
const newer = () => methaneSource("b", { plume: { date: "2026-09-13" } });
const bare = () => methaneSource("c", { plume: { date: "2026-06-01", image_url: null } });

async function setup(
	sources: MethanePlumeProperties[] = [newer(), bare(), older()],
	meta: MethaneMeta | null = METHANE_META
) {
	const source = new TestSource<MethanePlumeProperties>({ features: methaneFeatures(...sources) });
	const box = new MetaBox(meta);
	const providers: Providers = {
		metadata: {} as MetadataProvider,
		messages: defaultMessages,
		format: createDefaultFormat("America/Los_Angeles")
	};
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router: new InteractionRouter(),
		selectedKeys: () => new Set()
	});
	const plugin = methanePlumesPlugin({
		source,
		meta: () => box.meta,
		layerLabel: "Methane Plumes"
	});
	host.add(plugin);
	const gl = createFakeGl({ styleLoaded: true });
	let zoom = 7;
	gl.getZoom = () => zoom;
	host.attach(gl);
	await tick();
	await settle();
	const zoomTo = (to: number) => {
		zoom = to;
		gl.emit("zoom");
	};
	return { host, plugin, gl, source, box, zoomTo };
}

type Raster = Extract<LayerSpecification, { type: "raster" }>;
const kinds = (gl: FakeGl) => gl.layers.map((l) => l.type);
const rasters = (gl: FakeGl) => gl.layers.filter((l): l is Raster => l.type === "raster");
const coordinates = (gl: FakeGl) =>
	rasters(gl).map((l) => (gl.sources.get(l.source!) as { coordinates?: unknown }).coordinates);
const data = (gl: FakeGl, local: string) =>
	(gl.sources.get(PREFIX + local) as GeoJSONSourceSpecification).data as FeatureCollection;
const props = (gl: FakeGl) =>
	Object.fromEntries(data(gl, "points").features.map((f) => [f.properties!.refKey, f.properties!]));
const dots = (gl: FakeGl) =>
	data(gl, "points")
		.features.filter((f) => f.properties!.dot)
		.map((f) => f.properties!.refKey);
const dotLayer = (gl: FakeGl) =>
	gl.layers.find((l) => l.type === "circle") as Extract<LayerSpecification, { type: "circle" }>;

function evaluate(expression: unknown, type: string, zoom: number, properties: object): unknown {
	const parsed = createExpression(expression, {
		type,
		expression: { parameters: ["zoom", "feature"] }
	} as never);
	if (parsed.result === "error") throw new Error(JSON.stringify(parsed.value));
	return parsed.value.evaluate({ zoom } as never, { type: 1, properties } as never);
}

describe("drawing", () => {
	it("draws a raster per image, oldest first, with the dots above and the targets below", async () => {
		const { gl } = await setup();
		expect(kinds(gl)).toEqual(["fill", "raster", "raster", "circle"]);
		expect(starts).toEqual([url("a"), url("b")]);
		for (const layer of rasters(gl)) {
			expect(layer.paint).toEqual({ "raster-opacity": 0.9, "raster-fade-duration": 0 });
			expect(gl.sources.get(layer.source!)).toMatchObject({ type: "canvas", animate: false });
		}
		expect(gl.layers[0].id.startsWith(PREFIX)).toBe(true);
	});

	it("is a dot until its image arrives, then the shading's box at the zoom's size", async () => {
		const { gl } = await setup();
		expect(dots(gl)).toEqual(["feature:a", "feature:c", "feature:b"]);
		await arrive("a");
		expect(dots(gl)).toEqual(["feature:c", "feature:b"]);
		const box = trimBox(older().plume.bbox, TRIM);
		expect(coordinates(gl)[0]).toEqual(plumeCorners(box, 7));
		const point = data(gl, "points").features[0];
		expect(point.geometry).toEqual({ type: "Point", coordinates: boxCenter(box) });
	});

	it("resizes with the zoom, and leaves a plume at its true size alone", async () => {
		const { gl, zoomTo } = await setup([older()]);
		await arrive("a");
		const box = trimBox(older().plume.bbox, TRIM);
		zoomTo(9);
		expect(coordinates(gl)[0]).toEqual(plumeCorners(box, 9));
		zoomTo(15);
		expect(coordinates(gl)[0]).toEqual(plumeCorners(box, 15));
		gl.calls.length = 0;
		zoomTo(16);
		expect(gl.calls.filter((c) => c.startsWith("setCoordinates"))).toEqual([]);
		zoomTo(7);
		expect(coordinates(gl)[0]).toEqual(plumeCorners(box, 7));
	});

	it("keeps the dot when an image fails, and tries it again when the data refreshes", async () => {
		const { gl, source } = await setup([older(), newer()]);
		errorSpy.mockClear();
		downloads.get(url("a"))!.reject(new Error("404"));
		await settle();
		expect(errorSpy).toHaveBeenCalledTimes(1);
		errorSpy.mockClear();
		await arrive("b", null);
		expect(dots(gl)).toEqual(["feature:a", "feature:b"]);
		expect(starts).toHaveLength(2);
		source.features = methaneFeatures(older(), newer());
		await settle();
		expect(starts.slice(2)).toEqual([url("a"), url("b")]);
		await arrive("a");
		expect(dots(gl)).toEqual(["feature:b"]);
	});

	it("has one target per source, over the drawn plume or the dot, set again after a zoom", async () => {
		const { gl, zoomTo } = await setup();
		await arrive("a");
		const targets = () => data(gl, "targets").features;
		const ring = (box: Box, zoom: number) => {
			const [a, b, c, d] = targetCorners(box, zoom);
			return { type: "Polygon", coordinates: [[a, b, c, d, a]] };
		};
		const plume = trimBox(older().plume.bbox, TRIM);
		const { lng, lat } = bare();
		// Oldest first, so the newest is picked on top.
		expect(targets().map((f) => f.properties!.refKey)).toEqual([
			"feature:a",
			"feature:c",
			"feature:b"
		]);
		expect(targets()[0].geometry).toEqual(ring(plume, 7));
		expect(targets()[1].geometry).toEqual(ring([lng, lat, lng, lat], 7));
		zoomTo(16);
		gl.emit("zoomend");
		expect(targets()[0].geometry).toEqual(ring(plume, 16));
		expect(targets()[1].geometry).toEqual(ring([lng, lat, lng, lat], 16));
	});

	it("takes the sectors' colors when the meta arrives; an odd one is neutral", async () => {
		const { gl, box } = await setup(
			[bare(), methaneSource("d", { group: "newer-kind", plume: { image_url: null } })],
			null
		);
		const color = dotLayer(gl).paint!["circle-color"];
		const drawn = (refKey: string) => String(evaluate(color, "color", 7, props(gl)[refKey]));
		const neutral = String(evaluate(["to-color", FALLBACK_THEME_COLORS.neutral], "color", 7, {}));
		expect(drawn("feature:c")).toBe(neutral);
		box.meta = METHANE_META;
		await settle();
		expect(drawn("feature:c")).toBe(String(evaluate(["to-color", "#0f766e"], "color", 7, {})));
		expect(drawn("feature:d")).toBe(neutral);
		box.meta = {
			...METHANE_META,
			groups: [{ key: "oil-gas", label: "Oil & gas", color: "not-a-color", order: 1 }]
		};
		await settle();
		expect(drawn("feature:c")).toBe(neutral);
	});
});

describe("refreshes and teardown", () => {
	it("keeps its layers and images through a refresh with the same plumes", async () => {
		const { gl, source } = await setup();
		await arrive("a");
		const before = gl.layers.map((l) => l.id);
		gl.calls.length = 0;
		source.features = methaneFeatures(newer(), bare(), older());
		await settle();
		expect(gl.layers.map((l) => l.id)).toEqual(before);
		expect(gl.calls.filter((c) => /^(add|remove)(Layer|Source)/.test(c))).toEqual([]);
		expect(starts).toHaveLength(2);
		expect(dots(gl)).toEqual(["feature:c", "feature:b"]);
	});

	it("drops a source mid-download, and never draws it late", async () => {
		const { gl, source } = await setup();
		source.features = methaneFeatures(newer(), bare());
		await settle();
		expect(rasters(gl)).toHaveLength(1);
		expect([...gl.sources.values()].filter((s) => s.type === ("canvas" as string))).toHaveLength(1);
		downloads.get(url("a"))!.resolve(TRIM);
		await arrive("b");
		expect(starts).toEqual([url("a"), url("b")]);
		expect(Object.keys(props(gl))).toEqual(["feature:c", "feature:b"]);
	});

	it("draws a source's next plume in place of its last", async () => {
		const { gl, source } = await setup([older()]);
		await arrive("a");
		source.features = methaneFeatures(
			methaneSource("a", { plume: { date: "2026-12-01", image_url: url("a2") } })
		);
		await settle();
		expect(dots(gl)).toEqual(["feature:a"]);
		await arrive("a2");
		expect(dots(gl)).toEqual([]);
		expect(rasters(gl)).toHaveLength(1);
	});

	it("keeps the plumes together, below a plugin above and above one added below", async () => {
		const { gl, host, source } = await setup();
		const other = (id: string) => ({
			id,
			setup(ctx: Parameters<ReturnType<typeof methanePlumesPlugin>["setup"]>[0]) {
				ctx.addLayer("x", { type: "background" });
				return () => {};
			}
		});
		host.add(other("above"));
		await settle();
		source.features = methaneFeatures(newer(), older(), methaneSource("d"));
		await settle();
		host.add(other("below"), "methane-plumes");
		await settle();
		expect(kinds(gl)).toEqual([
			"background",
			"fill",
			"raster",
			"raster",
			"raster",
			"circle",
			"background"
		]);
		host.move("methane-plumes");
		expect(kinds(gl).slice(2)).toEqual(["fill", "raster", "raster", "raster", "circle"]);
	});

	it("removed mid-download, it leaves nothing and a late image does nothing", async () => {
		const { gl, host } = await setup();
		host.remove("methane-plumes");
		downloads.get(url("a"))!.resolve(TRIM);
		await settle();
		expect(gl.layers).toEqual([]);
		expect(gl.sources.size).toBe(0);
		expect(gl.listeners.filter((l) => l.type.startsWith("zoom"))).toEqual([]);
	});

	it("a basemap switch keeps its images and finishes the rest", async () => {
		const { gl, host } = await setup();
		await arrive("a");
		host.suspend();
		gl.setStyle({});
		host.restyle();
		gl.fireStyleLoad();
		await tick();
		await settle();
		expect(starts).toEqual([url("a"), url("b"), url("b")]);
		expect(rasters(gl)).toHaveLength(2);
		expect(dots(gl)).toEqual(["feature:c", "feature:b"]);
		expect(coordinates(gl)[0]).toEqual(plumeCorners(trimBox(older().plume.bbox, TRIM), 7));
		await arrive("b");
		expect(dots(gl)).toEqual(["feature:c"]);
	});
});

describe("list, clicks and tooltip", () => {
	it("names each source, with its plume's day in place of a level", async () => {
		const { plugin } = await setup([
			older(),
			methaneSource("x", { county: " " }),
			methaneSource("y", { sector: "" }),
			methaneSource("z", { sector: "", county: "" })
		]);
		const items = plugin.features!();
		expect(items.map((i) => i.name)).toEqual([
			"Oil & gas methane source, Kern County",
			"Oil & gas methane source",
			"Methane source, Kern County",
			"Methane source"
		]);
		expect(items[0]).toMatchObject({
			refKey: "feature:a",
			ref: { kind: "feature", id: "a" },
			value: null,
			level: NO_LEVEL,
			detail: "Plume seen Mar 1, 2026",
			selectable: false,
			lngLat: [-119.5, 35.2]
		});
	});

	it("gives a click the source's own properties", async () => {
		const { plugin } = await setup();
		expect(plugin.properties!("feature:a")).toMatchObject({
			lng: -119.5,
			lat: 35.2,
			rate_text: "85 ± 11 kg/h",
			plume: { rate_text: "1,490 ± 142 kg/h" }
		});
		expect(plugin.properties!("feature:nope")).toBeUndefined();
	});

	it("shows its card on a tap unless told not to, and is never selectable", async () => {
		const { plugin, source } = await setup();
		expect(plugin.tooltipOnTouch).toBe(true);
		expect(plugin.tooltipShowsName).toBe(true);
		expect(plugin.selectable).toBe(false);
		const quiet = methanePlumesPlugin({
			id: "m",
			source,
			meta: () => null,
			layerLabel: "M",
			tooltipOnTouch: false
		});
		expect(quiet.id).toBe("m");
		expect(quiet.tooltipOnTouch).toBe(false);
	});
});

describe("legend", () => {
	type Symbols = Extract<LegendData, { symbols: unknown }>;
	const labels = (data: LegendData | null) => (data as Symbols).symbols.map((s) => s.label);

	it("has the plume row, and the dot row only where an image is missing for good", async () => {
		const { plugin } = await setup([older(), newer()]);
		expect((plugin.legend!() as Symbols).title).toBe("Methane Plumes");
		expect(labels(plugin.legend!())).toEqual(["Newest plume from each source"]);
		await arrive("a", null);
		expect(labels(plugin.legend!())).toEqual(["Newest plume from each source", "No plume image"]);
		const none = await setup([bare()]);
		expect(labels(none.plugin.legend!())).toHaveLength(2);
	});

	it("says the window, how to read the shading, and when there are none", () => {
		const lines = methaneLegendNoteLines(METHANE_META, true, defaultMessages);
		expect(lines).toEqual([
			"Plumes seen in the last 12 months",
			"Shaded by methane concentration, and drawn larger than life when zoomed out. Snapshots from flights and satellites, not live readings or annual totals.",
			"No plumes seen in this period"
		]);
		expect(methaneLegendNoteLines(METHANE_META, false, defaultMessages)).toHaveLength(2);
		expect(methaneLegendNoteLines(null, false, defaultMessages)).toHaveLength(1);
		expect(lines.join(" ")).not.toMatch(/https?:/);
	});

	it("gives the same note while its text is the same", async () => {
		const { plugin } = await setup();
		expect((plugin.legend!() as Symbols).note).toBeDefined();
		expect((plugin.legend!() as Symbols).note).toBe((plugin.legend!() as Symbols).note);
	});

	it("says when the plumes couldn't be loaded, and shows a load in progress", async () => {
		const { plugin, source } = await setup();
		source.features = null;
		source.status = { state: "unavailable", reason: "methane-plumes" };
		expect(plugin.legend!()).toMatchObject({
			pluginId: "methane-plumes",
			status: { state: "unavailable", message: "Methane plumes couldn't be loaded." }
		});
		source.status = { state: "loading" };
		expect(plugin.legend!()).toEqual({
			pluginId: "methane-plumes",
			status: { state: "loading" }
		});
	});
});

describe("credit", () => {
	it("shows once the plumes are there, linked when the meta says where", async () => {
		const { plugin, source, box } = await setup(undefined, null);
		expect(plugin.dataset).toBeUndefined();
		expect(plugin.credit).toEqual({ text: "Data by Carbon Mapper®" });
		box.meta = METHANE_META;
		expect(plugin.credit).toEqual({
			text: "Data by Carbon Mapper®",
			url: "https://carbonmapper.org"
		});
		source.status = { state: "unavailable", reason: "methane-plumes" };
		expect(plugin.credit).toBeNull();
	});
});
