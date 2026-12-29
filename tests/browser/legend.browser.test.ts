import { createRawSnippet } from "svelte";
import { afterEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { render } from "vitest-browser-svelte";
import { page, userEvent } from "vitest/browser";
import axe from "axe-core";
import type { MapContext } from "../../src/lib/core/create-map.svelte.js";
import type { MapPlugin } from "../../src/lib/core/plugin.js";
import { createDefaultFormat } from "../../src/lib/data/format.js";
import { defaultMessages } from "../../src/lib/data/messages.js";
import Legend from "../../src/lib/ui/Legend.svelte";
import { pm25Scale, smokeScale, temperatureScale } from "../fixtures/scales.js";

function fakeMap(plugins: Array<Pick<MapPlugin, "id" | "legend" | "label">>): MapContext {
	return { plugins, messages: defaultMessages, format: createDefaultFormat() } as never;
}

const map = fakeMap([
	{
		id: "points",
		legend: () => ({ pluginId: "points", title: "PM2.5", units: "µg/m³", scale: pm25Scale })
	},
	{
		id: "shapes",
		legend: () => ({ pluginId: "shapes", title: "Smoke", units: "", scale: smokeScale })
	},
	{
		id: "loading",
		label: "Wildfires",
		legend: () => ({ pluginId: "loading", status: { state: "loading" } })
	}
]);

const THEMES = {
	light: { background: "oklch(1 0 0)", foreground: "oklch(0.145 0 0)" },
	dark: { background: "oklch(0.145 0 0)", foreground: "oklch(0.985 0 0)" }
};

afterEach(() => {
	document.documentElement.removeAttribute("style");
});

function applyTheme(name: keyof typeof THEMES) {
	const { background, foreground } = THEMES[name];
	document.documentElement.style.setProperty("--background", background);
	document.documentElement.style.setProperty("--foreground", foreground);
	document.documentElement.style.setProperty("--border", foreground);
	document.documentElement.style.setProperty("--muted-foreground", foreground);
}

/** Any CSS color to sRGB channels, through a canvas. */
function rgb(css: string): [number, number, number] {
	const ctx = document.createElement("canvas").getContext("2d")!;
	ctx.fillStyle = css;
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
	return [r, g, b];
}

function luminance([r, g, b]: [number, number, number]): number {
	const lin = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

describe("Legend", () => {
	it("is a labelled region with a section per plugin that has a scale", async () => {
		applyTheme("light");
		render(Legend, { map });
		const region = page.getByRole("region", { name: "Legend" });
		await expect.element(region).toBeVisible();
		await expect.element(page.getByRole("heading", { name: "PM2.5 (µg/m³)" })).toBeVisible();
		await expect.element(page.getByRole("heading", { name: "Smoke" })).toBeVisible();
		expect(document.querySelectorAll(".mapsdk-legend-section")).toHaveLength(2);
	});

	it("a unit line replaces the (units) suffix; the note renders at the section's foot", async () => {
		applyTheme("light");
		const note = createRawSnippet(() => ({
			render: () => '<p>About this data <a href="#about">More</a></p>'
		}));
		render(Legend, {
			map: fakeMap([
				{
					id: "townships",
					legend: () => ({
						pluginId: "townships",
						title: "Pesticide use",
						units: "lbs",
						scale: pm25Scale,
						noFigure: true,
						unitsLine: "lbs per township",
						note
					})
				}
			])
		});
		await expect.element(page.getByRole("heading", { name: "Pesticide use" })).toBeVisible();
		const units = document.querySelector(".mapsdk-legend-units")!;
		expect(units.textContent).toBe("lbs per township");
		expect(document.querySelector("h3")!.textContent).not.toContain("(lbs)");
		const foot = document.querySelector(".mapsdk-legend-note")!;
		expect(foot.textContent).toContain("About this data");
		const noData = document.querySelector(".mapsdk-legend-nofigure")!;
		expect(noData.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		await expect.element(page.getByRole("link", { name: "More" })).toBeVisible();
		const results = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(results.violations).toEqual([]);
	});

	it("without a unit line the title keeps (units)", async () => {
		applyTheme("light");
		render(Legend, { map });
		await expect.element(page.getByRole("heading", { name: "PM2.5 (µg/m³)" })).toBeVisible();
		expect(document.querySelector(".mapsdk-legend-units")).toBeNull();
		expect(document.querySelector(".mapsdk-legend-note")).toBeNull();
	});

	it("shows every level's label next to its swatch", async () => {
		applyTheme("light");
		render(Legend, { map });
		for (const { label } of pm25Scale.levels) {
			const text = page.getByText(label, { exact: true });
			await expect.element(text).toBeVisible();
			expect(text.element().closest("li")!.querySelector(".mapsdk-legend-swatch")).not.toBeNull();
		}
		// A blocks legend is one bar with the labels under it, not chips.
		for (const { label } of smokeScale.levels) {
			await expect.element(page.getByText(label, { exact: true })).toBeVisible();
		}
		const ticks = [...document.querySelectorAll(".mapsdk-legend-ticks span")].map(
			(el) => el.textContent
		);
		expect(ticks).toEqual(["0", "9", "35", "55", "125", "225"]);
	});

	it("gives a range scale's blocks the visually hidden threshold text, none for categories", async () => {
		const blocks = fakeMap([
			{
				id: "points",
				legend: () => ({
					pluginId: "points",
					title: "PM2.5",
					units: "µg/m³",
					scale: pm25Scale,
					display: "blocks"
				})
			}
		]);
		render(Legend, { map: blocks });
		const items = [...document.querySelectorAll(".mapsdk-legend-block-labels li")];
		expect(items[0].textContent!.replace(/\s+/g, " ").trim()).toBe("Good from 0");
		expect(items[1].textContent!.replace(/\s+/g, " ").trim()).toBe("Moderate from 9");
		const hidden = items[1].querySelector<HTMLElement>(".mapsdk-legend-threshold")!;
		expect(hidden.getBoundingClientRect().width).toBeLessThanOrEqual(1);
	});

	it("legendThresholds false: block rows show the label alone; otherwise unchanged", async () => {
		const blocks = (thresholds?: false) =>
			fakeMap([
				{
					id: "shapes",
					legend: () => ({
						pluginId: "shapes",
						title: "PM2.5",
						units: "",
						scale: pm25Scale,
						display: "blocks",
						...(thresholds === false && { thresholds })
					})
				}
			]);
		const rows = () =>
			[...document.querySelectorAll(".mapsdk-legend-block-labels li")].map((li) =>
				li.textContent!.replace(/\s+/g, " ").trim()
			);
		const view = await render(Legend, { map: blocks(false) });
		expect(rows()[1]).toBe("Moderate");
		expect(document.querySelector(".mapsdk-legend-threshold")).toBeNull();
		expect(rows().some((t) => t.includes("from"))).toBe(false);
		await view.unmount();
		render(Legend, { map: blocks() });
		expect(rows()[1]).toBe("Moderate from 9");
	});

	it("leaves the threshold text out of a category scale's blocks", async () => {
		render(Legend, { map });
		const smoke = document.querySelectorAll(".mapsdk-legend-section")[1];
		expect(smoke.querySelector(".mapsdk-legend-threshold")).toBeNull();
	});

	it("draws blocks as one outlined bar with each label under its segment", async () => {
		applyTheme("light");
		render(Legend, { map });
		const bar = document.querySelector<HTMLElement>(".mapsdk-legend-blocks")!;
		const segments = [...bar.querySelectorAll<HTMLElement>(".mapsdk-legend-block")];
		expect(segments).toHaveLength(smokeScale.levels.length);
		// Contiguous: segments touch edge to edge, inside one outlined bar.
		const rects = segments.map((el) => el.getBoundingClientRect());
		for (let i = 1; i < rects.length; i++) {
			expect(rects[i].left).toBeCloseTo(rects[i - 1].right, 1);
		}
		expect(getComputedStyle(bar).outlineStyle).toBe("solid");
		expect(
			document
				.querySelectorAll(".mapsdk-legend-section")[1]
				.querySelector("li > .mapsdk-legend-swatch")
		).toBeNull();
		// Each label is centered under its own segment.
		const labels = [...document.querySelectorAll<HTMLElement>(".mapsdk-legend-block-labels li")];
		labels.forEach((li, i) => {
			const box = li.getBoundingClientRect();
			expect(box.left).toBeCloseTo(rects[i].left, 0);
			expect(box.top).toBeGreaterThanOrEqual(rects[i].bottom);
		});
	});

	it("wraps a long block label inside its segment's column", async () => {
		applyTheme("light");
		const long = {
			...smokeScale,
			levels: smokeScale.levels.map((level, i) =>
				i === 0 ? { ...level, label: "Unhealthy for Sensitive Groups" } : level
			)
		};
		render(Legend, {
			map: fakeMap([
				{ id: "s", legend: () => ({ pluginId: "s", title: "Smoke", units: "", scale: long }) }
			])
		});
		const li = document.querySelector<HTMLElement>(".mapsdk-legend-block-labels li")!;
		const block = document.querySelector<HTMLElement>(".mapsdk-legend-block")!;
		expect(li.scrollWidth).toBeLessThanOrEqual(li.clientWidth);
		expect(li.getBoundingClientRect().width).toBeCloseTo(block.getBoundingClientRect().width, 0);
		expect(li.getBoundingClientRect().height).toBeGreaterThan(20);
	});

	describe("block labels too wide for their columns", () => {
		/** A host box of `width` px holding an unframed temperature legend (8 blocks). */
		function temperatureLegend(width: number): HTMLElement {
			applyTheme("light");
			const box = document.createElement("div");
			box.style.width = `${width}px`;
			document.body.append(box);
			const weather = fakeMap([
				{
					id: "w",
					legend: () => ({
						pluginId: "w",
						title: "Temperature",
						units: "°F",
						scale: temperatureScale,
						display: "blocks"
					})
				}
			]);
			render(Legend, { target: box, props: { map: weather, framed: false } });
			return box;
		}
		const underBar = () => document.querySelector<HTMLElement>(".mapsdk-legend-block-labels")!;
		const swatchList = () =>
			document.querySelector<HTMLElement>(".mapsdk-legend-section .mapsdk-legend-items");

		it("never splits a word: a narrow legend lists the labels with swatches under the bar", async () => {
			temperatureLegend(300);
			await vi.waitFor(() => expect(swatchList()).not.toBeNull());
			const items = [...swatchList()!.querySelectorAll("li")];
			expect(
				items.map((li) => li.querySelector("span:not(.mapsdk-legend-swatch)")!.textContent)
			).toEqual(temperatureScale.levels.map((level) => level.label));
			// Each label sits on one line: no word broken across lines.
			for (const li of items) expect(li.getBoundingClientRect().height).toBeLessThan(24);
			// The bar stays; the under-bar labels are kept only to measure, hidden from everyone.
			expect(document.querySelectorAll(".mapsdk-legend-block")).toHaveLength(8);
			expect(underBar()).toHaveClass("measuring");
			expect(underBar().getAttribute("aria-hidden")).toBe("true");
			expect(getComputedStyle(underBar()).visibility).toBe("hidden");
		});

		it("a wide legend keeps the labels under the bar, and narrowing it switches", async () => {
			const box = temperatureLegend(1400);
			await expect.element(page.getByText("Freezing", { exact: true })).toBeVisible();
			expect(swatchList()).toBeNull();
			expect(underBar()).not.toHaveClass("measuring");
			for (const li of underBar().querySelectorAll<HTMLElement>("li")) {
				expect(li.scrollWidth).toBeLessThanOrEqual(li.clientWidth);
			}
			box.style.width = "300px";
			await vi.waitFor(() => expect(swatchList()).not.toBeNull());
			box.style.width = "1400px";
			await vi.waitFor(() => expect(swatchList()).toBeNull());
		});
	});

	it("gives range levels' thresholds to screen readers", async () => {
		applyTheme("light");
		render(Legend, { map });
		const item = page.getByText("Moderate", { exact: true }).element().closest("li")!;
		expect(item.textContent).toContain("from 9");
		const smoke = page.getByText("Heavy", { exact: true }).element().closest("li")!;
		expect(smoke.textContent).not.toContain("from");
	});

	it("is hidden when no plugin has a legend", () => {
		render(Legend, { map: fakeMap([{ id: "x" }]) });
		expect(document.querySelector(".mapsdk-legend")!.hasAttribute("hidden")).toBe(true);
	});

	it.each(["light", "dark"] as const)(
		"outlines a yellow swatch at 3:1 against the background in %s",
		async (theme) => {
			applyTheme(theme);
			render(Legend, { map });
			const swatches = [...document.querySelectorAll<HTMLElement>(".mapsdk-legend-swatch")];
			const yellow = swatches.find(
				(el) => rgb(getComputedStyle(el).backgroundColor).join() === "255,255,0"
			)!;
			const style = getComputedStyle(yellow);
			const background = getComputedStyle(
				document.querySelector(".mapsdk-legend")!
			).backgroundColor;
			expect(style.outlineStyle).toBe("solid");
			expect(style.outlineWidth).toBe("1px");
			expect(contrast(style.outlineColor, background)).toBeGreaterThanOrEqual(3);
			// A gap keeps the outline off the swatch, so the swatch's own color never has to
			// reach 3:1 against it: in dark mode a light outline on yellow would fail.
			expect(parseFloat(style.outlineOffset)).toBeGreaterThanOrEqual(1);
			if (theme === "light") {
				expect(contrast(style.outlineColor, "#ffff00")).toBeGreaterThanOrEqual(3);
			}
		}
	);

	it("mixes a translucent block over the background token", async () => {
		applyTheme("dark");
		render(Legend, { map });
		const swatch = document.querySelectorAll<HTMLElement>(".mapsdk-legend-block")[2];
		// #333634 at 0.4 over near-black is darker than #333634 itself.
		const [r] = rgb(getComputedStyle(swatch).backgroundColor);
		expect(r).toBeLessThan(0x33);
	});

	it.each(["light", "dark"] as const)("has no axe violations in %s", async (theme) => {
		applyTheme(theme);
		render(Legend, { map });
		await expect.element(page.getByRole("region", { name: "Legend" })).toBeVisible();
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});

	it("shows a loading line under the layer's name while a plugin loads", async () => {
		applyTheme("light");
		render(Legend, { map });
		const status = page.getByRole("status").filter({ hasText: "Wildfires" });
		await expect.element(status).toBeVisible();
		await expect.element(status.getByText("Loading", { exact: true })).toBeVisible();
	});

	it("says a layer isn't available right now", async () => {
		applyTheme("light");
		render(Legend, {
			map: fakeMap([
				{
					id: "smoke",
					label: "Smoke",
					legend: () => ({
						pluginId: "smoke",
						status: { state: "unavailable", reason: "scale" }
					})
				}
			])
		});
		// Under the layer's heading, the line doesn't repeat the name (read once).
		const row = page.getByRole("status");
		await expect.element(row.getByRole("heading", { name: "Smoke" })).toBeVisible();
		await expect.element(row.getByText("Isn't available right now", { exact: true })).toBeVisible();
		expect(row.element().textContent!.split("Smoke").length - 1).toBe(1);
		expect(page.getByRole("button").elements()).toHaveLength(0);
		expect(document.querySelector(".mapsdk-legend")!.hasAttribute("hidden")).toBe(false);
	});

	it("an unavailable layer with a retry has a Try again button", async () => {
		applyTheme("light");
		// A host's status may be an object whose retry uses `this`.
		const status = {
			state: "unavailable" as const,
			reason: "x",
			message: "Couldn't load.",
			tries: 0,
			retry() {
				this.tries++;
			}
		};
		render(Legend, {
			map: fakeMap([
				{
					id: "methane",
					label: "Methane Plumes",
					legend: () => ({
						pluginId: "methane",
						status
					})
				}
			])
		});
		const row = page.getByRole("status");
		await expect.element(row.getByText("Couldn't load.")).toBeVisible();
		await row.getByRole("button", { name: "Try again" }).click();
		expect(status.tries).toBe(1);
	});

	it("an unavailable layer shows its name, the source's message, and the plugin's note", async () => {
		// The user, 2026-11-17 (beta.20): DEFERRED "the legend status row ignores the unavailable
		// reason". The source gives the words; the reason stays a code.
		applyTheme("light");
		const note = createRawSnippet(() => ({ render: () => `<p>3 notices have no place</p>` }));
		render(Legend, {
			map: fakeMap([
				{
					id: "notices",
					label: "Spray notices",
					legend: () => ({
						pluginId: "notices",
						status: {
							state: "unavailable",
							reason: "filter-gone",
							message: "Spray notices can't be shown: a filter they use is no longer available."
						},
						note
					})
				},
				{
					id: "smoke",
					label: "Smoke",
					legend: () => ({ pluginId: "smoke", status: { state: "unavailable", reason: "scale" } })
				}
			])
		});
		const notices = page.getByRole("status").filter({ hasText: "filter they use" });
		await expect.element(notices.getByRole("heading", { name: "Spray notices" })).toBeVisible();
		await expect
			.element(
				notices.getByText("Spray notices can't be shown: a filter they use is no longer available.")
			)
			.toBeVisible();
		expect(notices.element().textContent).not.toContain("isn't available right now");
		await expect.element(notices.getByText("3 notices have no place")).toBeVisible();
		const smoke = page.getByRole("status").filter({ hasText: "Isn't available right now" });
		await expect.element(smoke.getByRole("heading", { name: "Smoke" })).toBeVisible();
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});

	it("offers Try again on an error, which calls the status's retry", async () => {
		applyTheme("light");
		document.documentElement.style.setProperty("--ring", "rgb(0, 150, 255)");
		document.documentElement.style.setProperty("--ring-edge", "rgb(0, 0, 128)");
		const retry = vi.fn();
		render(Legend, {
			map: fakeMap([
				{
					id: "fires",
					label: "Fires",
					legend: () => ({
						pluginId: "fires",
						status: { state: "error", error: new Error("down"), retry }
					})
				}
			])
		});
		await expect.element(page.getByText("Fires isn't available right now")).toBeVisible();
		const button = page.getByRole("button", { name: "Try again" });
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(button.element());
		const style = getComputedStyle(button.element());
		expect(style.outlineWidth).toBe("2px");
		expect(style.outlineColor).toBe("rgb(0, 150, 255)");
		expect(style.boxShadow).toBe("rgb(0, 0, 128) 0px 0px 0px 4px");
		await button.click();
		expect(retry).toHaveBeenCalledTimes(1);
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});

	it("shows nothing for a ready status", () => {
		render(Legend, {
			map: fakeMap([{ id: "x", legend: () => ({ pluginId: "x", status: { state: "ready" } }) }])
		});
		expect(document.querySelector(".mapsdk-legend")!.hasAttribute("hidden")).toBe(true);
	});

	it("top-first lists the top plugin first", async () => {
		applyTheme("light");
		const titled = (id: string, title: string, scale = pm25Scale): never =>
			({ id, legend: () => ({ pluginId: id, title, units: "", scale }) }) as never;
		const three = fakeMap([titled("a", "Bottom"), titled("b", "Middle"), titled("c", "Top")]);
		const headings = () =>
			[...document.querySelectorAll(".mapsdk-legend-section h3")].map((h) => h.textContent?.trim());
		const { unmount } = await render(Legend, { map: three, order: "top-first" });
		await expect.element(page.getByRole("heading", { name: "Top" })).toBeVisible();
		expect(headings()).toEqual(["Top", "Middle", "Bottom"]);
		unmount();
		render(Legend, { map: three });
		await expect.element(page.getByRole("heading", { name: "Top" })).toBeVisible();
		expect(headings()).toEqual(["Bottom", "Middle", "Top"]);
	});
});

describe("Legend framed={false}", () => {
	/** A host card around the legend, 300px wide. */
	function card(background: string): HTMLElement {
		const wrapper = document.createElement("div");
		wrapper.style.width = "300px";
		wrapper.style.background = background;
		document.body.append(wrapper);
		return wrapper;
	}
	const legend = () => document.querySelector<HTMLElement>(".mapsdk-legend")!;
	const block = () => document.querySelectorAll<HTMLElement>(".mapsdk-legend-block")[2];
	const red = () => rgb(getComputedStyle(block()).backgroundColor)[0];

	afterEach(() => {
		document.body.replaceChildren();
	});

	it("draws no frame and fills its container", async () => {
		applyTheme("light");
		render(Legend, { target: card("transparent"), props: { map, framed: false } });
		await expect.element(page.getByRole("region", { name: "Legend" })).toBeVisible();
		const style = getComputedStyle(legend());
		expect(style.borderTopWidth).toBe("0px");
		expect(style.paddingTop).toBe("0px");
		expect(style.boxShadow).toBe("none");
		expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
		expect(legend().getBoundingClientRect().width).toBe(300);
		await expect.element(page.getByRole("heading", { name: "PM2.5 (µg/m³)" })).toBeVisible();
	});

	it("blends translucent blocks over the host's card", async () => {
		applyTheme("dark");
		render(Legend, { target: card("rgb(255, 255, 255)"), props: { map, framed: false } });
		await vi.waitFor(() => expect(red()).toBeGreaterThan(0x33));
	});

	it("falls back to the background token with no opaque card", async () => {
		applyTheme("dark");
		const framed = await render(Legend, { map });
		await vi.waitFor(() => expect(red()).toBeLessThan(0x33));
		const expected = getComputedStyle(block()).backgroundColor;
		framed.unmount();
		render(Legend, { target: card("transparent"), props: { map, framed: false } });
		await vi.waitFor(() => expect(getComputedStyle(block()).backgroundColor).toBe(expected));
	});

	it("re-reads the card's color on a theme change", async () => {
		// The card's color is the opposite of the page's, so only reading the card passes.
		applyTheme("light");
		document.documentElement.style.setProperty("--card", "rgb(0, 0, 0)");
		render(Legend, { target: card("var(--card)"), props: { map, framed: false } });
		await vi.waitFor(() => expect(red()).toBeLessThan(0x33));
		applyTheme("dark");
		document.documentElement.style.setProperty("--card", "rgb(255, 255, 255)");
		await vi.waitFor(() => expect(red()).toBeGreaterThan(0x33));
	});

	it("blends over the card once framed turns off, and over its own card again after", async () => {
		applyTheme("dark");
		const view = await render(Legend, {
			target: card("rgb(255, 255, 255)"),
			props: { map, framed: true }
		});
		await vi.waitFor(() => expect(red()).toBeLessThan(0x33));
		await view.rerender({ framed: false });
		await vi.waitFor(() => expect(red()).toBeGreaterThan(0x33));
		await view.rerender({ framed: true });
		await vi.waitFor(() => expect(red()).toBeLessThan(0x33));
	});

	it("adds no element to the page to read the background token", async () => {
		applyTheme("dark");
		const added: Node[] = [];
		const observer = new MutationObserver((records) => {
			for (const r of records) added.push(...r.addedNodes);
		});
		observer.observe(document.body, { childList: true, subtree: true });
		await render(Legend, { target: card("transparent"), props: { map, framed: false } });
		await vi.waitFor(() => expect(red()).toBeLessThan(0x33));
		observer.disconnect();
		const probes = added.filter(
			(n) => n instanceof HTMLElement && n.style.visibility === "hidden" && !n.closest("[hidden]")
		);
		expect(probes).toEqual([]);
	});

	it("follows framed after mount", async () => {
		applyTheme("light");
		const view = await render(Legend, { map });
		await expect.element(page.getByRole("region", { name: "Legend" })).toBeVisible();
		expect(getComputedStyle(legend()).borderTopWidth).toBe("1px");
		await view.rerender({ framed: false });
		expect(getComputedStyle(legend()).borderTopWidth).toBe("0px");
		await view.rerender({ framed: true });
		expect(getComputedStyle(legend()).borderTopWidth).toBe("1px");
	});

	it("keeps today's card by default", async () => {
		applyTheme("light");
		render(Legend, { map });
		await expect.element(page.getByRole("region", { name: "Legend" })).toBeVisible();
		expect(getComputedStyle(legend()).width).toBe("336px");
		expect(getComputedStyle(legend()).borderTopWidth).toBe("1px");
	});
});

describe("symbol legends", () => {
	const SVG =
		'<svg width="16" height="16" aria-hidden="true" focusable="false"><rect width="16" height="16"/></svg>';
	const symbolMap = fakeMap([
		{
			id: "schools",
			legend: () => ({
				pluginId: "schools",
				title: "Schools",
				symbols: [
					{ label: "Public school", markup: SVG },
					{ label: "Child care", markup: SVG }
				]
			})
		},
		{
			id: "points",
			legend: () => ({ pluginId: "points", title: "PM2.5", units: "µg/m³", scale: pm25Scale })
		}
	]);

	it("lists each symbol with its label under the section title", async () => {
		render(Legend, { map: symbolMap });
		const section = page.getByRole("list", { name: "Schools" });
		await expect.element(section).toBeInTheDocument();
		const items = section.getByRole("listitem").elements();
		expect(items.map((li) => li.textContent?.trim())).toEqual(["Public school", "Child care"]);
		for (const li of items) expect(li.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
		await expect.element(page.getByRole("heading", { name: "Schools" })).toBeInTheDocument();
	});

	it("orders symbol sections with the others, top-first reversed", async () => {
		render(Legend, { map: symbolMap, order: "top-first" });
		await expect.element(page.getByRole("heading", { name: "Schools" })).toBeInTheDocument();
		const headings = page
			.getByRole("heading")
			.elements()
			.map((h) => h.textContent?.replace(/\s+/g, " ").trim());
		expect(headings[0]).toMatch(/^PM2\.5/);
		expect(headings[1]).toBe("Schools");
	});

	it("has no axe violations", async () => {
		applyTheme("light");
		render(Legend, { map: symbolMap });
		await expect.element(page.getByRole("list", { name: "Schools" })).toBeInTheDocument();
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});
});

describe("symbol legends with a units line and note", () => {
	const SVG = '<svg width="16" height="16" aria-hidden="true"><rect width="16" height="16"/></svg>';
	const build = (extra: object) =>
		fakeMap([
			{
				id: "spray",
				legend: () => ({
					pluginId: "spray",
					title: "Spray notices",
					symbols: [{ label: "Notice", markup: SVG }],
					...extra
				})
			}
		]);

	it("draws the units line under the title and the note at the foot", async () => {
		applyTheme("light");
		const note = createRawSnippet(() => ({ render: () => "<p>About spray notices</p>" }));
		render(Legend, { map: build({ unitsLine: "Planned applications", note }) });
		await expect.element(page.getByRole("heading", { name: "Spray notices" })).toBeVisible();
		const units = document.querySelector(".mapsdk-legend-units")!;
		expect(units.textContent).toBe("Planned applications");
		const list = document.querySelector(".mapsdk-legend-symbols")!;
		const foot = document.querySelector(".mapsdk-legend-note")!;
		expect(foot.textContent).toContain("About spray notices");
		expect(units.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(list.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		const results = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(results.violations).toEqual([]);
	});

	it("renders as before without them", async () => {
		render(Legend, { map: build({}) });
		await expect.element(page.getByRole("list", { name: "Spray notices" })).toBeVisible();
		expect(document.querySelector(".mapsdk-legend-units")).toBeNull();
		expect(document.querySelector(".mapsdk-legend-note")).toBeNull();
	});
});

describe("symbol legends with equal labels", () => {
	it("renders both rows when two symbols share a label", async () => {
		const SVG =
			'<svg width="16" height="16" aria-hidden="true"><rect width="16" height="16"/></svg>';
		const map = fakeMap([
			{
				id: "schools",
				legend: () => ({
					pluginId: "schools",
					title: "Sites",
					symbols: [
						{ label: "Location", markup: SVG },
						{ label: "Location", markup: SVG }
					]
				})
			}
		]);
		render(Legend, { map });
		await expect.element(page.getByRole("list", { name: "Sites" })).toBeInTheDocument();
		expect(page.getByRole("list", { name: "Sites" }).getByRole("listitem").elements()).toHaveLength(
			2
		);
	});
});

describe("shared sections", () => {
	const PM25 = { dataset: "air-quality", entryType: "pm25" };
	const sharedMap = (noFigure: boolean, noFigureLabel?: string) =>
		fakeMap([
			{
				id: "regions",
				legend: () => ({
					pluginId: "regions",
					title: "Counties",
					units: "µg/m³",
					scale: pm25Scale,
					scaleRef: PM25,
					...(noFigure && { noFigure: true }),
					...(noFigureLabel && { noFigureLabel })
				})
			},
			{
				id: "monitors",
				legend: () => ({
					pluginId: "monitors",
					title: "PM2.5",
					units: "µg/m³",
					scale: pm25Scale,
					scaleRef: PM25,
					scaleLabel: "PM2.5"
				})
			}
		]);

	it("draws one section for two plugins with the same ScaleRef", async () => {
		applyTheme("light");
		render(Legend, { map: sharedMap(false) });
		await expect.element(page.getByRole("heading", { name: "PM2.5 (µg/m³)" })).toBeVisible();
		expect(document.querySelectorAll(".mapsdk-legend-section")).toHaveLength(1);
		expect(page.getByRole("heading", { name: /Counties/ }).elements()).toHaveLength(0);
	});

	it("ends the section with a No data row while a member has noFigure", async () => {
		applyTheme("light");
		render(Legend, { map: sharedMap(true) });
		const row = page.getByText("No data");
		await expect.element(row).toBeVisible();
		const section = document.querySelector(".mapsdk-legend-section")!;
		expect(section.contains(row.element())).toBe(true);
		const swatch = section.querySelector<HTMLElement>(".mapsdk-legend-nofigure-swatch")!;
		expect(swatch.getAttribute("aria-hidden")).toBe("true");
		const style = getComputedStyle(swatch);
		expect(style.borderTopWidth).toBe("1px");
		expect(style.borderTopStyle).toBe("solid");
		expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
	});

	it("outlines the No data swatch with the swatch outline tokens, like the list", async () => {
		applyTheme("light");
		const root = document.documentElement.style;
		root.setProperty("--swatch-outline-color", "rgb(10, 120, 30)");
		root.setProperty("--swatch-outline-width", "2px");
		onTestFinished(() => {
			root.removeProperty("--swatch-outline-color");
			root.removeProperty("--swatch-outline-width");
		});
		render(Legend, { map: sharedMap(true) });
		await expect.element(page.getByText("No data")).toBeVisible();
		const swatch = document.querySelector<HTMLElement>(".mapsdk-legend-nofigure-swatch")!;
		const style = getComputedStyle(swatch);
		expect(style.borderTopColor).toBe("rgb(10, 120, 30)");
		expect(style.borderTopWidth).toBe("2px");
	});

	it("labels the no-figure row with the section's noFigureLabel", async () => {
		applyTheme("light");
		render(Legend, { map: sharedMap(true, "Not enough data") });
		await expect.element(page.getByText("Not enough data")).toBeVisible();
		expect(page.getByText("No data").elements()).toHaveLength(0);
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});

	it("shows no row without noFigure", async () => {
		render(Legend, { map: sharedMap(false) });
		await expect.element(page.getByRole("heading", { name: "PM2.5 (µg/m³)" })).toBeVisible();
		expect(page.getByText("No data").elements()).toHaveLength(0);
	});

	it("a shared PM2.5 section shows the monitors' units line for both layers, regions first", async () => {
		applyTheme("light");
		const map = fakeMap([
			{
				id: "regions",
				legend: () => ({
					pluginId: "regions",
					title: "Counties",
					units: "µg/m³",
					scale: pm25Scale,
					scaleRef: PM25,
					noFigure: true
				})
			},
			{
				id: "monitors",
				legend: () => ({
					pluginId: "monitors",
					title: "PM2.5",
					units: "µg/m³",
					scale: pm25Scale,
					scaleRef: PM25,
					scaleLabel: "PM2.5",
					unitsLine: "µg/m³ · Average of daily means"
				})
			}
		]);
		render(Legend, { map });
		await expect.element(page.getByText("µg/m³ · Average of daily means")).toBeVisible();
		expect(page.getByText("µg/m³ · Average of daily means").elements()).toHaveLength(1);
		expect(document.querySelectorAll(".mapsdk-legend-section")).toHaveLength(1);
		await expect.element(page.getByText("No data")).toBeVisible();
	});

	it("has no axe violations with a shared section and its row", async () => {
		applyTheme("light");
		render(Legend, { map: sharedMap(true) });
		await expect.element(page.getByText("No data")).toBeVisible();
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});
});

describe("Legend outline swatches", () => {
	const outlineScale = {
		...smokeScale,
		levels: [{ ...smokeScale.levels[0], label: "Poor", color: "#1a1a1a", opacity: 0 }]
	};
	const outlineMap = (noFigure = false) =>
		fakeMap([
			{
				id: "hpi",
				legend: () => ({
					pluginId: "hpi",
					title: "Index",
					units: "",
					scale: outlineScale,
					swatch: "outline",
					...(noFigure && { noFigure: true })
				})
			}
		]);

	it("draws the level as a 2px outline in its own color, with no blocks bar", async () => {
		applyTheme("light");
		render(Legend, { map: outlineMap() });
		await expect.element(page.getByText("Poor")).toBeVisible();
		const section = document.querySelector(".mapsdk-legend-section")!;
		expect(section.querySelector(".mapsdk-legend-blocks")).toBeNull();
		const swatches = section.querySelectorAll<HTMLElement>(".mapsdk-legend-swatch-outline");
		expect(swatches).toHaveLength(1);
		const style = getComputedStyle(swatches[0]);
		expect(style.borderTopWidth).toBe("2px");
		expect(style.borderTopColor).toBe("rgb(26, 26, 26)");
		expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
		const result = await axe.run(document.querySelector(".mapsdk-legend")!);
		expect(result.violations).toEqual([]);
	});

	it("rings the outline swatch with the swatch outline, in light and dark themes", async () => {
		for (const theme of ["light", "dark"] as const) {
			applyTheme(theme);
			const view = await render(Legend, { map: outlineMap() });
			await expect.element(page.getByText("Poor")).toBeVisible();
			const swatch = document.querySelector<HTMLElement>(".mapsdk-legend-swatch-outline")!;
			const style = getComputedStyle(swatch);
			expect(style.outlineStyle).toBe("solid");
			expect(style.outlineWidth).toBe("1px");
			expect(style.outlineOffset).toBe("1px");
			expect(style.outlineColor).not.toBe("rgba(0, 0, 0, 0)");
			view.unmount();
		}
	});

	it("keeps the No data swatch at 1px", async () => {
		applyTheme("light");
		render(Legend, { map: outlineMap(true) });
		await expect.element(page.getByText("No data")).toBeVisible();
		const swatch = document.querySelector<HTMLElement>(".mapsdk-legend-nofigure-swatch")!;
		expect(getComputedStyle(swatch).borderTopWidth).toBe("1px");
	});
});
