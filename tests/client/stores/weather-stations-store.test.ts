import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureCollection, Point } from "geojson";
import type { WeatherStationProperties } from "../../../src/lib/data/types.js";
import {
	createWeatherStationsStore,
	type WeatherStationsStore
} from "../../../src/lib/stores/weather-stations-store.svelte.js";
import { rootEffect } from "../../fixtures/effects.svelte.js";

const sdk = vi.hoisted(() => ({
	getMonitors: vi.fn(),
	getDatasetCatalog: vi.fn(),
	getMonitorSummariesBulkDailyOpen: vi.fn(),
	getWeatherMeta: vi.fn()
}));
vi.mock("@sjvair/sdk", () => sdk);

type Features = FeatureCollection<Point, WeatherStationProperties>;

const CATALOG = {
	datasets: [
		{ id: "air-quality", monitor_types: ["airnow", "purpleair"] },
		{ id: "weather", monitor_types: ["cimis"] }
	],
	summary_rules: { complete_after_period_end: [] }
};

const WEATHER_META = {
	scales: Object.fromEntries(
		["temperature", "humidity", "dewpoint", "windspeed", "precipitation"].map((entryType) => [
			entryType,
			{ label: entryType }
		])
	),
	notes: {}
};

const NOW = "2026-12-14T20:00:00Z"; // 12:00 Dec 14 PST

/**
 * The value fields as the server serializes them: temperature and dew point in both units (the
 * Celsius field is a sentinel, so reading it shows), everything else as `value`.
 */
function latestValue(entryType: string, value: unknown): Record<string, unknown> {
	switch (entryType) {
		case "temperature":
			return { temperature_f: value, temperature_c: "-999" };
		case "dewpoint":
			return { dew_point_f: value, dew_point_c: "-999" };
		default:
			return { value };
	}
}

/** A weather station row as `getMonitors(entryType, { dataset: "weather" })` returns it. */
function row(
	id: string,
	entryType: string,
	value: unknown,
	options: { isActive?: boolean; timestamp?: string } = {}
) {
	return {
		id,
		name: `Station ${id}`,
		type: "cimis",
		device: "CIMIS Weather Station",
		is_active: options.isActive ?? true,
		is_sjvair: false,
		position: { type: "Point", coordinates: [-119.7, 36.8] },
		latest: {
			entry_type: entryType,
			...latestValue(entryType, value),
			timestamp: options.timestamp ?? "2026-12-14T11:00:00-08:00"
		}
	};
}

/** One station per entry type by default; the value names the entry type's position. */
const DEFAULT_VALUE: Record<string, string> = {
	temperature: "55.5",
	humidity: "80",
	dewpoint: "40.1",
	windspeed: "3.2",
	winddirection: "270",
	precipitation: "0.01"
};

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

const entryTypesRequested = () => sdk.getMonitors.mock.calls.map((call) => call[0]);
const signalOf = (call: number): AbortSignal => sdk.getMonitors.mock.calls[call][2].signal;

// Lets every already-resolved promise chain run before the next assertion.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Polling is the store's only interval timer (timeouts stay real for `flush`). */
const polling = () => vi.getTimerCount() > 0;

const features = (store: WeatherStationsStore) => store.dataSource.features as Features | null;
const props = (store: WeatherStationsStore) =>
	features(store)?.features.map((feature) => feature.properties) ?? null;

let store: WeatherStationsStore;
const stores: WeatherStationsStore[] = [];
function create(...args: Parameters<typeof createWeatherStationsStore>): WeatherStationsStore {
	const created = createWeatherStationsStore(...args);
	stores.push(created);
	return created;
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
	vi.setSystemTime(NOW);
	sdk.getDatasetCatalog.mockReset().mockResolvedValue(CATALOG);
	sdk.getWeatherMeta.mockReset().mockResolvedValue(WEATHER_META);
	sdk.getMonitorSummariesBulkDailyOpen.mockReset().mockResolvedValue([]);
	sdk.getMonitors
		.mockReset()
		.mockImplementation(async (entryType: string) => [
			row("a", entryType, DEFAULT_VALUE[entryType])
		]);
	store = create();
});

afterEach(() => {
	for (const created of stores.splice(0)) created.dispose();
	vi.useRealTimers();
});

describe("loading a reading", () => {
	it("loads the default reading, temperature, with the weather dataset", async () => {
		expect(store.reading).toBe("temperature");
		expect(store.initialized).toBe(false);
		expect(store.dataSource.status).toEqual({ state: "loading" });

		await store.init();

		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
		expect(sdk.getMonitors).toHaveBeenCalledWith(
			"temperature",
			{ dataset: "weather" },
			{ signal: expect.any(AbortSignal) }
		);
		expect(props(store)).toEqual([
			{
				refKey: "feature:a",
				name: "Station a",
				id: "a",
				device: "CIMIS Weather Station",
				value: 55.5,
				direction: null,
				timestamp: "2026-12-14T11:00:00-08:00",
				isActive: true,
				reading: "temperature"
			}
		]);
		expect(features(store)?.features[0].geometry).toEqual({
			type: "Point",
			coordinates: [-119.7, 36.8]
		});
		expect(store.dataSource.scale).toEqual({ dataset: "weather", entryType: "temperature" });
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(store.initialized).toBe(true);
	});

	it.each(["humidity", "dewpoint"] as const)("maps %s to its own entry type", async (reading) => {
		store.setReading(reading);
		await store.init();

		expect(entryTypesRequested()).toEqual([reading]);
		expect(props(store)?.[0]).toMatchObject({
			value: Number(DEFAULT_VALUE[reading]),
			reading
		});
		expect(store.dataSource.scale).toEqual({ dataset: "weather", entryType: reading });
	});

	it("keeps one scale object per reading", async () => {
		const temperature = store.dataSource.scale;
		store.setReading("wind");
		const wind = store.dataSource.scale;
		store.setReading("temperature");

		expect(wind).not.toBe(temperature);
		expect(store.dataSource.scale).toBe(temperature);
	});

	it("wind joins speed and direction by station", async () => {
		sdk.getMonitors.mockImplementation(async (entryType: string) =>
			entryType === "windspeed"
				? [
						row("both", "windspeed", "3.2"),
						row("speedOnly", "windspeed", "1.5", { isActive: false }),
						row("inactiveDirection", "windspeed", "2"),
						row("blankDirection", "windspeed", "4")
					]
				: [
						row("both", "winddirection", "270"),
						row("inactiveDirection", "winddirection", "90", { isActive: false }),
						row("blankDirection", "winddirection", ""),
						row("noSpeed", "winddirection", "180")
					]
		);
		store.setReading("wind");
		await store.init();

		expect(entryTypesRequested().sort()).toEqual(["winddirection", "windspeed"]);
		for (const call of sdk.getMonitors.mock.calls) {
			expect(call[1]).toEqual({ dataset: "weather" });
			expect(call[2].signal).toBeInstanceOf(AbortSignal);
		}
		const byId = Object.fromEntries((props(store) ?? []).map((p) => [p.id, p]));
		expect(Object.keys(byId)).toEqual(["both", "speedOnly", "inactiveDirection", "blankDirection"]);
		expect(byId.both).toMatchObject({ value: 3.2, direction: 270, reading: "wind" });
		expect(byId.speedOnly).toMatchObject({ value: 1.5, direction: null, isActive: false });
		expect(byId.inactiveDirection).toMatchObject({ value: 2, direction: null });
		expect(byId.blankDirection).toMatchObject({ value: 4, direction: null });
		expect(store.dataSource.scale).toEqual({ dataset: "weather", entryType: "windspeed" });
	});

	it("a non-numeric or missing wind direction is null", async () => {
		const noValue = row("missing", "winddirection", null);
		delete (noValue.latest as { value?: unknown }).value;
		sdk.getMonitors.mockImplementation(async (entryType: string) =>
			entryType === "windspeed"
				? [row("text", "windspeed", "1"), row("missing", "windspeed", "1")]
				: [row("text", "winddirection", "NNW"), noValue]
		);
		store.setReading("wind");
		await store.init();

		expect(props(store)?.map((p) => p.direction)).toEqual([null, null]);
	});

	it("precipitation sums today's Pacific row", async () => {
		vi.setSystemTime("2026-12-15T07:30:00Z"); // 23:30 Dec 14 PST
		const today = "2026-12-14T00:00:00-08:00";
		const yesterday = "2026-12-13T00:00:00-08:00";
		sdk.getMonitors.mockResolvedValue([
			row("todayRow", "precipitation", "0.01", { timestamp: "2026-12-14T23:00:00-08:00" }),
			row("reportedToday", "precipitation", "0", { timestamp: "2026-12-14T23:00:00-08:00" }),
			row("lastReportedYesterday", "precipitation", "0", {
				timestamp: "2026-12-13T23:00:00-08:00"
			}),
			row("inactive", "precipitation", "0", {
				isActive: false,
				timestamp: "2026-12-14T23:00:00-08:00"
			})
		]);
		sdk.getMonitorSummariesBulkDailyOpen.mockResolvedValue([
			{
				id: "todayRow",
				summaries: [
					{ timestamp: yesterday, sum: 0.3 },
					{ timestamp: today, sum: 0.15 }
				]
			},
			{ id: "reportedToday", summaries: [{ timestamp: yesterday, sum: 0.2 }] },
			{ id: "lastReportedYesterday", summaries: [{ timestamp: yesterday, sum: 0.4 }] }
		]);
		store.setReading("precipitation");
		await store.init();

		expect(sdk.getMonitors).toHaveBeenCalledWith(
			"precipitation",
			{ dataset: "weather" },
			{ signal: expect.any(AbortSignal) }
		);
		expect(sdk.getMonitorSummariesBulkDailyOpen).toHaveBeenCalledWith(
			{ entryType: "precipitation", type: ["cimis"] },
			{ signal: expect.any(AbortSignal) }
		);
		const byId = Object.fromEntries((props(store) ?? []).map((p) => [p.id, p]));
		expect(byId.todayRow).toMatchObject({
			value: 0.15,
			timestamp: "2026-12-14T23:00:00-08:00",
			reading: "precipitation"
		});
		expect(byId.reportedToday.value).toBe(0);
		expect(byId.lastReportedYesterday.value).toBeNull();
		expect(byId.inactive.value).toBeNull();
		expect(store.dataSource.scale).toEqual({ dataset: "weather", entryType: "precipitation" });
	});

	it("counts a row from just after midnight Pacific as today, not yesterday", async () => {
		vi.setSystemTime("2026-12-15T08:30:00Z"); // 00:30 Dec 15 PST
		sdk.getMonitors.mockResolvedValue([
			row("a", "precipitation", "0", { timestamp: "2026-12-15T00:15:00-08:00" })
		]);
		sdk.getMonitorSummariesBulkDailyOpen.mockResolvedValue([
			{ id: "a", summaries: [{ timestamp: "2026-12-14T00:00:00-08:00", sum: 0.5 }] }
		]);
		store.setReading("precipitation");
		await store.init();

		// Yesterday's 0.5 is not today's total; the station reported today, so it is 0.
		expect(props(store)?.[0].value).toBe(0);
	});

	it("reads the open-day rows' Pacific-offset timestamps (the server's format)", async () => {
		// The server serializes summary timestamps as the period start in Pacific time with its
		// offset (api/v2/summaries/serializers.py `_timestamp`).
		vi.setSystemTime("2026-12-14T08:05:00Z"); // 00:05 Dec 14 PST, 08:05 Dec 14 UTC
		sdk.getMonitors.mockResolvedValue([
			row("a", "precipitation", "0", { timestamp: "2026-12-14T00:00:00-08:00" })
		]);
		sdk.getMonitorSummariesBulkDailyOpen.mockResolvedValue([
			{
				id: "a",
				summaries: [
					{ timestamp: "2026-12-13T00:00:00-08:00", sum: 0.4 },
					{ timestamp: "2026-12-14T00:00:00-08:00", sum: 0.02 }
				]
			}
		]);
		store.setReading("precipitation");
		await store.init();

		expect(props(store)?.[0].value).toBe(0.02);
	});

	it("takes a date-only open-day timestamp as that Pacific date", async () => {
		vi.setSystemTime("2026-12-15T07:30:00Z"); // 23:30 Dec 14 PST, already Dec 15 in UTC
		sdk.getMonitors.mockResolvedValue([
			row("a", "precipitation", "0", { timestamp: "2026-12-14T23:00:00-08:00" })
		]);
		sdk.getMonitorSummariesBulkDailyOpen.mockResolvedValue([
			{ id: "a", summaries: [{ timestamp: "2026-12-14", sum: 0.15 }] }
		]);
		store.setReading("precipitation");
		await store.init();

		expect(props(store)?.[0].value).toBe(0.15);
	});

	it("fetches the catalog's monitor types once per store, and again after a failure", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			sdk.getDatasetCatalog.mockRejectedValueOnce(new Error("catalog down"));
			store.setReading("precipitation");
			await store.init();
			expect(store.dataSource.status.state).toBe("unavailable");

			vi.advanceTimersByTime(600_000);
			await flush();
			expect(store.dataSource.status).toEqual({ state: "ready" });
			expect(sdk.getDatasetCatalog).toHaveBeenCalledTimes(2);

			vi.advanceTimersByTime(600_000);
			await flush();
			expect(sdk.getMonitorSummariesBulkDailyOpen).toHaveBeenCalledTimes(2);
			expect(sdk.getDatasetCatalog).toHaveBeenCalledTimes(2);
		} finally {
			errors.mockRestore();
		}
	});

	it.each([
		["temperature", { temperature_f: "68.4", temperature_c: "20.2" }],
		["dewpoint", { dew_point_f: "68.4", dew_point_c: "20.2" }],
		["humidity", { value: "68.4" }]
	] as const)("reads %s from the server's key for it", async (reading, fields) => {
		sdk.getMonitors.mockResolvedValue([
			{ ...row("a", reading, null), latest: { entry_type: reading, ...fields, timestamp: NOW } }
		]);
		store.setReading(reading);
		await store.init();

		expect(props(store)?.[0].value).toBe(68.4);
	});

	it("reads wind speed and direction from value", async () => {
		sdk.getMonitors.mockImplementation(async (entryType: string) => [
			{
				...row("a", entryType, null),
				latest: {
					entry_type: entryType,
					value: entryType === "windspeed" ? "5" : "45",
					timestamp: NOW
				}
			}
		]);
		store.setReading("wind");
		await store.init();

		expect(props(store)?.[0]).toMatchObject({ value: 5, direction: 45 });
	});

	it("keeps a zero reading as 0", async () => {
		sdk.getMonitors.mockResolvedValue([row("a", "temperature", "0")]);
		await store.init();

		expect(props(store)?.[0].value).toBe(0);
	});

	it.each([
		["", null],
		[null, null],
		["NaN", null],
		["Infinity", null],
		["12", 12],
		[0, 0]
	])("parses a value of %j as %j", async (raw, expected) => {
		sdk.getMonitors.mockResolvedValue([row("a", "temperature", raw)]);
		await store.init();

		expect(props(store)?.[0].value).toBe(expected);
	});

	it("leaves out a station without a position", async () => {
		sdk.getMonitors.mockResolvedValue([
			{ ...row("a", "temperature", "1"), position: null },
			row("b", "temperature", "2")
		]);
		await store.init();

		expect(props(store)?.map((p) => p.id)).toEqual(["b"]);
	});
});

describe("store.setReading", () => {
	it("does nothing for the same reading", async () => {
		await store.init();
		const before = features(store);
		sdk.getMonitors.mockClear();

		store.setReading("temperature");
		await flush();

		expect(sdk.getMonitors).not.toHaveBeenCalled();
		expect(features(store)).toBe(before);
	});

	it("before init only records the reading", async () => {
		store.setReading("humidity");
		await flush();

		expect(store.reading).toBe("humidity");
		expect(sdk.getMonitors).not.toHaveBeenCalled();
	});

	it("a reading change during init loads the new reading", async () => {
		const temperature = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(temperature.promise);

		const run = store.init();
		await flush();
		store.setReading("humidity");
		temperature.resolve([row("a", "temperature", "50")]);
		await run;

		expect(entryTypesRequested()).toEqual(["temperature", "humidity"]);
		expect(props(store)?.[0].reading).toBe("humidity");
	});

	it("a reading change blanks, refetches at once and cancels the old request", async () => {
		await store.init();
		const temperatureScale = store.dataSource.scale;
		const temperaturePoll = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(temperaturePoll.promise);
		vi.advanceTimersByTime(600_000);
		expect(entryTypesRequested()).toEqual(["temperature", "temperature"]);

		store.setReading("wind");

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual({ state: "loading" });
		expect(signalOf(1).aborted).toBe(true);
		expect(entryTypesRequested().slice(2).sort()).toEqual(["winddirection", "windspeed"]);
		expect(store.dataSource.scale).not.toBe(temperatureScale);
		expect(store.dataSource.scale).toEqual({ dataset: "weather", entryType: "windspeed" });

		temperaturePoll.resolve([row("a", "temperature", "99")]);
		await flush();
		expect(props(store)?.[0]).toMatchObject({ reading: "wind", value: 3.2, direction: 270 });
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("rapid changes show only the last reading", async () => {
		await store.init();
		const seen: Array<string | null> = [];
		const stop = rootEffect(() => {
			const current = store.dataSource.features as Features | null;
			seen.push(current ? (current.features[0]?.properties.reading ?? "empty") : null);
		});
		flushSync();

		const speed = deferred<unknown[]>();
		const direction = deferred<unknown[]>();
		const humidity = deferred<unknown[]>();
		sdk.getMonitors.mockImplementation((entryType: string) =>
			entryType === "windspeed"
				? speed.promise
				: entryType === "winddirection"
					? direction.promise
					: humidity.promise
		);

		store.setReading("wind");
		flushSync();
		store.setReading("humidity");
		flushSync();

		const updates = [
			() => humidity.resolve([row("a", "humidity", "80")]),
			() => direction.resolve([row("a", "winddirection", "270")]),
			() => speed.resolve([row("a", "windspeed", "3.2")])
		];
		for (const resolve of updates) {
			resolve();
			await flush();
			flushSync();
		}
		stop();

		expect(signalOf(1).aborted).toBe(true);
		expect(signalOf(2).aborted).toBe(true);
		expect(signalOf(3).aborted).toBe(false);
		expect(props(store)?.map((p) => p.reading)).toEqual(["humidity"]);
		expect(seen).toEqual(["temperature", null, "humidity"]);
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("a late result from a superseded request for the same reading is dropped", async () => {
		await store.init();
		const stale = deferred<unknown[]>();
		const fresh = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(stale.promise);
		vi.advanceTimersByTime(600_000);

		store.setReading("humidity");
		sdk.getMonitors.mockReturnValueOnce(fresh.promise);
		store.setReading("temperature");

		fresh.resolve([row("a", "temperature", "2")]);
		await flush();
		stale.resolve([row("a", "temperature", "1")]);
		await flush();

		expect(props(store)?.map((p) => p.value)).toEqual([2]);
	});

	it("a superseded request that fails resolves quietly", async () => {
		await store.init();
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		const temperature = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(temperature.promise);
		vi.advanceTimersByTime(600_000);

		store.setReading("humidity");
		temperature.reject(new Error("superseded"));
		await flush();

		expect(errors).not.toHaveBeenCalled();
		expect(props(store)?.[0].reading).toBe("humidity");
		errors.mockRestore();
	});
});

describe("polling", () => {
	it("polls every 10 minutes by default and with pollIntervalMs", async () => {
		await store.init();
		expect(polling()).toBe(true);
		sdk.getMonitors.mockClear().mockResolvedValue([row("a", "temperature", "60")]);

		vi.advanceTimersByTime(599_999);
		expect(sdk.getMonitors).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(entryTypesRequested()).toEqual(["temperature"]);

		await flush();
		expect(props(store)?.[0].value).toBe(60);
		store.dispose();

		const fast = create({ pollIntervalMs: 1000 });
		await fast.init();
		sdk.getMonitors.mockClear();
		vi.advanceTimersByTime(1000);
		expect(entryTypesRequested()).toEqual(["temperature"]);
	});

	it("pause stops and resume refreshes then polls", async () => {
		await store.init();
		store.pauseAutoUpdate();
		expect(polling()).toBe(false);
		sdk.getMonitors.mockClear();

		vi.advanceTimersByTime(1_200_000);
		expect(sdk.getMonitors).not.toHaveBeenCalled();

		store.resumeAutoUpdate();
		expect(entryTypesRequested()).toEqual(["temperature"]);
		expect(polling()).toBe(true);

		// A second resume while polling does nothing.
		store.resumeAutoUpdate();
		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
	});

	it("resume before init does nothing", async () => {
		store.resumeAutoUpdate();
		await flush();

		expect(sdk.getMonitors).not.toHaveBeenCalled();
		expect(polling()).toBe(false);
	});

	it("a pause during init sticks: the load is shown but polling doesn't start", async () => {
		const first = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.pauseAutoUpdate();
		first.resolve([row("a", "temperature", "1")]);
		await run;

		expect(store.initialized).toBe(true);
		expect(props(store)?.[0].value).toBe(1);
		expect(polling()).toBe(false);
		vi.advanceTimersByTime(1_200_000);
		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);

		// Resuming afterwards refreshes, then polls.
		store.resumeAutoUpdate();
		expect(sdk.getMonitors).toHaveBeenCalledTimes(2);
		expect(polling()).toBe(true);
	});

	it("a resume after a pause during init lets init start polling", async () => {
		const first = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.pauseAutoUpdate();
		store.resumeAutoUpdate();
		first.resolve([row("a", "temperature", "1")]);
		await run;

		expect(polling()).toBe(true);
		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
	});

	it("a change while paused fetches once and stays paused", async () => {
		await store.init();
		store.pauseAutoUpdate();
		sdk.getMonitors.mockClear();

		store.setReading("humidity");
		await flush();

		expect(entryTypesRequested()).toEqual(["humidity"]);
		expect(polling()).toBe(false);
		expect(props(store)?.[0].reading).toBe("humidity");

		vi.advanceTimersByTime(1_200_000);
		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
	});

	it("a failed poll keeps the shown stations", async () => {
		await store.init();
		const shown = features(store);
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getMonitors.mockRejectedValueOnce(new Error("down"));

		vi.advanceTimersByTime(600_000);
		await flush();

		expect(features(store)).toBe(shown);
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(errors).toHaveBeenCalledTimes(1);
		errors.mockRestore();
	});
});

describe("store.dispose", () => {
	it("dispose mid-request writes nothing and leaves no timer", async () => {
		await store.init();
		const shown = features(store);
		const poll = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(poll.promise);
		vi.advanceTimersByTime(600_000);

		store.dispose();
		expect(polling()).toBe(false);
		expect(signalOf(1).aborted).toBe(true);

		poll.resolve([row("a", "temperature", "99")]);
		await flush();
		expect(features(store)).toBe(shown);

		store.setReading("humidity");
		store.resumeAutoUpdate();
		await flush();
		expect(sdk.getMonitors).toHaveBeenCalledTimes(2);
		expect(features(store)).toBe(shown);
		expect(polling()).toBe(false);
	});

	it("dispose during init writes nothing and starts no polling", async () => {
		const first = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.dispose();
		await expect(run).rejects.toBeDefined();
		first.resolve([row("a", "temperature", "1")]);
		await flush();

		expect(features(store)).toBeNull();
		expect(store.initialized).toBe(false);
		expect(polling()).toBe(false);
		await store.init();
		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
	});

	it("a dispose during init leaves it unavailable, not loading", async () => {
		const first = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.dispose();
		expect(store.dataSource.status).toEqual({ state: "unavailable", reason: "disposed" });
		await expect(run).rejects.toBeDefined();
		first.resolve([row("a", "temperature", "1")]);
		await flush();
		expect(store.dataSource.status).toEqual({ state: "unavailable", reason: "disposed" });
	});

	it("a dispose during a reading change's refetch leaves it unavailable", async () => {
		await store.init();
		const next = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(next.promise);
		store.setReading("humidity");
		expect(store.dataSource.status).toEqual({ state: "loading" });

		store.dispose();
		expect(store.dataSource.status).toEqual({ state: "unavailable", reason: "disposed" });
		next.resolve([row("a", "humidity", "40")]);
		await flush();
		expect(store.dataSource.status).toEqual({ state: "unavailable", reason: "disposed" });
	});

	it("a loaded store keeps its status after dispose", async () => {
		await store.init();
		store.dispose();
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});
});

describe("store.init", () => {
	it("shares one run between overlapping calls and is a no-op once initialized", async () => {
		const first = store.init();
		const second = store.init();
		await Promise.all([first, second]);
		await store.init();

		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(1);
	});

	it("an aborted caller rejects with its reason; the run continues for an unsignalled caller", async () => {
		const response = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(response.promise);
		const controller = new AbortController();
		const reason = new Error("caller gave up");

		const signalled = store.init({ signal: controller.signal });
		const unsignalled = store.init();
		controller.abort(reason);

		await expect(signalled).rejects.toBe(reason);
		expect(signalOf(0).aborted).toBe(false);

		response.resolve([row("a", "temperature", "1")]);
		await unsignalled;
		expect(store.initialized).toBe(true);
		expect(props(store)?.[0].value).toBe(1);
	});

	it("an already aborted signal rejects without starting a run", async () => {
		const controller = new AbortController();
		const reason = new Error("already");
		controller.abort(reason);

		await expect(store.init({ signal: controller.signal })).rejects.toBe(reason);
		expect(sdk.getMonitors).not.toHaveBeenCalled();
	});

	it("the run is cancelled when every signalled caller aborts", async () => {
		const response = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(response.promise);
		const a = new AbortController();
		const b = new AbortController();

		const first = store.init({ signal: a.signal });
		const second = store.init({ signal: b.signal });
		a.abort(new Error("a"));
		await expect(first).rejects.toThrow("a");
		expect(signalOf(0).aborted).toBe(false);

		b.abort(new Error("b"));
		await expect(second).rejects.toThrow("b");
		expect(signalOf(0).aborted).toBe(true);

		response.resolve([row("a", "temperature", "1")]);
		await flush();
		expect(features(store)).toBeNull();
		expect(store.initialized).toBe(false);
		expect(polling()).toBe(false);

		// A later call starts a fresh run.
		await store.init();
		expect(sdk.getMonitors).toHaveBeenCalledTimes(2);
		expect(store.initialized).toBe(true);
	});
});
