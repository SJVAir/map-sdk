import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type ConsoleMessage, type Locator, type Page } from "@playwright/test";

/**
 * The demo page against stubbed responses: `/api/` answers from `e2e/fixtures/*.json` and
 * MapTiler from a local empty style, so no server or key is needed.
 */

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url));

const PLUME_IMAGE = readFileSync(new URL("./fixtures/methane-plume.png", import.meta.url));

/** `/api/2.0/regions/geojson/?type=county` → `regions-geojson-county`. */
function fixtureName(url: URL): string {
	const path = url.pathname
		.replace(/^\/api\/2\.0\//, "")
		.replace(/\/$/, "")
		.replaceAll("/", "-");
	if (path === "regions-geojson") return `${path}-${url.searchParams.get("type")}`;
	const dataset = url.searchParams.get("dataset");
	return dataset ? `${path}-${dataset}` : path;
}

/**
 * The notices fixture with its times moved so its first notice was scheduled an hour ago: the
 * store drops a notice once its window ends, so fixed dates would go stale.
 */
function shiftNotices(body: Buffer): Buffer {
	const collection = JSON.parse(body.toString()) as {
		features: Array<{ properties: { scheduled_application: string; scheduled_end: string } }>;
	};
	const first = Math.min(
		...collection.features.map((f) => Date.parse(f.properties.scheduled_application))
	);
	const shift = Date.now() - 3_600_000 - first;
	const moved = (at: string) => new Date(Date.parse(at) + shift).toISOString();
	for (const { properties: p } of collection.features) {
		p.scheduled_application = moved(p.scheduled_application);
		p.scheduled_end = moved(p.scheduled_end);
	}
	return Buffer.from(JSON.stringify(collection));
}

/** API paths without a fixture and uncaught page errors; both must stay empty. */
let missing: string[] = [];
let pageErrors: Error[] = [];
/** MapLibre's expression-evaluation warnings, from the page and its workers (tile parsing). */
let expressionWarnings: string[] = [];
/** MapTiler's usage reports answered so far: each map sends one, 2 seconds after it is made. */
let usageReports = 0;

async function stubNetwork(page: Page) {
	await page.route("**/api/**", async (route) => {
		const name = fixtureName(new URL(route.request().url()));
		let body: Buffer;
		try {
			body = fixture(name);
		} catch {
			missing.push(name);
			await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
			return;
		}
		if (name === "pesticides-notices-active") body = shiftNotices(body);
		if (name === "emissions-methane-recent") {
			// The plume images from the page's own origin, as a host behind the server's allowed ones.
			const origin = new URL(page.url()).origin;
			body = Buffer.from(body.toString().replaceAll("http://localhost:8000", origin));
		}
		await route.fulfill({ contentType: "application/json", body });
	});
	// One methane plume image; any other is missing.
	await page.route("**/media/**", (route) =>
		route.request().url().endsWith("/media/methane-plume.png")
			? route.fulfill({ contentType: "image/png", body: PLUME_IMAGE })
			: route.fulfill({ status: 404, body: "" })
	);
	await page.route(/^https:\/\/api\.maptiler\.com\//, async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname.endsWith("/style.json")) {
			await route.fulfill({
				contentType: "application/json",
				body: fixture("maptiler-empty-style")
			});
		} else {
			await route.fulfill({ status: 204, body: "" });
		}
	});
}

const leftMap = (page: Page) => page.getByRole("region", { name: "Date-range map" });
const rightMap = (page: Page) => page.getByRole("region", { name: "Live map", exact: true });
const todayPanel = (page: Page) =>
	page.getByRole("region", { name: "Live map (monitor-map setup)", exact: true });
const todayMap = (page: Page) => page.getByRole("region", { name: "Monitor-map setup map" });
const selectionBox = (page: Page) =>
	page.getByRole("textbox", { name: "Monitors selection (JSON)" });

/** The monitor ids in the fixture, by name. */
const ALPHA = "AIHbqnQjQ0WkZi1a5_gEug";
const BRAVO = "B2_v7UeGR1iInmEDYv25dg";

/** Fixture Alpha's position (`e2e/fixtures/monitors.json`). */
const ALPHA_LNGLAT: [number, number] = [-119.74726, 36.874092];

type DemoMap = "left" | "right" | "today";

/** The parts of the demo's `MapContext`s (`window.__mapsdkDemo`) the card tests use. */
interface DemoContext {
	ready: boolean;
	plugins: Array<{ id: string }>;
	getSelection(id: string): { ids: string[] } | null;
	setSelection(id: string, selection: { kind: "monitors"; ids: string[] } | null): void;
	gl: {
		getCanvas(): HTMLCanvasElement;
		project(at: [number, number]): { x: number; y: number };
		once(type: string, listener: () => void): void;
		jumpTo(options: { center: [number, number]; zoom: number }): void;
	};
}

/** A position on one of the demo's maps, in page coordinates, with the map scrolled into view. */
async function monitorPoint(page: Page, map: DemoMap, lngLat: [number, number]) {
	await page.waitForFunction((m) => {
		const demo = (window as unknown as { __mapsdkDemo?: Record<string, { ready: boolean }> })
			.__mapsdkDemo;
		return demo?.[m]?.ready;
	}, map);
	await page.evaluate((m) => {
		const demo = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> }).__mapsdkDemo;
		demo[m].gl.getCanvas().scrollIntoView({ block: "center" });
	}, map);
	return page.evaluate(
		([m, at]) => {
			const demo = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> })
				.__mapsdkDemo;
			const gl = demo[m].gl;
			const p = gl.project(at);
			const box = gl.getCanvas().getBoundingClientRect();
			return { x: box.left + p.x, y: box.top + p.y };
		},
		[map, lngLat] as const
	);
}

/** Centers `map` on `lngLat` at zoom 14, past clustering, and waits for it to settle. */
async function zoomTo(page: Page, map: DemoMap, lngLat: [number, number]) {
	await monitorPoint(page, map, lngLat);
	await page.evaluate(
		([m, at]) =>
			new Promise<void>((resolve) => {
				const demo = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> })
					.__mapsdkDemo;
				const gl = demo[m].gl;
				gl.once("idle", () => resolve());
				gl.jumpTo({ center: at, zoom: 14 });
			}),
		[map, lngLat] as const
	);
}

async function clickMonitor(page: Page, map: DemoMap, lngLat: [number, number]) {
	const { x, y } = await monitorPoint(page, map, lngLat);
	await page.mouse.move(x, y);
	await page.mouse.click(x, y);
}

/** The Live map's monitors selection ids, or null. */
async function liveSelection(page: Page): Promise<string[] | null> {
	return page.evaluate(() => {
		const demo = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> }).__mapsdkDemo;
		return demo.right.getSelection("monitors")?.ids ?? null;
	});
}

/** The Live map's pinned card for Fixture Alpha. */
const card = (page: Page) => rightMap(page).getByRole("group", { name: /Fixture Alpha/ });

async function openList(map: Locator): Promise<Locator> {
	const button = map.getByRole("button", { name: "List of features on the map" });
	if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
	return map.getByRole("listbox", { name: "Features on the map" });
}

async function load(page: Page) {
	await stubNetwork(page);
	await page.goto("/");
	await expect(leftMap(page).locator("canvas")).toBeVisible();
	// The monitors have loaded once the list shows them.
	const list = await openList(leftMap(page));
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	await expect(page.getByTestId("live-status")).toHaveText("5 features");
	await expect(page.getByTestId("today-status")).toHaveText("5 features");
}

test.beforeEach(async ({ page }) => {
	missing = [];
	pageErrors = [];
	expressionWarnings = [];
	usageReports = 0;
	page.on("requestfinished", (request) => {
		if (new URL(request.url()).pathname === "/metrics") usageReports++;
	});
	page.on("pageerror", (error) => pageErrors.push(error));
	const onConsole = (message: ConsoleMessage) => {
		if (/^Expected value to be of type/.test(message.text())) {
			expressionWarnings.push(message.text());
		}
	};
	page.on("console", onConsole);
	page.on("worker", (worker) => worker.on("console", onConsole));
	await load(page);
});

test.afterEach(() => {
	expect(missing).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test("the plugin layers evaluate without expression warnings", async ({ page }) => {
	// The stubbed basemap has no layers, so any warning comes from the plugins' expressions.
	// Tile parsing runs in workers shortly after the data arrives.
	await page.waitForTimeout(1000);
	expect(expressionWarnings).toEqual([]);
});

test("both maps render a canvas", async ({ page }) => {
	await expect(leftMap(page).locator("canvas")).toBeVisible();
	await expect(rightMap(page).locator("canvas")).toBeVisible();
});

test("credits line is present", async ({ page }) => {
	for (const map of [leftMap(page), rightMap(page), todayMap(page)]) {
		const credits = map.locator(".maplibregl-ctrl-attrib");
		await expect(credits).toHaveCount(1);
		await expect(credits).toContainText("© MapTiler");
		await expect(credits).toContainText("© OpenStreetMap contributors");
	}
	await expect(page.locator("img[src*='logo.svg']")).toHaveCount(0);
});

test("the live map shows the same monitors from the live store", async ({ page }) => {
	const list = await openList(rightMap(page));
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	await expect(list.getByRole("option", { name: /Fixture Bravo/ })).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Live monitors" }).getByRole("combobox", { name: "Pollutant" })
	).toHaveValue("pm25");
	await expect(todayPanel(page).getByRole("combobox", { name: "Pollutant" })).toHaveValue("pm25");
});

test("the monitor-map setup map renders its layers, engine controls and legend", async ({
	page
}) => {
	const map = todayMap(page);
	await expect(map.locator("canvas")).toBeVisible();
	// Engine controls (zoom/compass/locate), not map-sdk's buttons; no selection bar.
	await expect(map.locator(".maplibregl-ctrl-zoom-in")).toBeVisible();
	await expect(map.getByRole("button", { name: /^Clear/ })).toHaveCount(0);
	// Listed: monitors, collocation sites, smoke and the fire groups (hotspots are unlisted).
	const list = await openList(map);
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	await expect(list.getByRole("option", { name: /Fixture Collocation Site/ })).toBeVisible();
	// Legend: top-first (pollutant, then the one fire section, then smoke).
	const headings = todayPanel(page).getByRole("heading", { level: 3 });
	await expect(headings.filter({ hasText: /^Fires/ })).toHaveCount(1);
	const texts = await headings.allTextContents();
	const at = (re: RegExp) => texts.findIndex((t) => re.test(t));
	expect(at(/^PM2\.5/)).toBeLessThan(at(/^Fires/));
	expect(at(/^Fires/)).toBeLessThan(at(/^Smoke/));
});

test("picking a monitor in the left list updates the editor and leaves the right map alone", async ({
	page
}) => {
	const list = await openList(leftMap(page));
	await list.getByRole("option", { name: /Fixture Alpha/ }).click();
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toHaveAttribute(
		"aria-selected",
		"true"
	);
	expect(JSON.parse(await selectionBox(page).inputValue())).toEqual({
		kind: "monitors",
		ids: [ALPHA]
	});
	const rightList = await openList(rightMap(page));
	await expect(rightList.getByRole("option", { name: /Fixture Alpha/ })).toHaveAttribute(
		"aria-selected",
		"false"
	);
	await expect(rightMap(page).locator('[aria-selected="true"]')).toHaveCount(0);
	await expect(rightMap(page).getByRole("button", { name: /^Clear/ })).toHaveCount(0);
});

test("editing the selection JSON selects on the map", async ({ page }) => {
	await selectionBox(page).fill(JSON.stringify({ kind: "monitors", ids: [BRAVO] }));
	const list = await openList(leftMap(page));
	await expect(list.getByRole("option", { name: /Fixture Bravo/ })).toHaveAttribute(
		"aria-selected",
		"true"
	);
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toHaveAttribute(
		"aria-selected",
		"false"
	);
});

test("hide then show keeps the camera and the selection", async ({ page }) => {
	await selectionBox(page).fill(JSON.stringify({ kind: "monitors", ids: [BRAVO] }));
	const camera = page.getByTestId("left-camera");
	const before = await camera.textContent();
	await leftMap(page)
		.getByRole("button", { name: /zoom in/i })
		.click();
	await expect(camera).not.toHaveText(before ?? "");
	const zoomed = await camera.textContent();

	const hide = page.getByRole("checkbox", { name: "Hide map" });
	await hide.check();
	await expect(leftMap(page).locator("canvas")).toHaveCount(0);
	const updates = Number(await camera.getAttribute("data-view-updates"));
	await hide.uncheck();
	await expect(leftMap(page).locator("canvas")).toBeVisible();
	// The rebuilt map reports its view once it loads; only then is the camera its own.
	await expect
		.poll(async () => Number(await camera.getAttribute("data-view-updates")))
		.toBeGreaterThan(updates);

	await expect(camera).toHaveText(zoomed ?? "");
	const list = await openList(leftMap(page));
	await expect(list.getByRole("option", { name: /Fixture Bravo/ })).toHaveAttribute(
		"aria-selected",
		"true"
	);
});

const LAYERS = [
	"Monitors",
	"Region fill",
	"CalHeatScore",
	"Forecast zones",
	"HMS smoke",
	"HMS fire"
];
/**
 * Each legend section's heading: its title, then the units if the scale has any. Counties share
 * the monitors' PM2.5 scale reference, so they share the PM2.5 section.
 */
const LEGEND_SECTIONS = [/^PM2\.5/, /^CalHeatScore/, /^Forecast zones/, /^Smoke/, /^Fires/];

for (const theme of ["light", "dark"] as const) {
	test(`no WCAG 2.2 AA violations in the ${theme} theme`, async ({ page }) => {
		await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
		for (const name of LAYERS.slice(1)) await page.getByRole("checkbox", { name }).check();
		// Every layer has fixture data: wait until each has features and a legend section.
		const panel = page.getByRole("region", { name: "Date-range sources" });
		for (const name of LAYERS) {
			await expect(
				page.getByRole("checkbox", { name: new RegExp(`^${name} \\([1-9]\\d* features\\)$`) })
			).toBeVisible();
		}
		for (const heading of LEGEND_SECTIONS) {
			await expect(panel.getByRole("heading", { level: 3, name: heading })).toBeVisible();
		}
		await expect(panel.getByRole("heading", { level: 3, name: /^PM2\.5/ })).toHaveCount(1);
		await expect(panel.getByRole("heading", { level: 3, name: /^Counties/ })).toHaveCount(0);
		for (const heading of [/^PM2\.5/, /^Fires/, /^Smoke/]) {
			await expect(
				todayPanel(page).getByRole("heading", { level: 3, name: heading })
			).toBeVisible();
		}
		const list = await openList(leftMap(page));
		await list.getByRole("option", { name: /Fixture Alpha/ }).click();
		// A pinned card on the Live map, so the scan covers it.
		await zoomTo(page, "right", ALPHA_LNGLAT);
		await clickMonitor(page, "right", ALPHA_LNGLAT);
		await expect(card(page)).toBeVisible();
		const results = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
			.analyze();
		expect(results.violations).toEqual([]);
	});
}

test("keyboard only: Tab reaches the map, the List button, and the list; Space selects", async ({
	page,
	browserName
}) => {
	// Safari and WebKit skip buttons on Tab unless "Press Tab to highlight each item" is on;
	// Option+Tab moves through every control.
	const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
	// WebKit makes a page error of a request sent just as the page starts to reload, so wait until
	// every map has sent its usage report.
	const maps = await page.locator(".maplibregl-map").count();
	await expect.poll(() => usageReports).toBe(maps);
	// A fresh page (the list closed), driven by keys alone from the top of the document.
	await page.reload();
	const left = leftMap(page);
	await expect(left.locator("canvas")).toBeVisible();

	async function tabUntil(target: Locator, limit = 40) {
		for (let i = 0; i < limit; i++) {
			await page.keyboard.press(tab);
			if (await target.evaluate((el) => el === document.activeElement)) return;
		}
		throw new Error("Tab never reached the target");
	}

	await tabUntil(left.locator("canvas"));
	// The credits' links sit between the canvas and the List button.
	const button = left.getByRole("button", { name: "List of features on the map" });
	await tabUntil(button, 5);
	await page.keyboard.press("Enter");
	const list = left.getByRole("listbox", { name: "Features on the map" });
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	await tabUntil(list, 5);
	await page.keyboard.press("Space");
	await expect(list.getByRole("option", { selected: true })).toHaveCount(1);
	expect(JSON.parse(await selectionBox(page).inputValue())).toMatchObject({ kind: "monitors" });
});

test("keyboard only: monitor-map's focus-revealed List button top right", async ({
	page,
	browserName
}) => {
	const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
	const map = todayMap(page);
	await expect(map.locator("canvas")).toBeVisible();
	await todayPanel(page)
		.getByRole("combobox", { name: "List button corner" })
		.selectOption("top-right");
	await todayPanel(page)
		.getByRole("checkbox", { name: "Show the List button only on keyboard focus" })
		.check();
	const button = map.getByRole("button", { name: "List of features on the map" });
	const width = async () => (await button.boundingBox())?.width ?? 0;
	await expect.poll(width).toBeLessThanOrEqual(1);

	await map.locator("canvas").focus();
	for (let i = 0; i < 15; i++) {
		if (await button.evaluate((el) => el === document.activeElement)) break;
		await page.keyboard.press(tab);
	}
	await expect(button).toBeFocused();
	expect(await width()).toBeGreaterThan(1);
	// Below the engine's zoom/compass/locate-me controls.
	const controls = await map.locator(".maplibregl-ctrl-top-right").boundingBox();
	const box = await button.boundingBox();
	expect(box!.y).toBeGreaterThanOrEqual(controls!.y + controls!.height);

	await page.keyboard.press("Enter");
	const list = map.getByRole("listbox", { name: "Features on the map" });
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	for (let i = 0; i < 5; i++) {
		if (await list.evaluate((el) => el === document.activeElement)) break;
		await page.keyboard.press(tab);
	}
	await expect(list).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(button).toBeFocused();
	expect(await width()).toBeGreaterThan(1);
	await page.keyboard.press(tab);
	await expect(button).not.toBeFocused();
	await expect.poll(width).toBeLessThanOrEqual(1);
});

test.describe("pinned card, touch", () => {
	test.use({ hasTouch: true });

	test("a tap on a monitor pins its card, and it stays", async ({ page }) => {
		await zoomTo(page, "right", ALPHA_LNGLAT);
		const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
		await page.touchscreen.tap(x, y);
		await expect(card(page)).toBeVisible();
		await page.waitForTimeout(500);
		await expect(card(page)).toBeVisible();
	});
});

test("pinned card: a click pins it; a click on empty map closes it", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await expect(card(page)).toBeVisible();
	// 100px left of Alpha, on the canvas, with no monitor there at zoom 14.
	const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
	await page.mouse.click(x - 100, y);
	await expect(card(page)).toHaveCount(0);
});

test("pinned card: Escape closes it", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await expect(card(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(card(page)).toHaveCount(0);
});

test("pinned card: Close closes it and the selection is unchanged", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await expect(card(page)).toBeVisible();
	const selections = () =>
		page.evaluate(() => {
			const right = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> })
				.__mapsdkDemo.right;
			return JSON.stringify(right.plugins.map((p: { id: string }) => right.getSelection(p.id)));
		});
	const before = await selections();
	await card(page).getByRole("button", { name: "Close" }).click();
	await expect(card(page)).toHaveCount(0);
	expect(await selections()).toBe(before);
});

test("pinned card, keyboard: a list row shows it; Tab reaches it; Escape returns to the row", async ({
	page
}) => {
	const list = await openList(rightMap(page));
	await list.focus();
	await page.keyboard.press("Home");
	// Sorted by name, so the first row is Fixture Alpha.
	const rowCard = card(page);
	await expect(rowCard).toBeVisible();
	// The card's first control: the host's Select on the Live map, then Close.
	await page.keyboard.press("Tab");
	await expect(rowCard.getByRole("button", { name: "Select" })).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(rowCard).toHaveCount(0);
	await expect(list).toBeFocused();
});

test("a no-figure county reads Not enough data with its reason", async ({ page }) => {
	await page.getByRole("checkbox", { name: /^Region fill/ }).check();
	const panel = page.getByRole("region", { name: "Date-range sources" });
	// Madera's fixture has no daily summaries, so it has no figure for the range.
	const list = await openList(leftMap(page));
	const row = list.getByRole("option", {
		name: "Madera County, Not enough data, No day in the range had a figure",
		exact: true
	});
	await expect(row).toHaveText(/Not enough data/);
	await expect(row).not.toHaveText(/No day in the range/);
	await row.click();
	const tooltip = leftMap(page).getByRole("tooltip");
	await expect(tooltip).toContainText("Not enough data");
	await expect(tooltip).toContainText("No day in the range had a figure");
	await expect(panel.locator(".mapsdk-legend").getByText("Not enough data")).toBeVisible();
	await expect(
		panel.locator(".mapsdk-legend").getByText("µg/m³ · Average of the range's daily means")
	).toBeVisible();
	// Kings has 1 of the default range's 7 days, under the demo's half; Fresno has 4.
	await expect(
		list.getByRole("option", {
			name: "Kings County, Not enough data, Only 1 of 7 days had a figure",
			exact: true
		})
	).toBeVisible();
	await expect(list.getByRole("option", { name: /^Fresno County, 8\.2 / })).toBeVisible();
});

test("the monitor-map setup map doesn't pin on click", async ({ page }) => {
	await zoomTo(page, "today", ALPHA_LNGLAT);
	await clickMonitor(page, "today", ALPHA_LNGLAT);
	await expect(todayMap(page).getByRole("group", { name: /Fixture Alpha/ })).toHaveCount(0);
});

test("modifier: a plain click pins and selects nothing", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await expect(card(page)).toBeVisible();
	expect(await liveSelection(page)).toBeNull();
});

test("modifier: Shift-click selects, Shift-click again removes", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
	await page.keyboard.down("Shift");
	await page.mouse.click(x, y);
	await page.keyboard.up("Shift");
	await expect.poll(() => liveSelection(page)).toEqual([ALPHA]);
	await page.keyboard.down("Shift");
	await page.mouse.click(x, y);
	await page.keyboard.up("Shift");
	await expect.poll(() => liveSelection(page)).toBeNull();
});

test("modifier: the card's Select and Remove", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await card(page).getByRole("button", { name: "Select" }).click();
	await expect.poll(() => liveSelection(page)).toEqual([ALPHA]);
	await card(page).getByRole("button", { name: "Remove" }).click();
	await expect.poll(() => liveSelection(page)).toBeNull();
	await expect(card(page)).toBeVisible();
});

test.describe("modifier, touch", () => {
	test.use({ hasTouch: true });

	test("a tap pins only; the card's Select selects", async ({ page }) => {
		await zoomTo(page, "right", ALPHA_LNGLAT);
		const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
		await page.touchscreen.tap(x, y);
		await expect(card(page)).toBeVisible();
		expect(await liveSelection(page)).toBeNull();
		await card(page).getByRole("button", { name: "Select" }).tap();
		await expect.poll(() => liveSelection(page)).toEqual([ALPHA]);
	});
});

test("a pick past the cap is refused with an announced message", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await page.evaluate(() => {
		const demo = (window as unknown as { __mapsdkDemo: Record<string, DemoContext> }).__mapsdkDemo;
		demo.right.setSelection("monitors", { kind: "monitors", ids: ["x1", "x2", "x3"] });
	});
	const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
	await page.keyboard.down("Shift");
	await page.mouse.click(x, y);
	await page.keyboard.up("Shift");
	await expect(
		rightMap(page).getByRole("status").filter({ hasText: "Up to 3 monitors" })
	).toBeVisible();
	expect(await liveSelection(page)).toEqual(["x1", "x2", "x3"]);
});

/** "Your location" in the demo's focus choices: just east of Alpha. */
const NEAR_ALPHA: [number, number] = [ALPHA_LNGLAT[0] + 0.012, ALPHA_LNGLAT[1]];
const focusSelect = (page: Page) => page.locator("#right-focus");

test("focus point: a list row named by its label alone", async ({ page }) => {
	await focusSelect(page).selectOption("location");
	await zoomTo(page, "right", NEAR_ALPHA);
	await openList(rightMap(page));
	await expect(
		rightMap(page).getByRole("option", { name: "Your location", exact: true })
	).toBeVisible();
});

test("focus point: clicking the ring pins a card with its label alone", async ({ page }) => {
	await focusSelect(page).selectOption("location");
	await zoomTo(page, "right", NEAR_ALPHA);
	const { x, y } = await monitorPoint(page, "right", NEAR_ALPHA);
	// On the ring (13px radius), off the center.
	await page.mouse.move(x + 14, y);
	await page.mouse.click(x + 14, y);
	const pinCard = rightMap(page).getByRole("group", { name: "Your location" });
	await expect(pinCard).toBeVisible();
	await expect(pinCard).not.toContainText("No level");
	// Never selectable, so no host Select button.
	await expect(pinCard.getByRole("button", { name: "Select" })).toHaveCount(0);
});

test("focus point: a monitor on it takes the click", async ({ page }) => {
	await focusSelect(page).selectOption("at-monitor");
	await zoomTo(page, "right", ALPHA_LNGLAT);
	await clickMonitor(page, "right", ALPHA_LNGLAT);
	await expect(card(page)).toBeVisible();
	await expect(rightMap(page).getByRole("group", { name: "Lincoln Elementary" })).toHaveCount(0);
});

test("focus area: an area isn't listed", async ({ page }) => {
	await focusSelect(page).selectOption("county");
	await openList(rightMap(page));
	await expect(rightMap(page).getByRole("option", { name: /Fresno County/ })).toHaveCount(0);
	await expect(rightMap(page).getByRole("option", { name: /Places/ })).toHaveCount(0);
});

test("focus point: clearing the focus closes its card", async ({ page }) => {
	await focusSelect(page).selectOption("location");
	await zoomTo(page, "right", NEAR_ALPHA);
	const { x, y } = await monitorPoint(page, "right", NEAR_ALPHA);
	await page.mouse.move(x + 14, y);
	await page.mouse.click(x + 14, y);
	const pinCard = rightMap(page).getByRole("group", { name: "Your location" });
	await expect(pinCard).toBeVisible();
	await focusSelect(page).selectOption("none");
	await expect(pinCard).toHaveCount(0);
});

/** The fixture's Lincoln Elementary (`e2e/fixtures/pesticides-locations.json`): west of Alpha. */
const SCHOOL: [number, number] = [-119.75926, 36.874092];
const schoolsToggle = (page: Page) =>
	page.getByRole("checkbox", { name: "Schools and child care" });

test("schools: a site is listed with its type", async ({ page }) => {
	await schoolsToggle(page).check();
	await zoomTo(page, "right", SCHOOL);
	await openList(rightMap(page));
	await expect(
		rightMap(page).getByRole("option", { name: "Lincoln Elementary, Public school", exact: true })
	).toBeVisible();
});

test("schools: a site's card shows its lines, and featureclick carries external_id", async ({
	page
}) => {
	await schoolsToggle(page).check();
	await zoomTo(page, "right", SCHOOL);
	await clickMonitor(page, "right", SCHOOL);
	const schoolCard = rightMap(page).getByRole("group", { name: /Lincoln Elementary/ });
	await expect(schoolCard).toBeVisible();
	await expect(schoolCard).toContainText("Public school");
	await expect(schoolCard).toContainText("District: Fresno Unified");
	await expect(schoolCard.getByRole("button", { name: "Select" })).toHaveCount(0);
	const clicked = await page.evaluate(() => {
		const demo = (window as unknown as { __mapsdkDemo: { lastClick: unknown } }).__mapsdkDemo;
		return demo.lastClick as { pluginId: string; properties?: Record<string, unknown> } | null;
	});
	expect(clicked?.pluginId).toBe("schools");
	expect(clicked?.properties).toMatchObject({
		source: "cde-public",
		external_id: "10621666100001"
	});
});

test("schools: a focus point on a school is listed once", async ({ page }) => {
	await schoolsToggle(page).check();
	await focusSelect(page).selectOption("school");
	await zoomTo(page, "right", SCHOOL);
	await openList(rightMap(page));
	await expect(
		rightMap(page).getByRole("option", { name: "Lincoln Elementary, Public school", exact: true })
	).toBeVisible();
	await expect(
		rightMap(page).getByRole("option", { name: "Lincoln Elementary", exact: true })
	).toHaveCount(0);
});

test("schools: the legend has a School row and a Child care row", async ({ page }) => {
	await schoolsToggle(page).check();
	const legend = page.getByRole("list", { name: "Schools and child care" });
	await expect(legend.getByRole("listitem")).toHaveText(["School", "Child care"]);
});

// The options toolbar on the monitor-map setup map (wide: the map spans the page at 1280px).
const optionsTrigger = (page: Page, name: string) =>
	todayMap(page).getByRole("button", { name, exact: true });

test("toolbar: Fire & Smoke off at a still view takes smoke and fire out of the list", async ({
	page
}) => {
	const map = todayMap(page);
	const list = await openList(map);
	await expect(list.getByRole("option", { name: /^Smoke/ }).first()).toBeVisible();
	await optionsTrigger(page, "Layers").click();
	await map.getByRole("checkbox", { name: "Fire & Smoke" }).uncheck();
	await expect(list.getByRole("option", { name: /^Smoke/ })).toHaveCount(0);
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
});

test("toolbar: a basemap goes to its default variant, and Theme lists its variants", async ({
	page
}) => {
	const map = todayMap(page);
	await optionsTrigger(page, "Settings").click();
	await map.getByRole("combobox", { name: "Map Style" }).selectOption({ label: "Outdoor" });
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as unknown as { __mapsdkDemo: { today: { basemap: { current: string } } } })
						.__mapsdkDemo.today.basemap.current
			)
		)
		.toMatch(/^outdoor-v\d+$/);
	await expect(map.getByRole("radio", { name: "Dark" })).toBeVisible();
});

test("toolbar: Monitors' rows filter the map's monitors", async ({ page }) => {
	const map = todayMap(page);
	const list = await openList(map);
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
	await optionsTrigger(page, "Monitors").click();
	// The fixture's types span both groups: monitor-map's two select-all headings.
	await map.getByRole("checkbox", { name: "Reference-grade" }).uncheck();
	await map.getByRole("checkbox", { name: "Low-cost sensors" }).uncheck();
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toHaveCount(0);
});

test("toolbar: Marker Clusters has a switch per layer, and Monitors' turns its clusters off", async ({
	page
}) => {
	const map = todayMap(page);
	const monitorClusterLayers = () =>
		page.evaluate(() => {
			const today = (window as unknown as { __mapsdkDemo: { today: { gl: unknown } } }).__mapsdkDemo
				.today;
			const gl = today.gl as { getStyle(): { layers: Array<{ id: string }> } } | null;
			return (gl?.getStyle().layers ?? []).filter((l) => /:monitors:cluster-/.test(l.id)).length;
		});
	await expect.poll(monitorClusterLayers).toBeGreaterThan(0);
	await optionsTrigger(page, "Settings").click();
	const toggle = map.getByRole("button", { name: "Marker Clusters choices" });
	await expect(toggle).toHaveAttribute("aria-expanded", "true");
	await expect(map.getByRole("checkbox", { name: "Pesticide Sprays" }).last()).toBeChecked();
	await map.getByRole("checkbox", { name: "Monitors", exact: true }).uncheck();
	await expect.poll(monitorClusterLayers).toBe(0);
	await expect(map.getByRole("checkbox", { name: "Marker Clusters" })).toBeChecked({
		indeterminate: true
	});
	await toggle.click();
	await expect(map.getByRole("checkbox", { name: "Monitors", exact: true })).toHaveCount(0);
});

test("modifier: Shift-click marks without opening the card", async ({ page }) => {
	await zoomTo(page, "right", ALPHA_LNGLAT);
	const { x, y } = await monitorPoint(page, "right", ALPHA_LNGLAT);
	await page.keyboard.down("Shift");
	await page.mouse.click(x, y);
	await page.keyboard.up("Shift");
	await expect.poll(() => liveSelection(page)).toEqual([ALPHA]);
	await expect(card(page)).toHaveCount(0);
});

test("toolbar: a narrow window gets the options button and the Map Options panel", async ({
	page
}) => {
	await page.setViewportSize({ width: 500, height: 900 });
	const map = todayMap(page);
	const open = map.getByRole("button", { name: "Open map options" });
	await open.scrollIntoViewIfNeeded();
	await expect(open).toBeVisible();
	await open.click();
	await expect(map.getByText("Map Options", { exact: true })).toBeVisible();
	await map.getByRole("button", { name: "Close map options" }).click();
	await expect(open).toBeFocused();
});

test.describe("toolbar on touch", () => {
	test.use({ hasTouch: true });

	test("a tap opens a dropdown, and another tap closes it", async ({ page }) => {
		const trigger = optionsTrigger(page, "Layers");
		await trigger.tap();
		await expect(trigger).toHaveAttribute("aria-expanded", "true");
		await trigger.tap();
		await expect(trigger).toHaveAttribute("aria-expanded", "false");
	});
});

test.describe("phone", () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test("the credits start folded, one tap away", async ({ page }) => {
		const map = todayMap(page);
		const credits = map.locator(".maplibregl-ctrl-attrib");
		await credits.scrollIntoViewIfNeeded();
		await expect(credits).toHaveClass(/maplibregl-compact/);
		await expect(credits).not.toHaveClass(/maplibregl-compact-show/);
		await credits.getByLabel("Toggle attribution").click();
		await expect(credits).toHaveClass(/maplibregl-compact-show/);
		await expect(credits).toContainText("© MapTiler");
	});
});

test.describe("pesticide map", () => {
	const MILE_LNG = 1 / 55.4;
	const MILE_LAT = 1 / 69;
	const ORIGIN: [number, number] = [-120.1, 36.45];
	/** The middle of township (row, col) of the demo's mock grid. */
	const township = (r: number, c: number): [number, number] => [
		ORIGIN[0] + (c * 6 + 3) * MILE_LNG,
		ORIGIN[1] + (r * 6 + 3) * MILE_LAT
	];

	interface Pesticides {
		map: DemoContext & {
			focusFeature(refKey: string, pluginId: string): void;
		};
		lens: { center: string | null; pinned: boolean };
		noticeTotal: number;
	}

	async function ready(page: Page) {
		await page.waitForFunction(() => {
			const p = (window as unknown as { __mapsdkDemo?: { pesticides?: Pesticides } }).__mapsdkDemo
				?.pesticides;
			return p?.map.ready;
		});
		await page.evaluate(() => {
			const p = (window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
				.pesticides;
			p.map.gl.getCanvas().scrollIntoView({ block: "center" });
		});
	}

	async function jump(page: Page, center: [number, number], zoom: number) {
		await page.evaluate(
			([at, z]) =>
				new Promise<void>((resolve) => {
					const p = (window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
						.pesticides;
					p.map.gl.once("idle", () => resolve());
					p.map.gl.jumpTo({ center: at, zoom: z });
				}),
			[center, zoom] as const
		);
	}

	async function pagePoint(page: Page, lngLat: [number, number]) {
		return page.evaluate((at) => {
			const p = (window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
				.pesticides;
			const pt = p.map.gl.project(at);
			const box = p.map.gl.getCanvas().getBoundingClientRect();
			return { x: box.left + pt.x, y: box.top + pt.y };
		}, lngLat);
	}

	/** The plugin ids drawn at a map point. */
	async function drawnAt(page: Page, lngLat: [number, number]) {
		return page.evaluate((at) => {
			const p = (window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
				.pesticides;
			const gl = p.map.gl as unknown as {
				project(a: [number, number]): { x: number; y: number };
				queryRenderedFeatures(pt: [number, number]): Array<{ layer: { id: string } }>;
			};
			const pt = gl.project(at);
			return [
				...new Set(gl.queryRenderedFeatures([pt.x, pt.y]).map((f) => f.layer.id.split(":")[1]))
			];
		}, lngLat);
	}

	test("townships below 11, sections from 11", async ({ page }) => {
		await ready(page);
		const at = township(2, 3);
		await jump(page, at, 10);
		expect(await drawnAt(page, at)).toContain("townships");
		expect(await drawnAt(page, at)).not.toContain("sections");
		await jump(page, at, 11.5);
		expect(await drawnAt(page, at)).toContain("sections");
		expect(await drawnAt(page, at)).not.toContain("townships");
	});

	test("hover raises the lens and moving recentres it", async ({ page }) => {
		await ready(page);
		await jump(page, township(2, 3), 9.5);
		const a = await pagePoint(page, township(2, 3));
		await page.mouse.move(a.x, a.y);
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
							.pesticides.lens.center
				)
			)
			.toBe("feature:T2-3");
		const b = await pagePoint(page, township(2, 4));
		await page.mouse.move(b.x, b.y, { steps: 4 });
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
							.pesticides.lens.center
				)
			)
			.toBe("feature:T2-4");
	});

	test("Show square miles pins the lens; Esc releases it", async ({ page }) => {
		await ready(page);
		await jump(page, township(2, 3), 9.5);
		await page.evaluate(() =>
			(
				window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }
			).__mapsdkDemo.pesticides.map.focusFeature("feature:T2-3", "townships")
		);
		const card = page.getByRole("group", { name: "Township T2-3" });
		await card.getByRole("button", { name: "Show square miles" }).click();
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
							.pesticides.lens.pinned
				)
			)
			.toBe(true);
		expect(
			await page.evaluate(
				() =>
					(window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
						.pesticides.lens.center
			)
		).toBe("feature:T2-3");
		await page.keyboard.press("Escape");
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
							.pesticides.lens.pinned
				)
			)
			.toBe(false);
	});

	test("notice counts and the cluster sum", async ({ page }) => {
		await ready(page);
		await jump(page, township(3, 3), 7);
		const { sum, total, hasCountLayer } = await page.evaluate(() => {
			const p = (window as unknown as { __mapsdkDemo: { pesticides: Pesticides } }).__mapsdkDemo
				.pesticides;
			const gl = p.map.gl as unknown as {
				getLayer(id: string): unknown;
				queryRenderedFeatures(options?: { layers: string[] }): Array<{
					layer: { id: string };
					properties: Record<string, unknown>;
				}>;
				getStyle(): { layers: Array<{ id: string }> };
			};
			const ids = gl.getStyle().layers.map((l) => l.id);
			const clusters = ids.filter((id) => id.endsWith(":notices:clusters"));
			const points = ids.filter((id) => id.endsWith(":notices:points"));
			const features = gl.queryRenderedFeatures({ layers: [...clusters, ...points] });
			const sum = features.reduce(
				(n, f) =>
					n +
					Number(
						f.layer.id.endsWith(":clusters") ? f.properties["mapsdk:count"] : f.properties.count
					),
				0
			);
			return {
				sum,
				total: p.noticeTotal,
				hasCountLayer: ids.some((id) => id.endsWith(":notices:count"))
			};
		});
		expect(hasCountLayer).toBe(true);
		expect(total).toBeGreaterThan(0);
		expect(sum).toBe(total);
	});
});

test("Weather Stations: the setup map's row shows the chosen reading", async ({ page }) => {
	const map = todayMap(page);
	const list = await openList(map);
	await optionsTrigger(page, "Layers").click();
	await map.getByRole("checkbox", { name: "Weather Stations" }).check();
	const legend = todayPanel(page);
	await expect(legend.getByRole("heading", { level: 3, name: /^Temperature/ })).toBeVisible();
	await expect(legend.getByText(/Measured 2 m above irrigated grass/)).toBeVisible();
	await map.getByRole("radio", { name: "Wind" }).check();
	await expect(legend.getByRole("heading", { level: 3, name: /^Wind Speed/ })).toBeVisible();
	await expect(legend.getByText("Arrows point the way the wind is blowing.")).toBeVisible();
	await expect(list.getByRole("option", { name: /Fixture Weather North/ })).toBeVisible();
	await expect(list.getByRole("option", { name: /Fixture Weather South/ })).toBeVisible();
	expect(missing).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(expressionWarnings).toEqual([]);
});

test.describe("Weather Stations on a phone", () => {
	test.use({ viewport: { width: 375, height: 700 } });

	test("the wind legend's blocks fit a phone", async ({ page }) => {
		const map = todayMap(page);
		const open = map.getByRole("button", { name: "Open map options" });
		await open.scrollIntoViewIfNeeded();
		await open.click();
		await map.getByRole("button", { name: "Layers", exact: true }).click();
		await map.getByRole("checkbox", { name: "Weather Stations" }).check();
		await map.getByRole("radio", { name: "Wind" }).check();
		await map.getByRole("button", { name: "Close map options" }).click();
		const section = todayPanel(page)
			.getByRole("heading", { level: 3, name: /^Wind Speed/ })
			.locator("xpath=..");
		await expect(section).toBeVisible();
		const fits = await section.evaluate((el) => el.scrollWidth <= el.clientWidth);
		expect(fits).toBe(true);
	});
});

/** The fixture's sections (`e2e/fixtures/pesticides-notices-active.json`): two notices, then one. */
const SPRAY_PAIR: [number, number] = [-119.986016, 36.1888215];
const SPRAY_SINGLE: [number, number] = [-119.62, 36.55];

test("Pesticide Sprays: the row shows the badges and the card; off removes them", async ({
	page
}) => {
	const map = todayMap(page);
	await optionsTrigger(page, "Layers").click();
	const row = map.getByRole("checkbox", { name: "Pesticide Sprays" });
	await row.check();
	const legend = todayPanel(page);
	await expect(legend.getByRole("heading", { level: 3, name: /^Pesticide Sprays/ })).toBeVisible();
	await expect(legend.getByText("Numbered: how many notices")).toBeVisible();
	await zoomTo(page, "today", SPRAY_PAIR);
	const list = await openList(map);
	const pair = list.getByRole("option", {
		name: /^2 spray notices, MDM-T20S-R18E-14, Fresno County/
	});
	await expect(pair).toBeVisible();
	await zoomTo(page, "today", SPRAY_SINGLE);
	const { x, y } = await monitorPoint(page, "today", SPRAY_SINGLE);
	await page.mouse.move(x, y);
	const tooltip = map.getByRole("tooltip");
	await expect(tooltip).toContainText("Spray notice");
	await expect(tooltip).toContainText("Upcoming");
	await expect(tooltip).toContainText("Section MDM-T16S-R22E-03");
	// Only the fixture has this product (the demo's samples differ): the store's notices are shown.
	await expect(tooltip).toContainText("Product AGRI-MEK SC");
	// The card's foot is the source only; the explainer is in the legend.
	await expect(tooltip).toContainText("Source:");
	await expect(tooltip).not.toContainText("plan, not proof");
	await expect(legend).toContainText("It is a plan, not proof that spraying happened");
	await page.mouse.move(x + 200, y + 200);
	// Opening the list closed the Layers menu.
	if (!(await row.isVisible())) await optionsTrigger(page, "Layers").click();
	await row.uncheck();
	await expect(legend.getByRole("heading", { level: 3, name: /^Pesticide Sprays/ })).toHaveCount(0);
	await expect(list.getByRole("option", { name: /spray notice/ })).toHaveCount(0);
	expect(expressionWarnings).toEqual([]);
});

/**
 * The made-up sources in `e2e/fixtures/emissions-methane-recent.json`: this one has an image, one
 * has none, and one has an image that is missing.
 */
const METHANE_PLUME: [number, number] = [-119.41, 35.42];
const EXPLORER_LINK = "See this area in the explorer";

test("Methane Plumes: the row shows the plumes, the card and the popup; off removes them", async ({
	page
}) => {
	const map = todayMap(page);
	const legend = todayPanel(page);
	const heading = legend.getByRole("heading", { level: 3, name: /^Methane Plumes/ });
	const credit = map.getByRole("link", { name: "Data by Carbon Mapper®" });
	await optionsTrigger(page, "Layers").click();
	const row = map.getByRole("checkbox", { name: "Methane Plumes" });
	await expect(row).not.toBeChecked();
	await expect(heading).toHaveCount(0);

	await row.check();
	await expect(heading).toBeVisible();
	await expect(legend.getByText("Newest plume from each source")).toBeVisible();
	await expect(legend.getByText("No plume image")).toBeVisible();
	await expect(legend.getByText("Plumes seen in the last 12 months")).toBeVisible();
	await expect(credit).toHaveAttribute("href", "https://carbonmapper.org/");

	const list = await openList(map);
	const rows = list.getByRole("option", { name: /methane source/ });
	await zoomTo(page, "today", METHANE_PLUME);
	await expect(rows).toHaveCount(1);
	await expect(rows).toHaveAccessibleName(/^Oil & gas methane source, Kern County/);
	await map.getByRole("button", { name: "List of features on the map" }).click();

	const { x, y } = await monitorPoint(page, "today", METHANE_PLUME);
	await page.mouse.move(x, y);
	const tooltip = map.getByRole("tooltip");
	await expect(tooltip).toContainText("1,490 ± 142 kg/h");
	await expect(tooltip).toContainText("85 ± 11 kg/h");
	await expect(tooltip).toContainText("Sep 13, 2026");
	await expect(tooltip).not.toContainText(EXPLORER_LINK);

	await page.mouse.click(x, y);
	const popup = map.locator(".maplibregl-popup");
	await expect(popup.getByRole("link", { name: EXPLORER_LINK })).toHaveAttribute(
		"href",
		"https://www.sjvair.com/tools/emissions/near/methane/?radius=1&lat=35.42&lng=-119.41"
	);
	// The pointer hasn't moved: the hover card gives way to the popup, until it is closed.
	await expect(tooltip).toHaveCount(0);
	await popup.getByRole("button", { name: "Close popup" }).click();
	await expect(popup).toHaveCount(0);
	const again = await monitorPoint(page, "today", METHANE_PLUME);
	await page.mouse.move(again.x, again.y);
	await expect(tooltip).toContainText("1,490 ± 142 kg/h");
	await page.mouse.click(again.x, again.y);
	await expect(popup).toBeVisible();

	if (!(await row.isVisible())) await optionsTrigger(page, "Layers").click();
	await row.uncheck();
	await expect(heading).toHaveCount(0);
	await expect(popup).toHaveCount(0);
	await expect(credit).toHaveCount(0);
	expect(expressionWarnings).toEqual([]);
});

test("Methane Plumes: a server without them says so, and nothing else changes", async ({
	page
}) => {
	await page.route("**/api/2.0/emissions/**", (route) =>
		route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
	);
	const map = todayMap(page);
	await optionsTrigger(page, "Layers").click();
	await map.getByRole("checkbox", { name: "Methane Plumes" }).check();
	await expect(todayPanel(page).getByText("Methane plumes couldn't be loaded.")).toBeVisible();
	await expect(map.getByRole("link", { name: "Data by Carbon Mapper®" })).toHaveCount(0);
	const list = await openList(map);
	await expect(list.getByRole("option", { name: /Fixture Alpha/ })).toBeVisible();
});

test("Methane Plumes: the popup follows a dark theme, and gets its link when the meta arrives", async ({
	page
}) => {
	let answer = () => {};
	const held = new Promise<void>((resolve) => (answer = resolve));
	await page.route("**/api/2.0/emissions/meta/**", async (route) => {
		await held;
		await route.fallback();
	});
	await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
	const map = todayMap(page);
	await optionsTrigger(page, "Layers").click();
	await map.getByRole("checkbox", { name: "Methane Plumes" }).check();
	const list = await openList(map);
	await zoomTo(page, "today", METHANE_PLUME);
	await expect(list.getByRole("option", { name: /methane source/ })).toHaveCount(1);
	await map.getByRole("button", { name: "List of features on the map" }).click();
	await clickMonitor(page, "today", METHANE_PLUME);

	const popup = map.locator(".maplibregl-popup");
	const link = popup.getByRole("link", { name: EXPLORER_LINK });
	await expect(popup).toContainText("1,490 ± 142 kg/h");
	await expect(link).toHaveCount(0);
	answer();
	await expect(link).toBeVisible();
	// Measured here: axe leaves text over the map's canvas undecided.
	const contrasts = await popup.locator(".maplibregl-popup-content").evaluate((content) => {
		const paint = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
		const luminance = (color: string) => {
			paint.fillStyle = color;
			paint.fillRect(0, 0, 1, 1);
			const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((byte) => {
				const c = byte / 255;
				return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const back = luminance(getComputedStyle(content).backgroundColor);
		return [...content.querySelectorAll("*")]
			.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
			.map((el) => {
				const text = luminance(getComputedStyle(el).color);
				return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
			});
	});
	expect(contrasts.length).toBeGreaterThan(10);
	expect(Math.min(...contrasts)).toBeGreaterThan(4.5);
});
