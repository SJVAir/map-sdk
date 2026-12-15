import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";
import { levelFor, NO_LEVEL, numericValue as readingOf } from "../../../src/lib/data/scale.js";
import {
	colorExpression,
	FALLBACK_THEME_COLORS,
	hasNumericValue,
	levelKeyExpression,
	NEUTRAL_COLOR_VAR,
	opacityExpression,
	readableTextExpression,
	themeColors
} from "../../../src/lib/plugins/style.js";
import {
	burnScale,
	dewpointScale,
	fireScale,
	heatScale,
	pm25Scale,
	smokeScale,
	temperatureScale
} from "../../fixtures/scales.js";

const NEUTRAL = "#888888";

/** The step input every range lookup uses (see `numeric` in style.ts). */
const numericValue = [
	"let",
	"v",
	["get", "value"],
	[
		"case",
		["==", ["typeof", ["var", "v"]], "number"],
		["to-number", ["var", "v"]],
		["==", ["typeof", ["var", "v"]], "string"],
		[
			"let",
			"n",
			["to-number", ["var", "v"], -1],
			[
				"case",
				["all", ["==", ["var", "n"], 0], ["!", ["in", "0", ["to-string", ["var", "v"]]]]],
				-1,
				["var", "n"]
			]
		],
		-1
	]
];

function evaluate(expr: unknown, value: unknown, type: "color" | "number" | "string" = "color") {
	const result = createExpression(expr, { type } as never);
	if (result.result !== "success") throw new Error(JSON.stringify(result.value));
	const props = value === undefined ? {} : { value };
	const out = result.value.evaluate({ zoom: 0 }, { type: 1, properties: props } as never);
	return type === "color" ? (out as { toString(): string }).toString() : out;
}

function colorOf(expr: unknown, value: unknown) {
	return evaluate(expr, value);
}

describe("NEUTRAL_COLOR_VAR", () => {
	it("names the muted token", () => {
		expect(NEUTRAL_COLOR_VAR).toBe("--muted");
	});
});

describe("colorExpression", () => {
	it("builds a step over to-number with each level min as a breakpoint", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL) as unknown[];
		expect(expr[0]).toBe("step");
		expect(expr[1]).toEqual(numericValue);
		expect(expr[2]).toBe(NEUTRAL);
		const mins = expr.slice(3).filter((_, i) => i % 2 === 0);
		expect(mins).toEqual(pm25Scale.levels.map((l) => l.min));
		const colors = expr.slice(3).filter((_, i) => i % 2 === 1);
		expect(colors).toEqual(pm25Scale.levels.map((l) => l.color));
	});

	it("matches levelFor at every pm25 boundary", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL);
		for (const level of pm25Scale.levels) {
			for (const v of [level.min!, level.max ?? level.min! + 1000]) {
				const found = levelFor(v, pm25Scale);
				const expected = found === NO_LEVEL ? NEUTRAL : found.color;
				expect(colorOf(expr, v)).toBe(colorOf(["literal", expected], undefined));
			}
		}
	});

	it("sends the boundary value to the next level", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL);
		expect(colorOf(expr, 9.1)).toBe(colorOf(["literal", "#ffff00"], undefined));
		expect(colorOf(expr, 9.0999)).toBe(colorOf(["literal", "#00e400"], undefined));
	});

	it("maps below-first, null, missing and non-numeric values to neutral", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL);
		const neutral = colorOf(["literal", NEUTRAL], undefined);
		for (const v of [-5, null, undefined, "abc"]) expect(colorOf(expr, v)).toBe(neutral);
	});

	it("maps blank strings, booleans and arrays to neutral, like levelFor", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL);
		const neutral = colorOf(["literal", NEUTRAL], undefined);
		for (const v of ["", " ", "\t"]) expect(levelFor(v, pm25Scale)).toBe(NO_LEVEL);
		for (const v of ["", " ", "\t", true, false, [5]]) expect(colorOf(expr, v)).toBe(neutral);
	});

	it("reads numeric strings as numbers, like levelFor", () => {
		const expr = colorExpression(pm25Scale, "value", NEUTRAL);
		for (const v of ["0", " 0 ", "0.0", "12", "9.1"]) {
			const found = levelFor(v, pm25Scale);
			expect(found).not.toBe(NO_LEVEL);
			expect(colorOf(expr, v)).toBe(
				colorOf(["literal", (found as { color: string }).color], undefined)
			);
		}
	});

	it("falls to neutral in a gap between levels", () => {
		const gapped = {
			...fireScale,
			levels: [
				{ ...fireScale.levels[0], min: 0, max: 5 },
				{ ...fireScale.levels[1], min: 10, max: null }
			]
		};
		const expr = colorExpression(gapped, "value", NEUTRAL);
		expect(colorOf(expr, 7)).toBe(colorOf(["literal", NEUTRAL], undefined));
		expect(colorOf(expr, 10)).toBe(colorOf(["literal", "#FF8C00"], undefined));
	});

	it("builds a match with a neutral default for category scales", () => {
		const expr = colorExpression(smokeScale, "value", NEUTRAL) as unknown[];
		expect(expr).toEqual([
			"match",
			["get", "value"],
			"light",
			"#bfc8c3",
			"medium",
			"#757b78",
			"heavy",
			"#333634",
			NEUTRAL
		]);
		expect(colorOf(expr, "nope")).toBe(colorOf(["literal", NEUTRAL], undefined));
		expect(colorOf(expr, null)).toBe(colorOf(["literal", NEUTRAL], undefined));
	});

	it("supports numeric category values", () => {
		const expr = colorExpression(heatScale, "value", NEUTRAL);
		expect(colorOf(expr, 3)).toBe(colorOf(["literal", "#c23a00"], undefined));
		expect(colorOf(expr, 9)).toBe(colorOf(["literal", NEUTRAL], undefined));
	});

	it("outputs neutral for a level with an empty color", () => {
		const expr = colorExpression(burnScale, "value", NEUTRAL) as unknown[];
		expect(expr).toEqual(["match", ["get", "value"], "discouraged", NEUTRAL, NEUTRAL]);
		const range = {
			...fireScale,
			levels: [{ ...fireScale.levels[0], color: "" }, fireScale.levels[1]]
		};
		const rexpr = colorExpression(range, "value", NEUTRAL);
		expect(colorOf(rexpr, 3)).toBe(colorOf(["literal", NEUTRAL], undefined));
	});
});

describe("range lookups with a level unbounded below", () => {
	it("keeps existing scales' expressions exactly as they were (first level from 0)", () => {
		// Written out by hand: what rangeStep built before min-null levels were handled.
		expect(colorExpression(pm25Scale, "value", NEUTRAL)).toEqual([
			"step",
			numericValue,
			NEUTRAL,
			0,
			"#00e400",
			9.1,
			"#ffff00",
			35.5,
			"#ff7e00",
			55.5,
			"#ff0000",
			125.5,
			"#8f3f97",
			225.5,
			"#7e0023"
		]);
		expect(levelKeyExpression(fireScale, "value")).toEqual([
			"step",
			numericValue,
			"",
			0,
			"sm",
			10,
			"md",
			50,
			"lg",
			150,
			"xl",
			350,
			"xxl"
		]);
	});

	it("colours a value below the first bound by the min-null level, like levelFor", () => {
		const expr = colorExpression(temperatureScale, "value", NEUTRAL);
		const freezing = colorOf(["literal", "#4c6edb"], undefined);
		for (const v of [-5, -1, 0, 31.9, "-5"]) {
			expect((levelFor(v, temperatureScale) as { key: string }).key).toBe("freezing");
			expect(colorOf(expr, v), String(v)).toBe(freezing);
		}
		expect(colorOf(expr, 32)).toBe(colorOf(["literal", "#6fa8dc"], undefined));
		expect(colorOf(expr, 110)).toBe(colorOf(["literal", "#a50026"], undefined));
		const dew = levelKeyExpression(dewpointScale, "value");
		expect(evaluate(dew, -5, "string")).toBe("very-dry");
		expect(evaluate(dew, 40, "string")).toBe("comfortable");
	});

	it("a missing or non-numeric value stays neutral, not the lowest band", () => {
		const expr = colorExpression(temperatureScale, "value", NEUTRAL);
		const neutral = colorOf(["literal", NEUTRAL], undefined);
		for (const v of [null, undefined, "", " ", "abc", true, [5]]) {
			expect(colorOf(expr, v), String(v)).toBe(neutral);
		}
		expect(evaluate(levelKeyExpression(temperatureScale, "value"), null, "string")).toBe("");
	});

	it("a level below MISSING_VALUE's -1 still leaves missing values neutral", () => {
		const negative = {
			...fireScale,
			levels: [
				{ ...fireScale.levels[0], min: -40, max: 0 },
				{ ...fireScale.levels[1], min: 0, max: null }
			]
		};
		const expr = colorExpression(negative, "value", NEUTRAL);
		expect(colorOf(expr, -5)).toBe(colorOf(["literal", "#FFD700"], undefined));
		expect(colorOf(expr, -1)).toBe(colorOf(["literal", "#FFD700"], undefined));
		expect(colorOf(expr, null)).toBe(colorOf(["literal", NEUTRAL], undefined));
	});

	it("a lone min-null level covers everything below its max", () => {
		const below = { ...fireScale, levels: [{ ...fireScale.levels[0], min: null, max: 10 }] };
		const expr = levelKeyExpression(below, "value");
		expect(evaluate(expr, -100, "string")).toBe("sm");
		expect(evaluate(expr, 10, "string")).toBe("");
		expect(evaluate(expr, null, "string")).toBe("");
	});
});

describe("opacityExpression", () => {
	it("matches level opacities and defaults to the fallback", () => {
		const expr = opacityExpression(smokeScale, "value", 0.6);
		expect(expr).toEqual([
			"match",
			["get", "value"],
			"light",
			0.2,
			"medium",
			0.3,
			"heavy",
			0.4,
			0.6
		]);
		expect(evaluate(expr, "medium", "number")).toBe(0.3);
		expect(evaluate(expr, "x", "number")).toBe(0.6);
	});

	it("returns the fallback number when no level has an opacity", () => {
		expect(opacityExpression(pm25Scale, "value", 0.6)).toBe(0.6);
	});

	it("steps over range scales and uses the fallback for uncovered values", () => {
		const scale = {
			...fireScale,
			levels: fireScale.levels.map((l, i) => ({ ...l, opacity: i === 0 ? null : 0.5 }))
		};
		const expr = opacityExpression(scale, "value", 0.9);
		expect(evaluate(expr, 5, "number")).toBe(0.9);
		expect(evaluate(expr, 10, "number")).toBe(0.5);
		expect(evaluate(expr, -1, "number")).toBe(0.9);
	});
});

describe("levelKeyExpression", () => {
	it("returns level keys, with an empty string where no level applies", () => {
		const expr = levelKeyExpression(pm25Scale, "value");
		expect(evaluate(expr, 9.1, "string")).toBe("moderate");
		expect(evaluate(expr, 9.0, "string")).toBe("good");
		expect(evaluate(expr, -2, "string")).toBe("");
		expect(evaluate(expr, null, "string")).toBe("");
		const cat = levelKeyExpression(smokeScale, "value");
		expect(evaluate(cat, "heavy", "string")).toBe("heavy");
		expect(evaluate(cat, "zzz", "string")).toBe("");
	});
});

describe("hasNumericValue", () => {
	it("agrees with numericValue on what counts as a number", () => {
		for (const value of [12, 0, -1, "12.5", "0", "-1", "", " ", "abc", true, null, undefined]) {
			const expected = readingOf(value as never) !== null;
			expect(evaluate(hasNumericValue("value"), value, "boolean" as never), String(value)).toBe(
				expected
			);
		}
	});
});

describe("focus-area colors", () => {
	it("default to fixed colors (the user's exception, 2026-11-11)", () => {
		expect(FALLBACK_THEME_COLORS.focusArea).toBe("#1f2d3d");
		expect(FALLBACK_THEME_COLORS.focusAreaCasing).toBe("#ffffff");
		expect(FALLBACK_THEME_COLORS.focusAreaWash).toBe("#ffffff");
		expect(FALLBACK_THEME_COLORS.schoolMarker).toBe("#5a6b7b");
		expect(FALLBACK_THEME_COLORS.childCareMarker).toBe("#15747c");
		expect("background" in FALLBACK_THEME_COLORS).toBe(false);
	});

	it("are the defaults with no container", () => {
		const colors = themeColors(null);
		expect(colors.focusArea).toBe("#1f2d3d");
		expect(colors.focusAreaCasing).toBe("#ffffff");
		expect(colors.focusAreaWash).toBe("#ffffff");
	});
});

describe("the school markers' count text contrast", () => {
	/** WCAG 2.2 relative luminance of a #rrggbb color. */
	function luminance(hex: string): number {
		const [r, g, b] = [1, 3, 5].map((i) => {
			const c = parseInt(hex.slice(i, i + 2), 16) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	}
	const contrast = (a: string, b: string) => {
		const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (hi + 0.05) / (lo + 0.05);
	};

	it("white 12px bold on the child-care fill is at least 4.5:1", () => {
		expect(contrast("#ffffff", FALLBACK_THEME_COLORS.childCareMarker)).toBeGreaterThanOrEqual(4.5);
	});

	it("white 12px bold on the school fill is at least 4.5:1", () => {
		expect(contrast("#ffffff", FALLBACK_THEME_COLORS.schoolMarker)).toBeGreaterThanOrEqual(4.5);
	});
});

describe("readableTextExpression", () => {
	// Count numbers (0.1.0-beta.19): black or white, whichever reads better on the level's color.
	const black = "rgba(0,0,0,1)";
	const white = "rgba(255,255,255,1)";

	it("gives black on a light level and white on a dark one", () => {
		const expr = readableTextExpression(pm25Scale, "value", "#9ca3af");
		expect(evaluate(expr, 5)).toBe(black); // Good, #00e400
		expect(evaluate(expr, 300)).toBe(white); // Hazardous, #7e0023
	});

	it("falls back by the neutral color, so a light and a dark theme each read", () => {
		expect(evaluate(readableTextExpression(pm25Scale, "value", "#e5e7eb"), null)).toBe(black);
		expect(evaluate(readableTextExpression(pm25Scale, "value", "#1f2937"), null)).toBe(white);
	});

	it("gives black on the notices' pink, not --background (WCAG 1.4.3)", () => {
		const pink: typeof smokeScale = {
			...smokeScale,
			levels: [{ ...smokeScale.levels[0], key: "notice", value: "notice", color: "#e64980" }]
		};
		expect(evaluate(readableTextExpression(pink, "value", "#9ca3af"), "notice")).toBe(black);
	});
});
