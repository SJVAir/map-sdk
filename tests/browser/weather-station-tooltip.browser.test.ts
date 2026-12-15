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
import {
	dewpointScale,
	humidityScale,
	precipitationScale,
	temperatureScale,
	windspeedScale
} from "../fixtures/scales.js";

const format = createDefaultFormat("America/Los_Angeles");
const AT = "4:00 pm Monday Dec 14, 2026";
const TIMESTAMP = "2026-12-15T00:00:00Z";
/** "Updated …": how long ago depends on today, so specs match it loosely. */
const AGO = "Updated \\S.*";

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
	it("temperature: the box has only the reading, value and units", async () => {
		const root = show(station(), temperatureScale);
		expect(text(boxOf(root))).toBe("Temperature 72 °F");
		expect(text(root)).toMatch(new RegExp(`^Temperature 72 °F ${AT} Fresno State Mild ${AGO}$`));
		expect(getComputedStyle(boxOf(root)).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
		expect(boxOf(root)).not.toHaveClass("neutral");
	});

	it("leaves the device out and underlines the name, as a monitor's", async () => {
		const root = show(station(), temperatureScale);
		expect(text(root)).not.toContain("CIMIS Weather Station");
		const name = root.querySelector(".mapsdk-weather-name") as HTMLElement;
		expect(name.textContent).toBe("Fresno State");
		expect(getComputedStyle(name).textDecorationLine).toBe("underline");
	});

	it("zero degrees reads 0 °F, Freezing", async () => {
		const root = show(station({ value: 0 }), temperatureScale);
		expect(text(boxOf(root))).toBe("Temperature 0 °F");
		expect(text(root)).toContain("Fresno State Freezing");
		expect(text(root)).not.toContain("No reading");
	});

	it("temperature rounds to a whole degree, as the marker does", async () => {
		expect(text(boxOf(show(station({ value: 72.5 }), temperatureScale)))).toBe("Temperature 73 °F");
		expect(text(boxOf(show(station({ value: -0.4 }), temperatureScale)))).toBe("Temperature 0 °F");
	});

	it("dew point and humidity round to whole numbers, as their markers do", async () => {
		const dew = show(station({ value: 44.6, reading: "dewpoint" }), dewpointScale);
		expect(text(boxOf(dew))).toBe("Dew Point 45 °F");
		const humid = show(station({ value: 89.04, reading: "humidity" }), humidityScale);
		expect(text(boxOf(humid))).toBe("Humidity 89 %");
	});

	it("other readings keep their precision", async () => {
		const root = show(station({ value: 12.6, direction: 270, reading: "wind" }), windspeedScale);
		expect(text(boxOf(root))).toBe("Wind 12.6 mph");
	});

	it("zero inches reads 0.00 in, None", async () => {
		const root = show(station({ value: 0, reading: "precipitation" }), precipitationScale, 2);
		expect(text(boxOf(root))).toBe("Precipitation 0.00 in");
		expect(text(root)).toContain("Fresno State None Since midnight");
	});

	it("precipitation: since midnight under the level", async () => {
		const root = show(station({ value: 0.25, reading: "precipitation" }), precipitationScale, 2);
		expect(text(root)).toMatch(
			new RegExp(`^Precipitation 0.25 in ${AT} Fresno State Moderate Since midnight ${AGO}$`)
		);
	});

	it("wind: the compass point under the level", async () => {
		const root = show(station({ value: 12.6, direction: 270, reading: "wind" }), windspeedScale);
		expect(text(boxOf(root))).toBe("Wind 12.6 mph");
		expect(text(root)).toMatch(
			new RegExp(`^Wind 12.6 mph ${AT} Fresno State Gentle breeze From the west ${AGO}$`)
		);
	});

	it("calm wind or no direction: no direction line", async () => {
		const calm = show(station({ value: 0.5, direction: 90, reading: "wind" }), windspeedScale);
		expect(text(calm)).not.toContain("From the");
		const none = show(station({ value: 12.6, direction: null, reading: "wind" }), windspeedScale);
		expect(text(none)).not.toContain("From the");
	});

	it("inactive: no recent reading in a neutral box, no level, and when it last reported", async () => {
		const root = show(station({ isActive: false }), temperatureScale);
		expect(text(root)).toMatch(
			new RegExp(`^Temperature No recent reading ${AT} Fresno State ${AGO}$`)
		);
		expect(boxOf(root)).toHaveClass("neutral");
		const noTime = show(station({ isActive: false, timestamp: null }), temperatureScale);
		expect(text(noTime)).toBe("Temperature No recent reading Fresno State");
	});

	it("inactive wind or precipitation: no direction or since-midnight line", async () => {
		const wind = show(
			station({ isActive: false, value: 12.6, direction: 270, reading: "wind" }),
			windspeedScale
		);
		expect(text(wind)).not.toContain("From the");
		const rain = show(
			station({ isActive: false, value: 0.25, reading: "precipitation" }),
			precipitationScale,
			2
		);
		expect(text(rain)).not.toContain("Since midnight");
	});

	it("active with no value: No reading, neutral box", async () => {
		const root = show(station({ value: null }), temperatureScale);
		expect(text(root)).toMatch(new RegExp(`^Temperature No reading ${AT} Fresno State ${AGO}$`));
		expect(boxOf(root)).toHaveClass("neutral");
	});

	it("no scale yet: value with units, neutral box, no level", async () => {
		const root = show(station(), null);
		expect(text(root)).toMatch(new RegExp(`^Temperature 72 °F ${AT} Fresno State ${AGO}$`));
		expect(boxOf(root)).toHaveClass("neutral");
	});

	it("has no axe violations", async () => {
		const root = show(station({ value: 12.6, direction: 270, reading: "wind" }), windspeedScale);
		const result = await axe.run(root);
		expect(result.violations).toEqual([]);
	});
});
