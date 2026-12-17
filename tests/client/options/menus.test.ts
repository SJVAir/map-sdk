import { describe, expect, it } from "vitest";
import { OptionsMenus } from "../../../src/lib/options/menus.svelte.js";

describe("OptionsMenus group dropdowns", () => {
	it("a group not yet shown reads as its starting state", () => {
		const menus = new OptionsMenus();
		expect(menus.groupOpen("a", true)).toBe(true);
		expect(menus.groupOpen("a", false)).toBe(false);
	});

	it("keeps the starting state from the first time it is shown", () => {
		const menus = new OptionsMenus();
		menus.showGroup("a", true);
		// Its children all turned off since: it stays open.
		expect(menus.groupOpen("a", false)).toBe(true);
		menus.showGroup("a", false);
		expect(menus.groupOpen("a", false)).toBe(true);
	});

	it("toggles and opens a group, which then stays as set", () => {
		const menus = new OptionsMenus();
		menus.showGroup("a", true);
		menus.toggleGroup("a", true);
		expect(menus.groupOpen("a", true)).toBe(false);
		menus.toggleGroup("a", true);
		expect(menus.groupOpen("a", false)).toBe(true);
		menus.toggleGroup("a", false);
		menus.openGroup("a");
		expect(menus.groupOpen("a", false)).toBe(true);
	});

	it("toggling a group never shown starts from its starting state", () => {
		const menus = new OptionsMenus();
		menus.toggleGroup("b", false);
		expect(menus.groupOpen("b", false)).toBe(true);
	});

	it("closing every menu leaves the groups as they were", () => {
		const menus = new OptionsMenus();
		menus.showGroup("a", true);
		menus.toggleGroup("a", true);
		menus.toggle("settings", true);
		menus.closeAll();
		menus.keepOnly(new Set());
		expect(menus.groupOpen("a", true)).toBe(false);
	});
});
