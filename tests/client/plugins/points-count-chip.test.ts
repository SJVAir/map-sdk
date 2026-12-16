import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync, tick } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import type { FormatProvider } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import type { MapFeatureProperties } from "../../../src/lib/data/types.js";
import { pointsPlugin, type PointsOptions } from "../../../src/lib/plugins/points.svelte.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { pm25Scale } from "../../fixtures/scales.js";
import { points, TestSource } from "../../fixtures/sources.svelte.js";

type Props = MapFeatureProperties & { type?: string; count?: number | string; off?: boolean };
type SymbolLayer = Extract<LayerSpecification, { type: "symbol" }>;

const meta = {
	scale: vi.fn(() => Promise.resolve(pm25Scale)),
	entryType: vi.fn(() => Promise.resolve("unavailable"))
} as unknown as MetadataProvider;

const draw = (category: string, color: string) => `<svg>${category}${color}</svg>`;
const ICON = { category: (p: Props) => p.type ?? "badge", draw, size: 26 };

const ROWS: Props[] = [
	{ refKey: "monitor:a", name: "A", value: 4, count: 1 },
	{ refKey: "monitor:b", name: "B", value: 40, count: 3 },
	{ refKey: "monitor:c", name: "C", value: 40, count: 12, off: true }
];

async function setup(options: Partial<PointsOptions<Props>>) {
	const selected = new SvelteMap<string, ReadonlySet<string>>();
	const providers: Providers = {
		metadata: meta,
		messages: defaultMessages,
		format: {} as FormatProvider
	};
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router: new InteractionRouter(),
		selectedKeys: (pluginId) => selected.get(pluginId) ?? new Set()
	});
	const source = new TestSource<Props>({ features: points(ROWS), scale: pm25Scale });
	host.add(
		pointsPlugin<Props>({ id: "pts", layerLabel: "Badges", source, icon: ICON, ...options })
	);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	await tick();
	await Promise.resolve();
	await Promise.resolve();
	flushSync();
	return { gl, selected, source };
}

const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);
const layer = (gl: FakeGl, id: string) => gl.layers.find((l) => l.id === id) as SymbolLayer;
const sourceProps = (gl: FakeGl, id: string) =>
	((gl.sources.get(id) as GeoJSONSourceSpecification).data as GeoJSON.FeatureCollection).features
		.map((f) => f.properties!)
		.sort((a, b) => String(a.refKey).localeCompare(String(b.refKey)));

function evaluate(expr: unknown, properties: Record<string, unknown>, type = "boolean"): unknown {
	const result = createExpression(expr, { type } as never);
	if (result.result !== "success") throw new Error(JSON.stringify(result.value));
	return result.value.evaluate({ zoom: 0 }, { type: 1, properties } as never);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
});

describe("pointsPlugin countChip", () => {
	it("throws at construction with count, with label, or without icon", () => {
		const source = new TestSource<Props>({ scale: pm25Scale });
		const base = { id: "p", source, layerLabel: "m", countChip: { property: "count" } };
		expect(() =>
			pointsPlugin<Props>({ ...base, icon: ICON, count: { property: "count" } })
		).toThrow("map-sdk: countChip and count both number markers");
		expect(() =>
			pointsPlugin<Props>({ ...base, circle: { radius: 5 }, count: { property: "count" } })
		).toThrow("map-sdk: countChip and count both number markers");
		expect(() =>
			pointsPlugin<Props>({ ...base, icon: ICON, label: { property: "value" } })
		).toThrow("map-sdk: countChip and label both draw text");
		expect(() => pointsPlugin<Props>({ ...base, circle: { radius: 5 } })).toThrow(
			"map-sdk: countChip needs icon markers"
		);
	});

	it("draws the number from the property where it is 2 or more, above the icons", async () => {
		const { gl } = await setup({ countChip: { property: "count" } });
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:chip", "m1:pts:selected"]);
		const chip = layer(gl, "m1:pts:chip");
		expect(chip.type).toBe("symbol");
		expect(chip.source).toBe("m1:pts:points");
		const shown = (properties: Record<string, unknown>) => evaluate(chip.filter, properties);
		expect(shown({ count: 1 })).toBe(false);
		expect(shown({})).toBe(false);
		expect(shown({ count: 2 })).toBe(true);
		expect(shown({ count: "12" })).toBe(true);
		const text = (count: unknown) => evaluate(chip.layout!["text-field"], { count }, "string");
		expect(text(3)).toBe("3");
		expect(text(12)).toBe("12");
		expect(chip.layout!["text-font"]).toEqual(["Roboto Bold", "Noto Sans Bold"]);
		expect(chip.paint!["text-color"]).toBe("#000000");
		// Overlaps like the icons; never interactive (the icon takes the hit).
		for (const key of [
			"icon-allow-overlap",
			"icon-ignore-placement",
			"text-allow-overlap",
			"text-ignore-placement"
		]) {
			expect(chip.layout![key as keyof typeof chip.layout]).toBe(true);
		}
	});

	it("picks a pill image wide enough for the digits, at the icon's top-right", async () => {
		const svgs: string[] = [];
		vi.stubGlobal(
			"Image",
			class {
				onload: (() => void) | null = null;
				constructor(
					public width: number,
					public height: number
				) {}
				set src(v: string) {
					svgs.push(decodeURIComponent(v));
					queueMicrotask(() => this.onload?.());
				}
			}
		);
		const { gl } = await setup({ countChip: { property: "count" } });
		await Promise.resolve();
		const chip = layer(gl, "m1:pts:chip");
		const image = (count: unknown) => evaluate(chip.layout!["icon-image"], { count }, "string");
		expect(image(3)).toBe("m1:pts:chip:1");
		expect(image(12)).toBe("m1:pts:chip:2");
		expect(image(123)).toBe("m1:pts:chip:3");
		expect(image(123456)).toBe("m1:pts:chip:4");
		for (const digits of [1, 2, 3, 4]) expect(gl.images.has(`m1:pts:chip:${digits}`)).toBe(true);
		const pills = svgs.filter((svg) => svg.includes("<rect"));
		expect(pills).toHaveLength(4);
		for (const svg of pills) {
			expect(svg).toContain('fill="#ffffff"');
			expect(svg).toContain('stroke="#000000"');
		}
		// Right of and above the icon's centre, in proportion to `icon.size`.
		const [ix, iy] = chip.layout!["icon-offset"] as [number, number];
		const [tx, ty] = chip.layout!["text-offset"] as [number, number];
		expect(ix).toBeGreaterThan(0);
		expect(iy).toBeLessThan(0);
		expect(tx).toBeGreaterThan(0);
		expect(ty).toBeLessThan(0);
		const { gl: bigger } = await setup({
			countChip: { property: "count" },
			icon: { ...ICON, size: 52 }
		});
		const big = layer(bigger, "m1:pts:chip");
		expect(big.layout!["icon-offset"]).toEqual([ix * 2, iy * 2]);
		expect(big.layout!["text-offset"]).toEqual([tx * 2, ty * 2]);
	});

	it("gives muted features no chip", async () => {
		const { gl } = await setup({
			countChip: { property: "count" },
			icon: { ...ICON, muted: (p) => p.off === true }
		});
		const chip = layer(gl, "m1:pts:chip");
		const [, , muted] = sourceProps(gl, "m1:pts:points");
		expect(muted.refKey).toBe("monitor:c");
		expect(evaluate(chip.filter, muted)).toBe(false);
		expect(evaluate(chip.filter, { ...muted, "mapsdk:muted": false })).toBe(true);
	});

	it("clustered: only unclustered points get a chip, per group", async () => {
		const { gl } = await setup({
			countChip: { property: "count" },
			cluster: { radius: 40, maxZoom: 9, groupBy: (p) => (p.off ? "off" : "on") }
		});
		const chips = layerIds(gl).filter((id) => id.startsWith("m1:pts:chip"));
		expect(chips.sort()).toEqual(["m1:pts:chip:off", "m1:pts:chip:on"]);
		for (const id of chips) {
			const chip = layer(gl, id);
			expect(chip.source).toBe(`m1:pts:points:${id.split(":").at(-1)}`);
			expect(evaluate(chip.filter, { count: 5, point_count: 4 })).toBe(false);
			expect(evaluate(chip.filter, { count: 5 })).toBe(true);
		}
		// Above every group's icons, below the selection marks.
		const ids = layerIds(gl);
		const lastPoints = Math.max(...ids.map((id, i) => (id.startsWith("m1:pts:points") ? i : -1)));
		const firstSelected = ids.findIndex((id) => id.startsWith("m1:pts:selected"));
		for (const id of chips) {
			expect(ids.indexOf(id)).toBeGreaterThan(lastPoints);
			expect(ids.indexOf(id)).toBeLessThan(firstSelected);
		}
	});

	it("follows zoomRange", async () => {
		const { gl } = await setup({ countChip: { property: "count" }, zoomRange: { min: 4 } });
		const visibility = () => layer(gl, "m1:pts:chip").layout?.visibility ?? "visible";
		expect(visibility()).toBe("visible");
		gl.jumpTo({ zoom: 3 });
		gl.emit("zoom", {});
		expect(visibility()).toBe("none");
	});

	it("moves out with an enlarged selected icon", async () => {
		const { gl, selected } = await setup({
			countChip: { property: "count" },
			selectable: true,
			selectedStyle: "enlarge"
		});
		const chip = () => layer(gl, "m1:pts:chip");
		const [ix, iy] = chip().layout!["icon-offset"] as [number, number];
		const [tx, ty] = chip().layout!["text-offset"] as [number, number];
		selected.set("pts", new SvelteSet(["monitor:b"]));
		flushSync();
		const at = (key: string, name: "icon-offset" | "text-offset") =>
			evaluate(chip().layout![name], { refKey: key }, "array");
		expect(at("monitor:b", "icon-offset")).toEqual([ix * 1.3, iy * 1.3]);
		expect(at("monitor:b", "text-offset")).toEqual([tx * 1.3, ty * 1.3]);
		expect(at("monitor:a", "icon-offset")).toEqual([ix, iy]);
		selected.set("pts", new SvelteSet());
		flushSync();
		expect(chip().layout!["icon-offset"]).toEqual([ix, iy]);
		expect(chip().layout!["text-offset"]).toEqual([tx, ty]);
	});

	// Recorded before `countChip` existed: it pins the output without the option. A diff here means
	// the option leaked into plugins that don't use it; don't update it with -u without checking.
	it("changes nothing when absent: layers and source data as before", async () => {
		const { gl } = await setup({
			icon: { ...ICON, muted: (p) => p.off === true },
			sortKey: (p) => (typeof p.value === "number" ? p.value : 0),
			cluster: { radius: 40, maxZoom: 9 },
			zoomRange: { min: 2 }
		});
		expect(gl.layers).toMatchSnapshot();
		expect(sourceProps(gl, "m1:pts:points")).toMatchSnapshot();
		const { gl: plain } = await setup({ selectable: true, selectedStyle: "enlarge" });
		expect(plain.layers).toMatchSnapshot();
	});
});
