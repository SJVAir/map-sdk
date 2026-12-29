import {
	getCalHeatScoreMeta,
	getDatasetCatalog,
	getForecastsMeta,
	getHMSMeta,
	getMonitorsMeta,
	getPesticidesMeta,
	getRegionsMeta,
	getWeatherMeta
} from "@sjvair/sdk";
import { REQUEST_TIME_LIMIT_MS, withTimeLimit } from "../stores/abort.js";
import type { Scale, ScaleRef } from "./scale-types.js";
import { SPRAY_NOTICES_DATASET } from "./spray-notices.js";
import { WEATHER_DATASET } from "./weather.js";

export interface EntryTypeInfo {
	label: string;
	units: string;
	/**
	 * Decimal places to show values with (the catalog's display hint), or null when the metadata
	 * gives none.
	 */
	precision: number | null;
}

/** A monitor group from the monitors metadata (`monitor_groups`), e.g. Reference-grade. */
export interface MonitorGroup {
	key: string;
	label: string;
	order: number;
}

export interface MetadataProvider {
	scale(ref: ScaleRef, signal?: AbortSignal): Promise<Scale | "unavailable">;
	entryType(ref: ScaleRef, signal?: AbortSignal): Promise<EntryTypeInfo | "unavailable">;
	monitorTypeLabel(type: string, signal?: AbortSignal): Promise<string | "unavailable">;
	/**
	 * How often a monitor type reports (e.g. "2 min"), for the tooltip's "(N avg)" note. Optional:
	 * the note is left out when a host's provider lacks it.
	 */
	monitorTypeInterval?(type: string, signal?: AbortSignal): Promise<string | "unavailable">;
	attribution(dataset: string, signal?: AbortSignal): Promise<string | "unavailable">;
	/**
	 * A location type's label (e.g. "Child care" for `child_care`), from the regions metadata's
	 * `location_types`. Resolves "unavailable" for an unknown type or metadata that can't load,
	 * and rejects only on the caller's abort. Optional: the schools preset falls back to the
	 * feature's own `type_label`, then a generic "Location".
	 */
	locationTypeLabel?(type: string, signal?: AbortSignal): Promise<string | "unavailable">;
	/**
	 * The monitor groups (Reference-grade, Low-cost sensors), sorted by `order`. Optional, like the
	 * three below: without them the options toolbar's Monitors rows are one flat list with no help
	 * text, and every type counts as reporting every pollutant.
	 */
	monitorGroups?(signal?: AbortSignal): Promise<MonitorGroup[] | "unavailable">;
	/** A monitor type's group key; "unavailable" for a type with no group or an unknown key. */
	monitorTypeGroup?(type: string, signal?: AbortSignal): Promise<string | "unavailable">;
	/** Whether the map shows a monitor type's readings of an entry type (the metadata's `published`). */
	monitorTypeReports?(
		type: string,
		entryType: string,
		signal?: AbortSignal
	): Promise<boolean | "unavailable">;
	/** An entry type's help text (the metadata's `description`). */
	entryTypeHelp?(ref: ScaleRef, signal?: AbortSignal): Promise<string | "unavailable">;
	/**
	 * A dataset's note for an entry type (the weather meta's siting note). "unavailable" when no
	 * note applies or the metadata can't load; rejects only on the caller's abort. Optional.
	 */
	datasetNote?(ref: ScaleRef, signal?: AbortSignal): Promise<string | "unavailable">;
}

/**
 * The monitors metadata's newer fields, read loosely: `@sjvair/sdk` before 5.0.0-beta.10 doesn't
 * type them (and has no `monitor_groups` getter), and an older server doesn't send them.
 */
interface LooseMonitorsMeta {
	monitor_groups?: Record<string, MonitorGroup | undefined>;
	monitors?: Record<
		string,
		| { group?: string | null; entries?: Record<string, { published?: boolean } | undefined> }
		| undefined
	>;
	entries?: Record<string, { description?: string | null } | undefined>;
}

const AIR_QUALITY = "air-quality";

/** Datasets whose meta carries `scales` keyed by entry-type id. */
const SCALE_DATASETS = [
	"hms-smoke",
	"hms-fire",
	"calheatscore",
	"forecasts",
	"weather",
	SPRAY_NOTICES_DATASET
] as const;
type ScaleDataset = (typeof SCALE_DATASETS)[number];

function hasScales(dataset: string): dataset is ScaleDataset {
	return (SCALE_DATASETS as readonly string[]).includes(dataset);
}

function abortError(): Error {
	return new DOMException("The operation was aborted.", "AbortError");
}

/** Resolve with `promise`, or reject early if `signal` aborts (without touching `promise`). */
function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
	if (!signal) return promise;
	if (signal.aborted) return Promise.reject(abortError());
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(abortError());
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

/** How long a metadata request goes unanswered before another starts alongside it. */
const ASK_AGAIN_MS = 15_000;
/** The same, once something new asks: after a retry, the markers and names are what ask. */
const ASK_AGAIN_FOR_CALLER_MS = 2_000;
/** Callers this close together (a layer's scale and its name) are one question. */
const SAME_MOMENT_MS = 100;
const MAX_REQUESTS_AT_ONCE = 2;

type MetaRequest<T> = (options: { signal: AbortSignal }) => Promise<T>;

interface Asking<T> {
	answer: Promise<T>;
	/** A new caller waits for the answer too. */
	join(): void;
}

/**
 * The first answer to `request`. A request with no answer for 15 seconds gets a second one alongside
 * it: the first may be dead (a dropped connection) or only slow, so it keeps going until its own time
 * limit. This goes on until one answers, since a map without its scale draws no markers. `answer`
 * rejects when a request fails outright with no other still going, or when `stop` aborts.
 *
 * The requests going may all have been sent before the connection came back, so a caller that joins
 * later gets a new one, once the newest has gone 2 seconds without an answer or has failed. When two
 * are going it takes the place of the oldest, which first gets its 15 seconds: replacing requests any
 * sooner could cut off every answer of a slow connection.
 */
function askUntilAnswered<T>(request: MetaRequest<T>, stop: AbortSignal | undefined): Asking<T> {
	if (stop?.aborted) return { answer: Promise.reject(stop.reason), join() {} };

	interface Going {
		controller: AbortController;
		at: number;
		/** How old it may be for a new caller to count it as its own. */
		sharedFor: number;
	}
	/** Oldest first. */
	let going: Going[] = [];
	let done = false;
	let interval: ReturnType<typeof setInterval> | undefined;
	let callerTimer: ReturnType<typeof setTimeout> | undefined;
	const { promise, resolve, reject } = deferred<T>();

	const finish = (settle: () => void) => {
		if (done) return;
		done = true;
		clearInterval(interval);
		clearTimeout(callerTimer);
		stop?.removeEventListener("abort", onStop);
		settle();
		for (const { controller } of going.splice(0)) controller.abort();
	};
	const onStop = () => finish(() => reject(stop!.reason));

	const ask = (sharedFor: number) => {
		// Counted from the newest request, whatever started it.
		clearInterval(interval);
		interval = setInterval(() => {
			if (going.length < MAX_REQUESTS_AT_ONCE) ask(0);
		}, ASK_AGAIN_MS);
		clearTimeout(callerTimer);
		callerTimer = undefined;

		const mine: Going = { controller: new AbortController(), at: performance.now(), sharedFor };
		const replaced = going.length >= MAX_REQUESTS_AT_ONCE ? going.shift() : undefined;
		going.push(mine);
		replaced?.controller.abort();
		withTimeLimit(
			REQUEST_TIME_LIMIT_MS,
			(signal) => request({ signal }),
			mine.controller.signal
		).then(
			(value) => finish(() => resolve(value)),
			(error: unknown) => {
				// Replaced, or the answer is in.
				if (!going.includes(mine)) return;
				going = going.filter((other) => other !== mine);
				const timedOut = error instanceof DOMException && error.name === "TimeoutError";
				if (going.length > 0) return;
				// A caller still waiting for its own request isn't failed by the ones before it.
				if (callerTimer !== undefined) ask(ASK_AGAIN_FOR_CALLER_MS);
				else if (!timedOut) finish(() => reject(error));
			}
		);
	};

	const join = () => {
		if (done) return;
		const now = performance.now();
		const newest = going.at(-1);
		const age = newest ? now - newest.at : Infinity;
		if (newest && age < newest.sharedFor) return;
		const wait = Math.max(
			ASK_AGAIN_FOR_CALLER_MS - age,
			going.length >= MAX_REQUESTS_AT_ONCE ? ASK_AGAIN_MS - (now - going[0].at) : 0
		);
		if (wait <= 0) ask(ASK_AGAIN_FOR_CALLER_MS);
		else callerTimer ??= setTimeout(() => ask(ASK_AGAIN_FOR_CALLER_MS), wait);
	};

	stop?.addEventListener("abort", onStop, { once: true });
	ask(SAME_MOMENT_MS);
	return { answer: promise, join };
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/**
 * Fetch once, share the result, and forget failures so the next call retries. The shared fetch
 * never aborts on a caller's signal, so one caller's abort cannot reject it for the others.
 */
function memoize<T>(
	request: MetaRequest<T>,
	stop: AbortSignal | undefined
): (signal?: AbortSignal) => Promise<T> {
	let cached: Asking<T> | undefined;
	return (signal) => {
		if (cached) {
			cached.join();
		} else {
			const asking = askUntilAnswered(request, stop);
			cached = asking;
			asking.answer.catch(() => {
				if (cached === asking) cached = undefined;
			});
		}
		return untilAborted(cached.answer, signal);
	};
}

function loose(meta: unknown): LooseMonitorsMeta {
	return (meta ?? {}) as LooseMonitorsMeta;
}

/** `stop` ends the requests in flight and lets no new one start (the map was destroyed). */
export function createDefaultMetadata(stop?: AbortSignal): MetadataProvider {
	const monitorsMeta = memoize((options) => getMonitorsMeta(options), stop);
	const catalog = memoize((options) => getDatasetCatalog(options), stop);
	// The catalog splits HMS into two datasets; one meta carries both scales.
	const hmsMeta = memoize((options) => getHMSMeta(options), stop);
	const regionsMeta = memoize((options) => getRegionsMeta(options), stop);
	const weatherMeta = memoize((options) => getWeatherMeta(options), stop);
	const datasetScales: Record<
		ScaleDataset,
		ReturnType<typeof memoize<{ scales: Record<string, Scale> }>>
	> = {
		weather: weatherMeta,
		"hms-smoke": hmsMeta,
		"hms-fire": hmsMeta,
		calheatscore: memoize((options) => getCalHeatScoreMeta(options), stop),
		forecasts: memoize((options) => getForecastsMeta(options), stop),
		[SPRAY_NOTICES_DATASET]: memoize((options) => getPesticidesMeta(options), stop)
	};

	/** The value, `"unavailable"` when `read` finds nothing or the fetch fails; only the caller's abort rejects. */
	async function guarded<T>(
		signal: AbortSignal | undefined,
		read: () => Promise<T | undefined>
	): Promise<T | "unavailable"> {
		try {
			return (await read()) ?? "unavailable";
		} catch (error) {
			if (signal?.aborted) throw error;
			return "unavailable";
		}
	}

	/** The catalog's display precision for an entry type, or null. Only the caller's abort rejects. */
	async function precisionOf(ref: ScaleRef, signal?: AbortSignal): Promise<number | null> {
		try {
			const { datasets } = await catalog(signal);
			const entry = datasets
				.find((d) => d.id === ref.dataset)
				?.entry_types.find((e) => e.id === ref.entryType);
			const precision = entry?.display?.precision;
			return typeof precision === "number" ? precision : null;
		} catch (error) {
			if (signal?.aborted) throw error;
			return null;
		}
	}

	async function entryMeta(ref: ScaleRef, signal?: AbortSignal) {
		if (ref.dataset !== AIR_QUALITY) return undefined;
		return (await monitorsMeta(signal)).entries[ref.entryType];
	}

	return {
		scale: (ref, signal) =>
			guarded(signal, async () => {
				if (hasScales(ref.dataset)) {
					const { scales } = await datasetScales[ref.dataset](signal);
					return Object.hasOwn(scales, ref.entryType) ? scales[ref.entryType] : undefined;
				}
				const entry = await entryMeta(ref, signal);
				return entry?.scale ?? undefined;
			}),
		entryType: (ref, signal) =>
			guarded(signal, async () => {
				let info: Omit<EntryTypeInfo, "precision"> | undefined;
				if (hasScales(ref.dataset)) {
					const { scales } = await datasetScales[ref.dataset](signal);
					const scale = Object.hasOwn(scales, ref.entryType) ? scales[ref.entryType] : undefined;
					info = scale && { label: scale.label, units: scale.units };
				} else {
					const entry = await entryMeta(ref, signal);
					info = entry && { label: entry.label, units: entry.units ?? "" };
				}
				return info && { ...info, precision: await precisionOf(ref, signal) };
			}),
		monitorTypeLabel: (type, signal) =>
			guarded(signal, async () => (await monitorsMeta(signal)).monitors[type]?.label),
		monitorTypeInterval: (type, signal) =>
			guarded(signal, async () => (await monitorsMeta(signal)).monitors[type]?.expected_interval),
		locationTypeLabel: (type, signal) =>
			guarded(signal, async () => {
				const types: Partial<Record<string, { label: string }>> = (await regionsMeta(signal))
					.location_types;
				return Object.hasOwn(types, type) ? types[type]?.label || undefined : undefined;
			}),
		monitorGroups: (signal) =>
			guarded(signal, async () => {
				const groups = loose(await monitorsMeta(signal)).monitor_groups;
				if (!groups) return undefined;
				return Object.values(groups)
					.filter((g): g is MonitorGroup => !!g && typeof g.key === "string")
					.sort((a, b) => a.order - b.order);
			}),
		monitorTypeGroup: (type, signal) =>
			guarded(signal, async () => {
				const meta = loose(await monitorsMeta(signal));
				const key = meta.monitors?.[type]?.group;
				return key && meta.monitor_groups && Object.hasOwn(meta.monitor_groups, key)
					? key
					: undefined;
			}),
		monitorTypeReports: (type, entryType, signal) =>
			guarded(signal, async () => {
				const entries = loose(await monitorsMeta(signal)).monitors?.[type]?.entries;
				if (!entries) return undefined;
				const published = entries[entryType]?.published;
				if (typeof published === "boolean") return published;
				// No such entry for this type: it doesn't report it. An entry without the flag is an
				// older server's: unknown.
				return Object.hasOwn(entries, entryType) ? undefined : false;
			}),
		entryTypeHelp: (ref, signal) =>
			guarded(signal, async () => {
				if (ref.dataset !== AIR_QUALITY) return undefined;
				const help = loose(await monitorsMeta(signal)).entries?.[ref.entryType]?.description;
				return help || undefined;
			}),
		datasetNote: (ref, signal) =>
			guarded(signal, async () => {
				if (ref.dataset !== WEATHER_DATASET) return undefined;
				const { notes } = await weatherMeta(signal);
				return Object.values(notes).find((n) => n.applies_to.includes(ref.entryType))?.text;
			}),
		attribution: (dataset, signal) =>
			guarded(
				signal,
				async () =>
					(await catalog(signal)).datasets.find((d) => d.id === dataset)?.source || undefined
			)
	};
}
