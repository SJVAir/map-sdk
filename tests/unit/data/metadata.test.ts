import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	burnScale,
	dewpointScale,
	fireScale,
	heatScale,
	humidityScale,
	pm25Scale,
	precipitationScale,
	smokeScale,
	temperatureScale,
	windspeedScale
} from "../../fixtures/scales.js";

const getMonitorsMeta = vi.fn();
const getDatasetCatalog = vi.fn();
const getHMSMeta = vi.fn();
const getCalHeatScoreMeta = vi.fn();
const getForecastsMeta = vi.fn();
const getRegionsMeta = vi.fn();
const getWeatherMeta = vi.fn();
const getPesticidesMeta = vi.fn();
vi.mock("@sjvair/sdk", () => ({
	getHMSMeta: (...args: unknown[]) => getHMSMeta(...args),
	getCalHeatScoreMeta: (...args: unknown[]) => getCalHeatScoreMeta(...args),
	getForecastsMeta: (...args: unknown[]) => getForecastsMeta(...args),
	getMonitorsMeta: (...args: unknown[]) => getMonitorsMeta(...args),
	getDatasetCatalog: (...args: unknown[]) => getDatasetCatalog(...args),
	getRegionsMeta: (...args: unknown[]) => getRegionsMeta(...args),
	getWeatherMeta: (...args: unknown[]) => getWeatherMeta(...args),
	getPesticidesMeta: (...args: unknown[]) => getPesticidesMeta(...args)
}));

const { createDefaultMetadata } = await import("../../../src/lib/data/metadata.js");
const { SPRAY_NOTICES_SCALE } = await import("../../../src/lib/data/spray-notices.js");
const { levelFor } = await import("../../../src/lib/data/scale.js");

const pm25 = { dataset: "air-quality", entryType: "pm25" };

function monitorsMeta() {
	return {
		entries: {
			pm25: { label: "PM2.5", units: "µg/m³", scale: pm25Scale },
			o3: { label: "Ozone", units: "ppb" }
		},
		monitors: { airgradient: { label: "AirGradient", expected_interval: "1 min" } }
	};
}

beforeEach(() => {
	getMonitorsMeta.mockReset();
	getDatasetCatalog.mockReset();
	getHMSMeta.mockReset();
	getCalHeatScoreMeta.mockReset();
	getForecastsMeta.mockReset();
	getRegionsMeta.mockReset();
	getWeatherMeta.mockReset();
	getPesticidesMeta.mockReset();
});

describe("default metadata", () => {
	it("shares one fetch between concurrent callers", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		const [a, b] = await Promise.all([meta.scale(pm25), meta.scale(pm25)]);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(1);
		expect(a).toEqual(b);
	});

	it("uses a scale on the meta unchanged", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		expect(await createDefaultMetadata().scale(pm25)).toBe(pm25Scale);
	});

	it("monitors meta without scale is unavailable", async () => {
		const meta = monitorsMeta();
		delete (meta.entries.pm25 as { scale?: unknown }).scale;
		(meta.entries.pm25 as Record<string, unknown>).levels = { GOOD: { range: [0, 9] } };
		getMonitorsMeta.mockResolvedValue(meta);
		expect(await createDefaultMetadata().scale(pm25)).toBe("unavailable");
	});

	it("is unavailable for an unknown entry type, an entry without a scale, and other datasets", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.scale({ dataset: "air-quality", entryType: "nope" })).toBe("unavailable");
		expect(await meta.scale({ dataset: "air-quality", entryType: "o3" })).toBe("unavailable");
		expect(await meta.scale({ dataset: "nope", entryType: "x" })).toBe("unavailable");
		expect(await meta.entryType({ dataset: "nope", entryType: "x" })).toBe("unavailable");
	});

	it.each([
		["hms-smoke", "smoke-density", smokeScale, getHMSMeta],
		["hms-fire", "fire-frp", fireScale, getHMSMeta],
		["calheatscore", "heat-score", heatScale, getCalHeatScoreMeta],
		["forecasts", "burn-status", burnScale, getForecastsMeta],
		["forecasts", "aqi-forecast", pm25Scale, getForecastsMeta]
	])("reads the %s dataset's %s scale from its meta", async (dataset, entryType, scale, mock) => {
		mock.mockResolvedValue({
			scales: {
				"smoke-density": smokeScale,
				"fire-frp": fireScale,
				"heat-score": heatScale,
				"burn-status": burnScale,
				"aqi-forecast": pm25Scale
			},
			zones: []
		});
		const meta = createDefaultMetadata();
		expect(await meta.scale({ dataset, entryType })).toBe(scale);
		expect(await meta.scale({ dataset, entryType: "nope" })).toBe("unavailable");
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it.each([
		["hms-fire", "fire-frp", fireScale, getHMSMeta],
		["calheatscore", "heat-score", heatScale, getCalHeatScoreMeta],
		["forecasts", "aqi-forecast", pm25Scale, getForecastsMeta]
	])("derives %s %s label and units from its scale", async (dataset, entryType, scale, mock) => {
		mock.mockResolvedValue({ scales: { [entryType]: scale }, zones: [] });
		const meta = createDefaultMetadata();
		expect(await meta.entryType({ dataset, entryType })).toEqual({
			label: scale.label,
			units: scale.units,
			precision: null
		});
		expect(await meta.entryType({ dataset, entryType: "nope" })).toBe("unavailable");
		await meta.scale({ dataset, entryType });
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it("serves hms-smoke and hms-fire from one HMS meta fetch", async () => {
		getHMSMeta.mockResolvedValue({
			scales: { "smoke-density": smokeScale, "fire-frp": fireScale }
		});
		const meta = createDefaultMetadata();
		expect(await meta.scale({ dataset: "hms-smoke", entryType: "smoke-density" })).toBe(smokeScale);
		expect(await meta.scale({ dataset: "hms-fire", entryType: "fire-frp" })).toBe(fireScale);
		expect(await meta.scale({ dataset: "hms", entryType: "fire-frp" })).toBe("unavailable");
		expect(getHMSMeta).toHaveBeenCalledTimes(1);
	});

	it("is unavailable when a dataset meta fails, and retries", async () => {
		getHMSMeta
			.mockRejectedValueOnce(new Error("down"))
			.mockResolvedValue({ scales: { "fire-frp": fireScale } });
		const meta = createDefaultMetadata();
		const ref = { dataset: "hms-fire", entryType: "fire-frp" };
		expect(await meta.scale(ref)).toBe("unavailable");
		expect(await meta.scale(ref)).toBe(fireScale);
	});

	it("gives label and units for an entry type", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.entryType(pm25)).toEqual({ label: "PM2.5", units: "µg/m³", precision: null });
		expect(await meta.entryType({ dataset: "air-quality", entryType: "o3" })).toEqual({
			label: "Ozone",
			units: "ppb",
			precision: null
		});
	});

	it("gives the catalog's display precision", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		getHMSMeta.mockResolvedValue({ scales: { "fire-frp": fireScale } });
		const entry = (id: string, precision: number | null) => ({ id, display: { precision } });
		getDatasetCatalog.mockResolvedValue({
			datasets: [
				{ id: "air-quality", entry_types: [entry("pm25", 1), entry("o3", null)] },
				{ id: "hms-fire", entry_types: [entry("fire-frp", 2)] }
			]
		});
		const meta = createDefaultMetadata();
		expect(await meta.entryType(pm25)).toMatchObject({ precision: 1 });
		expect(await meta.entryType({ dataset: "air-quality", entryType: "o3" })).toMatchObject({
			precision: null
		});
		expect(await meta.entryType({ dataset: "hms-fire", entryType: "fire-frp" })).toMatchObject({
			precision: 2
		});
	});

	it("gives a null precision when the catalog fails", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		getDatasetCatalog.mockRejectedValue(new Error("404"));
		expect(await createDefaultMetadata().entryType(pm25)).toMatchObject({
			label: "PM2.5",
			precision: null
		});
	});

	it("reads monitor type labels", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.monitorTypeLabel("airgradient")).toBe("AirGradient");
		expect(await meta.monitorTypeLabel("zzz")).toBe("unavailable");
	});

	it("monitorTypeInterval returns expected_interval", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		expect(await createDefaultMetadata().monitorTypeInterval!("airgradient")).toBe("1 min");
	});

	it("unknown type is unavailable for monitorTypeInterval", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		expect(await createDefaultMetadata().monitorTypeInterval!("zzz")).toBe("unavailable");
	});

	it("is unavailable after a failed fetch and fetches again next time", async () => {
		getMonitorsMeta.mockRejectedValueOnce(new Error("down")).mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.scale(pm25)).toBe("unavailable");
		expect(await meta.scale(pm25)).not.toBe("unavailable");
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
	});

	it("rejects an aborted caller while another still resolves, without aborting the request", async () => {
		let resolve!: (v: unknown) => void;
		getMonitorsMeta.mockReturnValue(new Promise((r) => (resolve = r)));
		const meta = createDefaultMetadata();
		const controller = new AbortController();
		const aborted = meta.scale(pm25, controller.signal);
		const other = meta.scale(pm25);
		controller.abort();
		await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
		expect(getMonitorsMeta.mock.calls[0][0].signal.aborted).toBe(false);
		resolve(monitorsMeta());
		expect(await other).not.toBe("unavailable");
		expect(getMonitorsMeta).toHaveBeenCalledTimes(1);
	});

	it("reads attribution from the catalog source", async () => {
		getDatasetCatalog.mockResolvedValue({
			datasets: [
				{ id: "air-quality", source: "SJVAir" },
				{ id: "hms-fire", source: "NOAA HMS" },
				{ id: "hms-smoke", source: "" }
			]
		});
		const meta = createDefaultMetadata();
		expect(await meta.attribution("air-quality")).toBe("SJVAir");
		expect(await meta.attribution("hms-fire")).toBe("NOAA HMS");
		expect(await meta.attribution("hms-smoke")).toBe("unavailable");
		expect(await meta.attribution("other")).toBe("unavailable");
		expect(getDatasetCatalog).toHaveBeenCalledTimes(1);
	});

	it("is unavailable when the catalog fails", async () => {
		getDatasetCatalog.mockRejectedValue(new Error("404"));
		expect(await createDefaultMetadata().attribution("air-quality")).toBe("unavailable");
	});
});

describe("locationTypeLabel", () => {
	function regionsMeta() {
		return {
			location_types: {
				child_care: { type: "child_care", label: "Child care", source: "cdss" },
				public_school: { type: "public_school", label: "Public school", source: "cde" }
			}
		};
	}

	it("reads the label from the regions meta", async () => {
		getRegionsMeta.mockResolvedValue(regionsMeta());
		expect(await createDefaultMetadata().locationTypeLabel!("child_care")).toBe("Child care");
	});

	it("is unavailable for an unknown type", async () => {
		getRegionsMeta.mockResolvedValue(regionsMeta());
		expect(await createDefaultMetadata().locationTypeLabel!("charter")).toBe("unavailable");
	});

	it("is unavailable when the regions meta fails, and the next call retries", async () => {
		getRegionsMeta.mockRejectedValueOnce(new Error("down"));
		getRegionsMeta.mockResolvedValueOnce(regionsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.locationTypeLabel!("child_care")).toBe("unavailable");
		expect(await meta.locationTypeLabel!("child_care")).toBe("Child care");
		expect(getRegionsMeta).toHaveBeenCalledTimes(2);
	});

	it("rejects only on the caller's abort", async () => {
		let resolve!: (value: unknown) => void;
		getRegionsMeta.mockReturnValue(new Promise((r) => (resolve = r)));
		const meta = createDefaultMetadata();
		const controller = new AbortController();
		const aborted = meta.locationTypeLabel!("child_care", controller.signal);
		const other = meta.locationTypeLabel!("child_care");
		controller.abort();
		await expect(aborted).rejects.toThrow();
		resolve(regionsMeta());
		expect(await other).toBe("Child care");
	});

	it("fetches the regions meta once for several types", async () => {
		getRegionsMeta.mockResolvedValue(regionsMeta());
		const meta = createDefaultMetadata();
		await Promise.all([
			meta.locationTypeLabel!("child_care"),
			meta.locationTypeLabel!("public_school")
		]);
		expect(getRegionsMeta).toHaveBeenCalledTimes(1);
	});
});

describe("default metadata: monitor groups, help text, published pairs", () => {
	function groupedMeta() {
		return {
			monitor_groups: {
				"low-cost": { key: "low-cost", label: "Low-cost sensors", order: 1 },
				reference: { key: "reference", label: "Reference-grade", order: 0 }
			},
			entries: {
				pm25: { label: "PM2.5", units: "µg/m³", description: "Fine particles." },
				o3: { label: "Ozone", units: "ppb", description: null }
			},
			monitors: {
				airnow: {
					label: "AirNow",
					group: "reference",
					entries: { pm25: { published: true }, o3: { published: true } }
				},
				purpleair: {
					label: "PurpleAir",
					group: "low-cost",
					entries: { pm25: { published: true } }
				},
				cimis: { label: "CIMIS", group: null, entries: { o3: { published: false } } },
				odd: { label: "Odd", group: "nope", entries: {} }
			}
		};
	}

	it("lists the groups sorted by order", async () => {
		getMonitorsMeta.mockResolvedValue(groupedMeta());
		expect(await createDefaultMetadata().monitorGroups!()).toEqual([
			{ key: "reference", label: "Reference-grade", order: 0 },
			{ key: "low-cost", label: "Low-cost sensors", order: 1 }
		]);
	});

	it("gives a type's group key, and unavailable for none or an unknown key", async () => {
		getMonitorsMeta.mockResolvedValue(groupedMeta());
		const meta = createDefaultMetadata();
		expect(await meta.monitorTypeGroup!("airnow")).toBe("reference");
		expect(await meta.monitorTypeGroup!("cimis")).toBe("unavailable");
		expect(await meta.monitorTypeGroup!("odd")).toBe("unavailable");
		expect(await meta.monitorTypeGroup!("zzz")).toBe("unavailable");
	});

	it("an older server with no groups: unavailable, never a throw", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		expect(await meta.monitorGroups!()).toBe("unavailable");
		expect(await meta.monitorTypeGroup!("airgradient")).toBe("unavailable");
		expect(await meta.monitorTypeReports!("airgradient", "pm25")).toBe("unavailable");
	});

	it("gives an entry type's help text, unavailable when null", async () => {
		getMonitorsMeta.mockResolvedValue(groupedMeta());
		const meta = createDefaultMetadata();
		expect(await meta.entryTypeHelp!(pm25)).toBe("Fine particles.");
		expect(await meta.entryTypeHelp!({ dataset: "air-quality", entryType: "o3" })).toBe(
			"unavailable"
		);
	});

	it("says whether a type's entry is published on the map", async () => {
		getMonitorsMeta.mockResolvedValue(groupedMeta());
		const meta = createDefaultMetadata();
		expect(await meta.monitorTypeReports!("airnow", "o3")).toBe(true);
		expect(await meta.monitorTypeReports!("purpleair", "o3")).toBe(false);
		expect(await meta.monitorTypeReports!("cimis", "o3")).toBe(false);
	});

	it("only the caller's abort rejects", async () => {
		getMonitorsMeta.mockRejectedValue(new Error("down"));
		const meta = createDefaultMetadata();
		expect(await meta.monitorGroups!()).toBe("unavailable");
		const controller = new AbortController();
		controller.abort();
		await expect(meta.monitorTypeGroup!("airnow", controller.signal)).rejects.toThrow();
	});
});

describe("default metadata: the weather dataset", () => {
	const sitingNote = {
		key: "siting",
		text: "Measured 2 m above irrigated grass.",
		applies_to: ["temperature", "humidity", "dewpoint"]
	};

	function weatherMeta() {
		return {
			scales: {
				temperature: temperatureScale,
				humidity: humidityScale,
				dewpoint: dewpointScale,
				windspeed: windspeedScale,
				precipitation: precipitationScale
			},
			notes: { siting: sitingNote }
		};
	}

	it("reads the weather dataset's scales from its meta", async () => {
		getWeatherMeta.mockResolvedValue(weatherMeta());
		const meta = createDefaultMetadata();
		expect(await meta.scale({ dataset: "weather", entryType: "windspeed" })).toBe(windspeedScale);
		expect(await meta.scale({ dataset: "weather", entryType: "winddirection" })).toBe(
			"unavailable"
		);
	});

	it("gives weather label and units from the scale, precision from the catalog", async () => {
		getWeatherMeta.mockResolvedValue(weatherMeta());
		getDatasetCatalog.mockResolvedValue({
			datasets: [
				{
					id: "weather",
					entry_types: [{ id: "temperature", display: { precision: 1 } }]
				}
			]
		});
		expect(
			await createDefaultMetadata().entryType({ dataset: "weather", entryType: "temperature" })
		).toEqual({ label: "Temperature", units: "°F", precision: 1 });
	});

	it("weather meta failing is unavailable and is fetched again next time", async () => {
		getWeatherMeta.mockRejectedValueOnce(new Error("500")).mockResolvedValueOnce(weatherMeta());
		const meta = createDefaultMetadata();
		const ref = { dataset: "weather", entryType: "temperature" };
		expect(await meta.scale(ref)).toBe("unavailable");
		expect(await meta.scale(ref)).toBe(temperatureScale);
		expect(getWeatherMeta).toHaveBeenCalledTimes(2);
	});

	it("datasetNote gives the siting text for the entry types it applies to", async () => {
		getWeatherMeta.mockResolvedValue(weatherMeta());
		const meta = createDefaultMetadata();
		expect(await meta.datasetNote?.({ dataset: "weather", entryType: "temperature" })).toBe(
			sitingNote.text
		);
		expect(await meta.datasetNote?.({ dataset: "weather", entryType: "precipitation" })).toBe(
			"unavailable"
		);
		expect(await meta.datasetNote?.({ dataset: "air-quality", entryType: "temperature" })).toBe(
			"unavailable"
		);

		getWeatherMeta.mockReset();
		getWeatherMeta.mockRejectedValue(new Error("500"));
		expect(
			await createDefaultMetadata().datasetNote?.({ dataset: "weather", entryType: "temperature" })
		).toBe("unavailable");

		getWeatherMeta.mockReset();
		getWeatherMeta.mockResolvedValue(weatherMeta());
		const controller = new AbortController();
		controller.abort();
		await expect(
			createDefaultMetadata().datasetNote?.(
				{ dataset: "weather", entryType: "temperature" },
				controller.signal
			)
		).rejects.toMatchObject({ name: "AbortError" });
	});

	it("one weather meta fetch serves scales and notes", async () => {
		getWeatherMeta.mockResolvedValue(weatherMeta());
		const meta = createDefaultMetadata();
		await meta.scale({ dataset: "weather", entryType: "humidity" });
		await meta.datasetNote?.({ dataset: "weather", entryType: "humidity" });
		expect(getWeatherMeta).toHaveBeenCalledTimes(1);
	});
});

describe("default metadata: the pesticide-notices dataset", () => {
	const sprayScale = {
		id: "spray-notice",
		label: "Spray Notices",
		units: "",
		kind: "category",
		source: {
			name: "California Department of Pesticide Regulation, SprayDays",
			url: "https://spraydays.cdpr.ca.gov"
		},
		averaging_hours: null,
		daily_statistic: null,
		daily_statistic_label: null,
		period_statistic: null,
		period_statistic_label: null,
		levels: [
			{
				key: "notice",
				label: "Spray notice",
				color: "#e64980",
				opacity: null,
				tier: null,
				description: "",
				guidance: "",
				min: null,
				max: null,
				value: "notice"
			}
		]
	};

	it("reads the spray-notice scale from the pesticides meta", async () => {
		getPesticidesMeta.mockResolvedValue({ scales: { "spray-notice": sprayScale } });
		const scale = await createDefaultMetadata().scale(SPRAY_NOTICES_SCALE);
		expect(scale).toBe(sprayScale);
		if (scale === "unavailable") throw new Error("unavailable");
		expect(scale.levels[0]).toMatchObject({
			key: "notice",
			label: "Spray notice",
			color: "#e64980"
		});
	});

	it("gives the entry type label from the scale, precision from the catalog", async () => {
		getPesticidesMeta.mockResolvedValue({ scales: { "spray-notice": sprayScale } });
		getDatasetCatalog.mockResolvedValue({ datasets: [] });
		expect(await createDefaultMetadata().entryType(SPRAY_NOTICES_SCALE)).toEqual({
			label: "Spray Notices",
			units: "",
			precision: null
		});
	});

	it('levelFor maps the category value "notice" to the scale\'s level', async () => {
		getPesticidesMeta.mockResolvedValue({ scales: { "spray-notice": sprayScale } });
		const scale = await createDefaultMetadata().scale(SPRAY_NOTICES_SCALE);
		if (scale === "unavailable") throw new Error("unavailable");
		expect(levelFor("notice", scale)).toBe(scale.levels[0]);
	});

	it("a meta that fails is unavailable and refetched", async () => {
		getPesticidesMeta
			.mockRejectedValueOnce(new Error("500"))
			.mockResolvedValueOnce({ scales: { "spray-notice": sprayScale } });
		const meta = createDefaultMetadata();
		expect(await meta.scale(SPRAY_NOTICES_SCALE)).toBe("unavailable");
		expect(await meta.scale(SPRAY_NOTICES_SCALE)).toBe(sprayScale);
	});

	it("a meta without the scale is unavailable", async () => {
		getPesticidesMeta.mockResolvedValue({ scales: {} });
		const meta = createDefaultMetadata();
		expect(await meta.scale(SPRAY_NOTICES_SCALE)).toBe("unavailable");
		expect(await meta.entryType(SPRAY_NOTICES_SCALE)).toBe("unavailable");
	});
});

describe("when the server stops answering", () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	const hang = () => new Promise<never>(() => {});
	const signalOf = (call: number): AbortSignal => getMonitorsMeta.mock.calls[call][0].signal;
	const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

	it("asks once when the answer comes in time, and leaves no timer", async () => {
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		expect(await createDefaultMetadata().scale(pm25)).toEqual(pm25Scale);
		expect(vi.getTimerCount()).toBe(0);
		await seconds(60);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(1);
	});

	it("asks again after 15 seconds, for callers that came together", async () => {
		getMonitorsMeta.mockImplementationOnce(hang).mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		const scale = meta.scale(pm25);
		await seconds(14.9);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(1);
		await seconds(0.2);
		expect(await scale).toEqual(pm25Scale);
		expect(signalOf(0).aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("asks at once for a caller that joins a request unanswered for 2 seconds", async () => {
		getMonitorsMeta.mockImplementationOnce(hang).mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(2);
		const scale = meta.scale(pm25);
		await seconds(0);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		expect(await scale).toEqual(pm25Scale);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("replaces the newer of two for a new caller, and the dropped ones fail nobody", async () => {
		const drops: Array<(e: Error) => void> = [];
		const dropped = () => new Promise<never>((_, reject) => drops.push(reject));
		getMonitorsMeta
			.mockImplementationOnce(dropped)
			.mockImplementationOnce(dropped)
			.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		const first = meta.scale(pm25);
		await seconds(20);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		const scale = meta.scale(pm25);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		expect(signalOf(0).aborted).toBe(false);
		expect(signalOf(1).aborted).toBe(true);
		for (const drop of drops) drop(new Error("dropped"));
		expect(await scale).toEqual(pm25Scale);
		expect(await first).toEqual(pm25Scale);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("gives a repeat sent just before the caller came 2 seconds, then asks again", async () => {
		getMonitorsMeta
			.mockImplementationOnce(hang)
			.mockImplementationOnce(hang)
			.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(15.5);
		const scale = meta.scale(pm25);
		await seconds(1.4);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		await seconds(0.2);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		expect(await scale).toEqual(pm25Scale);
	});

	it("asks again at once when the old requests fail while a new caller waits its 2 seconds", async () => {
		const drops: Array<(e: Error) => void> = [];
		const dropped = () => new Promise<never>((_, reject) => drops.push(reject));
		getMonitorsMeta
			.mockImplementationOnce(dropped)
			.mockImplementationOnce(dropped)
			.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(15.5);
		const scale = meta.scale(pm25);
		for (const drop of drops) drop(new Error("dropped"));
		expect(await scale).toEqual(pm25Scale);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("fails when the new caller's own request fails", async () => {
		let drop!: (e: Error) => void;
		getMonitorsMeta
			.mockImplementationOnce(() => new Promise<never>((_, reject) => (drop = reject)))
			.mockRejectedValue(new Error("down"));
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(5);
		const scale = meta.scale(pm25);
		await seconds(0);
		drop(new Error("dropped"));
		expect(await scale).toBe("unavailable");
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("a caller that comes right after a repeat still gets one of its own", async () => {
		getMonitorsMeta
			.mockImplementationOnce(hang)
			.mockImplementationOnce(hang)
			.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(15);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		const scale = meta.scale(pm25);
		await seconds(2.1);
		expect(await scale).toEqual(pm25Scale);
	});

	it("a caller that joins a request just before it fails gets one of its own", async () => {
		let drop!: (e: Error) => void;
		getMonitorsMeta
			.mockImplementationOnce(() => new Promise<never>((_, reject) => (drop = reject)))
			.mockResolvedValue(monitorsMeta());
		const meta = createDefaultMetadata();
		void meta.monitorGroups!();
		await seconds(1);
		const scale = meta.scale(pm25);
		await seconds(0.5);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(1);
		drop(new Error("dropped"));
		expect(await scale).toEqual(pm25Scale);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("a run of new callers doesn't cut off a slow server's answers", async () => {
		getMonitorsMeta.mockImplementation(
			({ signal }: { signal: AbortSignal }) =>
				new Promise((resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason));
					setTimeout(() => resolve(monitorsMeta()), 5000);
				})
		);
		const meta = createDefaultMetadata();
		const answered = vi.fn();
		void meta.scale(pm25).then(answered);
		await seconds(2.1);
		void meta.scale(pm25);
		await seconds(2.1);
		void meta.scale(pm25);
		await seconds(1);
		expect(answered).toHaveBeenCalledWith(pm25Scale);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		// The first request answered; only the newer one was replaced.
		expect(signalOf(1).aborted).toBe(true);
	});

	it("several callers at once get one new request, and the next retry gets another", async () => {
		getMonitorsMeta.mockImplementation(hang);
		const meta = createDefaultMetadata();
		void meta.scale(pm25);
		await seconds(5);
		void meta.scale(pm25);
		void meta.monitorGroups!();
		void meta.scale(pm25);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		await seconds(3);
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		expect(await meta.scale(pm25)).toEqual(pm25Scale);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
	});

	for (const joinsAt of [0.5, 3]) {
		it(`two hung requests don't stop the 15 s repeat (a second caller at ${joinsAt} s)`, async () => {
			getMonitorsMeta.mockImplementation(hang);
			const meta = createDefaultMetadata();
			const answered = vi.fn();
			void meta.scale(pm25).then(answered);
			await seconds(joinsAt);
			void meta.scale(pm25);
			await seconds(4 - joinsAt);
			expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
			getMonitorsMeta.mockResolvedValue(monitorsMeta());
			await seconds(14.5);
			expect(answered).toHaveBeenCalledWith(pm25Scale);
			expect(vi.getTimerCount()).toBe(0);
		});
	}

	it("a caller that joins another's young request still gets its own, hung or dropped", async () => {
		for (const drops of [false, true]) {
			getMonitorsMeta.mockReset();
			const drop: Array<(e: Error) => void> = [];
			const held = () => new Promise<never>((_, reject) => drop.push(reject));
			getMonitorsMeta.mockImplementation(held);
			const meta = createDefaultMetadata();
			void meta.scale(pm25);
			await seconds(2);
			void meta.scale(pm25);
			await seconds(1.5);
			expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
			getMonitorsMeta.mockResolvedValue(monitorsMeta());
			const answered = vi.fn();
			void meta.scale(pm25).then(answered);
			if (drops) for (const d of drop) d(new Error("dropped"));
			await seconds(drops ? 0 : 0.6);
			expect(answered).toHaveBeenCalledWith(pm25Scale);
			expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		}
	});

	it("doesn't ask in a loop while one request hangs and the next ones fail at once", async () => {
		getMonitorsMeta.mockImplementationOnce(hang).mockRejectedValue(new Error("down"));
		const scale = createDefaultMetadata().scale(pm25);
		await seconds(44);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(3);
		await seconds(2);
		expect(await scale).toBe("unavailable");
		expect(vi.getTimerCount()).toBe(0);
	});

	it("takes a slow first answer that arrives after the second request started", async () => {
		let answer!: (meta: unknown) => void;
		getMonitorsMeta
			.mockImplementationOnce(() => new Promise((r) => (answer = r)))
			.mockImplementation(hang);
		const scale = createDefaultMetadata().scale(pm25);
		await seconds(20);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
		expect(signalOf(0).aborted).toBe(false);
		answer(monitorsMeta());
		expect(await scale).toEqual(pm25Scale);
		expect(signalOf(1).aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("never has more than two requests going, and keeps asking until one answers", async () => {
		getMonitorsMeta.mockImplementation(hang);
		const answered = vi.fn();
		const scale = createDefaultMetadata().scale(pm25);
		scale.then(answered, answered);
		for (let i = 0; i < 40; i++) {
			await seconds(5);
			const going = getMonitorsMeta.mock.calls.filter(([o]) => !o.signal.aborted).length;
			expect(going).toBeLessThanOrEqual(2);
		}
		expect(answered).not.toHaveBeenCalled();
		getMonitorsMeta.mockResolvedValue(monitorsMeta());
		await seconds(45);
		expect(await scale).toEqual(pm25Scale);
	});

	it("a failed second request leaves the first to answer", async () => {
		let answer!: (meta: unknown) => void;
		getMonitorsMeta
			.mockImplementationOnce(() => new Promise((r) => (answer = r)))
			.mockRejectedValue(new Error("down"));
		const scale = createDefaultMetadata().scale(pm25);
		await seconds(20);
		answer(monitorsMeta());
		expect(await scale).toEqual(pm25Scale);
	});

	it("stops asking when it is stopped", async () => {
		getMonitorsMeta.mockImplementation(hang);
		const stop = new AbortController();
		const meta = createDefaultMetadata(stop.signal);
		void meta.scale(pm25);
		await seconds(20);
		stop.abort();
		await seconds(0);
		expect(signalOf(0).aborted && signalOf(1).aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		await meta.scale(pm25);
		await seconds(120);
		expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
	});
});
