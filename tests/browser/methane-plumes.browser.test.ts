import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import { config as maptilerConfig } from "@maptiler/sdk";
import { SvelteSet } from "svelte/reactivity";
import { createMap, MapView, methanePlumesPlugin } from "../../src/lib/index.js";
import type { GlMapLike } from "../../src/lib/core/gl.js";
import type { MapContext } from "../../src/lib/core/create-map.svelte.js";
import type { MethanePlumeProperties } from "../../src/lib/data/methane.js";
import { METHANE_META, methaneFeatures, methaneSource } from "../fixtures/methane.js";
import { TestSource } from "../fixtures/sources.svelte.js";

vi.mock("esm-env", () => ({ BROWSER: true, DEV: true, NODE: false }));

const style = {
	version: 8,
	sources: {},
	layers: [{ id: "background", type: "background", paint: { "background-color": "#ffffff" } }]
};
const CENTER: [number, number] = [-119.5, 35.2];
const EXPECTED_WARNINGS = [
	/^MapTiler Cloud API key is not set/,
	/^\[webglcontextlost\] .* harmless/
];
const EXPLORER = "See this area in the explorer";

const sized = document.createElement("style");
sized.textContent = ".plume-map { width: 600px; height: 400px; }";
let errors: ReturnType<typeof vi.spyOn>;
/** Colors by image address; each is a block in the middle of a mostly empty image. */
let served: Map<string, string>;
/** The images by color, made before any test: encoding one under load can outlast a test's wait. */
const pngs = new Map<string, Blob>();
/** Held back until called, when set. */
let release: Promise<void> | null;

async function png(color: string): Promise<Blob> {
	const canvas = new OffscreenCanvas(100, 100);
	const g = canvas.getContext("2d")!;
	g.fillStyle = color;
	g.fillRect(40, 40, 20, 20);
	return canvas.convertToBlob({ type: "image/png" });
}

beforeAll(async () => {
	for (const color of ["#ff0000", "#0000ff"]) pngs.set(color, await png(color));
	maptilerConfig.telemetry = false;
	document.head.append(sized);
});
beforeEach(() => {
	served = new Map();
	release = null;
	errors = vi.spyOn(console, "error");
	const warn = console.warn.bind(console);
	vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
		if (!EXPECTED_WARNINGS.some((re) => re.test(args.map(String).join(" ")))) warn(...args);
	});
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const color = served.get(String(input));
		if (!color) throw new TypeError("offline");
		await release;
		return new Response(pngs.get(color));
	});
});
afterEach(() => {
	expect(errors).not.toHaveBeenCalled();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

async function plumeMap(
	sources: MethanePlumeProperties[],
	options: {
		view?: { zoom?: number; pitch?: number; bearing?: number };
		projection?: "globe";
		card?: boolean;
		showsTooltip?: (refKey: string) => boolean;
	} = {}
) {
	const map: MapContext = createMap({
		config: {
			maptilerKey: "test-key",
			basemaps: { styles: [{ id: "a", style }], defaultId: "a" },
			initialView: { center: CENTER, zoom: 9, bearing: 0, pitch: 0, ...options.view },
			...(options.projection && { projection: options.projection })
		}
	});
	const source = new TestSource<MethanePlumeProperties>({ features: methaneFeatures(...sources) });
	map.addPlugin(
		methanePlumesPlugin({
			source,
			meta: () => METHANE_META,
			layerLabel: "Methane Plumes",
			showsTooltip: options.showsTooltip
		})
	);
	let gl!: GlMapLike;
	const attach = map.attach.bind(map);
	vi.spyOn(map, "attach").mockImplementation((attached) => {
		gl = attached;
		attach(attached);
	});
	const screen = await render(MapView, {
		map,
		class: "plume-map",
		label: "Plumes",
		card: options.card ?? false,
		tooltip: "pointer"
	});
	await vi.waitFor(() => expect(map.ready).toBe(true), { timeout: 5000 });
	return { map, gl, source, screen };
}

/** The drawn color at a map point, read in the frame that drew it. */
function pixel(gl: GlMapLike, lngLat: [number, number]): Promise<number[]> {
	return new Promise((resolve) => {
		const read = () => {
			gl.off("render", read);
			const canvas = gl.getCanvas();
			const scale = canvas.width / canvas.clientWidth;
			const { x, y } = gl.project(lngLat);
			const copy = new OffscreenCanvas(1, 1).getContext("2d")!;
			copy.drawImage(canvas, -Math.round(x * scale), -Math.round(y * scale));
			resolve([...copy.getImageData(0, 0, 1, 1).data.slice(0, 3)]);
		};
		gl.on("render", read);
		(gl as unknown as { triggerRepaint(): void }).triggerRepaint();
	});
}
const isRed = ([r, g, b]: number[]) => r > 200 && g < 60 && b < 60;
const isBlue = ([r, g, b]: number[]) => b > 200 && r < 60 && g < 60;

/**
 * Waits until `color` is drawn at a map point. An image takes about three frames to show, and on a
 * loaded machine without a GPU they took up to 1.1 s (measured), past `waitFor`'s own 1 s.
 */
const drawn = (gl: GlMapLike, at: [number, number], color: (rgb: number[]) => boolean) =>
	vi.waitFor(async () => expect(color(await pixel(gl, at))).toBe(true), { timeout: 3000 });

const red = () => {
	const source = methaneSource("a");
	served.set(source.plume.image_url!, "#ff0000");
	return source;
};

describe("methanePlumesPlugin on a map", () => {
	it("draws an image that arrives after its layer was added", async () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		release = promise;
		const { gl } = await plumeMap([red()]);
		expect(isRed(await pixel(gl, CENTER))).toBe(false);
		resolve();
		await drawn(gl, CENTER, isRed);
		// Grown to 24 px: colored 9 px out, and not 16.
		const at = (dx: number) => {
			const { x, y } = gl.project(CENTER);
			const p = gl.unproject([x + dx, y]);
			return pixel(gl, [p.lng, p.lat]);
		};
		expect(isRed(await at(9))).toBe(true);
		expect(isRed(await at(16))).toBe(false);
	});

	it("draws on the tilted globe", async () => {
		const { gl } = await plumeMap([red()], {
			projection: "globe",
			view: { zoom: 7, pitch: 50, bearing: 60 }
		});
		await drawn(gl, CENTER, isRed);
	});

	it("draws and picks the newer of two plumes on top", async () => {
		const later = methaneSource("b", { plume: { date: "2026-10-01" } });
		served.set(later.plume.image_url!, "#0000ff");
		const { gl, map } = await plumeMap([later, red()]);
		await drawn(gl, CENTER, isBlue);
		const { x, y } = gl.project(CENTER);
		await vi.waitFor(() =>
			expect(map.featuresAt({ x, y }).map((h) => h.refKey)).toEqual(["feature:b", "feature:a"])
		);
	});

	it("is hit in the drawn plume's corners", async () => {
		const { gl, map } = await plumeMap([red()]);
		await drawn(gl, CENTER, isRed);
		const { x, y } = gl.project(CENTER);
		const hits = (d: number) => map.featuresAt({ x: x + d, y: y + d }).map((h) => h.refKey);
		await vi.waitFor(() => expect(hits(10)).toEqual(["feature:a"]));
		expect(hits(15)).toEqual([]);
	});

	it("picks a newer plume at its true size over an older one drawn enlarged", async () => {
		const large: [number, number, number, number] = [-119.9, 34.8, -119.1, 35.6];
		const later = methaneSource("b", { plume: { date: "2026-10-01", bbox: large } });
		served.set(later.plume.image_url!, "#0000ff");
		const { gl, map } = await plumeMap([later, red()]);
		await drawn(gl, CENTER, isBlue);
		const { x, y } = gl.project(CENTER);
		await vi.waitFor(() =>
			expect(map.featuresAt({ x, y }).map((h) => h.refKey)).toEqual(["feature:b", "feature:a"])
		);
	});

	it("is hit across the plume zoomed in, where its center is off the screen", async () => {
		const { gl, map } = await plumeMap([red()], { view: { zoom: 17 } });
		await drawn(gl, CENTER, isRed);
		// The shading is 0.004° wide: at zoom 18.5 the map shows only a part of it.
		gl.jumpTo({ center: [CENTER[0] + 0.0015, CENTER[1]], zoom: 18.5 });
		await vi.waitFor(() =>
			expect(map.featuresAt({ x: 300, y: 200 }).map((h) => h.refKey)).toEqual(["feature:a"])
		);
	});

	it("hovering shows the card without links; a click only reports the source", async () => {
		const { gl, map } = await plumeMap([red()]);
		const clicks: unknown[] = [];
		map.on("featureclick", (e) => clicks.push(e.properties));
		await drawn(gl, CENTER, isRed);
		const canvas = page.elementLocator(gl.getCanvas());
		await canvas.hover({ position: { x: 308, y: 200 } });
		const tooltip = page.getByRole("tooltip");
		await expect.element(tooltip).toBeVisible();
		expect(tooltip.element().textContent).toContain("1,490 ± 142 kg/h");
		expect(tooltip.element().querySelector("a")).toBeNull();
		await canvas.click({ position: { x: 308, y: 200 } });
		await vi.waitFor(() => expect(clicks).toHaveLength(1));
		expect(clicks[0]).toMatchObject({ lng: -119.5, county: "Kern County" });
	});

	it("shows no hover card for a source the host is showing itself, and still for others", async () => {
		const open = new SvelteSet<string>();
		const other = methaneSource("b", { county: "Kings County", lng: -119.3 });
		other.plume.bbox = [-119.31, 35.19, -119.29, 35.21];
		served.set(other.plume.image_url!, "#0000ff");
		const { gl, map } = await plumeMap([red(), other], {
			showsTooltip: (refKey) => !open.has(refKey)
		});
		await drawn(gl, CENTER, isRed);
		await drawn(gl, [-119.3, 35.2], isBlue);
		const canvas = page.elementLocator(gl.getCanvas());
		const tooltip = page.getByRole("tooltip");
		await canvas.hover({ position: { x: 300, y: 200 } });
		await expect.element(tooltip).toBeVisible();
		// The host's popup opens under a still pointer.
		open.add("feature:a");
		await expect.element(tooltip).not.toBeInTheDocument();
		expect(map.hovered?.hit.refKey).toBe("feature:a");
		const at = gl.project([-119.3, 35.2]);
		await canvas.hover({ position: { x: Math.round(at.x), y: Math.round(at.y) } });
		await expect.element(tooltip).toBeVisible();
		expect(tooltip.element().textContent).toContain("Kings County");
		await canvas.hover({ position: { x: 300, y: 200 } });
		await expect.element(tooltip).not.toBeInTheDocument();
		// And closes.
		open.clear();
		await expect.element(tooltip).toBeVisible();
	});

	it("the map's pinned card has the explorer link", async () => {
		const { gl } = await plumeMap([red()], { card: true });
		await drawn(gl, CENTER, isRed);
		await page.elementLocator(gl.getCanvas()).click({ position: { x: 300, y: 200 } });
		await expect.element(page.getByRole("link", { name: EXPLORER })).toBeVisible();
	});
});
