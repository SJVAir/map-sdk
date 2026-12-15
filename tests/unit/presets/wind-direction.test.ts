import { describe, expect, it } from "vitest";
import { compassPoint } from "../../../src/lib/presets/wind-direction.js";

describe("compassPoint", () => {
	it("wraps north", () => {
		for (const degrees of [0, 360, 359, -10, 720]) expect(compassPoint(degrees)).toBe("n");
	});

	it("rounds at the sector edge", () => {
		expect(compassPoint(22.4)).toBe("n");
		expect(compassPoint(22.5)).toBe("ne");
		expect(compassPoint(337.4)).toBe("nw");
		expect(compassPoint(337.5)).toBe("n");
	});

	it("names the cardinal and intercardinal points", () => {
		expect(compassPoint(45)).toBe("ne");
		expect(compassPoint(90)).toBe("e");
		expect(compassPoint(135)).toBe("se");
		expect(compassPoint(180)).toBe("s");
		expect(compassPoint(225)).toBe("sw");
		expect(compassPoint(270)).toBe("w");
		expect(compassPoint(315)).toBe("nw");
	});
});
