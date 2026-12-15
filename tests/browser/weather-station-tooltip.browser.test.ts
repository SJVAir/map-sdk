import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import type { FeatureListItem } from "../../src/lib/core/plugin.js";
import { createDefaultFormat } from "../../src/lib/data/format.js";
import { defaultMessages } from "../../src/lib/data/messages.js";
import { levelFor } from "../../src/lib/data/scale.js";
import type { Scale } from "../../src/lib/data/scale-types.js";
import type { WeatherStationProperties } from "../../src/lib/data/types.js";
import WeatherStationTooltip from "../../src/lib/presets/WeatherStationTooltip.svelte";
import { precipitationScale, temperatureScale, windspeedScale } from "../fixtures/scales.js";

const format = createDefaultFormat("America/Los_Angeles");
const AS_OF = "as of 4:00 pm Monday Dec 14, 2026";
const TIMESTAMP = "2026-12-15T00:00:00Z";

function station(extra: Partial<WeatherStationProperties> = {}): WeatherStationProperties {
	return {
		id: "s1",
		name: "Fresno State",
		device: "CIMIS Weather Station",
		value: 72.4,
		direction: null,
		timestamp: TIMESTAMP,
		isActive: true,
		reading: "temperature",
		...extra
	} as WeatherStationProperties;
}

function item(
	s: WeatherStationProperties,
	scale: Scale | null,
	precision: number
): FeatureListItem {
	return {
		refKey: "feature:s1",
		ref: { kind: "feature", id: "s1" },
		name: s.name as string,
		value: s.value,
		level: scale ? levelFor(s.value, scale) : levelFor(null, temperatureScale),
		units: scale?.units ?? "°F",
		precision,
		lngLat: [-119.7, 36.7],
		selectable: false
	} as FeatureListItem;
}

// The screen-reader pauses are swapped for a space, so the text reads as it looks.
const text = (root: Element) => {
	const copy = root.cloneNode(true) as Element;
	for (const pause of copy.querySelectorAll(".mapsdk-reading-pause")) pause.replaceWith(" ");
	return copy.textContent!.replace(/\s+/g, " ").trim();
};

function show(s: WeatherStationProperties, scale: Scale | null, precision = 1) {
	render(WeatherStationTooltip, {
		item: item(s, scale, precision),
		station: s,
		scale,
		messages: defaultMessages,
		format
	});
	return [...document.querySelectorAll<HTMLElement>(".mapsdk-weather-tip")].at(-1)!;
}

const boxOf = (root: HTMLElement) => root.querySelector(".mapsdk-reading-box") as HTMLElement;

describe("WeatherStationTooltip", () => {
	it("temperature: name, value with units and level, as of, device", async () => {
		const root = show(station(), temperatureScale);
		expect(text(root)).toBe(`Fresno State 72.4 °F · Mild ${AS_OF} CIMIS Weather Station`);
		expect(getComputedStyle(boxOf(root)).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
		expect(boxOf(root)).not.toHaveClass("neutral");
	});

	it("zero degrees reads 0.0 °F · Freezing", async () => {
		const root = show(station({ value: 0 }), temperatureScale);
		expect(text(root)).toContain("0.0 °F · Freezing");
		expect(text(root)).not.toContain("No reading");
	});

	it("zero inches reads 0.00 in · None", async () => {
		const root = show(station({ value: 0, reading: "precipitation" }), precipitationScale, 2);
		expect(text(root)).toContain("0.00 in · None");
	});

	it("precipitation: today since midnight", async () => {
		const root = show(station({ value: 0.25, reading: "precipitation" }), precipitationScale, 2);
		expect(text(root)).toBe(
			"Fresno State 0.25 in · Moderate Today since midnight · as of 4:00 pm Monday Dec 14, 2026 CIMIS Weather Station"
		);
	});

	it("wind: speed from the compass point", async () => {
		const root = show(station({ value: 12.6, direction: 270, reading: "wind" }), windspeedScale);
		expect(text(root)).toBe(
			`Fresno State 12.6 mph · Gentle breeze 12.6 mph from the west CIMIS Weather Station ${AS_OF}`
		);
	});

	it("calm wind or no direction: no direction line", async () => {
		const calm = show(station({ value: 0.5, direction: 90, reading: "wind" }), windspeedScale);
		expect(text(calm)).not.toContain("from the");
		expect(text(calm)).toContain(AS_OF);
		const none = show(station({ value: 12.6, direction: null, reading: "wind" }), windspeedScale);
		expect(text(none)).not.toContain("from the");
		expect(text(none)).toContain(AS_OF);
	});

	it("inactive: no recent reading and the last reading time, neutral box", async () => {
		const root = show(station({ isActive: false }), temperatureScale);
		expect(text(root)).toBe(
			"Fresno State No recent reading Last reading 4:00 pm Monday Dec 14, 2026 CIMIS Weather Station"
		);
		expect(boxOf(root)).toHaveClass("neutral");
		const noTime = show(station({ isActive: false, timestamp: null }), temperatureScale);
		expect(text(noTime)).not.toContain("Last reading");
	});

	it("active with no value: No reading, neutral box", async () => {
		const root = show(station({ value: null }), temperatureScale);
		expect(text(root)).toBe(`Fresno State No reading ${AS_OF} CIMIS Weather Station`);
		expect(boxOf(root)).toHaveClass("neutral");
	});

	it("no scale yet: value with units, neutral box", async () => {
		const root = show(station(), null);
		expect(text(root)).toBe(`Fresno State 72.4 °F ${AS_OF} CIMIS Weather Station`);
		expect(boxOf(root)).toHaveClass("neutral");
	});

	it("has no axe violations", async () => {
		const root = show(station({ value: 12.6, direction: 270, reading: "wind" }), windspeedScale);
		const result = await axe.run(root);
		expect(result.violations).toEqual([]);
	});
});
