import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { config as maptilerConfig } from "@maptiler/sdk";
import { MapView, createMap } from "../../src/lib/index.js";
import type { MapPlugin } from "../../src/lib/core/plugin.js";

/** A real GL map whose first style can't be loaded, then can. */

maptilerConfig.telemetry = false;
maptilerConfig.session = false;

const STYLE = "https://tiles.test/a/style.json";
const failures: Record<string, () => Promise<Response>> = {
	"no connection": () => Promise.reject(new TypeError("Failed to fetch")),
	"a server error": () => Promise.resolve(new Response("down", { status: 503 }))
};

afterEach(() => vi.restoreAllMocks());

describe("a first style that fails", () => {
	for (const [name, fail] of Object.entries(failures)) {
		it(`${name}: stays failed until select(current), then comes back with its plugins`, async () => {
			const styles: string[] = [];
			let failing = true;
			const realFetch = window.fetch;
			vi.spyOn(window, "fetch").mockImplementation((input, init) => {
				const url = input instanceof Request ? input.url : String(input);
				if (!url.includes("style.json")) return realFetch(input, init);
				styles.push(url);
				// Any other style, such as the SDK's own fallback, would load.
				if (failing && url.startsWith(STYLE)) return fail();
				return Promise.resolve(Response.json({ version: 8, sources: {}, layers: [] }));
			});
			const map = createMap({
				config: {
					maptilerKey: "k",
					basemaps: { styles: [{ id: "a", style: STYLE }], defaultId: "a" }
				}
			});
			const setup = vi.fn(() => () => {});
			map.addPlugin({ id: "p", setup } as unknown as MapPlugin);
			await render(MapView, { map });

			await expect.poll(() => map.basemap.failed).toBe(true);
			await new Promise((r) => setTimeout(r, 300));
			expect(styles).toHaveLength(1);
			expect(map.ready).toBe(false);

			map.basemap.select(map.basemap.current);
			expect(map.basemap.failed).toBe(false);
			await expect.poll(() => map.basemap.failed).toBe(true);
			await new Promise((r) => setTimeout(r, 300));
			expect(styles).toHaveLength(2);
			expect(setup).not.toHaveBeenCalled();

			failing = false;
			map.basemap.select(map.basemap.current);
			await expect.poll(() => map.ready).toBe(true);
			expect(map.basemap.failed).toBe(false);
			expect(setup).toHaveBeenCalledTimes(1);
			expect(styles).toHaveLength(3);
		});
	}

	it("a style the server no longer has: opens on the default basemap", async () => {
		const styles: string[] = [];
		const realFetch = window.fetch;
		vi.spyOn(window, "fetch").mockImplementation((input, init) => {
			const url = input instanceof Request ? input.url : String(input);
			if (!url.includes("style.json")) return realFetch(input, init);
			styles.push(url);
			return Promise.resolve(
				url.startsWith(STYLE)
					? new Response("Not found", { status: 404 })
					: Response.json({ version: 8, sources: {}, layers: [] })
			);
		});
		const map = createMap({
			config: {
				maptilerKey: "k",
				basemaps: {
					styles: [
						{ id: "a", style: STYLE },
						{ id: "b", style: "https://tiles.test/b/style.json" }
					],
					defaultId: "b"
				}
			}
		});
		map.basemap.select("a");
		const setup = vi.fn(() => () => {});
		map.addPlugin({ id: "p", setup } as unknown as MapPlugin);
		await render(MapView, { map });
		await expect.poll(() => map.ready).toBe(true);
		expect(map.basemap.current).toBe("b");
		expect(map.basemap.failed).toBe(false);
		expect(setup).toHaveBeenCalledTimes(1);
		expect(styles).toHaveLength(2);
	});
});
