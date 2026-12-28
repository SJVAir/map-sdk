// Ported from monitor-map (src/lib/abort.ts): the building blocks for cancelling requests.

import type { DataStatus } from "../data/types.js";

export type SignalOptions = { signal?: AbortSignal };

/**
 * A store's status once `dispose()` cut off a load: a disposed store never loads, so it isn't left
 * `loading`. A store that had loaded keeps its status.
 */
export const DISPOSED: DataStatus = { state: "unavailable", reason: "disposed" };

/**
 * A signal that aborts as soon as any input does, with that input's reason. Already aborted if
 * any input is. Undefined inputs are ignored. Call `dispose()` to drop the listeners.
 */
export function anySignal(...signals: Array<AbortSignal | undefined>): {
	signal: AbortSignal;
	dispose(): void;
} {
	const controller = new AbortController();
	const cleanups: Array<() => void> = [];
	const dispose = () => {
		for (const cleanup of cleanups.splice(0)) cleanup();
	};

	for (const input of signals) {
		if (!input) continue;
		if (input.aborted) {
			controller.abort(input.reason);
			dispose();
			break;
		}
		const onAbort = () => {
			controller.abort(input.reason);
			dispose();
		};
		input.addEventListener("abort", onAbort, { once: true });
		cleanups.push(() => input.removeEventListener("abort", onAbort));
	}

	return { signal: controller.signal, dispose };
}

/**
 * Settles like `promise`, unless `signal` aborts first, in which case it rejects with
 * `signal.reason`. The inner promise's later outcome is swallowed.
 */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (!signal) return promise;
	if (signal.aborted) {
		promise.catch(() => {});
		return Promise.reject(signal.reason);
	}
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolve(value);
			},
			(error) => {
				signal.removeEventListener("abort", onAbort);
				reject(error);
			}
		);
	});
}

/**
 * How long one request for a map's data waits for an answer. A first load is about 150 KB compressed,
 * so this leaves room for a connection of some 26 kbit/s: cutting off a load that would have finished
 * is worse than a slow one.
 */
export const REQUEST_TIME_LIMIT_MS = 45_000;

/**
 * Settles like `run`, unless it takes longer than `ms`: then it rejects with a `TimeoutError`, even
 * if the request ignores the signal it was given. `signal` is the caller's own; when it aborts first
 * this rejects with its reason, and it is never aborted by the limit, so a caller can tell the two
 * apart by `signal.aborted`.
 */
export async function withTimeLimit<T>(
	ms: number,
	run: (signal: AbortSignal) => Promise<T>,
	signal?: AbortSignal
): Promise<T> {
	const limit = new AbortController();
	const timer = setTimeout(
		() => limit.abort(new DOMException(`No answer after ${ms / 1000} seconds`, "TimeoutError")),
		ms
	);
	const combined = anySignal(signal, limit.signal);
	try {
		return await untilAborted(run(combined.signal), combined.signal);
	} finally {
		clearTimeout(timer);
		combined.dispose();
	}
}
