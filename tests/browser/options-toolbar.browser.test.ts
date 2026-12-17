import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { cdp, page, userEvent } from "vitest/browser";
import axe from "axe-core";
import { createMap, type MapContext } from "../../src/lib/core/create-map.svelte.js";
import type { OptionGroup } from "../../src/lib/options/types.js";
import OptionsToolbarHost from "../fixtures/OptionsToolbarHost.svelte";
import { ToolbarState } from "../fixtures/options.svelte.js";
import { parkPointer } from "./park-pointer.js";
import { createFakeGl } from "../fixtures/fake-gl.js";
import { settingsGroup } from "../../src/lib/options/presets.js";
import { weatherStationsOptions } from "../../src/lib/options/weather-stations-options.svelte.js";

const newMap = (): MapContext => createMap({ config: { maptilerKey: "test-key" } });

function groups(): OptionGroup[] {
	return [
		{
			id: "pollutant",
			label: "PM2.5",
			rows: [
				{
					kind: "radio",
					id: "pollutant",
					closesMenu: true,
					choices: [
						{ value: "pm25", label: "PM2.5", unit: "µg/m³", help: "Fine particles." },
						{ value: "o3", label: "Ozone", unit: "ppb" }
					]
				}
			]
		},
		{
			id: "monitors",
			label: "Monitors",
			cluster: "main",
			rows: [
				{
					kind: "group",
					id: "low-cost",
					label: "Low-cost sensors",
					children: [
						{ kind: "checkbox", id: "type:purpleair", label: "PurpleAir" },
						{ kind: "checkbox", id: "type:airgradient", label: "AirGradient" }
					]
				},
				{ kind: "separator", id: "sep" },
				{ kind: "checkbox", id: "inactive", label: "Inactive" }
			]
		},
		{
			id: "layers",
			label: "Layers",
			cluster: "main",
			rows: [
				{
					kind: "checkbox",
					id: "ev",
					label: "EV Chargers",
					children: [{ kind: "checkbox", id: "ev2", label: "Level 2" }]
				}
			]
		},
		{
			id: "settings",
			label: "Settings",
			cluster: "main",
			iconOnly: true,
			align: "end",
			rows: [
				{ kind: "checkbox", id: "clustered", label: "Marker Clusters" },
				{
					kind: "select",
					id: "basemap",
					label: "Basemap",
					choices: [
						{ value: "streets-v4", label: "Streets", matches: ["streets-v4-dark"] },
						{ value: "outdoor-v4", label: "Outdoor" }
					]
				},
				{ kind: "reset", id: "reset", label: "Reset Map Options" }
			]
		}
	];
}

const values = () => ({
	pollutant: "pm25",
	"type:purpleair": true,
	"type:airgradient": false,
	inactive: false,
	ev: false,
	ev2: true,
	clustered: true,
	basemap: "streets-v4"
});

async function setup(extra: Partial<ConstructorParameters<typeof ToolbarState>[0]> = {}) {
	const state = new ToolbarState({ groups: groups(), values: values(), ...extra });
	const map = newMap();
	await render(OptionsToolbarHost, { map, state });
	return { state, map };
}

const trigger = (name: string) => page.getByRole("button", { name, exact: true });
const expanded = (name: string) => trigger(name).element().getAttribute("aria-expanded");
const panelOf = (name: string) =>
	document.getElementById(trigger(name).element().getAttribute("aria-controls")!)!;
const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;
/** A group row's chevron button. */
const chevron = (label: string) =>
	page.getByRole("button", { name: `${label} choices`, exact: true }).element() as HTMLElement;

afterEach(async () => {
	document.body.replaceChildren();
	await parkPointer();
});

describe("OptionsToolbar, wide", () => {
	it("is a labelled group of disclosure buttons", async () => {
		await setup();
		const root = page.getByRole("group", { name: "Map options" }).element();
		expect(root).toBeTruthy();
		for (const name of ["PM2.5", "Monitors", "Layers", "Settings"]) {
			expect(expanded(name)).toBe("false");
			expect(panelOf(name)).toBeTruthy();
		}
	});

	it("opens one dropdown at a time; a click toggles", async () => {
		await setup();
		await trigger("Monitors").click();
		expect(expanded("Monitors")).toBe("true");
		expect(visible(panelOf("Monitors"))).toBe(true);
		await trigger("Layers").click();
		expect(expanded("Monitors")).toBe("false");
		expect(expanded("Layers")).toBe("true");
		await trigger("Layers").click();
		expect(expanded("Layers")).toBe("false");
	});

	it("hovering another trigger with a mouse closes a click-opened dropdown", async () => {
		await setup();
		await trigger("Monitors").click();
		await trigger("Layers").hover();
		expect(expanded("Monitors")).toBe("false");
		expect(expanded("Layers")).toBe("true");
	});

	it("a touch pointer entering a trigger opens nothing", async () => {
		await setup();
		const menu = trigger("Layers").element().parentElement!;
		menu.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch" }));
		await Promise.resolve();
		expect(expanded("Layers")).toBe("false");
	});

	it("closes on an outside click", async () => {
		await setup();
		await trigger("Monitors").click();
		await page.getByTestId("outside").click();
		expect(expanded("Monitors")).toBe("false");
	});

	it("closes when focus leaves it, and Esc returns focus to the trigger", async () => {
		await setup();
		await trigger("Monitors").click();
		page.getByRole("checkbox", { name: "Inactive" }).element().focus();
		await userEvent.keyboard("{Escape}");
		expect(expanded("Monitors")).toBe("false");
		expect(document.activeElement).toBe(trigger("Monitors").element());
		await trigger("Monitors").click();
		(page.getByTestId("outside").element() as HTMLElement).tabIndex = 0;
		(page.getByTestId("outside").element() as HTMLElement).focus();
		await Promise.resolve();
		expect(expanded("Monitors")).toBe("false");
	});

	it("picking a radio with closesMenu sends one change and closes the dropdown", async () => {
		const { state } = await setup();
		await trigger("PM2.5").click();
		await page.getByRole("radio", { name: /Ozone/ }).click();
		expect(state.calls).toEqual([
			{ values: { ...values(), pollutant: "o3" }, changed: ["pollutant"] }
		]);
		expect(expanded("PM2.5")).toBe("false");
	});

	it("shows a radio's unit and help", async () => {
		await setup();
		await trigger("PM2.5").click();
		expect(panelOf("PM2.5").textContent).toContain("µg/m³");
		expect(panelOf("PM2.5").textContent).toContain("Fine particles.");
	});

	it("a select-all on a partly checked group is one change naming every flipped child", async () => {
		const { state } = await setup();
		await trigger("Monitors").click();
		const all = page
			.getByRole("checkbox", { name: "Low-cost sensors" })
			.element() as HTMLInputElement;
		expect(all.indeterminate).toBe(true);
		await page.getByRole("checkbox", { name: "Low-cost sensors" }).click();
		expect(state.calls).toHaveLength(1);
		expect(state.calls[0].changed).toEqual(["type:airgradient"]);
		expect(all.checked).toBe(true);
		expect(all.indeterminate).toBe(false);
	});

	describe("group dropdowns", () => {
		const offValues = () => ({ ...values(), "type:purpleair": false, "type:airgradient": false });

		it("the chevron is its own button, named for the group, controlling its list", async () => {
			await setup();
			await trigger("Monitors").click();
			const button = chevron("Low-cost sensors");
			expect(button.tagName).toBe("BUTTON");
			expect(button.getAttribute("aria-expanded")).toBe("true");
			const list = document.getElementById(button.getAttribute("aria-controls")!)!;
			expect(list.textContent).toContain("PurpleAir");
		});

		it("starts closed when none of its children is on", async () => {
			await setup({ values: offValues() });
			await trigger("Monitors").click();
			expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("false");
			expect(document.body.textContent).not.toContain("PurpleAir");
		});

		it("the chevron opens and closes the list without changing a value", async () => {
			const { state } = await setup({ values: offValues() });
			await trigger("Monitors").click();
			await page.getByRole("button", { name: "Low-cost sensors choices" }).click();
			await expect.element(page.getByRole("checkbox", { name: "PurpleAir" })).toBeInTheDocument();
			expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("true");
			await page.getByRole("button", { name: "Low-cost sensors choices" }).click();
			await expect
				.element(page.getByRole("checkbox", { name: "PurpleAir" }))
				.not.toBeInTheDocument();
			expect(state.calls).toEqual([]);
		});

		it("ticking a closed group turns every child on and opens its list", async () => {
			const { state } = await setup({ values: offValues() });
			await trigger("Monitors").click();
			await page.getByRole("checkbox", { name: "Low-cost sensors" }).click();
			expect(state.calls[0].changed).toEqual(["type:purpleair", "type:airgradient"]);
			await expect.element(page.getByRole("checkbox", { name: "PurpleAir" })).toBeInTheDocument();
		});

		it("unticking a checked group turns every child off and leaves its list open", async () => {
			const { state } = await setup({
				values: { ...values(), "type:purpleair": true, "type:airgradient": true }
			});
			await trigger("Monitors").click();
			await page.getByRole("checkbox", { name: "Low-cost sensors" }).click();
			expect(state.calls[0].changed).toEqual(["type:purpleair", "type:airgradient"]);
			await expect.element(page.getByRole("checkbox", { name: "PurpleAir" })).toBeInTheDocument();
			expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("true");
		});

		it("a click on the group's words flips its checkbox, not its list", async () => {
			const { state } = await setup({ values: offValues() });
			await trigger("Monitors").click();
			await page.getByText("Low-cost sensors", { exact: true }).click();
			expect(state.calls[0].changed).toEqual(["type:purpleair", "type:airgradient"]);
		});

		it("stays as the person left it after the menu closes and opens again", async () => {
			await setup();
			await trigger("Monitors").click();
			await page.getByRole("button", { name: "Low-cost sensors choices" }).click();
			await trigger("Monitors").click();
			expect(expanded("Monitors")).toBe("false");
			await trigger("Monitors").click();
			expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("false");
			expect(document.body.textContent).not.toContain("PurpleAir");
		});

		it("takes its starting state when its menu first opens, not from values before then", async () => {
			const { state } = await setup({ values: offValues() });
			// The host's values arrive after the toolbar is drawn, before anyone opens the menu.
			state.values = { ...values(), "type:purpleair": true, "type:airgradient": true };
			await trigger("Monitors").click();
			expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("true");
		});

		it("a click on the chevron that moves no focus (Safari) still leaves focus on it", async () => {
			await setup();
			await trigger("Monitors").click();
			const purple = page.getByRole("checkbox", { name: "PurpleAir" }).element() as HTMLElement;
			purple.focus();
			// element.click() runs the handler without moving focus, as Safari's mouse clicks do.
			chevron("Low-cost sensors").click();
			await expect
				.element(page.getByRole("checkbox", { name: "PurpleAir" }))
				.not.toBeInTheDocument();
			expect(document.activeElement).toBe(chevron("Low-cost sensors"));
		});

		it("names no list in aria-controls while the list is closed", async () => {
			await setup({ values: offValues() });
			await trigger("Monitors").click();
			expect(chevron("Low-cost sensors").hasAttribute("aria-controls")).toBe(false);
		});

		it("the same group id in two menus keeps two lists, each opened alone", async () => {
			const sub = (id: string, label: string): OptionGroup => ({
				id,
				label,
				cluster: "main",
				rows: [
					{
						kind: "group",
						id: "shared",
						label: `${label} group`,
						children: [{ kind: "checkbox", id: `${id}:a`, label: `${label} A` }]
					}
				]
			});
			await setup({ groups: [sub("one", "One"), sub("two", "Two")], values: {} });
			await trigger("One").click();
			await page.getByRole("button", { name: "One group choices" }).click();
			const lists = [...document.querySelectorAll(".mapsdk-option-children")].map((l) => l.id);
			expect(new Set(lists).size).toBe(lists.length);
			await trigger("Two").click();
			expect(chevron("Two group").getAttribute("aria-expanded")).toBe("false");
		});

		it("Enter on the chevron opens the list", async () => {
			await setup({ values: offValues() });
			await trigger("Monitors").click();
			chevron("Low-cost sensors").focus();
			await userEvent.keyboard("{Enter}");
			await expect.element(page.getByRole("checkbox", { name: "PurpleAir" })).toBeInTheDocument();
		});
	});

	it("shows a checkbox's children only while it is on", async () => {
		const { state } = await setup();
		await trigger("Layers").click();
		expect(document.body.textContent).not.toContain("Level 2");
		await page.getByRole("checkbox", { name: "EV Chargers" }).click();
		expect(state.calls[0].changed).toEqual(["ev"]);
		await expect.element(page.getByRole("checkbox", { name: "Level 2" })).toBeInTheDocument();
	});

	it("a checkbox row with children has a chevron, closed while off", async () => {
		await setup();
		await trigger("Layers").click();
		const row = () =>
			(page.getByRole("checkbox", { name: "EV Chargers" }).element() as HTMLElement).closest(
				"label"
			)!;
		await vi.waitFor(() => expect(row()).not.toBeNull());
		const chevron = row().querySelector(".mapsdk-option-chevron");
		expect(chevron).not.toBeNull();
		expect(chevron!.classList.contains("mapsdk-option-chevron-closed")).toBe(true);
		document.body.replaceChildren();
		await setup({ values: { ...values(), ev: true } });
		await trigger("Layers").click();
		await vi.waitFor(() => expect(row().querySelector(".mapsdk-option-chevron")).not.toBeNull());
		expect(
			row()
				.querySelector(".mapsdk-option-chevron")!
				.classList.contains("mapsdk-option-chevron-closed")
		).toBe(false);
	});

	it("a checkbox with a radio child: wide dropdown", async () => {
		const { row, defaults } = weatherStationsOptions(newMap());
		const state = new ToolbarState({
			groups: [{ id: "layers", label: "Layers", rows: [row] }],
			values: defaults,
			defaults
		});
		await render(OptionsToolbarHost, { map: newMap(), state });
		await trigger("Layers").click();
		// Off: the radios stay hidden.
		expect(document.querySelector('[role="radiogroup"]')).toBeNull();
		await page.getByRole("checkbox", { name: "Weather Stations" }).click();
		expect(state.calls.at(-1)?.changed).toEqual(["weatherStations"]);
		await expect.element(page.getByRole("radio", { name: "Wind" })).toBeInTheDocument();
		expect(page.getByRole("radio").elements()).toHaveLength(5);
		// Drawn under the row, indented, inside the guide line.
		const parent = page.getByRole("checkbox", { name: "Weather Stations" }).element();
		const children = document.querySelector<HTMLElement>(".mapsdk-option-children")!;
		expect(children.contains(page.getByRole("radio", { name: "Wind" }).element())).toBe(true);
		expect(getComputedStyle(children).borderLeftWidth).toBe("1px");
		const radio = page.getByRole("radio", { name: "Temperature" }).element();
		expect(radio.getBoundingClientRect().left).toBeGreaterThan(parent.getBoundingClientRect().left);
		expect(radio.getBoundingClientRect().top).toBeGreaterThan(
			parent.getBoundingClientRect().bottom
		);
		await page.getByRole("radio", { name: "Wind" }).click();
		expect(state.calls.at(-1)?.changed).toEqual(["weatherStations:reading"]);
		expect(state.values["weatherStations:reading"]).toBe("wind");
		await expect.element(page.getByRole("radio", { name: "Wind" })).toBeChecked();
		// Off again: hidden.
		await page.getByRole("checkbox", { name: "Weather Stations" }).click();
		expect(document.querySelector('[role="radiogroup"]')).toBeNull();
	});

	it("a checkbox row without children has no chevron", async () => {
		await setup();
		await trigger("Monitors").click();
		const label = (
			page.getByRole("checkbox", { name: "Inactive" }).element() as HTMLElement
		).closest("label")!;
		expect(label.querySelector(".mapsdk-option-chevron")).toBeNull();
	});

	it("a select shows the choice matching the value, and a pick is one change", async () => {
		const { state } = await setup({ values: { ...values(), basemap: "streets-v4-dark" } });
		await trigger("Settings").click();
		const select = page.getByRole("combobox", { name: "Basemap" }).element() as HTMLSelectElement;
		expect(select.selectedOptions[0].textContent?.trim()).toBe("Streets");
		expect(select.querySelector("optgroup")).toBeNull();
		await page.getByRole("combobox", { name: "Basemap" }).selectOptions("outdoor-v4");
		expect(state.calls).toEqual([
			{ values: { ...values(), basemap: "outdoor-v4" }, changed: ["basemap"] }
		]);
	});

	describe("grouped select", () => {
		const grouped = (): OptionGroup[] => [
			{
				id: "settings",
				label: "Settings",
				rows: [
					{
						kind: "select",
						id: "field",
						label: "Field",
						choices: [
							{ value: "none", label: "None" },
							{ value: "score", label: "Score", group: "Overall" },
							{ value: "life", label: "Life", group: "Overall" },
							{ value: "econ", label: "Economy", group: "Economic" },
							{ value: "income", label: "Income", group: "Economic" }
						]
					}
				]
			}
		];
		const open = async (value: string, extra = {}) => {
			const out = await setup({ groups: grouped(), values: { field: value }, ...extra });
			await trigger("Settings").click();
			const select = page.getByRole("combobox", { name: "Field" });
			return { ...out, select, el: select.element() as HTMLSelectElement };
		};

		it("puts consecutive grouped choices in one optgroup, in choice order", async () => {
			const { el } = await open("none");
			expect([...el.querySelectorAll("optgroup")].map((g) => g.label)).toEqual([
				"Overall",
				"Economic"
			]);
			expect([...el.options].map((o) => o.value)).toEqual([
				"none",
				"score",
				"life",
				"econ",
				"income"
			]);
			expect(el.options[0].parentElement).toBe(el);
		});

		it("shows a chosen value inside a group as selected", async () => {
			const { el } = await open("income");
			expect(el.selectedOptions[0].value).toBe("income");
		});

		it("a pick is one change", async () => {
			const { select, state } = await open("none");
			await select.selectOptions("life");
			expect(state.calls).toEqual([{ values: { field: "life" }, changed: ["field"] }]);
		});

		it("read-only reverts a pick", async () => {
			const { el, state } = await open("none");
			state.readonly = true;
			el.value = "life";
			el.dispatchEvent(new Event("change", { bubbles: true }));
			expect(el.value).toBe("none");
			expect(state.calls).toEqual([]);
		});

		it("has no axe violations", async () => {
			await open("score");
			const result = await axe.run(page.getByRole("group", { name: "Map options" }).element());
			expect(result.violations).toEqual([]);
		});
	});

	it("reset is one change to the defaults, and absent without defaults", async () => {
		const { state } = await setup({
			values: { ...values(), clustered: false, basemap: "outdoor-v4" },
			defaults: { clustered: true, basemap: "streets-v4" }
		});
		await trigger("Settings").click();
		await page.getByRole("button", { name: "Reset Map Options" }).click();
		expect(state.calls).toEqual([{ values: values(), changed: ["clustered", "basemap"] }]);
		document.body.replaceChildren();
		await setup();
		await trigger("Settings").click();
		expect(document.body.textContent).not.toContain("Reset Map Options");
	});

	it("values set by the host update the inputs and fire nothing", async () => {
		const { state } = await setup();
		await trigger("Monitors").click();
		state.values = { ...values(), inactive: true };
		await expect.element(page.getByRole("checkbox", { name: "Inactive" })).toBeChecked();
		expect(state.calls).toEqual([]);
	});

	it("read-only: rows stay focusable with aria-disabled, triggers open, nothing changes", async () => {
		const { state } = await setup();
		state.readonly = true;
		await trigger("Monitors").click();
		const inactive = page.getByRole("checkbox", { name: "Inactive" });
		expect(inactive.element().getAttribute("aria-disabled")).toBe("true");
		expect((inactive.element() as HTMLInputElement).disabled).toBe(false);
		// Playwright won't click an aria-disabled control, so these clicks go to the elements.
		(inactive.element() as HTMLInputElement).click();
		expect((inactive.element() as HTMLInputElement).checked).toBe(false);
		(page.getByRole("checkbox", { name: "Low-cost sensors" }).element() as HTMLElement).click();
		await trigger("Settings").click();
		const select = page.getByRole("combobox", { name: "Basemap" }).element() as HTMLSelectElement;
		select.value = "outdoor-v4";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		expect(select.value).toBe("streets-v4");
		expect(state.calls).toEqual([]);
	});

	it("new groups keep the open menu open and focus on its row", async () => {
		const { state } = await setup();
		await trigger("Monitors").click();
		page.getByRole("checkbox", { name: "Inactive" }).element().focus();
		state.groups = groups().map((g) => (g.id === "monitors" ? { ...g, label: "Monitors" } : g));
		await Promise.resolve();
		expect(expanded("Monitors")).toBe("true");
		expect(document.activeElement).toBe(page.getByRole("checkbox", { name: "Inactive" }).element());
	});

	it("a focused row removed by new groups hands focus to its trigger, menu still open", async () => {
		const { state } = await setup();
		await trigger("Monitors").click();
		page.getByRole("checkbox", { name: "Inactive" }).element().focus();
		state.groups = groups().map((g) =>
			g.id === "monitors" ? { ...g, rows: g.rows.filter((r) => r.id !== "inactive") } : g
		);
		await new Promise((r) => setTimeout(r, 0));
		expect(expanded("Monitors")).toBe("true");
		expect(document.activeElement).toBe(trigger("Monitors").element());
	});

	it("a disabled group's trigger is disabled", async () => {
		const state = new ToolbarState({
			groups: groups().map((g) => (g.id === "monitors" ? { ...g, disabled: true } : g)),
			values: values()
		});
		await render(OptionsToolbarHost, { map: newMap(), state });
		expect((trigger("Monitors").element() as HTMLButtonElement).disabled).toBe(true);
	});

	it("an iconOnly trigger keeps its name for screen readers; align end anchors right", async () => {
		await setup();
		const settings = trigger("Settings").element();
		expect(settings.textContent?.includes("Settings")).toBe(true);
		await trigger("Settings").click();
		const panel = panelOf("Settings").getBoundingClientRect();
		const box = settings.getBoundingClientRect();
		expect(Math.round(panel.right)).toBe(Math.round(box.right));
	});

	it("two toolbars never share ids or an open menu", async () => {
		await setup();
		await setup();
		const triggers = page.getByRole("button", { name: "Monitors", exact: true }).elements();
		expect(triggers).toHaveLength(2);
		const ids = triggers.map((t) => t.getAttribute("aria-controls"));
		expect(new Set(ids).size).toBe(2);
		await page.getByRole("button", { name: "Monitors", exact: true }).nth(0).click();
		await userEvent.keyboard("{Escape}");
		await page.getByRole("button", { name: "Monitors", exact: true }).nth(1).click();
		expect(triggers[1].getAttribute("aria-expanded")).toBe("true");
		(page.getByTestId("outside").nth(0).element() as HTMLElement).click();
		await Promise.resolve();
		expect(triggers[1].getAttribute("aria-expanded")).toBe("false");
	});

	it("has no axe violations with a dropdown open", async () => {
		await setup();
		await trigger("Monitors").click();
		const result = await axe.run(page.getByRole("group", { name: "Map options" }).element());
		expect(result.violations).toEqual([]);
	});
});

describe("OptionsToolbar, basemap rows", () => {
	const url = (id: string) => `https://tiles.test/maps/${id}/style.json`;
	const basemapMap = () =>
		createMap({
			config: {
				maptilerKey: "k",
				basemaps: {
					styles: [
						{
							id: "streets-v4",
							style: url("streets-v4"),
							basemap: "Streets",
							name: "Default",
							isDefault: true
						},
						{
							id: "streets-v4-dark",
							style: url("streets-v4-dark"),
							basemap: "Streets",
							name: "Dark"
						},
						{
							id: "outdoor-v4",
							style: url("outdoor-v4"),
							basemap: "Outdoor",
							name: "Default",
							isDefault: true
						}
					],
					defaultId: "streets-v4"
				}
			}
		});

	async function basemapSetup() {
		const map = basemapMap();
		const gl = createFakeGl({ styleLoaded: true });
		map.attach(gl);
		const settings = settingsGroup(map, { clusters: false, reset: false });
		const state = new ToolbarState({ groups: settings.groups, values: { ...settings.defaults } });
		state.basemapKey = "basemap";
		await render(OptionsToolbarHost, { map, state });
		await trigger("Settings").click();
		return { map, gl, state };
	}

	const shownBasemap = () =>
		(page.getByRole("combobox", { name: "Map Style" }).element() as HTMLSelectElement).value;

	it("a failed style sends no change, and the rows show what the map fell back to", async () => {
		const { map, gl, state } = await basemapSetup();
		map.basemap.select("outdoor-v4");
		await expect.poll(shownBasemap).toBe("outdoor-v4");
		gl.emit("error", { error: { url: url("outdoor-v4") } });
		await expect.poll(shownBasemap).toBe("streets-v4");
		expect(state.calls).toEqual([]);
	});

	it("a resolved unlisted id sends no change, and the rows show the resolved id", async () => {
		const { map, state } = await basemapSetup();
		map.basemap.select("outdoor-v2-dark");
		await expect.poll(shownBasemap).toBe("outdoor-v4");
		expect(state.calls).toEqual([]);
	});

	it("picking a Theme sends the variant id as one change", async () => {
		const { state } = await basemapSetup();
		// Settings is end-aligned at the page's left edge here (no MapView to keep it inside).
		(page.getByRole("radio", { name: "Dark" }).element() as HTMLElement).click();
		expect(state.calls).toEqual([{ values: { basemap: "streets-v4-dark" }, changed: ["basemap"] }]);
	});
});

describe("OptionsToolbar, review fixes", () => {
	it("a group added before the open one keeps its menu open and its row focused", async () => {
		const { state } = await setup();
		await trigger("Layers").click();
		const ev = page.getByRole("checkbox", { name: "EV Chargers" }).element() as HTMLElement;
		ev.focus();
		state.groups = [
			{ id: "extra", label: "Extra", rows: [{ kind: "checkbox", id: "x", label: "X" }] },
			...groups()
		];
		await new Promise((r) => setTimeout(r, 0));
		expect(expanded("Layers")).toBe("true");
		expect(document.activeElement).toBe(ev);
	});

	it("Esc with nothing open is left to the map (a pinned card still closes)", async () => {
		await setup();
		const button = trigger("Monitors").element() as HTMLElement;
		button.focus();
		const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		button.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
	});

	it("a host that doesn't apply a change leaves the checkbox and radio as they were", async () => {
		const { state } = await setup();
		state.ignoreChanges = true;
		await trigger("Monitors").click();
		await page.getByRole("checkbox", { name: "Inactive" }).click();
		expect(state.calls).toHaveLength(1);
		expect(
			(page.getByRole("checkbox", { name: "Inactive" }).element() as HTMLInputElement).checked
		).toBe(false);
		await trigger("PM2.5").click();
		await page.getByRole("radio", { name: /Ozone/ }).click();
		// Ozone closes the menu (closesMenu); the radios are still in the page.
		const radios = [...document.querySelectorAll<HTMLInputElement>("input[type=radio]")];
		expect(radios.find((r) => r.value === "pm25")!.checked).toBe(true);
		expect(radios.find((r) => r.value === "o3")!.checked).toBe(false);
	});

	it("an action that replaces itself keeps its menu open", async () => {
		const state = new ToolbarState({ groups: [], values: {} });
		const swap = (id: string): OptionGroup[] => [
			{
				id: "tools",
				label: "Tools",
				rows: [
					{
						kind: "action",
						id,
						label: `Action ${id}`,
						onclick: () => (state.groups = swap(id === "a" ? "b" : "a"))
					}
				]
			}
		];
		state.groups = swap("a");
		await render(OptionsToolbarHost, { map: newMap(), state });
		await trigger("Tools").click();
		await page.getByRole("button", { name: "Action a" }).click();
		await expect.element(page.getByRole("button", { name: "Action b" })).toBeInTheDocument();
		expect(expanded("Tools")).toBe("true");
	});

	it("row ids can't collide with the toolbar's own ids", async () => {
		const state = new ToolbarState({
			groups: [
				{
					id: "g",
					label: "G",
					rows: [
						{ kind: "select", id: "panel", label: "Panel", choices: [{ value: "a", label: "A" }] }
					]
				}
			],
			values: { panel: "a" }
		});
		await render(OptionsToolbarHost, { map: newMap(), state });
		const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(document.querySelector("select")!.id).toMatch(/-row-panel$/);
	});
});

describe("OptionsToolbar, basemap rows after a fallback", () => {
	it("picking the failed basemap again sends a change, so the host can retry it", async () => {
		const url = (id: string) => `https://tiles.test/maps/${id}/style.json`;
		const map = createMap({
			config: {
				maptilerKey: "k",
				basemaps: {
					styles: [
						{ id: "streets-v4", style: url("streets-v4"), basemap: "Streets", isDefault: true },
						{ id: "outdoor-v4", style: url("outdoor-v4"), basemap: "Outdoor", isDefault: true }
					],
					defaultId: "streets-v4"
				}
			}
		});
		map.attach(createFakeGl({ styleLoaded: true }));
		const settings = settingsGroup(map, { clusters: false, reset: false });
		// The host saved Outdoor; it failed and the map fell back to Streets.
		const state = new ToolbarState({ groups: settings.groups, values: { basemap: "outdoor-v4" } });
		state.basemapKey = "basemap";
		await render(OptionsToolbarHost, { map, state });
		const select = document.querySelector("select")!;
		expect(select.value).toBe("streets-v4");
		select.value = "outdoor-v4";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		expect(state.calls).toEqual([{ values: { basemap: "outdoor-v4" }, changed: ["basemap"] }]);
	});
});

describe("OptionsToolbar, icon-only groups", () => {
	it("an icon-only group without an icon shows its label", async () => {
		await setup();
		const settings = trigger("Settings").element();
		const label = [...settings.querySelectorAll("span")].find((s) => s.textContent === "Settings")!;
		expect(label.getBoundingClientRect().width).toBeGreaterThan(10);
	});

	it("an icon-only group with an icon hides its label visually", async () => {
		const state = new ToolbarState({
			groups: groups().map((g) =>
				g.id === "settings" ? { ...g, icon: { svg: "<svg></svg>" } } : g
			),
			values: values()
		});
		await render(OptionsToolbarHost, { map: newMap(), state });
		const settings = trigger("Settings").element();
		const label = [...settings.querySelectorAll("span")].find((s) => s.textContent === "Settings")!;
		expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(1);
	});
});

describe("OptionsToolbar, final review fixes", () => {
	it("unchecking a group's last child leaves its list open, focus on that child", async () => {
		const { state } = await setup({
			values: { ...values(), "type:purpleair": true, "type:airgradient": false }
		});
		await trigger("Monitors").click();
		const purple = page.getByRole("checkbox", { name: "PurpleAir" }).element() as HTMLInputElement;
		purple.focus();
		await userEvent.keyboard(" ");
		await new Promise((r) => setTimeout(r, 0));
		expect(state.calls.at(-1)?.changed).toEqual(["type:purpleair"]);
		expect(expanded("Monitors")).toBe("true");
		expect(document.activeElement).toBe(
			page.getByRole("checkbox", { name: "PurpleAir" }).element()
		);
		expect(chevron("Low-cost sensors").getAttribute("aria-expanded")).toBe("true");
	});

	it("Esc closes a dropdown a mouse opened, with focus outside the toolbar", async () => {
		await setup();
		(page.getByTestId("outside").element() as HTMLElement).tabIndex = 0;
		(page.getByTestId("outside").element() as HTMLElement).focus();
		trigger("Layers")
			.element()
			.parentElement!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
		// Long enough for Chromium's pointer events after a layout change.
		await new Promise((r) => setTimeout(r, 300));
		expect(expanded("Layers")).toBe("true");
		await userEvent.keyboard("{Escape}");
		expect(expanded("Layers")).toBe("false");
	});

	it("a group removed while open is forgotten: it doesn't reopen, and Esc is the map's again", async () => {
		const { state } = await setup();
		await trigger("Layers").click();
		// Off the toolbar: otherwise Settings slides in under the pointer and opens on hover.
		await parkPointer();
		state.groups = groups().filter((g) => g.id !== "layers");
		// Long enough for Chromium's pointer events after a layout change.
		await new Promise((r) => setTimeout(r, 300));
		const button = trigger("Monitors").element() as HTMLElement;
		button.focus();
		const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		button.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		state.groups = groups();
		await new Promise((r) => setTimeout(r, 0));
		expect(expanded("Layers")).toBe("false");
	});

	it("a radio group without a label is named by its group", async () => {
		await setup();
		await trigger("PM2.5").click();
		expect(page.getByRole("radiogroup", { name: "PM2.5" }).query()).not.toBeNull();
	});
});

describe.each(["-1", "0"] as const)(
	"OptionsToolbar, wide, inside a focusable ancestor (tabindex %s)",
	(focusable) => {
		const withMode = (): OptionGroup[] => [
			...groups(),
			{
				id: "mode",
				label: "Mode",
				rows: [
					{
						kind: "radio",
						id: "mode",
						choices: [
							{ value: "a", label: "Alpha" },
							{ value: "b", label: "Beta" }
						]
					}
				]
			}
		];

		async function setupIn() {
			const state = new ToolbarState({ groups: withMode(), values: { ...values(), mode: "a" } });
			await render(OptionsToolbarHost, { map: newMap(), state, focusable });
			return state;
		}

		/** A press on a row's label text, not its box: the part that takes no focus. */
		const press = (label: string) => page.getByText(label, { exact: true }).click();

		const cases: Array<{
			name: string;
			menu: string;
			labels: [string, string];
			read: (s: ToolbarState) => unknown;
			after: [unknown, unknown];
		}> = [
			{
				name: "a checkbox",
				menu: "Monitors",
				labels: ["Inactive", "Inactive"],
				read: (s) => s.values.inactive,
				after: [true, false]
			},
			{
				name: "a select-all group",
				menu: "Monitors",
				labels: ["Low-cost sensors", "Low-cost sensors"],
				read: (s) => s.values["type:airgradient"],
				after: [true, false]
			},
			{
				name: "a checkbox with children",
				menu: "Layers",
				labels: ["EV Chargers", "EV Chargers"],
				read: (s) => s.values.ev,
				after: [true, false]
			},
			{
				name: "a radio",
				menu: "Mode",
				labels: ["Beta", "Alpha"],
				read: (s) => s.values.mode,
				after: ["b", "a"]
			}
		];

		for (const c of cases) {
			for (const opened of ["click", "hover"] as const) {
				it(`${c.name}: two label presses toggle twice and keep a ${opened}-opened dropdown open`, async () => {
					const state = await setupIn();
					if (opened === "click") await trigger(c.menu).click();
					else await trigger(c.menu).hover();
					expect(expanded(c.menu)).toBe("true");
					await press(c.labels[0]);
					expect(expanded(c.menu)).toBe("true");
					expect(c.read(state)).toBe(c.after[0]);
					await press(c.labels[1]);
					expect(expanded(c.menu)).toBe("true");
					expect(c.read(state)).toBe(c.after[1]);
				});
			}
		}

		it("Tab past the last row still closes", async () => {
			await setupIn();
			await trigger("Monitors").click();
			const boxes = panelOf("Monitors").querySelectorAll<HTMLInputElement>("input");
			boxes[boxes.length - 1].focus();
			await userEvent.tab();
			expect(expanded("Monitors")).toBe("false");
		});

		/** A real touch tap (Chrome fires pointerup before the mousedown that moves focus). */
		async function tap(label: string) {
			const el = page.getByText(label, { exact: true }).element();
			const r = el.getBoundingClientRect();
			const frame = (window.frameElement as HTMLElement | null)?.getBoundingClientRect();
			const x = (frame?.left ?? 0) + r.left + r.width / 2;
			const y = (frame?.top ?? 0) + r.top + r.height / 2;
			const send = cdp().send.bind(cdp()) as (m: string, p: unknown) => Promise<unknown>;
			await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
			await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await new Promise((r) => setTimeout(r, 100));
		}

		it("two touch taps on a label toggle twice and keep the dropdown open", async () => {
			const state = await setupIn();
			await trigger("Monitors").click();
			await parkPointer();
			await tap("Inactive");
			expect(expanded("Monitors")).toBe("true");
			expect(state.values.inactive).toBe(true);
			await tap("Inactive");
			expect(expanded("Monitors")).toBe("true");
			expect(state.values.inactive).toBe(false);
		});

		it("a press whose release never comes doesn't stop Tab from closing it", async () => {
			await setupIn();
			await trigger("Monitors").click();
			await parkPointer();
			const label = page.getByText("Inactive", { exact: true }).element();
			label.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
			const boxes = panelOf("Monitors").querySelectorAll<HTMLInputElement>("input");
			boxes[boxes.length - 1].focus();
			await userEvent.tab();
			expect(expanded("Monitors")).toBe("false");
		});

		it("a press released outside still lets Tab close it", async () => {
			await setupIn();
			await trigger("Monitors").click();
			await parkPointer();
			const label = page.getByText("Inactive", { exact: true }).element();
			label.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
			const outside = page.getByTestId("outside").element();
			outside.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }));
			await new Promise((r) => setTimeout(r, 20));
			const boxes = panelOf("Monitors").querySelectorAll<HTMLInputElement>("input");
			boxes[boxes.length - 1].focus();
			await userEvent.tab();
			expect(expanded("Monitors")).toBe("false");
		});
	}
);
