import { describe, expect, it } from "vitest";
import type { OptionChoice, OptionRow, OptionValues } from "../../../src/lib/options/types.js";
import {
	applyGroup,
	applyReset,
	applyValue,
	carryClustered,
	choiceFor,
	choiceRuns,
	groupStatus
} from "../../../src/lib/options/values.js";

type GroupRow = Extract<OptionRow, { kind: "group" }>;

const group: GroupRow = {
	kind: "group",
	id: "low-cost",
	label: "Low-cost sensors",
	children: [
		{ kind: "checkbox", id: "type:purpleair", label: "PurpleAir" },
		{ kind: "checkbox", id: "type:airgradient", label: "AirGradient" }
	]
};

describe("groupStatus", () => {
	it("is checked when every child is on", () => {
		expect(groupStatus(group, { "type:purpleair": true, "type:airgradient": true })).toBe(
			"checked"
		);
	});

	it("is unchecked when every child is off or unset", () => {
		expect(groupStatus(group, { "type:purpleair": false })).toBe("unchecked");
	});

	it("is indeterminate when the children differ", () => {
		expect(groupStatus(group, { "type:purpleair": true, "type:airgradient": false })).toBe(
			"indeterminate"
		);
	});

	it("is empty with no children", () => {
		expect(groupStatus({ ...group, children: [] }, {})).toBe("empty");
	});
});

describe("applyGroup", () => {
	it("sets only the listed children, and names only those that flipped", () => {
		const values: OptionValues = {
			"type:purpleair": true,
			"type:airgradient": false,
			"type:airnow": false,
			clustered: true
		};
		const result = applyGroup(group, values, true);
		expect(result.values).toEqual({
			"type:purpleair": true,
			"type:airgradient": true,
			"type:airnow": false,
			clustered: true
		});
		expect(result.changed).toEqual(["type:airgradient"]);
		expect(values["type:airgradient"]).toBe(false);
	});

	it("turning a checked group off clears every child", () => {
		const result = applyGroup(group, { "type:purpleair": true, "type:airgradient": true }, false);
		expect(result.changed).toEqual(["type:purpleair", "type:airgradient"]);
	});
});

describe("applyValue", () => {
	it("changes one key", () => {
		const values: OptionValues = { pollutant: "pm25", clustered: true };
		const result = applyValue("pollutant", "o3", values);
		expect(result).toEqual({
			values: { pollutant: "o3", clustered: true },
			changed: ["pollutant"]
		});
		expect(result.values).not.toBe(values);
		expect(values.pollutant).toBe("pm25");
	});

	it("an equal value changes nothing", () => {
		expect(applyValue("pollutant", "pm25", { pollutant: "pm25" }).changed).toEqual([]);
	});
});

describe("applyReset", () => {
	it("puts the defaults over the values, keeping keys the defaults don't name", () => {
		const result = applyReset(
			{ pollutant: "pm25", clustered: true },
			{ pollutant: "o3", clustered: true, extra: false }
		);
		expect(result.values).toEqual({ pollutant: "pm25", clustered: true, extra: false });
		expect(result.changed).toEqual(["pollutant"]);
	});

	it("at the defaults already, changes nothing", () => {
		expect(applyReset({ a: true }, { a: true }).changed).toEqual([]);
	});

	it("reset puts the weather row's defaults back as one change", () => {
		const result = applyReset(
			{ weatherStations: false, "weatherStations:reading": "temperature" },
			{ weatherStations: true, "weatherStations:reading": "wind", other: 1 as never }
		);
		expect(result.changed).toEqual(["weatherStations", "weatherStations:reading"]);
		expect(result.values).toEqual({
			weatherStations: false,
			"weatherStations:reading": "temperature",
			other: 1
		});
	});
});

describe("choiceFor", () => {
	const row = {
		choices: [
			{ value: "streets-v4", label: "Streets", matches: ["streets-v4-dark"] },
			{ value: "outdoor-v4", label: "Outdoor" }
		]
	};

	it("finds a choice by value, then by matches", () => {
		expect(choiceFor(row, "outdoor-v4")?.label).toBe("Outdoor");
		expect(choiceFor(row, "streets-v4-dark")?.label).toBe("Streets");
		expect(choiceFor(row, "nope")).toBeUndefined();
	});
});

describe("choiceRuns", () => {
	const c = (value: string, group?: string): OptionChoice => ({ value, label: value, group });
	const [a, b, cc, d, e, f] = [c("a"), c("b", "G"), c("c", "G"), c("d", "H"), c("e", "G"), c("f")];

	it("splits at each change of group, keeping order and repeats", () => {
		expect(choiceRuns([a, b, cc, d, e, f])).toEqual([
			{ group: null, choices: [a] },
			{ group: "G", choices: [b, cc] },
			{ group: "H", choices: [d] },
			{ group: "G", choices: [e] },
			{ group: null, choices: [f] }
		]);
	});

	it("counts a blank group as none", () => {
		const blank = c("x", "  ");
		expect(choiceRuns([a, blank])).toEqual([{ group: null, choices: [a, blank] }]);
	});

	it("gives nothing for no choices, and one run for no groups", () => {
		expect(choiceRuns([])).toEqual([]);
		expect(choiceRuns([a, f])).toEqual([{ group: null, choices: [a, f] }]);
	});
});

describe("carryClustered", () => {
	const settings = {
		groups: [],
		defaults: { "clustered:monitors": true, "clustered:ev": true, basemap: "streets-v4" }
	};

	it("carries a saved single switch to every type, and drops it", () => {
		expect(carryClustered({ clustered: false, basemap: "outdoor-v4" }, settings)).toEqual({
			"clustered:monitors": false,
			"clustered:ev": false,
			basemap: "outdoor-v4"
		});
	});

	it("keeps a type's own saved value", () => {
		expect(carryClustered({ clustered: false, "clustered:ev": true }, settings)).toEqual({
			"clustered:monitors": false,
			"clustered:ev": true
		});
	});

	it("leaves values alone without a saved switch, or without per-type keys", () => {
		const values = { "clustered:monitors": false };
		expect(carryClustered(values, settings)).toBe(values);
		const single = { clustered: false };
		expect(carryClustered(single, { groups: [], defaults: { clustered: true } })).toBe(single);
	});

	it("never takes a host's own group row for the clusters row", () => {
		const ev = {
			groups: [
				{
					id: "layers",
					label: "Layers",
					rows: [
						{
							kind: "group" as const,
							id: "ev",
							label: "EV Chargers",
							children: [
								{ kind: "checkbox" as const, id: "ev:lvl2", label: "Level 2" },
								{ kind: "checkbox" as const, id: "ev:lvl3", label: "Level 3" }
							]
						}
					]
				}
			],
			defaults: { "ev:lvl2": false, "ev:lvl3": false, "clustered:monitors": true }
		};
		expect(carryClustered({ ev: true, clustered: false }, ev)).toEqual({
			ev: true,
			"clustered:monitors": false
		});
	});

	it("reads another clusters key", () => {
		expect(
			carryClustered(
				{ clusters: true },
				{ groups: [], defaults: { "clusters:monitors": true } },
				"clusters"
			)
		).toEqual({ "clusters:monitors": true });
	});
});
