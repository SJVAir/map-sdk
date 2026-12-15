import { describe, expect, it } from "vitest";
import { createMap } from "../../../src/lib/core/create-map.svelte.js";
import { weatherStationsOptions } from "../../../src/lib/options/weather-stations-options.svelte.js";

// The unit project compiles rune modules in server mode, where $effect.root never runs its callback.
describe("weatherStationsOptions (server compile)", () => {
	it("builds the row with the fallback labels", () => {
		const map = createMap({ config: { maptilerKey: "k" } });
		const { row, defaults } = weatherStationsOptions(map);
		expect(row.id).toBe("weatherStations");
		const radio = row.children![0] as { choices: { label: string }[] };
		expect(radio.choices.map((c) => c.label)).toEqual([
			"Temperature",
			"Humidity",
			"Dew Point",
			"Wind",
			"Precipitation"
		]);
		expect(defaults["weatherStations:reading"]).toBe("temperature");
	});
});
