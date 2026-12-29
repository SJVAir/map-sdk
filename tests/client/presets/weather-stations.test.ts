import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import type { FeatureCollection } from "geojson";
import { flushSync, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { LegendData, Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import { createDefaultFormat } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import type { Scale, ScaleRef } from "../../../src/lib/data/scale-types.js";
import type { WeatherStationProperties } from "../../../src/lib/data/types.js";
import type { WeatherReading } from "../../../src/lib/data/weather.js";
import { MONITOR_INACTIVE_COLOR } from "../../../src/lib/presets/monitors.js";
import { weatherStationsPlugin } from "../../../src/lib/presets/weather-stations.svelte.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import {
	dewpointScale,
	humidityScale,
	precipitationScale,
	temperatureScale,
	windspeedScale
} from "../../fixtures/scales.js";
import { points, TestSource } from "../../fixtures/sources.svelte.js";

type Sym = Extract<LayerSpecification, { type: "symbol" }>;

const SCALES: Record<string, Scale> = {
	temperature: temperatureScale,
	humidity: humidityScale,
	dewpoint: dewpointScale,
	windspeed: windspeedScale,
	precipitation: precipitationScale
};
const PRECISION: Record<string, number> = {
	temperature: 1,
	humidity: 0,
	dewpoint: 1,
	windspeed: 1,
	precipitation: 2
};
const SITING = "Measured 1.5 m above irrigated grass.";
const format = createDefaultFormat("America/Los_Angeles");

const refOf = (reading: WeatherReading): ScaleRef => ({
	dataset: "weather",
	entryType: reading === "wind" ? "windspeed" : reading
});

function provider(
	opts: {
		scale?: (ref: ScaleRef) => Promise<Scale | "unavailable">;
		datasetNote?: boolean;
	} = {}
) {
	const meta = {
		scale: vi.fn(opts.scale ?? ((ref: ScaleRef) => Promise.resolve(SCALES[ref.entryType]))),
		entryType: vi.fn((ref: ScaleRef) =>
			Promise.resolve({
				label: SCALES[ref.entryType].label,
				units: SCALES[ref.entryType].units,
				precision: PRECISION[ref.entryType]
			})
		),
		datasetNote: vi.fn((ref: ScaleRef) =>
			Promise.resolve(
				["temperature", "humidity", "dewpoint"].includes(ref.entryType) ? SITING : "unavailable"
			)
		)
	};
	if (opts.datasetNote === false) delete (meta as Partial<typeof meta>).datasetNote;
	return meta as unknown as MetadataProvider & { datasetNote: ReturnType<typeof vi.fn> };
}

let next = 0;
function station(extra: Partial<WeatherStationProperties> = {}): WeatherStationProperties {
	const id = extra.id ?? `w${++next}`;
	return {
		id,
		refKey: `feature:${id}`,
		name: `Station ${id}`,
		device: "Weather Station",
		value: 72.4,
		direction: null,
		timestamp: null,
		isActive: true,
		reading: "temperature",
		...extra
	};
}

async function settle() {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	flushSync();
}

async function setup(
	rows: WeatherStationProperties[],
	reading: WeatherReading = "temperature",
	meta: MetadataProvider = provider(),
	id?: string
) {
	const source = new TestSource<WeatherStationProperties>({
		features: points(rows),
		scale: refOf(reading)
	});
	const providers: Providers = { metadata: meta, messages: defaultMessages, format };
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router: new InteractionRouter(),
		selectedKeys: () => new Set()
	});
	const plugin = weatherStationsPlugin({ source, layerLabel: "Weather Stations", id });
	host.add(plugin);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	await tick();
	await settle();
	await settle();
	return { host, plugin, gl, source };
}

const ID = (local: string) => `m1:weather-stations:${local}`;
const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);
const layer = (gl: FakeGl, id: string) => gl.layers.find((l) => l.id === id) as Sym;
const sourceData = (gl: FakeGl) =>
	(gl.sources.get(ID("points")) as GeoJSONSourceSpecification).data as FeatureCollection;
const props = (gl: FakeGl, id: string) =>
	sourceData(gl).features.find((f) => f.properties!.id === id)!.properties!;

function evaluate(expr: unknown, properties: Record<string, unknown>, type = "string"): unknown {
	const result = createExpression(expr, { type } as never);
	if (result.result !== "success") throw new Error(JSON.stringify(result.value));
	return result.value.evaluate({ zoom: 0 }, { type: 1, properties } as never);
}

let svgs: string[];
let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	svgs = [];
	vi.stubGlobal(
		"Image",
		class {
			onload: (() => void) | null = null;
			set src(v: string) {
				svgs.push(decodeURIComponent(v.replace(/^data:image\/svg\+xml;utf8,/, "")));
				this.onload?.();
			}
		}
	);
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
	vi.unstubAllGlobals();
});

describe("weatherStationsPlugin", () => {
	it("plugin flags: id, not selectable, no clusters, tooltip on touch, marks places", async () => {
		const { plugin, gl } = await setup([station()]);
		expect(plugin.id).toBe("weather-stations");
		expect(plugin.label).toBe("Weather Stations");
		expect(plugin.selectable).toBe(false);
		expect(plugin.tooltipOnTouch).toBe(true);
		expect(plugin.tooltipShowsName).toBe(true);
		expect(plugin.tooltip).toBeTypeOf("function");
		expect(plugin.drawnAt).toBeTypeOf("function");
		expect(plugin.hoverTooltip).toBeUndefined();
		expect(layerIds(gl)).toEqual([ID("points"), ID("label"), ID("selected")]);
		expect(gl.sources.get(ID("points"))).not.toHaveProperty("cluster", true);
		const other = weatherStationsPlugin({
			id: "stations",
			source: new TestSource<WeatherStationProperties>({}),
			layerLabel: "Weather Stations"
		});
		expect(other.id).toBe("stations");
	});

	it("inactive stations are muted #969696 and unlabelled", async () => {
		const { gl } = await setup([station({ id: "off", isActive: false, value: 72 })]);
		const off = props(gl, "off");
		expect(off["mapsdk:muted"]).toBe(true);
		expect(off["mapsdk:label"]).toBe("");
		expect(evaluate(layer(gl, ID("points")).layout!["icon-image"], off)).toMatch(
			/round:mapsdk:muted$/
		);
		expect(svgs.some((svg) => svg.includes(`fill="${MONITOR_INACTIVE_COLOR}"`))).toBe(true);
	});

	it("arrows for wind with a direction, rotated direction + 180; circles when calm or without a direction", async () => {
		const rows = [
			station({ id: "blowing", reading: "wind", value: 12.6, direction: 90 }),
			station({ id: "calm", reading: "wind", value: 0.4, direction: 90 }),
			station({ id: "still", reading: "wind", value: 12.6, direction: null }),
			station({ id: "text", reading: "wind", value: 12.6, direction: "90" as never })
		];
		const { gl } = await setup(rows, "wind");
		expect(props(gl, "blowing")["mapsdk:category"]).toBe("arrow");
		expect(props(gl, "calm")["mapsdk:category"]).toBe("round");
		expect(props(gl, "still")["mapsdk:category"]).toBe("round");
		expect(props(gl, "text")["mapsdk:category"]).toBe("round");
		const points = layer(gl, ID("points"));
		expect(evaluate(points.layout!["icon-rotate"], props(gl, "blowing"), "number")).toBe(270);
		expect(points.layout!["icon-rotation-alignment"]).toBe("map");
		// The arrow image: a 24-unit path with a 2px stroke.
		expect(svgs.some((svg) => svg.includes("<path") && svg.includes('stroke-width="2"'))).toBe(
			true
		);
	});

	it("wind before its scale resolves draws round markers", async () => {
		const pending = new Promise<Scale>(() => {});
		const rows = [station({ id: "blowing", reading: "wind", value: 12.6, direction: 90 })];
		const { gl } = await setup(rows, "wind", provider({ scale: () => pending }));
		// No layers until the scale is known, but the source has the data, as round markers.
		expect(layerIds(gl)).toEqual([]);
		expect(props(gl, "blowing")["mapsdk:category"]).toBe("round");
		expect(props(gl, "blowing")["mapsdk:labelOffset"]).toEqual([0, 0]);
	});

	it("marker text per reading", async () => {
		const cases: Array<[WeatherReading, number, string]> = [
			["temperature", 72.4, "72°"],
			["temperature", 0, "0°"],
			["temperature", -0.3, "0°"],
			["dewpoint", 41.6, "42°"],
			["humidity", 45, "45%"],
			["precipitation", 0.15, "0.15″"],
			["precipitation", 0, "0.00″"],
			["wind", 12.6, "13"],
			["wind", 0, "0"]
		];
		for (const [reading, value, text] of cases) {
			const row = station({ id: "s", reading, value, direction: reading === "wind" ? 45 : null });
			const { gl } = await setup([row], reading);
			const p = props(gl, "s");
			expect(p["mapsdk:label"], `${reading} ${value}`).toBe(text);
			// An arrow (wind, not calm) has its number beside it; a calm 0 is round, labelled on it.
			const arrow = reading === "wind" && value > 0;
			expect(p["mapsdk:labelOffset"]).toEqual(arrow ? [1.6, 0] : [0, 0]);
			expect(p["mapsdk:category"]).toBe(arrow ? "arrow" : "round");
		}
	});

	it("a reading of zero has its level, never missing", async () => {
		const { gl } = await setup([station({ id: "z", value: 0 })]);
		const key = evaluate(layer(gl, ID("points")).layout!["icon-image"], props(gl, "z"));
		expect(key).toMatch(/round:freezing$/);
	});

	it("legend: blocks titled by the scale label, with the wind note or the siting note", async () => {
		for (const [reading, title, noted] of [
			["wind", "Wind Speed", true],
			["temperature", "Temperature", true],
			["precipitation", "Precipitation", false]
		] as const) {
			const { plugin } = await setup([station({ reading })], reading);
			const data = plugin.legend!() as Extract<LegendData, { scale: unknown }>;
			expect(data.display).toBe("blocks");
			expect(data.title).toBe(title);
			if (noted) expect(data.note, reading).toBeTypeOf("function");
			else expect(data.note, reading).toBeUndefined();
		}
	});

	it("asks the dataset note per entry type, aborting the previous ask on a change", async () => {
		const meta = provider();
		const { source } = await setup([station()], "temperature", meta);
		expect(meta.datasetNote).toHaveBeenCalledWith(
			{ dataset: "weather", entryType: "temperature" },
			expect.any(AbortSignal)
		);
		const first = meta.datasetNote.mock.calls[0][1] as AbortSignal;
		source.scale = refOf("humidity");
		await settle();
		expect(first.aborted).toBe(true);
		expect(meta.datasetNote).toHaveBeenLastCalledWith(
			{ dataset: "weather", entryType: "humidity" },
			expect.any(AbortSignal)
		);
	});

	it("a provider without datasetNote still draws, with no siting note", async () => {
		const { plugin, gl } = await setup(
			[station({ id: "s" })],
			"temperature",
			provider({ datasetNote: false })
		);
		expect(layerIds(gl)).toContain(ID("points"));
		expect(props(gl, "s")["mapsdk:label"]).toBe("72°");
		const data = plugin.legend!() as Extract<LegendData, { scale: unknown }>;
		expect(data.scale).toBe(temperatureScale);
		expect(data.note).toBeUndefined();
	});

	it("the store's unavailable status and an unavailable scale both read the weather message, with no layers", async () => {
		const message = "Weather station data isn't available right now";
		const unavailable = provider({ scale: () => Promise.resolve("unavailable") });
		const oldServer = await setup([], "temperature", unavailable);
		oldServer.source.status = { state: "unavailable", reason: "weather-data" };
		oldServer.source.features = null;
		await settle();
		expect(oldServer.plugin.legend!()).toEqual({
			pluginId: "weather-stations",
			status: { state: "unavailable", reason: "weather-data", message }
		});
		expect(layerIds(oldServer.gl)).toEqual([]);

		const noScale = await setup([station()], "temperature", unavailable);
		expect(noScale.plugin.legend!()).toEqual({
			pluginId: "weather-stations",
			status: { state: "unavailable", reason: "scale", message }
		});
		expect(layerIds(noScale.gl)).toEqual([]);
	});

	it("a pending scale shows loading", async () => {
		const { plugin, gl } = await setup(
			[station()],
			"temperature",
			provider({ scale: () => new Promise(() => {}) })
		);
		expect(plugin.legend!()).toEqual({
			pluginId: "weather-stations",
			status: { state: "loading" }
		});
		expect(layerIds(gl)).toEqual([]);
	});
});
