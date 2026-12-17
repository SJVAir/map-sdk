import { describe, expect, it } from "vitest";
import type { BasemapConfig } from "../../../src/lib/core/basemap.svelte.js";
import { createMap } from "../../../src/lib/core/create-map.svelte.js";
import {
	basemapOptions,
	hmsOptions,
	schoolsOptions,
	settingsGroup
} from "../../../src/lib/options/presets.js";
import type { OptionRow, OptionsPreset } from "../../../src/lib/options/types.js";
import { carryClustered } from "../../../src/lib/options/values.js";

const url = (id: string) => `https://tiles.test/maps/${id}/style.json`;
const style = (id: string, basemap: string, name: string, isDefault = false) => ({
	id,
	style: url(id),
	basemap,
	name,
	isDefault
});

const basemaps: BasemapConfig = {
	styles: [
		style("outdoor-v4", "Outdoor", "Default", true),
		style("outdoor-v4-dark", "Outdoor", "Dark"),
		style("satellite-v4", "Satellite", "Default", true),
		style("streets-v4", "Streets", "Default", true),
		style("streets-v4-dark", "Streets", "Dark"),
		style("streets-v4-pastel", "Streets", "Pastel")
	],
	defaultId: "streets-v4"
};

const mapWith = (config: BasemapConfig = basemaps) =>
	createMap({ config: { maptilerKey: "k", basemaps: config } });

const select = (rows: OptionRow[]) =>
	rows.find((r): r is Extract<OptionRow, { kind: "select" }> => r.kind === "select");
const radio = (rows: OptionRow[]) =>
	rows.find((r): r is Extract<OptionRow, { kind: "radio" }> => r.kind === "radio");

describe("basemapOptions", () => {
	it("a Basemap select with one choice per basemap: its default variant, matching its others", () => {
		const { rows, key, defaults } = basemapOptions(mapWith());
		expect(key).toBe("basemap");
		expect(defaults).toEqual({ basemap: "streets-v4" });
		const s = select(rows)!;
		expect(s.label).toBe("Map Style");
		expect(s.id).toBe("basemap");
		expect(s.choices).toEqual([
			{ value: "outdoor-v4", label: "Outdoor", matches: ["outdoor-v4-dark"] },
			{ value: "satellite-v4", label: "Satellite", matches: [] },
			{ value: "streets-v4", label: "Streets", matches: ["streets-v4-dark", "streets-v4-pastel"] }
		]);
	});

	it("Theme radios list the current basemap's variants", () => {
		const map = mapWith();
		map.basemap.select("outdoor-v4-dark");
		const r = radio(basemapOptions(map).rows)!;
		expect(r.label).toBe("Theme");
		expect(r.id).toBe("basemap");
		expect(r.choices.map((c) => [c.value, c.label])).toEqual([
			["outdoor-v4", "Default"],
			["outdoor-v4-dark", "Dark"]
		]);
	});

	it("leaves out the Theme radios for a basemap with one variant", () => {
		const map = mapWith();
		map.basemap.select("satellite-v4");
		expect(radio(basemapOptions(map).rows)).toBeUndefined();
	});

	it("leaves out the select when there's one basemap (Streets only)", () => {
		const streets: BasemapConfig = {
			styles: basemaps.styles.filter((s) => s.basemap === "Streets"),
			defaultId: "streets-v4"
		};
		const { rows } = basemapOptions(mapWith(streets));
		expect(select(rows)).toBeUndefined();
		expect(radio(rows)!.choices).toHaveLength(3);
	});

	it("an unnamed style is its own basemap, labelled by its id", () => {
		const { rows } = basemapOptions(
			mapWith({
				styles: [
					{ id: "a", style: "x" },
					{ id: "b", style: "y" }
				],
				defaultId: "a"
			})
		);
		expect(select(rows)!.choices.map((c) => c.label)).toEqual(["a", "b"]);
	});

	it("takes a key and icons", () => {
		const icon = { svg: "<svg></svg>" };
		const { rows, key } = basemapOptions(mapWith(), { key: "bm", icons: { basemap: icon } });
		expect(key).toBe("bm");
		expect(select(rows)!.id).toBe("bm");
		expect(select(rows)!.icon).toBe(icon);
	});
});

describe("settingsGroup", () => {
	it("is monitor-map's Settings: icon-only, end-aligned, clusters, basemap rows, reset", () => {
		const { groups, defaults } = settingsGroup(mapWith());
		expect(groups).toHaveLength(1);
		const [g] = groups;
		expect(g).toMatchObject({ id: "settings", label: "Settings", iconOnly: true, align: "end" });
		expect(g.rows.map((r) => r.kind)).toEqual([
			"checkbox",
			"separator",
			"select",
			"radio",
			"separator",
			"reset"
		]);
		expect(g.rows[0]).toMatchObject({ id: "clustered", label: "Marker Clusters" });
		expect(g.rows.at(-1)).toMatchObject({ label: "Reset Map Options" });
		expect(defaults).toEqual({ clustered: true, basemap: "streets-v4" });
	});

	describe("Marker Clusters per type", () => {
		const ev = { svg: "<svg></svg>" };
		const pin = { svg: "<svg><circle/></svg>" };

		it("is a group over one checkbox per type, in list order, each on", () => {
			const { groups, defaults } = settingsGroup(mapWith(), {
				clusters: {
					icon: pin,
					types: [
						{ id: "monitors" },
						{ id: "sprayNotices" },
						{ id: "ev", label: "EV Chargers", icon: ev }
					]
				}
			});
			const row = groups[0].rows[0];
			expect(row).toMatchObject({
				kind: "group",
				id: "clustered",
				label: "Marker Clusters",
				icon: pin
			});
			if (row.kind !== "group") throw new Error("not a group");
			expect(row.children.map((c) => [c.kind, c.id, c.label])).toEqual([
				["checkbox", "clustered:monitors", "Monitors"],
				["checkbox", "clustered:sprayNotices", "Pesticide Sprays"],
				["checkbox", "clustered:ev", "EV Chargers"]
			]);
			expect(row.children[2].icon).toBe(ev);
			expect(defaults).toEqual({
				"clustered:monitors": true,
				"clustered:sprayNotices": true,
				"clustered:ev": true,
				basemap: "streets-v4"
			});
		});

		it("builds the type keys on the clusters key", () => {
			const { groups, defaults } = settingsGroup(mapWith(), {
				clusters: { key: "clusters", types: [{ id: "monitors" }] },
				basemap: false,
				reset: false
			});
			expect(groups[0].rows[0]).toMatchObject({ kind: "group", id: "clusters" });
			expect(defaults).toEqual({ "clusters:monitors": true });
		});

		it("an empty list keeps the single checkbox", () => {
			const { groups, defaults } = settingsGroup(mapWith(), {
				clusters: { types: [] },
				basemap: false,
				reset: false
			});
			expect(groups[0].rows[0]).toMatchObject({ kind: "checkbox", id: "clustered" });
			expect(defaults).toEqual({ clustered: true });
		});

		it("refuses a type listed twice, naming it", () => {
			expect(() =>
				settingsGroup(mapWith(), { clusters: { types: [{ id: "monitors" }, { id: "monitors" }] } })
			).toThrow(/"monitors"/);
		});

		it("a host's own type needs a label", () => {
			settingsGroup(mapWith(), {
				// @ts-expect-error -- only map-sdk's own types are labelled by map-sdk
				clusters: { types: [{ id: "ev" }] }
			});
		});
	});

	it("leaves out what's turned off, and never two separators in a row", () => {
		const { groups, defaults } = settingsGroup(mapWith(), { clusters: false, reset: false });
		expect(groups[0].rows.map((r) => r.kind)).toEqual(["select", "radio"]);
		expect(defaults).toEqual({ basemap: "streets-v4" });
	});
});

describe("carryClustered with settingsGroup", () => {
	const evGroup: OptionsPreset = {
		groups: [
			{
				id: "layers",
				label: "Layers",
				rows: [
					{
						kind: "group",
						id: "ev",
						label: "EV Chargers",
						children: [
							{ kind: "checkbox", id: "ev:lvl2", label: "Level 2" },
							{ kind: "checkbox", id: "ev:lvl3", label: "Level 3" }
						]
					}
				]
			}
		],
		defaults: { "ev:lvl2": false, "ev:lvl3": false }
	};
	const toolbar = (settings: OptionsPreset): OptionsPreset => ({
		groups: [...evGroup.groups, ...settings.groups],
		defaults: { ...evGroup.defaults, ...settings.defaults }
	});
	const types = [{ id: "monitors" as const }, { id: "sprayNotices" as const }];

	it("finds the Marker Clusters row behind a host group shaped like it", () => {
		const settings = settingsGroup(mapWith(), { clusters: { types } });
		expect(carryClustered({ clustered: false, "ev:lvl2": true }, toolbar(settings))).toEqual({
			"clustered:monitors": false,
			"clustered:sprayNotices": false,
			"ev:lvl2": true
		});
	});

	it("finds a custom clusters key, and a row the host copied", () => {
		const settings = settingsGroup(mapWith(), { clusters: { key: "mc", types } });
		const copied: OptionsPreset = {
			...settings,
			groups: settings.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r })) }))
		};
		const carried = { "mc:monitors": false, "mc:sprayNotices": false };
		expect(carryClustered({ mc: false }, toolbar(settings))).toEqual(carried);
		expect(carryClustered({ mc: false }, toolbar(copied))).toEqual(carried);
	});
});

describe("hmsOptions and schoolsOptions", () => {
	it("give one checkbox row each, on by default", () => {
		const map = mapWith();
		expect(hmsOptions(map)).toEqual({
			row: { kind: "checkbox", id: "fireAndSmoke", label: "Fire & Smoke" },
			defaults: { fireAndSmoke: true }
		});
		expect(schoolsOptions(map, { key: "kids" })).toEqual({
			row: { kind: "checkbox", id: "kids", label: "Schools & Child Care" },
			defaults: { kids: true }
		});
	});
});
