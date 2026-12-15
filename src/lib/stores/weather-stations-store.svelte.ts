import type { FeatureCollection, Point } from "geojson";
import {
	getDatasetCatalog,
	getMonitors,
	getMonitorSummariesBulkDailyOpen,
	getWeatherMeta,
	type MonitorEntryType,
	type WeatherMeta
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
import { DISPOSED, untilAborted, type SignalOptions } from "./abort.js";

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
	 * share one run. It resolves after the first load whether that succeeded or not: a failed load
	 * (or one with no weather stations, as from a server without them) leaves `status`
	 * `{ state: "unavailable", reason: "weather-data" }` and polling tries again. A call's aborted
	 * `signal` rejects that call with the signal's reason; the run is cancelled only when every
	 * call waiting on it passed a signal and all of those aborted. A no-op once initialized or
	 * disposed.
	 */
	init(options?: SignalOptions): Promise<void>;
	/**
	 * Stops polling (for example when the last map showing the stations goes away). During the
	 * first load it keeps that load from starting polling when it finishes.
	 */
	pauseAutoUpdate(): void;
	/**
	 * Starts polling again after `pauseAutoUpdate()`, refreshing first since the data may be
	 * stale. Before or during the first load it only undoes a pause, so that load starts polling.
	 * A no-op while polling, or once disposed.
	 */
	resumeAutoUpdate(): void;
	/** True once the first load finished. */
	readonly initialized: boolean;
	readonly status: DataStatus;
	/** The stations with the reading's values, for `weatherStationsPlugin`, with its scale. */
	readonly dataSource: DataSource<WeatherStationProperties>;
	/**
	 * Stops polling and cancels in-flight requests. A store still loading becomes `unavailable` (reason
	 * `"disposed"`); one that loaded keeps its status. A disposed store does nothing.
	 */
	dispose(): void;
}

const DEFAULT_POLL_INTERVAL_MS = 600_000;
/** The status while the server can't give weather stations (no `message`: the preset adds it). */
const UNAVAILABLE: DataStatus = { state: "unavailable", reason: "weather-data" };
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
	/** The monitor type; only the catalog's weather monitor types are kept. */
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

/**
 * A load that succeeded but kept no station (an old server, or none reporting the reading). Unlike
 * a failed request, it blanks stations already shown.
 */
class NoStationsError extends Error {}

/** Fetching one reading: its signal and the monitor types whose stations are kept. */
interface LoadContext {
	signal: AbortSignal;
	/** Requested alongside the stations, so their requests start at once. */
	monitorTypes: Promise<ReadonlySet<string>>;
}

function toCollection(
	rows: StationRow[],
	reading: WeatherReading,
	monitorTypes: ReadonlySet<string>,
	values: (row: StationRow) => StationValues
): Collection {
	const features: Collection["features"] = [];
	for (const row of rows) {
		// An old server ignores `?dataset=` and returns air monitors: those are never stations.
		if (!row.position || !monitorTypes.has(row.type)) continue;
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
	#weatherMetaRequest: Promise<WeatherMeta> | null = null;
	/** Readings reported unavailable since their last successful load (see `#show`). */
	#unavailableReadings = new Set<WeatherReading>();
	#disposed = false;
	/** Set by `pauseAutoUpdate()`, even during the first load, so init doesn't start polling. */
	#paused = false;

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
				// Only a cancelled run rejects: a failed load is reported as unavailable.
				(error: unknown) => {
					if (this.#initRun === run) this.#initRun = null;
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

	/**
	 * Loads the first reading, then polls. It resolves whether the load succeeded or not (a failed
	 * one is unavailable, and polling tries again); only cancelling rejects.
	 */
	async #runInit(signal: AbortSignal): Promise<void> {
		let loaded: WeatherReading;
		let result: { collection: Collection } | { error: unknown };
		do {
			// The reading may change while the request is in flight (a cancelled run loads no more).
			loaded = this.reading;
			result = await this.#load(loaded, signal).then(
				(collection) => ({ collection }),
				(error: unknown) => ({ error })
			);
		} while (this.reading !== loaded && !signal.aborted);

		// Cancelled while a request that ignores the signal was settling: leave state to the next run.
		if (signal.aborted) throw signal.reason;

		if ("collection" in result) {
			this.#show(loaded, result.collection);
		} else {
			this.#reportUnavailable(loaded);
			console.error(result.error);
		}
		if (!this.#paused) this.#startPolling();
		this.initialized = true;
	}

	#show(reading: WeatherReading, collection: Collection): void {
		// A scale resolver may have cached "unavailable" for the old object: a new one resolves again.
		if (this.#unavailableReadings.delete(reading)) {
			this.#scales = { ...this.#scales, [reading]: { ...this.#scales[reading] } };
		}
		this.#features = collection;
		this.#status = { state: "ready" };
	}

	/** Nothing to show for `reading`: the layer draws nothing and the legend says so. */
	#reportUnavailable(reading: WeatherReading): void {
		this.#unavailableReadings.add(reading);
		this.#features = null;
		this.#status = UNAVAILABLE;
	}

	/**
	 * The weather stations with `reading`'s values. The one place a reading is fetched. It rejects
	 * when the server can't give them: the weather meta fails or has no scale for the reading, a
	 * request fails, or no station of the weather monitor types is left (an old server).
	 */
	async #load(reading: WeatherReading, signal: AbortSignal): Promise<Collection> {
		const entryType = weatherEntryType(reading);
		const monitorTypes = this.#monitorTypes(signal).then((types) => {
			if (!types.length) throw new Error("The catalog lists no weather monitor types");
			return new Set(types);
		});
		const [meta, collection] = await Promise.all([
			this.#weatherMeta(signal),
			this.#fetch(reading, { signal, monitorTypes }),
			monitorTypes
		]);
		if (!meta.scales[entryType]) throw new Error(`The weather meta has no ${entryType} scale`);
		if (!collection.features.length) {
			throw new NoStationsError(`No weather stations report ${entryType}`);
		}
		return collection;
	}

	#fetch(reading: WeatherReading, context: LoadContext): Promise<Collection> {
		switch (reading) {
			case "wind":
				return this.#loadWind(context);
			case "precipitation":
				return this.#loadPrecipitation(context);
			default:
				return Promise.all([
					getStations(weatherEntryType(reading), context.signal),
					context.monitorTypes
				]).then(([rows, monitorTypes]) =>
					toCollection(rows, reading, monitorTypes, (row) =>
						plainValues(row, weatherEntryType(reading))
					)
				);
		}
	}

	async #loadWind(context: LoadContext): Promise<Collection> {
		const { signal } = context;
		const [speeds, directions, monitorTypes] = await Promise.all([
			getStations("windspeed", signal),
			getStations("winddirection", signal),
			context.monitorTypes
		]);
		const directionById = new Map(directions.map((row) => [row.id, row]));
		return toCollection(speeds, "wind", monitorTypes, (row) => {
			const directionRow = directionById.get(row.id);
			return {
				...plainValues(row, "windspeed"),
				direction: directionRow?.is_active ? rowValue(directionRow, "winddirection") : null
			};
		});
	}

	async #loadPrecipitation(context: LoadContext): Promise<Collection> {
		const { signal } = context;
		const monitorTypes = await context.monitorTypes;
		const [rows, openDays] = await Promise.all([
			getStations("precipitation", signal),
			getMonitorSummariesBulkDailyOpen(
				{ entryType: "precipitation", type: [...monitorTypes] },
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
		return toCollection(rows, "precipitation", monitorTypes, (row) => {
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

	/**
	 * The catalog's weather monitor types (none without a weather dataset), fetched once per store.
	 * A failure or an empty list is forgotten, so a server that gains the dataset is seen.
	 */
	#monitorTypes(signal: AbortSignal): Promise<string[]> {
		if (!this.#monitorTypesRequest) {
			const request = getDatasetCatalog().then((catalog) => {
				const dataset = catalog.datasets.find((entry) => entry.id === WEATHER_DATASET);
				return dataset?.monitor_types ?? [];
			});
			this.#monitorTypesRequest = request;
			const forget = () => {
				if (this.#monitorTypesRequest === request) this.#monitorTypesRequest = null;
			};
			request.then((types) => {
				if (!types.length) forget();
			}, forget);
		}
		return untilAborted(this.#monitorTypesRequest, signal);
	}

	/**
	 * The weather scales and notes, fetched once per store and forgotten on failure (today's server
	 * has no `monitors/weather/meta/`). Fetched without a load's signal, since loads share it.
	 */
	#weatherMeta(signal: AbortSignal): Promise<WeatherMeta> {
		if (!this.#weatherMetaRequest) {
			const request = getWeatherMeta();
			this.#weatherMetaRequest = request;
			request.catch(() => {
				if (this.#weatherMetaRequest === request) this.#weatherMetaRequest = null;
			});
		}
		return untilAborted(this.#weatherMetaRequest, signal);
	}

	#startPolling(): void {
		if (this.#pollTimer !== null) return;
		this.#pollTimer = setInterval(() => this.#refresh(), this.#pollIntervalMs);
	}

	pauseAutoUpdate(): void {
		this.#paused = true;
		if (this.#pollTimer === null) return;
		clearInterval(this.#pollTimer);
		this.#pollTimer = null;
	}

	resumeAutoUpdate(): void {
		if (this.#disposed) return;
		this.#paused = false;
		if (!this.initialized || this.#pollTimer !== null) return;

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

			this.#show(reading, collection);
		} catch (error) {
			// A superseded update resolves quietly.
			if (controller.signal.aborted) return;
			// A failed refresh keeps the stations shown; with none shown (after a reading change or an
			// unavailable load), or when the server answered with no stations, the source is
			// unavailable. Polling tries again.
			if (this.#features === null || error instanceof NoStationsError) {
				this.#reportUnavailable(reading);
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
		if (this.#status.state === "loading") this.#status = DISPOSED;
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
