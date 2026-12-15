import { describe, expect, it } from "vitest";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import { weatherLegendNote } from "../../../src/lib/presets/weather-stations.svelte.js";

const SITING = "Readings are taken 1.5 m above irrigated grass.";

describe("weatherLegendNote", () => {
	it("windspeed: says which way the arrows point", () => {
		expect(weatherLegendNote("windspeed", defaultMessages, SITING)).toBe(
			"Arrows point the way the wind is blowing."
		);
		expect(weatherLegendNote("windspeed", defaultMessages, null)).toBe(
			"Arrows point the way the wind is blowing."
		);
	});

	it("temperature, humidity and dew point: the siting note, when there is one", () => {
		for (const entryType of ["temperature", "humidity", "dewpoint"]) {
			expect(weatherLegendNote(entryType, defaultMessages, SITING)).toBe(SITING);
		}
		expect(weatherLegendNote("temperature", defaultMessages, null)).toBeNull();
	});

	it("precipitation and anything else: none", () => {
		expect(weatherLegendNote("precipitation", defaultMessages, SITING)).toBeNull();
		expect(weatherLegendNote("pm25", defaultMessages, SITING)).toBeNull();
	});
});
