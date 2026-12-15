import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { createMap } from "../../../src/lib/core/create-map.svelte.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import { weatherStationsOptions } from "../../../src/lib/options/weather-stations-options.svelte.js";
import type { OptionCheckbox, OptionRow } from "../../../src/lib/options/types.js";
import { rootEffect } from "../../fixtures/effects.svelte.js";

function provider(extra: Partial<MetadataProvider> = {}): MetadataProvider {
	return {
		scale: () => Promise.resolve("unavailable"),
		attribution: () => Promise.resolve("unavailable"),
		entryType: () => Promise.resolve("unavailable"),
		monitorTypeLabel: () => Promise.resolve("unavailable"),
		...extra
	} as MetadataProvider;
}

/**
 * Builds the row in an effect (as a host's $derived would), waits for the labels, returns the last
 * result.
 */
async function build(
	metadata: MetadataProvider,
	options?: Parameters<typeof weatherStationsOptions>[1],
	map = createMap({ config: { maptilerKey: "k" }, metadata })
) {
	let last: ReturnType<typeof weatherStationsOptions> | undefined;
	const stop = rootEffect(() => {
		last = weatherStationsOptions(map, options);
	});
	flushSync();
	for (let i = 0; i < 5; i++) {
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
	}
	stop();
	return last!;
}

const choices = (row: OptionCheckbox) => {
	const radio = row.children![0] as Extract<OptionRow, { kind: "radio" }>;
	return radio.choices;
};
const answer = (label: string) => ({ label, units: "°F", precision: null });

describe("weatherStationsOptions", () => {
	it("a Weather Stations checkbox with one radio child of five readings, in order", async () => {
		const { row } = await build(provider());
		expect(row.kind).toBe("checkbox");
		expect(row.id).toBe("weatherStations");
		expect(row.label).toBe("Weather Stations");
		expect(row.children).toHaveLength(1);
		const radio = row.children![0];
		expect(radio.kind).toBe("radio");
		expect(radio.id).toBe("weatherStations:reading");
		expect(choices(row).map((c) => c.value)).toEqual([
			"temperature",
			"humidity",
			"dewpoint",
			"wind",
			"precipitation"
		]);
	});

	it("fallback labels until the metadata answers, then the scale labels; wind stays Wind", async () => {
		const asked: string[] = [];
		const metadata = provider({
			entryType: (ref) => {
				asked.push(`${ref.dataset}/${ref.entryType}`);
				return Promise.resolve(
					ref.entryType === "temperature" ? answer("Air Temperature") : "unavailable"
				);
			}
		});
		const map = createMap({ config: { maptilerKey: "k" }, metadata });
		let last: ReturnType<typeof weatherStationsOptions> | undefined;
		const stop = rootEffect(() => {
			last = weatherStationsOptions(map);
		});
		flushSync();
		expect(choices(last!.row).map((c) => c.label)).toEqual([
			"Temperature",
			"Humidity",
			"Dew Point",
			"Wind",
			"Precipitation"
		]);
		for (let i = 0; i < 5; i++) {
			await new Promise((r) => setTimeout(r, 0));
			flushSync();
		}
		expect(choices(last!.row).map((c) => c.label)).toEqual([
			"Air Temperature",
			"Humidity",
			"Dew Point",
			"Wind",
			"Precipitation"
		]);
		stop();
		expect(asked).not.toContain("weather/windspeed");
		expect(asked.filter((a) => a === "weather/temperature")).toHaveLength(1);
	});

	it("an unavailable answer keeps the fallback", async () => {
		const { row } = await build(provider());
		expect(choices(row)[0].label).toBe("Temperature");
	});

	it("defaults, custom keys and icons", async () => {
		const { row, defaults } = await build(provider());
		expect(defaults).toEqual({ weatherStations: false, "weatherStations:reading": "temperature" });
		expect(row.icon).toBeUndefined();
		expect(choices(row).every((c) => c.icon === undefined)).toBe(true);

		const rowIcon = { svg: "<svg id='row'/>" };
		const wind = { svg: "<svg id='wind'/>" };
		const custom = await build(provider(), {
			key: "ws",
			readingKey: "ws:r",
			icons: { row: rowIcon, wind }
		});
		expect(custom.defaults).toEqual({ ws: false, "ws:r": "temperature" });
		expect(custom.row.id).toBe("ws");
		expect(custom.row.icon).toBe(rowIcon);
		expect(custom.row.children![0].id).toBe("ws:r");
		expect(choices(custom.row).find((c) => c.value === "wind")?.icon).toBe(wind);
		expect(choices(custom.row).find((c) => c.value === "humidity")?.icon).toBeUndefined();
	});

	it("two maps don't share answers", async () => {
		const a = createMap({
			config: { maptilerKey: "k" },
			metadata: provider({ entryType: () => Promise.resolve(answer("A Temp")) })
		});
		const b = createMap({ config: { maptilerKey: "k" }, metadata: provider() });
		const rowA = await build(a.metadata as MetadataProvider, undefined, a);
		const rowB = await build(b.metadata as MetadataProvider, undefined, b);
		expect(choices(rowA.row)[0].label).toBe("A Temp");
		expect(choices(rowB.row)[0].label).toBe("Temperature");
	});
});
