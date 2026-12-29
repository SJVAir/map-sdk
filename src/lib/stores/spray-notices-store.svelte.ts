import type { Feature, FeatureCollection, Point, Position } from "geojson";
import {
	getActivePesticideNotices,
	getPesticidesMeta,
	type ActivePesticideNoticeFeature,
	type PesticidesMeta
} from "@sjvair/sdk";
import { encodeRef } from "../data/refs.js";
import {
	SPRAY_NOTICES_SCALE,
	type SprayNotice,
	type SprayNoticeGroupProperties,
	type SprayNoticesMeta
} from "../data/spray-notices.js";
import type { DataSource, DataStatus } from "../data/types.js";
import {
	DISPOSED,
	REQUEST_TIME_LIMIT_MS,
	untilAborted,
	withTimeLimit,
	type SignalOptions
} from "./abort.js";

// Follows the weather stations store (weather-stations-store.svelte.ts): the same init, refresh,
// pause and cancelling rules. On top of those, the notices' states follow the clock (see
// `#recompute`), with one timer for the next change.

export interface SprayNoticesStoreOptions {
	/**
	 * How often the notices are fetched again, in milliseconds. Default 21 600 000 (6 hours); at
	 * most 2 147 483 647 (the longest timer delay).
	 */
	refreshIntervalMs?: number;
	/** The current time in milliseconds, which the notices' states follow. Default `Date.now`. */
	now?: () => number;
}

export interface SprayNoticesStore {
	/**
	 * Loads the notices and the meta, then refreshes every `refreshIntervalMs`. Safe to call from
	 * several places: overlapping calls share one run. It resolves after the first load whether
	 * that succeeded or not: a failed load leaves `status`
	 * `{ state: "unavailable", reason: "spray-notices" }` with a `retry()`, and the next refresh tries again. A
	 * call's aborted `signal` rejects that call with the signal's reason; the run is cancelled only
	 * when every call waiting on it passed a signal and all of those aborted. A no-op once
	 * initialized or disposed.
	 */
	init(options?: SignalOptions): Promise<void>;
	/**
	 * Stops refreshing, the timer that moves the notices' states on and a pending meta retry (for
	 * example when the last map showing them goes away). During the first load it keeps that load
	 * from scheduling either.
	 */
	pauseAutoUpdate(): void;
	/**
	 * Undoes `pauseAutoUpdate()`: refreshes first, since the notices may be stale, then refreshes
	 * on schedule. Before or during the first load it only undoes a pause. A no-op while running,
	 * or once disposed.
	 */
	resumeAutoUpdate(): void;
	/** True once the first load finished. */
	readonly initialized: boolean;
	readonly status: DataStatus;
	/**
	 * The method labels and the explainer, or null until (or unless) the meta loads. A failed meta
	 * is asked for again a minute later, on the next refresh and when the page becomes visible.
	 */
	readonly meta: SprayNoticesMeta | null;
	/** One feature per section with its notices, for `sprayNoticesPlugin`, with its scale. */
	readonly dataSource: DataSource<SprayNoticeGroupProperties>;
	/**
	 * Stops refreshing and the state timer, and cancels in-flight requests. A store still loading
	 * becomes `unavailable` (reason `"disposed"`); one that loaded keeps its status. A disposed
	 * store does nothing.
	 */
	dispose(): void;
}

const DEFAULT_REFRESH_INTERVAL_MS = 21_600_000;
/** The longest delay `setTimeout` takes; a longer one fires at once. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** How long after a failed meta request it is asked for once more. */
const META_RETRY_MS = 60_000;
/** The scale level every group takes. */
const NOTICE_VALUE = "notice";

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

type NoticeProperties = ActivePesticideNoticeFeature["properties"];
type Collection = FeatureCollection<Point, SprayNoticeGroupProperties>;

/** A notice with a location and its window in milliseconds, sorted by start. */
interface TimedNotice {
	start: number;
	end: number;
	coordinates: Position;
	properties: NoticeProperties;
}

/** The notices that have a location and a readable window, soonest first. */
function timedNotices(features: ActivePesticideNoticeFeature[]): TimedNotice[] {
	const notices: TimedNotice[] = [];
	for (const feature of features) {
		if (!feature.geometry) continue;
		const start = Date.parse(feature.properties.scheduled_application);
		const end = Date.parse(feature.properties.scheduled_end);
		if (Number.isNaN(start) || Number.isNaN(end)) continue;
		notices.push({
			start,
			end,
			coordinates: feature.geometry.coordinates as Position,
			properties: feature.properties
		});
	}
	return notices.sort((a, b) => a.start - b.start || compare(a.properties.id, b.properties.id));
}

/** Code-unit order, so the markers' order never depends on the locale. */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** A section's key, or the notice's own when it has no section. */
function groupKey(notice: TimedNotice): string {
	return notice.properties.section_id ?? `notice:${notice.properties.id}`;
}

/** One feature per group of the live notices (none ended by `now`), groups sorted by key. */
function toCollection(notices: TimedNotice[], now: number): Collection {
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local, not reactive
	const byKey = new Map<string, TimedNotice[]>();
	for (const notice of notices) {
		const key = groupKey(notice);
		const group = byKey.get(key);
		if (group) group.push(notice);
		else byKey.set(key, [notice]);
	}
	const features: Feature<Point, SprayNoticeGroupProperties>[] = [...byKey.keys()]
		.sort(compare)
		.map((key) => {
			const group = byKey.get(key)!;
			const first = group[0];
			return {
				type: "Feature",
				geometry: { type: "Point", coordinates: first.coordinates },
				properties: {
					refKey: encodeRef({ kind: "feature", id: key }),
					// The preset names groups through its messages.
					name: "",
					value: NOTICE_VALUE,
					section: first.properties.section,
					sectionId: first.properties.section_id,
					county: first.properties.county,
					count: group.length,
					notices: group.map((notice): SprayNotice => ({
						...notice.properties,
						state: notice.start > now ? "upcoming" : "open"
					}))
				}
			};
		});
	return { type: "FeatureCollection", features };
}

function toMeta(meta: PesticidesMeta): SprayNoticesMeta {
	const note = meta.notes?.noi_meaning;
	return {
		methods: Object.fromEntries(meta.methods.map((method) => [method.key, method.label])),
		explainer: note
			? { title: note.title, summary: note.summary, sourceUrl: note.source_url }
			: null
	};
}

class LiveSprayNoticesStore implements SprayNoticesStore {
	initialized = $state(false);

	#status = $state.raw<DataStatus>({ state: "loading" });
	#features = $state.raw<Collection | null>(null);
	#meta = $state.raw<SprayNoticesMeta | null>(null);

	get status(): DataStatus {
		return this.#status;
	}

	get meta(): SprayNoticesMeta | null {
		return this.#meta;
	}

	readonly dataSource: DataSource<SprayNoticeGroupProperties>;

	readonly #refreshIntervalMs: number;
	readonly #now: () => number;
	/** The live notices of the last good load, soonest first; null before one. */
	#notices: TimedNotice[] | null = null;
	/** When the last load started, by `now()`. */
	#lastFetch = 0;
	#refreshTimer: ReturnType<typeof setInterval> | null = null;
	#transitionTimer: ReturnType<typeof setTimeout> | null = null;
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

	constructor(options: SprayNoticesStoreOptions) {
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
			scale: SPRAY_NOTICES_SCALE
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
	 * Loads the notices, then schedules refreshes and the state timer. It resolves whether the
	 * load succeeded or not (a failed one is unavailable, and the next refresh tries again); only
	 * cancelling rejects.
	 */
	async #runInit(signal: AbortSignal): Promise<void> {
		const result = await this.#load(signal).then(
			(notices) => ({ notices }),
			(error: unknown) => ({ error })
		);

		// Cancelled while a request that ignores the signal was settling: leave state to the next run.
		if (signal.aborted) throw signal.reason;

		if ("notices" in result) {
			this.#show(result.notices);
		} else {
			this.#features = null;
			this.#status = this.#unavailable();
			console.error(result.error);
		}
		if (!this.#paused) this.#startRefreshing();
		this.#listen();
		this.initialized = true;
	}

	#show(notices: TimedNotice[]): void {
		this.#notices = notices;
		this.#status = { state: "ready" };
		this.#recompute();
	}

	/**
	 * Rebuilds the features from the notices at `now()`: ended notices go (and a group left empty
	 * with them), the others are tagged upcoming or open. Then arms the timer for the next change.
	 */
	#recompute(): void {
		if (this.#notices === null) return;
		const now = this.#now();
		this.#notices = this.#notices.filter((notice) => notice.end > now);
		this.#features = toCollection(this.#notices, now);
		this.#armTransitionTimer(now);
	}

	/** One timer, for the next start or end across all notices, while not paused. */
	#armTransitionTimer(now: number): void {
		this.#clearTransitionTimer();
		if (this.#paused || this.#disposed || !this.#notices?.length) return;
		let next = Infinity;
		for (const notice of this.#notices) {
			next = Math.min(next, notice.start > now ? notice.start : notice.end);
		}
		// A far change re-arms when the capped delay runs out; never a 0 ms loop.
		const delay = Math.min(Math.max(next - now, 1), MAX_TIMER_DELAY_MS);
		this.#transitionTimer = setTimeout(() => {
			this.#transitionTimer = null;
			this.#recompute();
		}, delay);
	}

	#clearTransitionTimer(): void {
		if (this.#transitionTimer === null) return;
		clearTimeout(this.#transitionTimer);
		this.#transitionTimer = null;
	}

	/**
	 * The live notices. The one place they are fetched. It also starts the meta request until the
	 * meta loads, without waiting for it: the notices don't need it, and `meta` fills in when it
	 * arrives. It rejects when the notices request fails (a 400 included).
	 */
	async #load(signal: AbortSignal): Promise<TimedNotice[]> {
		this.#lastFetch = this.#now();
		this.#loadMeta();
		const collection = await withTimeLimit(
			REQUEST_TIME_LIMIT_MS,
			(limited) => getActivePesticideNotices({ signal: limited }),
			signal
		);
		return timedNotices(collection.features);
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
			(signal) => getPesticidesMeta({ signal }),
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
	 * Background tabs throttle timers: on becoming visible the states catch up with the clock, a
	 * missing meta is asked for, and the notices are fetched again when the interval has passed.
	 */
	#listen(): void {
		if (this.#listening || typeof document === "undefined") return;
		this.#listening = true;
		document.addEventListener("visibilitychange", this.#onVisibilityChange);
	}

	#onVisibilityChange = (): void => {
		if (document.visibilityState !== "visible") return;
		if (!this.initialized || this.#paused || this.#disposed) return;
		this.#recompute();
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
		this.#clearTransitionTimer();
		this.#clearMetaRetry();
	}

	resumeAutoUpdate(): void {
		if (this.#disposed) return;
		this.#paused = false;
		if (!this.initialized || this.#refreshTimer !== null) return;

		this.#refresh();
		this.#startRefreshing();
		// Catch up with the clock now, even if the refresh fails.
		this.#recompute();
	}

	/** The status of a store with nothing loaded; its retry is the legend's Try again. */
	#unavailable(): DataStatus {
		return {
			state: "unavailable",
			reason: "spray-notices",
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

	/** Refetches the notices. Starting one aborts the previous, which resolves quietly. */
	async #update(): Promise<void> {
		if (!this.initialized || this.#disposed) return;

		this.#updateController?.abort();
		const controller = new AbortController();
		this.#updateController = controller;

		try {
			const notices = await this.#load(controller.signal);
			// Superseded or disposed while the requests were settling.
			if (controller.signal.aborted) return;
			this.#show(notices);
		} catch (error) {
			// A superseded update resolves quietly.
			if (controller.signal.aborted) return;
			// A failed refresh keeps the notices shown (and their timer); with none loaded yet, the
			// source stays unavailable. The next refresh tries again.
			if (this.#notices === null) {
				this.#features = null;
				this.#status = this.#unavailable();
			}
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
 * The spray notices (SprayDays pesticide notices of intent) for an app: every notice scheduled
 * from four days ago on, one feature per section, fetched every 6 hours. Each notice is
 * `upcoming` until its scheduled time, then `open` until its window ends, when it goes; the store
 * keeps that in step with the clock without fetching. Its `dataSource` goes to
 * `sprayNoticesPlugin`, and `meta` to the notice card. Call `init()` to load, and `dispose()`
 * when the app is done with it.
 */
export function createSprayNoticesStore(options: SprayNoticesStoreOptions = {}): SprayNoticesStore {
	return new LiveSprayNoticesStore(options);
}
