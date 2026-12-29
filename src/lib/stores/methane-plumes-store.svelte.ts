import type { FeatureCollection, Point } from "geojson";
import {
	getEmissionsMeta,
	getRecentMethaneSources,
	type EmissionsMeta,
	type MethaneMeta,
	type RecentMethaneSourceCollection
} from "@sjvair/sdk";
import type { MethanePlumeProperties } from "../data/methane.js";
import { encodeRef } from "../data/refs.js";
import type { DataSource, DataStatus } from "../data/types.js";
import {
	DISPOSED,
	REQUEST_TIME_LIMIT_MS,
	untilAborted,
	withTimeLimit,
	type SignalOptions
} from "./abort.js";

// Follows the spray notices store (spray-notices-store.svelte.ts): the same init, refresh, pause,
// cancelling and meta rules, without its clock.

export interface MethanePlumesStoreOptions {
	/**
	 * How often the plumes are fetched again, in milliseconds. Default 21 600 000 (6 hours); at
	 * most 2 147 483 647 (the longest timer delay).
	 */
	refreshIntervalMs?: number;
	/** The current time in milliseconds, for the refresh on returning to the tab. Default `Date.now`. */
	now?: () => number;
}

export interface MethanePlumesStore {
	/**
	 * Loads the plumes and the meta, then refreshes every `refreshIntervalMs`. Safe to call from
	 * several places: overlapping calls share one run. It resolves after the first load whether
	 * that succeeded or not: a failed load leaves `status`
	 * `{ state: "unavailable", reason: "methane-plumes" }` with a `retry()`, and the next refresh tries again. A
	 * call's aborted `signal` rejects that call with the signal's reason; the run is cancelled only
	 * when every call waiting on it passed a signal and all of those aborted. A no-op once
	 * initialized or disposed.
	 */
	init(options?: SignalOptions): Promise<void>;
	/**
	 * Stops refreshing and a pending meta retry (for example when the last map showing the plumes
	 * goes away). During the first load it keeps that load from scheduling either.
	 */
	pauseAutoUpdate(): void;
	/**
	 * Undoes `pauseAutoUpdate()`: refreshes first, since the plumes may be stale, then refreshes on
	 * schedule. Before or during the first load it only undoes a pause. A no-op while running, or
	 * once disposed.
	 */
	resumeAutoUpdate(): void;
	/** True once the first load finished. */
	readonly initialized: boolean;
	readonly status: DataStatus;
	/**
	 * The server's `methane` metadata (sector groups, the credit, the window's label, the explorer
	 * links), or null until (or unless) it loads. A failed one is asked for again a minute later,
	 * on the next refresh and when the page becomes visible.
	 */
	readonly meta: MethaneMeta | null;
	/** One feature per source with its newest plume, for `methanePlumesPlugin`. */
	readonly dataSource: DataSource<MethanePlumeProperties>;
	/**
	 * Stops refreshing, and cancels in-flight requests. A store still loading becomes `unavailable`
	 * (reason `"disposed"`); one that loaded keeps its status. A disposed store does nothing.
	 */
	dispose(): void;
}

const DEFAULT_REFRESH_INTERVAL_MS = 21_600_000;
/** The longest delay `setTimeout` takes; a longer one fires at once. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** How long after a failed meta request it is asked for once more. */
const META_RETRY_MS = 60_000;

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

type Collection = FeatureCollection<Point, MethanePlumeProperties>;

/** The server's sources with what a map feature needs. The name (a code) is left to the preset. */
function toCollection(sources: RecentMethaneSourceCollection): Collection {
	return {
		type: "FeatureCollection",
		features: sources.features.map((source) => {
			const [lng, lat] = source.geometry.coordinates;
			return {
				type: "Feature",
				geometry: { type: "Point", coordinates: [lng, lat] },
				properties: {
					...source.properties,
					refKey: encodeRef({ kind: "feature", id: source.properties.id }),
					name: "",
					value: null,
					lng,
					lat
				}
			};
		})
	};
}

function toMeta(meta: EmissionsMeta): MethaneMeta {
	if (!meta.methane) throw new Error("map-sdk: the emissions metadata has no methane part");
	return meta.methane;
}

class LiveMethanePlumesStore implements MethanePlumesStore {
	initialized = $state(false);

	#status = $state.raw<DataStatus>({ state: "loading" });
	#features = $state.raw<Collection | null>(null);
	#meta = $state.raw<MethaneMeta | null>(null);

	get status(): DataStatus {
		return this.#status;
	}

	get meta(): MethaneMeta | null {
		return this.#meta;
	}

	readonly dataSource: DataSource<MethanePlumeProperties>;

	readonly #refreshIntervalMs: number;
	readonly #now: () => number;
	/** When the last load started, by `now()`. */
	#lastFetch = 0;
	#refreshTimer: ReturnType<typeof setInterval> | null = null;
	#initRun: InitRun | null = null;
	#updateController: AbortController | null = null;
	/** Aborted by `dispose()`, for the meta request, which no load owns. */
	readonly #disposing = new AbortController();
	#metaRequest: Promise<void> | null = null;
	#metaRetryTimer: ReturnType<typeof setTimeout> | null = null;
	#listening = false;
	#disposed = false;
	/** Set by `pauseAutoUpdate()`, even during the first load, so init schedules nothing. */
	#paused = false;

	constructor(options: MethanePlumesStoreOptions) {
		// A longer delay would make `setInterval` fire at once, over and over.
		this.#refreshIntervalMs = Math.min(
			options.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS,
			MAX_TIMER_DELAY_MS
		);
		this.#now = options.now ?? Date.now;
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- getters below read the store
		const store = this;
		this.dataSource = {
			get status() {
				return store.#status;
			},
			get features() {
				return store.#features;
			},
			// Plumes have no levels.
			scale: null
		};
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
	 * Loads the plumes, then schedules refreshes. It resolves whether the load succeeded or not (a
	 * failed one is unavailable, and the next refresh tries again); only cancelling rejects.
	 */
	async #runInit(signal: AbortSignal): Promise<void> {
		const result = await this.#load(signal).then(
			(plumes) => ({ plumes }),
			(error: unknown) => ({ error })
		);

		// Cancelled while a request that ignores the signal was settling: leave state to the next run.
		if (signal.aborted) throw signal.reason;

		if ("plumes" in result) {
			this.#show(result.plumes);
		} else {
			this.#features = null;
			this.#status = this.#unavailable();
			console.error(result.error);
		}
		if (!this.#paused) this.#startRefreshing();
		this.#listen();
		this.initialized = true;
	}

	#show(plumes: Collection): void {
		this.#features = plumes;
		this.#status = { state: "ready" };
	}

	/**
	 * The recent sources, all of them. The one place they are fetched. It also starts the meta
	 * request until the meta loads, without waiting for it: the plumes don't need it, and `meta`
	 * fills in when it arrives. It rejects when the plumes request fails (a 404 included).
	 */
	async #load(signal: AbortSignal): Promise<Collection> {
		this.#lastFetch = this.#now();
		this.#loadMeta();
		const collection = await withTimeLimit(
			REQUEST_TIME_LIMIT_MS,
			(limited) => getRecentMethaneSources({}, { signal: limited }),
			signal
		);
		return toCollection(collection);
	}

	/**
	 * Fetches the meta when it isn't loaded and no request is in flight. A failure (or a meta that
	 * can't be read) is logged and, unless paused, asked for once more a minute later (`retry`
	 * false for that one); after that the next load, or the page becoming visible, asks again.
	 * Fetched without a load's signal, since loads share it.
	 */
	#loadMeta(retry = true): void {
		if (this.#meta || this.#metaRequest || this.#disposed) return;
		// toMeta runs inside the chain, so a malformed meta is caught like a failed request.
		this.#metaRequest = withTimeLimit(
			REQUEST_TIME_LIMIT_MS,
			(signal) => getEmissionsMeta({ signal }),
			this.#disposing.signal
		)
			.then(toMeta)
			.then(
				(meta) => {
					this.#metaRequest = null;
					if (this.#disposed) return;
					this.#meta = meta;
					this.#clearMetaRetry();
				},
				(error: unknown) => {
					this.#metaRequest = null;
					if (this.#disposed) return;
					console.error(error);
					if (retry && !this.#paused) this.#scheduleMetaRetry();
				}
			);
	}

	#scheduleMetaRetry(): void {
		if (this.#metaRetryTimer !== null) return;
		this.#metaRetryTimer = setTimeout(() => {
			this.#metaRetryTimer = null;
			this.#loadMeta(false);
		}, META_RETRY_MS);
	}

	#clearMetaRetry(): void {
		if (this.#metaRetryTimer === null) return;
		clearTimeout(this.#metaRetryTimer);
		this.#metaRetryTimer = null;
	}

	#startRefreshing(): void {
		if (this.#refreshTimer !== null) return;
		this.#refreshTimer = setInterval(() => {
			// A retry still waiting keeps its own time limit.
			if (this.#status.state !== "loading") this.#refresh();
		}, this.#refreshIntervalMs);
	}

	#stopRefreshing(): void {
		if (this.#refreshTimer === null) return;
		clearInterval(this.#refreshTimer);
		this.#refreshTimer = null;
	}

	/**
	 * Background tabs throttle timers: on becoming visible a missing meta is asked for, and the
	 * plumes are fetched again when the interval has passed.
	 */
	#listen(): void {
		if (this.#listening || typeof document === "undefined") return;
		this.#listening = true;
		document.addEventListener("visibilitychange", this.#onVisibilityChange);
	}

	#onVisibilityChange = (): void => {
		if (document.visibilityState !== "visible") return;
		if (!this.initialized || this.#paused || this.#disposed) return;
		this.#loadMeta();
		if (this.#now() - this.#lastFetch < this.#refreshIntervalMs) return;
		this.#refresh();
		// The refresh just ran: the interval starts over from it.
		this.#stopRefreshing();
		this.#startRefreshing();
	};

	pauseAutoUpdate(): void {
		this.#paused = true;
		this.#stopRefreshing();
		this.#clearMetaRetry();
	}

	resumeAutoUpdate(): void {
		if (this.#disposed) return;
		this.#paused = false;
		if (!this.initialized || this.#refreshTimer !== null) return;

		this.#refresh();
		this.#startRefreshing();
	}

	/** The status of a store with nothing loaded; its retry is the legend's Try again. */
	#unavailable(): DataStatus {
		return {
			state: "unavailable",
			reason: "methane-plumes",
			retry: () => {
				if (this.#disposed || this.#features !== null) return;
				this.#status = { state: "loading" };
				this.#refresh();
			}
		};
	}

	/** An update nobody awaits: a scheduled refresh, resuming, or becoming visible. */
	#refresh(): void {
		this.#update().catch(console.error);
	}

	/** Refetches the plumes. Starting one aborts the previous, which resolves quietly. */
	async #update(): Promise<void> {
		if (!this.initialized || this.#disposed) return;

		this.#updateController?.abort();
		const controller = new AbortController();
		this.#updateController = controller;

		try {
			const plumes = await this.#load(controller.signal);
			// Superseded or disposed while the requests were settling.
			if (controller.signal.aborted) return;
			this.#show(plumes);
		} catch (error) {
			// A superseded update resolves quietly.
			if (controller.signal.aborted) return;
			// A failed refresh keeps the plumes shown; with none loaded yet, the source stays
			// unavailable. The next refresh tries again.
			if (this.#features === null) this.#status = this.#unavailable();
			throw error;
		} finally {
			if (this.#updateController === controller) this.#updateController = null;
		}
	}

	dispose(): void {
		this.#disposed = true;
		this.#disposing.abort();
		this.pauseAutoUpdate();
		this.#updateController?.abort();
		if (this.#initRun) this.#abortInitRun(this.#initRun);
		if (this.#listening) {
			document.removeEventListener("visibilitychange", this.#onVisibilityChange);
			this.#listening = false;
		}
		if (this.#status.state === "loading") this.#status = DISPOSED;
	}
}

/**
 * The Valley's methane sources with a recent plume (Carbon Mapper's data) for an app, fetched every
 * 6 hours. Its `dataSource` goes to `methanePlumesPlugin`, and `meta` to that plugin and
 * `MethanePlumeCard`. Call `init()` to load, and `dispose()` when the app is done with it.
 */
export function createMethanePlumesStore(
	options: MethanePlumesStoreOptions = {}
): MethanePlumesStore {
	return new LiveMethanePlumesStore(options);
}
