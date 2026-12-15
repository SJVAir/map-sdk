import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureCollection, Point } from "geojson";
import type { WeatherStationProperties } from "../../../src/lib/data/types.js";
import {
	createWeatherStationsStore,
	type WeatherStationsStore
} from "../../../src/lib/stores/weather-stations-store.svelte.js";

// Against today's server `?dataset=` is ignored (air monitors come back) and
// `monitors/weather/meta/` is a 404: the store must show nothing, say so, and recover.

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

const ENTRY_TYPES = ["temperature", "humidity", "dewpoint", "windspeed", "precipitation"];
const WEATHER_META = {
	scales: Object.fromEntries(ENTRY_TYPES.map((entryType) => [entryType, { label: entryType }])),
	notes: {}
};

const UNAVAILABLE = { state: "unavailable", reason: "weather-data" };

/** A row as `getMonitors("temperature", ...)` returns it, in the server's shape. */
function row(id: string, type: string, value = "55.5") {
	return {
		id,
		name: `Monitor ${id}`,
		type,
		device: type === "cimis" ? "CIMIS Weather Station" : "PurpleAir PA-II",
		is_active: true,
		is_sjvair: false,
		position: { type: "Point", coordinates: [-119.7, 36.8] },
		latest: {
			entry_type: "temperature",
			temperature_f: value,
			temperature_c: "-999",
			timestamp: "2026-12-14T11:00:00-08:00"
		}
	};
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const polling = () => vi.getTimerCount() > 0;
const features = (store: WeatherStationsStore) => store.dataSource.features as Features | null;
const ids = (store: WeatherStationsStore) =>
	features(store)?.features.map((feature) => feature.properties.id) ?? null;

let store: WeatherStationsStore;
let errors: ReturnType<typeof vi.spyOn>;
const stores: WeatherStationsStore[] = [];
function create(): WeatherStationsStore {
	const created = createWeatherStationsStore();
	stores.push(created);
	return created;
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
	vi.setSystemTime("2026-12-14T20:00:00Z");
	errors = vi.spyOn(console, "error").mockImplementation(() => {});
	sdk.getDatasetCatalog.mockReset().mockResolvedValue(CATALOG);
	sdk.getWeatherMeta.mockReset().mockResolvedValue(WEATHER_META);
	sdk.getMonitorSummariesBulkDailyOpen.mockReset().mockResolvedValue([]);
	sdk.getMonitors.mockReset().mockResolvedValue([row("a", "cimis")]);
	store = create();
});

afterEach(() => {
	for (const created of stores.splice(0)) created.dispose();
	errors.mockRestore();
	vi.useRealTimers();
});

describe("only weather stations are kept", () => {
	it("PurpleAir rows from a server that ignores ?dataset= give no features", async () => {
		sdk.getMonitors.mockResolvedValue([row("p1", "purpleair"), row("p2", "purpleair")]);

		await expect(store.init()).resolves.toBeUndefined();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
		expect(store.initialized).toBe(true);
		expect(errors).toHaveBeenCalledTimes(1);
	});

	it("keeps only the stations of the catalog's weather monitor types", async () => {
		sdk.getMonitors.mockResolvedValue([row("p1", "purpleair"), row("c1", "cimis")]);

		await store.init();

		expect(ids(store)).toEqual(["c1"]);
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("keeps only weather stations for wind", async () => {
		sdk.getMonitors.mockResolvedValue([row("p1", "purpleair"), row("c1", "cimis")]);
		store.setReading("wind");

		await store.init();

		expect(ids(store)).toEqual(["c1"]);
	});

	it.each([
		["null", null],
		["empty", []]
	])("a catalog with %s weather monitor_types keeps nothing", async (_, monitorTypes) => {
		sdk.getDatasetCatalog.mockResolvedValue({
			...CATALOG,
			datasets: [CATALOG.datasets[0], { id: "weather", monitor_types: monitorTypes }]
		});

		await store.init();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
	});

	it("a catalog that gains weather monitor_types is seen at the next poll", async () => {
		sdk.getDatasetCatalog.mockResolvedValueOnce({ ...CATALOG, datasets: [CATALOG.datasets[0]] });

		await store.init();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);

		vi.advanceTimersByTime(600_000);
		await flush();
		expect(ids(store)).toEqual(["a"]);
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("precipitation without weather monitor_types requests no summaries", async () => {
		sdk.getDatasetCatalog.mockResolvedValue({ ...CATALOG, datasets: [CATALOG.datasets[0]] });
		store.setReading("precipitation");

		await store.init();

		expect(sdk.getMonitorSummariesBulkDailyOpen).not.toHaveBeenCalled();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
	});

	it("a catalog without the weather dataset keeps nothing", async () => {
		sdk.getDatasetCatalog.mockResolvedValue({ ...CATALOG, datasets: [CATALOG.datasets[0]] });

		await store.init();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
	});
});

describe("an unavailable weather server", () => {
	it("a 404 from monitors/weather/meta/ is unavailable, and a later poll recovers", async () => {
		sdk.getWeatherMeta.mockRejectedValueOnce(
			Object.assign(new Error("Not Found"), { status: 404 })
		);

		await store.init();
		const scale = store.dataSource.scale;

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
		expect(errors).toHaveBeenCalledTimes(1);
		expect(polling()).toBe(true);

		vi.advanceTimersByTime(600_000);
		await flush();

		expect(ids(store)).toEqual(["a"]);
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(store.dataSource.scale).not.toBe(scale);
		expect(store.dataSource.scale).toEqual(scale);
		expect(sdk.getWeatherMeta).toHaveBeenCalledTimes(2);

		// Remembered once it succeeded; the recovered scale object stays.
		const recovered = store.dataSource.scale;
		vi.advanceTimersByTime(600_000);
		await flush();
		expect(sdk.getWeatherMeta).toHaveBeenCalledTimes(2);
		expect(store.dataSource.scale).toBe(recovered);
	});

	it("weather meta without the reading's scale is unavailable", async () => {
		sdk.getWeatherMeta.mockResolvedValue({
			scales: { humidity: { label: "humidity" } },
			notes: {}
		});

		await store.init();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
	});

	it("a network error is unavailable, and a later poll recovers", async () => {
		sdk.getMonitors.mockRejectedValueOnce(new TypeError("Failed to fetch"));

		await store.init();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
		expect(errors).toHaveBeenCalledWith(new TypeError("Failed to fetch"));

		vi.advanceTimersByTime(600_000);
		await flush();

		expect(ids(store)).toEqual(["a"]);
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("a failed load after a reading change is unavailable, and a later poll recovers", async () => {
		await store.init();
		sdk.getMonitors.mockRejectedValueOnce(new Error("down"));

		store.setReading("humidity");
		await flush();

		expect(features(store)).toBeNull();
		expect(store.dataSource.status).toEqual(UNAVAILABLE);
		expect(errors).toHaveBeenCalledTimes(1);

		vi.advanceTimersByTime(600_000);
		await flush();
		expect(features(store)?.features[0].properties.reading).toBe("humidity");
		expect(store.dataSource.status).toEqual({ state: "ready" });
	});

	it("init never rejects for a failed load; an aborted caller still rejects", async () => {
		sdk.getMonitors.mockRejectedValueOnce(new Error("500"));

		await expect(store.init()).resolves.toBeUndefined();
		expect(store.initialized).toBe(true);
		expect(polling()).toBe(true);

		const other = create();
		const response = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(response.promise);
		const controller = new AbortController();
		const reason = new Error("caller gave up");
		const run = other.init({ signal: controller.signal });
		controller.abort(reason);

		await expect(run).rejects.toBe(reason);
		response.resolve([row("a", "cimis")]);
		await flush();
		expect(other.initialized).toBe(false);
	});

	it.each([
		["only PurpleAir rows", [row("p1", "purpleair")]],
		["no rows", []]
	])(
		"a poll with %s after stations were shown blanks them, and a later poll recovers",
		async (_, rows) => {
			await store.init();
			const scale = store.dataSource.scale;
			sdk.getMonitors.mockResolvedValueOnce(rows);

			vi.advanceTimersByTime(600_000);
			await flush();

			expect(features(store)).toBeNull();
			expect(store.dataSource.status).toEqual(UNAVAILABLE);
			expect(errors).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(600_000);
			await flush();
			expect(ids(store)).toEqual(["a"]);
			expect(store.dataSource.status).toEqual({ state: "ready" });
			expect(store.dataSource.scale).not.toBe(scale);
			expect(store.dataSource.scale).toEqual(scale);
		}
	);

	it("a cancelled init run loads no other reading", async () => {
		const response = deferred<unknown[]>();
		sdk.getMonitors.mockReturnValueOnce(response.promise);
		const controller = new AbortController();
		const run = store.init({ signal: controller.signal });

		store.setReading("humidity");
		controller.abort(new Error("gone"));
		await expect(run).rejects.toThrow("gone");
		response.resolve([row("a", "cimis")]);
		await flush();

		expect(sdk.getMonitors).toHaveBeenCalledTimes(1);
		expect(sdk.getWeatherMeta).toHaveBeenCalledTimes(1);
		expect(store.initialized).toBe(false);
	});

	it("a failed poll after stations were shown keeps them", async () => {
		await store.init();
		const shown = features(store);
		sdk.getMonitors.mockRejectedValueOnce(new Error("down"));

		vi.advanceTimersByTime(600_000);
		await flush();

		expect(features(store)).toBe(shown);
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(errors).toHaveBeenCalledTimes(1);
	});
});
