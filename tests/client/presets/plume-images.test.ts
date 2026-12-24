import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Trim } from "../../../src/lib/presets/plume-geometry.js";
import { PlumeImages } from "../../../src/lib/presets/plume-images.svelte.js";
import { rootEffect } from "../../fixtures/effects.svelte.js";

const image = vi.hoisted(() => ({ drawPlume: vi.fn(), createPlumeCanvas: vi.fn() }));
vi.mock("../../../src/lib/presets/plume-image.js", () => image);

const TRIM: Trim = [0.1, 0.1, 0.9, 0.9];
interface Download {
	url: string;
	signal: AbortSignal;
	resolve(trim: Trim | null): void;
	reject(error: unknown): void;
}
let downloads: Download[] = [];
const urls = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const started = () => downloads.map((d) => d.url);
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	downloads = [];
	image.createPlumeCanvas.mockImplementation(() => ({ canvas: true }));
	image.drawPlume.mockImplementation((url: string, _canvas: unknown, signal: AbortSignal) => {
		const { promise, resolve, reject } = Promise.withResolvers<Trim | null>();
		downloads.push({ url, signal, resolve, reject });
		signal.addEventListener("abort", () => reject(signal.reason));
		return promise;
	});
	errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
});

function running(list: readonly string[]): PlumeImages {
	const images = new PlumeImages();
	images.sync(list);
	images.start();
	return images;
}

describe("PlumeImages", () => {
	it("downloads nothing before it is started, though each image has its canvas", () => {
		const images = new PlumeImages();
		images.sync(["a"]);
		expect(started()).toEqual([]);
		expect(images.get("a")).toMatchObject({ state: "loading", trim: null });
		expect(images.get("b")).toBeUndefined();
	});

	it("downloads eight at once, and one more as each finishes", async () => {
		const images = running(urls(20));
		expect(started()).toEqual(urls(8));
		downloads[0].resolve(TRIM);
		downloads[3].reject(new Error("404"));
		await flush();
		expect(started()).toEqual(urls(10));
		expect(images.get("u0")).toMatchObject({ state: "ready", trim: TRIM });
		expect(images.get("u3")!.state).toBe("failed");
	});

	it("downloads a shared address once", () => {
		running(["a", "a", "b"]);
		expect(started()).toEqual(["a", "b"]);
	});

	it("is reactive", async () => {
		const images = running(["a"]);
		const seen: Array<string | undefined> = [];
		const stop = rootEffect(() => void seen.push(images.get("a")?.state));
		await flush();
		downloads[0].resolve(TRIM);
		await flush();
		expect(seen).toEqual(["loading", "ready"]);
		stop();
	});

	it("drops an image that is no longer wanted, mid-download", async () => {
		const images = running(["a", "b"]);
		images.sync(["b"]);
		expect(downloads[0].signal.aborted).toBe(true);
		await flush();
		expect(images.get("a")).toBeUndefined();
		expect(downloads[1].signal.aborted).toBe(false);
	});

	it("never downloads an image dropped while it waited its turn", async () => {
		const images = running(urls(9));
		images.sync(urls(8));
		downloads[0].resolve(TRIM);
		await flush();
		expect(started()).toEqual(urls(8));
		expect(images.get("u8")).toBeUndefined();
	});

	it("doesn't download a kept image again, whether loading or ready", async () => {
		const images = running(["a", "b"]);
		downloads[0].resolve(TRIM);
		await flush();
		const canvas = images.get("a")!.canvas;
		images.sync(["b", "a", "c"]);
		expect(started()).toEqual(["a", "b", "c"]);
		expect(images.get("a")!.canvas).toBe(canvas);
	});

	it("tries a failed or empty image again on the next sync, not before", async () => {
		const images = running(["bad", "empty"]);
		downloads[0].reject(new Error("404"));
		downloads[1].resolve(null);
		await flush();
		expect(images.get("bad")!.state).toBe("failed");
		expect(images.get("empty")!.state).toBe("failed");
		images.stop();
		images.start();
		expect(started()).toHaveLength(2);
		images.sync(["bad", "empty"]);
		expect(started()).toEqual(["bad", "empty", "bad", "empty"]);
		// Its dot stays until the image is there.
		expect(images.get("bad")!.state).toBe("failed");
		downloads[2].resolve(TRIM);
		await flush();
		expect(images.get("bad")!.state).toBe("ready");
	});

	it("stops its downloads, and picks up only what isn't ready when started again", async () => {
		const images = running(urls(10));
		downloads[0].resolve(TRIM);
		await flush();
		images.stop();
		await flush();
		expect(downloads.slice(1).every((d) => d.signal.aborted)).toBe(true);
		expect(started()).toHaveLength(9);
		expect(images.get("u1")!.state).toBe("loading");
		images.start();
		const again = started().slice(9);
		expect(again).toHaveLength(8);
		expect(new Set(again).size).toBe(8);
		expect(again).not.toContain("u0");
	});

	it("never logs an aborted download, and logs a failed one once", async () => {
		const images = running(["a", "b"]);
		images.sync(["b"]);
		await flush();
		expect(errors).not.toHaveBeenCalled();
		downloads[1].reject(new Error("404"));
		await flush();
		expect(errors).toHaveBeenCalledTimes(1);
		images.stop();
	});

	it("a download dropped and wanted again isn't undone by the first one's end", async () => {
		const images = running(["a"]);
		images.sync([]);
		images.sync(["a"]);
		await flush();
		expect(started()).toEqual(["a", "a"]);
		expect(images.get("a")!.state).toBe("loading");
		downloads[1].resolve(TRIM);
		await flush();
		expect(images.get("a")!.state).toBe("ready");
	});
});
