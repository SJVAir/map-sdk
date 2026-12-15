import type { FeatureCollection, Point } from "geojson";
import {
	getDatasetCatalog,
	getMonitors,
	getMonitorSummariesBulkDailyOpen,
	type MonitorEntryType
} from "@sjvair/sdk";
import { encodeRef } from "../data/refs.js";
import type { ScaleRef } from "../data/scale-types.js";
import type { DataSource, DataStatus, WeatherStationProperties } from "../data/types.js";
import {
	WEATHER_DATASET,
	WEATHER_READINGS,
	weatherEntryType,
	type WeatherReading
} from "../data/weather.js";
import { untilAborted, type SignalOptions } from "./abort.js";

// Follows the monitors store (monitors-store.svelte.ts): the same init, update, polling and
// cancelling rules, for one weather reading at a time.

export interface WeatherStationsStoreOptions {
	/** How often polling refreshes the data, in milliseconds. Default 600 000 (10 minutes). */
	pollIntervalMs?: number;
}

export interface WeatherStationsStore {
	/** The reading the stations show. Starts as "temperature". */
	readonly reading: WeatherReading;
	/**
	 * Picks the reading. Once initialized, the stations blank at once (so markers never show the
	 * previous reading's values) and the new reading is fetched, cancelling any request in flight.
	 * Polling is left as it is: a paused store fetches once and stays paused.
	 */
	setReading(reading: WeatherReading): void;
	/**
	 * Loads the current reading, then polls. Safe to call from several places: overlapping calls
	 * share one run, and a failed run can be retried. A call's aborted `signal` rejects that call
	 * with the signal's reason; the run is cancelled only when every call waiting on it passed a
	 * signal and all of those aborted. A no-op once initialized or disposed.
	 */
	init(options?: SignalOptions): Promise<void>;
	/** Stops polling (for example when the last map showing the stations goes away). */
	pauseAutoUpdate(): void;
	/**
	 * Starts polling again after `pauseAutoUpdate()`, refreshing first since the data may be
	 * stale. A no-op before init, while polling, or once disposed.
	 */
	resumeAutoUpdate(): void;
	/** True once the first load finished. */
	readonly initialized: boolean;
	readonly status: DataStatus;
	/** The stations with the reading's values, for `weatherStationsPlugin`, with its scale. */
	readonly dataSource: DataSource<WeatherStationProperties>;
	/** Stops polling and cancels in-flight requests. A disposed store does nothing. */
	dispose(): void;
}

const DEFAULT_POLL_INTERVAL_MS = 600_000;
/** The zone that decides which day's precipitation counts as today. */
const PACIFIC = "America/Los_Angeles";
const pacificDateFormat = new Intl.DateTimeFormat("en-CA", {
	timeZone: PACIFIC,
	year: "numeric",
	month: "2-digit",
	day: "2-digit"
});

/** One shared init run and the calls waiting on it. */
interface InitRun {
	promise: Promise<void>;
	controller: AbortController;
	/** Calls waiting with a signal, and how many of those aborted. */
	signalled: number;
	aborted: number;
	/** Whether any call waits without a signal, which keeps the run going. */
	unsignalled: boolean;
}

/** A station row from `getMonitors(entryType, { dataset: "weather" })`, read loosely. */
interface StationRow {
	id: string;
	name: string;
	type: string;
	device: string;
	is_active: boolean;
	position: Point | null;
	/** The value sits under the entry type's own key (see `valueKey`). */
	latest: { [key: string]: unknown; timestamp?: string | null };
}

type Collection = FeatureCollection<Point, WeatherStationProperties>;

/** What a station shows, before it becomes a feature. */
interface StationValues {
	value: number | null;
	direction: number | null;
	timestamp: string | null;
	isActive: boolean;
}

/** Every station with its latest reading for `entryType`. */
async function getStations(entryType: string, signal: AbortSignal): Promise<StationRow[]> {
	// The SDK types entry types as a closed union; the server decides which exist.
	const rows = await getMonitors(
		entryType as MonitorEntryType,
		{ dataset: WEATHER_DATASET },
		{ signal }
	);
	return rows as unknown as StationRow[];
}

/** A numeric value, or null: `""`, null and non-finite values are null; 0 stays 0. */
function numeric(raw: unknown): number | null {
	if (raw === null || raw === undefined || raw === "") return null;
	const value = Number(raw);
	return Number.isFinite(value) ? value : null;
}

/** The station's latest value. */
/**
 * The key the server puts an entry type's value under: temperature and dew point are sent in both
 * units, and the scales are in °F; every other weather entry type uses `value`.
 */
function valueKey(entryType: string): string {
	switch (entryType) {
		case "temperature":
			return "temperature_f";
		case "dewpoint":
			return "dew_point_f";
		default:
			return "value";
	}
}

/** The station's latest value for `entryType`. */
function rowValue(row: StationRow, entryType: string): number | null {
	return numeric(row.latest?.[valueKey(entryType)]);
}

/**
 * The calendar date of `value` in Pacific time, as YYYY-MM-DD; null when it doesn't parse. A
 * date-only string is already that date (parsing it would read it as UTC midnight).
 */
function pacificDate(value: string | Date | null | undefined): string | null {
	if (value === null || value === undefined) return null;
	if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
	const date = typeof value === "string" ? new Date(value) : value;
	return Number.isNaN(date.getTime()) ? null : pacificDateFormat.format(date);
}

function toCollection(
	rows: StationRow[],
	reading: WeatherReading,
	values: (row: StationRow) => StationValues
): Collection {
	const features: Collection["features"] = [];
	for (const row of rows) {
		if (!row.position) continue;
		features.push({
			type: "Feature",
			geometry: { type: "Point", coordinates: row.position.coordinates },
			properties: {
				refKey: encodeRef({ kind: "feature", id: row.id }),
				name: row.name,
				id: row.id,
				device: row.device,
				...values(row),
				reading
			}
		});
	}
	return { type: "FeatureCollection", features };
}

/** Value, timestamp and activity straight from the row (no direction). */
function plainValues(row: StationRow, entryType: string): StationValues {
	return {
		value: rowValue(row, entryType),
		direction: null,
		timestamp: row.latest?.timestamp ?? null,
		isActive: row.is_active
	};
}

class LiveWeatherStationsStore implements WeatherStationsStore {
	reading = $state<WeatherReading>("temperature");
	initialized = $state(false);

	#status = $state.raw<DataStatus>({ state: "loading" });
	/** Null before init and while a reading change refetches (the markers blank). */
	#features = $state.raw<Collection | null>(null);
	/** One stable scale object per reading, so equal readings share legend sections. */
	#scales = $state.raw<Record<WeatherReading, ScaleRef>>(
		Object.fromEntries(
			WEATHER_READINGS.map((reading) => [
				reading,
				{ dataset: WEATHER_DATASET, entryType: weatherEntryType(reading) }
			])
		) as Record<WeatherReading, ScaleRef>
	);
	#scale = $derived<ScaleRef>(this.#scales[this.reading]);

	get status(): DataStatus {
		return this.#status;
	}

	readonly dataSource: DataSource<WeatherStationProperties>;

	readonly #pollIntervalMs: number;
	#pollTimer: ReturnType<typeof setInterval> | null = null;
	#initRun: InitRun | null = null;
	#updateController: AbortController | null = null;
	#monitorTypesRequest: Promise<string[]> | null = null;
	#disposed = false;

	constructor(options: WeatherStationsStoreOptions) {
		this.#pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- getters below read the store
		const store = this;
		this.dataSource = {
			get status() {
				return store.#status;
			},
			get features() {
				return store.#features;
			},
			get scale() {
				return store.#scale;
			}
		};
	}

	setReading(reading: WeatherReading): void {
		if (reading === this.reading) return;
		this.reading = reading;
		if (!this.initialized || this.#disposed) return;
		this.#features = null;
		this.#status = { state: "loading" };
		this.#refresh();
	}

	init(options: SignalOptions = {}): Promise<void> {
		if (this.initialized || this.#disposed) return Promise.resolve();

		const { signal } = options;
		// Nothing is started for a call that is already cancelled.
		if (signal?.aborted) return Promise.reject(signal.reason);

		const run = (this.#initRun ??= this.#startInitRun());

		if (!signal) {
			run.unsignalled = true;
			return run.promise;
		}

		run.signalled++;
		const onAbort = () => {
			run.aborted++;
			if (!run.unsignalled && run.aborted === run.signalled) this.#abortInitRun(run);
		};
		signal.addEventListener("abort", onAbort, { once: true });
		const cleanup = () => signal.removeEventListener("abort", onAbort);
		run.promise.then(cleanup, cleanup);

		return untilAborted(run.promise, signal);
	}

	#startInitRun(): InitRun {
		const controller = new AbortController();
		if (this.#status.state !== "loading") this.#status = { state: "loading" };
		const run: InitRun = {
			// Cancelling rejects at once, even while a request that ignores the signal is pending.
			promise: untilAborted(this.#runInit(controller.signal), controller.signal).then(
				() => {
					if (this.#initRun === run) this.#initRun = null;
				},
				(error: unknown) => {
					if (this.#initRun === run) this.#initRun = null;
					if (!controller.signal.aborted && !this.#disposed) {
						this.#status = {
							state: "error",
							error,
							retry: () => {
								this.init().catch(() => {});
							}
						};
					}
					throw error;
				}
			),
			controller,
			signalled: 0,
			aborted: 0,
			unsignalled: false
		};
		return run;
	}

	/**
	 * Cancels a run nobody is waiting on. It is detached at once, so a call arriving before its
	 * rejection settles starts a fresh run instead of joining the cancelled one.
	 */
	#abortInitRun(run: InitRun): void {
		if (this.#initRun !== run) return;
		this.#initRun = null;
		run.controller.abort();
	}

	async #runInit(signal: AbortSignal): Promise<void> {
		let loaded = this.reading;
		let collection = await this.#load(loaded, signal);
		// The reading may have changed while the request was in flight.
		while (this.reading !== loaded) {
			loaded = this.reading;
			collection = await this.#load(loaded, signal);
		}

		// Cancelled while a request that ignores the signal was settling: leave state to the next run.
		if (signal.aborted) throw signal.reason;

		this.#features = collection;
		this.#status = { state: "ready" };
		this.#startPolling();
		this.initialized = true;
	}

	/** The stations with `reading`'s values. The one place a reading is fetched. */
	#load(reading: WeatherReading, signal: AbortSignal): Promise<Collection> {
		switch (reading) {
			case "wind":
				return this.#loadWind(signal);
			case "precipitation":
				return this.#loadPrecipitation(signal);
			default:
				return getStations(weatherEntryType(reading), signal).then((rows) =>
					toCollection(rows, reading, (row) => plainValues(row, weatherEntryType(reading)))
				);
		}
	}

	async #loadWind(signal: AbortSignal): Promise<Collection> {
		const [speeds, directions] = await Promise.all([
			getStations("windspeed", signal),
			getStations("winddirection", signal)
		]);
		const directionById = new Map(directions.map((row) => [row.id, row]));
		return toCollection(speeds, "wind", (row) => {
			const directionRow = directionById.get(row.id);
			return {
				...plainValues(row, "windspeed"),
				direction: directionRow?.is_active ? rowValue(directionRow, "winddirection") : null
			};
		});
	}

	async #loadPrecipitation(signal: AbortSignal): Promise<Collection> {
		const monitorTypes = await this.#monitorTypes(signal);
		const [rows, openDays] = await Promise.all([
			getStations("precipitation", signal),
			getMonitorSummariesBulkDailyOpen(
				{ entryType: "precipitation", type: monitorTypes },
				{ signal }
			)
		]);
		const today = pacificDate(new Date());
		const todayTotal = new Map(
			openDays.flatMap((station) => {
				const row = station.summaries.find((summary) => pacificDate(summary.timestamp) === today);
				return row ? [[station.id, numeric(row.sum)] as const] : [];
			})
		);
		return toCollection(rows, "precipitation", (row) => {
			const plain = plainValues(row, "precipitation");
			const value = todayTotal.has(row.id)
				? todayTotal.get(row.id)!
				: // No rain row for today: dry if the station reported today, else unknown.
					row.is_active && pacificDate(plain.timestamp) === today
					? 0
					: null;
			return { ...plain, value };
		});
	}

	/** The catalog's weather monitor types, fetched once per store and forgotten on failure. */
	#monitorTypes(signal: AbortSignal): Promise<string[]> {
		if (!this.#monitorTypesRequest) {
			const request = getDatasetCatalog().then((catalog) => {
				const dataset = catalog.datasets.find((entry) => entry.id === WEATHER_DATASET);
				const types = dataset?.monitor_types;
				if (!types?.length) throw new Error("The catalog lists no weather monitor types");
				return types;
			});
			this.#monitorTypesRequest = request;
			request.catch(() => {
				if (this.#monitorTypesRequest === request) this.#monitorTypesRequest = null;
			});
		}
		return untilAborted(this.#monitorTypesRequest, signal);
	}

	#startPolling(): void {
		if (this.#pollTimer !== null) return;
		this.#pollTimer = setInterval(() => this.#refresh(), this.#pollIntervalMs);
	}

	pauseAutoUpdate(): void {
		if (this.#pollTimer === null) return;
		clearInterval(this.#pollTimer);
		this.#pollTimer = null;
	}

	resumeAutoUpdate(): void {
		if (!this.initialized || this.#disposed || this.#pollTimer !== null) return;

		this.#refresh();
		this.#startPolling();
	}

	/** An update nobody awaits: polling, resuming, a reading change, or a retry. */
	#refresh(): void {
		this.#update().catch(console.error);
	}

	/** Refetches the current reading. Starting one aborts the previous, which resolves quietly. */
	async #update(): Promise<void> {
		if (!this.initialized || this.#disposed) return;

		this.#updateController?.abort();
		const controller = new AbortController();
		this.#updateController = controller;
		const reading = this.reading;

		try {
			const collection = await this.#load(reading, controller.signal);

			// Superseded or disposed while the requests were settling. A reading change always
			// supersedes, so a result for a reading that is no longer current never gets past here.
			if (controller.signal.aborted) return;

			this.#features = collection;
			this.#status = { state: "ready" };
		} catch (error) {
			// A superseded update resolves quietly.
			if (controller.signal.aborted) return;
			// With stations still shown, a failed refresh keeps them (polling tries again); with none
			// (after a reading change), the source reports the failure.
			if (this.#features === null) {
				this.#status = {
					state: "error",
					error,
					retry: () => {
						this.#status = { state: "loading" };
						this.#refresh();
					}
				};
			}
			throw error;
		} finally {
			if (this.#updateController === controller) this.#updateController = null;
		}
	}

	dispose(): void {
		this.#disposed = true;
		this.pauseAutoUpdate();
		this.#updateController?.abort();
		if (this.#initRun) this.#abortInitRun(this.#initRun);
	}
}

/**
 * The weather stations for an app: the latest value of one reading (temperature, humidity,
 * dew point, wind or today's precipitation) at every station, polled every 10 minutes. Its
 * `dataSource` goes straight to `weatherStationsPlugin`. Call `init()` to load, and `dispose()`
 * when the app is done with it.
 */
export function createWeatherStationsStore(
	options: WeatherStationsStoreOptions = {}
): WeatherStationsStore {
	return new LiveWeatherStationsStore(options);
}
