import { flushSync, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeoJSONSourceSpecification, SymbolLayerSpecification } from "@maptiler/sdk";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { Scale } from "../../../src/lib/data/scale-types.js";
import type { MapFeatureProperties } from "../../../src/lib/data/types.js";
import { pointsPlugin, type PointsOptions } from "../../../src/lib/plugins/points.svelte.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { fireScale, pm25Scale } from "../../fixtures/scales.js";
import { points, TestSource } from "../../fixtures/sources.svelte.js";

// Images go on the map before the markers that use them. MapLibre reloads the tiles that use a
// late image, and two reloads while a tile waits for its icons lose the tile's data, so its markers
// draw but take no hover or click.

type Props = MapFeatureProperties & { type?: string };

/** An image the test loads or fails itself. */
class HeldImage {
	static all: HeldImage[] = [];
	static get held() {
		return HeldImage.all.filter((image) => !image.done);
	}
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	done = false;
	src = "";
	constructor() {
		HeldImage.all.push(this);
	}
	load() {
		this.done = true;
		this.onload?.();
	}
	fail() {
		this.done = true;
		this.onerror?.();
	}
}

const row = (id: string, type = "circle"): Props => ({
	refKey: `monitor:${id}`,
	name: id,
	value: 4,
	type
});

let stop: (() => void) | null = null;
beforeEach(() => {
	vi.useFakeTimers();
	HeldImage.all = [];
	vi.stubGlobal("Image", HeldImage);
});
afterEach(() => {
	stop?.();
	stop = null;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function setup(source: TestSource<Props>, options: Partial<PointsOptions<Props>> = {}) {
	const host = new PluginHost({
		mapUid: "m1",
		providers: { metadata: {}, messages: defaultMessages, format: {} } as unknown as Providers,
		router: new InteractionRouter(),
		selectedKeys: () => new Set()
	});
	host.add(
		pointsPlugin<Props>({
			id: "pts",
			source,
			layerLabel: "monitors",
			icon: {
				category: (p) => p.type ?? "",
				draw: (c, color) => `<svg>${c}${color}</svg>`,
				size: 24
			},
			...options
		})
	);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	stop = () => host.detach();
	await tick();
	return gl;
}
const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);
const shown = (gl: FakeGl) =>
	(
		(gl.sources.get("m1:pts:points") as GeoJSONSourceSpecification | undefined)
			?.data as GeoJSON.FeatureCollection
	)?.features.map((f) => f.properties!.name);
const loadAll = () => {
	for (const image of HeldImage.held) image.load();
	flushSync();
};
const late = (gl: FakeGl) =>
	gl.calls
		.slice(gl.calls.findIndex((c) => c.startsWith("addLayer")))
		.filter((c) => c.startsWith("addImage"));

describe("marker images", () => {
	it("are all on the map before the markers' source and layers", async () => {
		const gl = await setup(
			new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale })
		);
		const [last, ...rest] = HeldImage.held;
		for (const image of rest) image.load();
		flushSync();
		expect(gl.sources.size).toBe(0);
		expect(layerIds(gl)).toEqual([]);
		last.load();
		flushSync();
		expect(layerIds(gl)).toEqual(["m1:pts:points", "m1:pts:selected"]);
		expect(shown(gl)).toEqual(["a"]);
		expect(late(gl)).toEqual([]);
	});

	it("includes the images of the clusters", async () => {
		const gl = await setup(
			new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale }),
			{
				cluster: {
					radius: 40,
					maxZoom: 9,
					layers: ({ sourceId, iconImage }) => [
						{
							local: "bubble",
							spec: {
								type: "symbol",
								source: sourceId,
								layout: { "icon-image": iconImage("bubble", ["literal", "good"]) }
							}
						}
					]
				}
			}
		);
		expect(HeldImage.all.some((image) => decodeURIComponent(image.src).includes("bubble"))).toBe(
			true
		);
		loadAll();
		expect(layerIds(gl)).toContain("m1:pts:bubble");
		expect(HeldImage.held).toEqual([]);
		expect(late(gl)).toEqual([]);
	});

	it("one that fails doesn't hold back the rest", async () => {
		const gl = await setup(
			new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale })
		);
		HeldImage.held[0].fail();
		loadAll();
		expect(shown(gl)).toEqual(["a"]);
	});

	it("one that never answers holds the markers for 5 seconds at most", async () => {
		const gl = await setup(
			new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale })
		);
		const [stuck, ...rest] = HeldImage.held;
		for (const image of rest) image.load();
		vi.advanceTimersByTime(4999);
		flushSync();
		expect(layerIds(gl)).toEqual([]);
		vi.advanceTimersByTime(1);
		flushSync();
		expect(shown(gl)).toEqual(["a"]);
		stuck.load();
		expect(late(gl)).toHaveLength(1);
	});

	it("a new scale while the first images load waits for its own images only", async () => {
		const source = new TestSource<Props>({
			features: points([row("a")]),
			scale: pm25Scale as Scale
		});
		const gl = await setup(source);
		const first = HeldImage.held;
		source.scale = fireScale;
		source.features = points([row("b")]);
		flushSync();
		const second = HeldImage.held.filter((image) => !first.includes(image));
		expect(second.length).toBeGreaterThan(0);
		for (const image of second) image.load();
		for (const image of first.filter((i) => decodeURIComponent(i.src).includes("circle#")))
			image.load();
		flushSync();
		// All but the selection overlay, which both scales use.
		expect(shown(gl)).toBeUndefined();
		loadAll();
		expect(shown(gl)).toEqual(["b"]);
		expect(gl.calls.filter((c) => /^addImage.*icon:0:/.test(c))).toEqual([]);
	});

	it("a scale that goes and comes back mid-load draws a kind of marker that comes later", async () => {
		const source = new TestSource<Props>({
			features: points([row("a")]),
			scale: pm25Scale as Scale
		});
		const gl = await setup(source);
		loadAll();
		source.scale = fireScale;
		flushSync();
		source.scale = pm25Scale;
		flushSync();
		loadAll();
		source.features = points([row("a"), row("b", "square")]);
		flushSync();
		loadAll();
		expect(shown(gl)).toEqual(["a", "b"]);
		const layer = gl.layers.find(({ id }) => id === "m1:pts:points") as SymbolLayerSpecification;
		const prefix = (layer.layout!["icon-image"] as [string, string])[1];
		expect([...gl.images.keys()].some((id) => id.startsWith(`${prefix}square:`))).toBe(true);
	});

	it("a new kind of marker waits for its images, and the old markers stay meanwhile", async () => {
		const source = new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale });
		const gl = await setup(source);
		loadAll();
		source.features = points([row("a"), row("b", "square")]);
		flushSync();
		expect(shown(gl)).toEqual(["a"]);
		loadAll();
		expect(shown(gl)).toEqual(["a", "b"]);
		// With no new image, new data goes on at once.
		source.features = points([row("c")]);
		flushSync();
		expect(shown(gl)).toEqual(["c"]);
	});

	it("does nothing after the map goes", async () => {
		const gl = await setup(
			new TestSource<Props>({ features: points([row("a")]), scale: pm25Scale })
		);
		stop!();
		const calls = gl.calls.length;
		loadAll();
		vi.advanceTimersByTime(10_000);
		expect(gl.calls.length).toBe(calls);
		expect(vi.getTimerCount()).toBe(0);
	});
});
