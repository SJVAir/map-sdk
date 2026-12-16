import { describe, expect, it } from "vitest";
import { methodLabel, summarize } from "../../../src/lib/presets/spray-summary.js";
import { SPRAY_METHODS, sprayNotice } from "../../fixtures/spray-notices.js";

const DICHLORO = {
	id: "c2",
	name: "1,3-DICHLOROPROPENE",
	display_name: "1,3-Dichloropropene",
	is_of_concern: true
};
const CHLOROPICRIN = {
	id: "c3",
	name: "CHLOROPICRIN",
	display_name: "Chloropicrin",
	is_of_concern: true
};
const SULFUR = { id: "c4", name: "SULFUR", display_name: "", is_of_concern: false };

/** 13 notices an hour apart: the first five field fumigation, then a mix. */
function thirteen() {
	return Array.from({ length: 13 }, (_, i) => {
		const ground = i === 7 || i === 11;
		return sprayNotice(`n${i + 1}`, {
			hours: i * 12,
			aerial_ground: ground ? "G" : "F",
			application_method: ground ? "Ground" : "Field Fumigation",
			chemicals: i === 6 || i === 8 || i === 12 ? [DICHLORO] : i === 9 ? [CHLOROPICRIN] : []
		});
	});
}

describe("summarize", () => {
	it("shows the first five and sums up the other eight", () => {
		const notices = thirteen();
		const { rows, rest } = summarize(notices, SPRAY_METHODS);
		expect(rows.map((n) => n.id)).toEqual(["n1", "n2", "n3", "n4", "n5"]);
		expect(rest).not.toBeNull();
		expect(rest!.count).toBe(8);
		expect(rest!.first).toBe(notices[5].scheduled_application);
		expect(rest!.last).toBe(notices[12].scheduled_application);
	});

	it("counts the rest's methods, largest first, summing to the rest", () => {
		const { rest } = summarize(thirteen(), SPRAY_METHODS);
		expect(rest!.methods).toEqual([
			{ label: "Field fumigation", count: 6 },
			{ label: "Ground", count: 2 }
		]);
		expect(rest!.methods.reduce((sum, m) => sum + m.count, 0)).toBe(rest!.count);
	});

	it("lists each of the rest's chemicals once, keeping its concern", () => {
		const { rest } = summarize(thirteen(), SPRAY_METHODS);
		expect(rest!.chemicals).toEqual([
			{ name: "1,3-Dichloropropene", concern: true },
			{ name: "Chloropicrin", concern: true }
		]);
	});

	it("marks a chemical of concern if any of its notices says so", () => {
		const plain = { ...DICHLORO, is_of_concern: false };
		const notices = Array.from({ length: 7 }, (_, i) =>
			sprayNotice(`n${i}`, { hours: i, chemicals: i === 5 ? [plain] : i === 6 ? [DICHLORO] : [] })
		);
		expect(summarize(notices, SPRAY_METHODS).rest!.chemicals).toEqual([
			{ name: "1,3-Dichloropropene", concern: true }
		]);
	});

	it("names a chemical by its CDPR name when it has no display name", () => {
		const notices = Array.from({ length: 6 }, (_, i) =>
			sprayNotice(`n${i}`, { hours: i, chemicals: i === 5 ? [SULFUR] : [] })
		);
		expect(summarize(notices, SPRAY_METHODS).rest!.chemicals).toEqual([
			{ name: "SULFUR", concern: false }
		]);
	});

	it("has no rest for five notices or fewer", () => {
		const five = thirteen().slice(0, 5);
		expect(summarize(five, SPRAY_METHODS)).toEqual({ rows: five, rest: null });
		const one = [sprayNotice("n1")];
		expect(summarize(one, SPRAY_METHODS)).toEqual({ rows: one, rest: null });
	});

	it("takes another number of rows", () => {
		const { rows, rest } = summarize(thirteen(), SPRAY_METHODS, 3);
		expect(rows).toHaveLength(3);
		expect(rest!.count).toBe(10);
	});
});

describe("methodLabel", () => {
	it("is the meta's label for the code, else SprayDays' wording, else the code", () => {
		expect(methodLabel(sprayNotice("n1"), SPRAY_METHODS)).toBe("Field fumigation");
		expect(methodLabel(sprayNotice("n1"), {})).toBe("Field Fumigation");
		expect(methodLabel(sprayNotice("n1", { application_method: " " }), {})).toBe("F");
	});
});
