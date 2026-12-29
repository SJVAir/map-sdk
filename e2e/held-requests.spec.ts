import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";

/** A server that stops answering while the map opens: the monitors requests are held, not failed. */

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url));

async function answer(route: Route) {
	const name = new URL(route.request().url()).pathname
		.replace(/^\/api\/2\.0\/|\/$/g, "")
		.replaceAll("/", "-");
	await route.fulfill({ contentType: "application/json", body: fixture(name) });
}

async function stubBasemap(page: Page) {
	await page.route(/^https:\/\/api\.maptiler\.com\//, (route) =>
		new URL(route.request().url()).pathname.endsWith("/style.json")
			? route.fulfill({ contentType: "application/json", body: fixture("maptiler-empty-style") })
			: route.fulfill({ status: 204, body: "" })
	);
}

type Demo = Record<
	string,
	{
		ready: boolean;
		basemap: { failed: boolean; current: string; select(id: string): void };
		gl: { queryRenderedFeatures(): Array<{ layer: { id: string } }> };
	}
>;
type DemoWindow = { __mapsdkDemo: Demo };

const drawnMonitors = (page: Page) =>
	page.evaluate(
		() =>
			(window as unknown as DemoWindow).__mapsdkDemo.today.gl
				.queryRenderedFeatures()
				.filter(({ layer }) => layer.id.includes(":monitors:")).length
	);
const livePanel = (page: Page) =>
	page.getByRole("region", { name: "Live map (monitor-map setup)", exact: true });
const tryMonitorsAgain = (page: Page) =>
	livePanel(page)
		.locator(".mapsdk-legend-status", { hasText: "Monitors isn't available" })
		.getByRole("button", { name: "Try again" })
		.click();

test("a held monitors load ends in an error, and Try again brings the markers", async ({
	page
}) => {
	let answering = false;
	await page.clock.install();
	await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
	await page.route("**/api/2.0/monitors/**", async (route) => {
		if (!answering) return;
		await answer(route);
	});
	await stubBasemap(page);
	await page.goto("/");

	const status = page.getByTestId("today-status");
	const panel = page.getByRole("region", { name: "Live map (monitor-map setup)", exact: true });
	const scaleHeading = panel.getByRole("heading", { level: 3, name: /^PM2\.5/ });
	await expect(status).toHaveText("loading");
	await page.clock.fastForward(30_000);
	await expect(status).toHaveText("loading");
	await page.clock.fastForward(16_000);
	await expect(status).toHaveText("error");

	answering = true;
	await panel
		.locator(".mapsdk-legend-status", { hasText: "Monitors isn't available" })
		.getByRole("button", { name: "Try again" })
		.click();
	await expect(status).toHaveText("5 features");
	// The map asks for its metadata again too, at once: without the scale, no marker is drawn. The
	// clock isn't moved on here, and its own next request is 15 s away.
	await expect(scaleHeading).toBeVisible({ timeout: 3000 });
	await expect.poll(() => drawnMonitors(page)).toBeGreaterThan(0);
});

test("markers whose images load slowly, one by one, still answer the pointer", async ({ page }) => {
	// Each image an <img> loads finishes 60 ms after the one before, and the engine's worker gets its
	// icons 300 ms late, as on a slow device. Images added after their markers lost the tile's data.
	await page.route("**/__wait/*", async (route) => {
		await new Promise((done) => setTimeout(done, Number(route.request().url().split("/").pop())));
		await route.fulfill({ body: "" });
	});
	await page.addInitScript(() => {
		const { get, set } = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "onload")!;
		let count = 0;
		Object.defineProperty(HTMLImageElement.prototype, "onload", {
			configurable: true,
			get() {
				return get!.call(this);
			},
			set(listener: (event: Event) => void) {
				const wait = (count++ % 14) * 60;
				set!.call(this, (event: Event) => {
					void fetch(`/__wait/${wait}`).then(() => listener.call(this as HTMLElement, event));
				});
			}
		});
	});
	let release = () => {};
	const held = new Promise<void>((done) => (release = done));
	await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
	await page.route("**/api/2.0/monitors/**", async (route) => {
		await held;
		await answer(route);
	});
	await stubBasemap(page);
	await page.goto("/");
	await page.waitForFunction(
		() => (window as unknown as Partial<DemoWindow>).__mapsdkDemo?.today.ready
	);
	await page.evaluate(() => {
		const { gl } = (window as unknown as DemoWindow).__mapsdkDemo.today;
		const style = (gl as unknown as { style: { getImages(...args: unknown[]): Promise<unknown> } })
			.style;
		const getImages = style.getImages.bind(style);
		style.getImages = async (...args) => {
			const images = await getImages(...args);
			await fetch("/__wait/300");
			return images;
		};
	});
	release();
	await expect(page.getByTestId("today-status")).toHaveText("5 features");
	await expect.poll(() => drawnMonitors(page)).toBeGreaterThan(0);
});

test("after a monitors load that failed at once, Try again brings the menu's headings", async ({
	page
}) => {
	let failing = true;
	await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
	await page.route("**/api/2.0/monitors/**", (route) =>
		failing ? route.fulfill({ status: 503, json: {} }) : answer(route)
	);
	await stubBasemap(page);
	await page.goto("/");

	const status = page.getByTestId("today-status");
	const panel = page.getByRole("region", { name: "Live map (monitor-map setup)", exact: true });
	await expect(status).toHaveText("error");
	failing = false;
	await panel
		.locator(".mapsdk-legend-status", { hasText: "Monitors isn't available" })
		.getByRole("button", { name: "Try again" })
		.click();
	await expect(status).toHaveText("5 features");
	await panel.getByRole("button", { name: "Monitors", exact: true }).click();
	await expect(panel.getByText("Reference-grade")).toBeVisible({ timeout: 3000 });
	await expect(panel.getByText("Low-cost sensors")).toBeVisible();
});

// The demo picks its pollutant before the monitors load, so the markers ask for their scale early.
for (const order of ["just before", "just after"]) {
	test(`requests dropped ${order} Try again don't leave the map without markers`, async ({
		page
	}) => {
		let held: Route[] | null = [];
		await page.clock.install();
		await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
		await page.route("**/api/2.0/monitors/**", async (route) => {
			if (held) held.push(route);
			else await answer(route);
		});
		await stubBasemap(page);
		await page.goto("/");
		const status = page.getByTestId("today-status");
		await expect(status).toHaveText("loading");
		// Held from the 15 s repeat on: these are still going when the store gives up at 45 s.
		await page.clock.fastForward(16_000);
		await page.clock.fastForward(30_000);
		await expect(status).toHaveText("error");

		const routes = held;
		held = null;
		if (order === "just after") await tryMonitorsAgain(page);
		// One the page has given up on is already gone.
		await Promise.all(routes.map((route) => route.abort("connectionreset").catch(() => {})));
		if (order === "just before") await tryMonitorsAgain(page);
		await expect(status).toHaveText("5 features");
		await expect.poll(() => drawnMonitors(page), { timeout: 3000 }).toBeGreaterThan(0);
	});
}

test("a first basemap that can't be loaded says so, and select(current) loads it", async ({
	page
}) => {
	let offline = true;
	await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
	await page.route("**/api/2.0/monitors/**", answer);
	await stubBasemap(page);
	await page.route(/^https:\/\/api\.maptiler\.com\/.*\/style\.json/, (route) =>
		offline ? route.abort("internetdisconnected") : route.fallback()
	);
	await page.goto("/");
	const today = () =>
		page.evaluate(() => {
			const { ready, basemap } = (window as unknown as DemoWindow).__mapsdkDemo.today;
			return { ready, failed: basemap.failed };
		});
	const again = () =>
		page.evaluate(() => {
			const { basemap } = (window as unknown as DemoWindow).__mapsdkDemo.today;
			basemap.select(basemap.current);
		});
	await expect(page.getByTestId("today-status")).toHaveText("5 features");
	await expect.poll(today).toEqual({ ready: false, failed: true });
	// Still offline: it fails again, and can be tried again.
	await again();
	await expect.poll(today).toEqual({ ready: false, failed: true });
	offline = false;
	await again();
	await expect.poll(today).toEqual({ ready: true, failed: false });
	await expect.poll(() => drawnMonitors(page)).toBeGreaterThan(0);
});
