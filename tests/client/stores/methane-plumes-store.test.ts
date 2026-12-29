import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureCollection, Point } from "geojson";
import type { MethanePlumeProperties } from "../../../src/lib/data/methane.js";
import {
	createMethanePlumesStore,
	type MethanePlumesStore
} from "../../../src/lib/stores/methane-plumes-store.svelte.js";

const sdk = vi.hoisted(() => ({
	getRecentMethaneSources: vi.fn(),
	getEmissionsMeta: vi.fn()
}));
vi.mock("@sjvair/sdk", () => sdk);

type Features = FeatureCollection<Point, MethanePlumeProperties>;

const DAY = 86_400_000;
const SIX_HOURS = 21_600_000;
const MAX_DELAY = 2_147_483_647;
const NOW = Date.parse("2026-12-24T20:00:00Z");

const METHANE = {
	groups: [{ key: "oil-gas", label: "Oil & gas", color: "#0f766e", order: 1 }],
	attribution: {
		text: "Data by Carbon Mapper®",
		url: "https://carbonmapper.org",
		license: "Terms",
		license_url: "https://carbonmapper.org/terms"
	},
	recent: { months: 12, label: "Plumes seen in the last 12 months" },
	links: {
		source_area: "https://example.org/near/?radius=1",
		methane_page: "https://example.org/"
	},
	link_params: {
		source_area: [
			{ param: "lat", from: "lat" },
			{ param: "lng", from: "lng" }
		],
		methane_page: [{ param: "sector", from: "group" }]
	}
};
const EMISSIONS_META = { methane: METHANE };

/** A source as `getRecentMethaneSources()` returns it. */
function source(id: string) {
	return {
		type: "Feature",
		id,
		geometry: { type: "Point", coordinates: [-119.5, 35.2] },
		properties: {
			id,
			name: `CODE_${id}`,
			group: "oil-gas",
			sector: "Oil & gas",
			rate: 85,
			unc: 11,
			rate_text: "85 ± 11 kg/h",
			persistence: 0.13,
			obs: 30,
			det: 4,
			county: "Kern County",
			plume: {
				image_url: `https://example.org/${id}.png`,
				bbox: [-119.51, 35.19, -119.49, 35.21],
				date: "2026-09-13",
				rate: 1490,
				unc: 142,
				rate_text: "1,490 ± 142 kg/h"
			}
		}
	};
}

function collection(...features: ReturnType<typeof source>[]) {
	return { type: "FeatureCollection", features };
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

// setImmediate stays real: it runs after every queued promise chain.
const flush = () => new Promise((resolve) => setImmediate(resolve));

const features = (store: MethanePlumesStore) => store.dataSource.features as Features | null;
const groups = (store: MethanePlumesStore) =>
	features(store)?.features.map((feature) => feature.properties) ?? null;
const fetches = () => sdk.getRecentMethaneSources.mock.calls.length;

/** A stand-in `document` for `visibilitychange` (the client project has no DOM). */
function stubDocument() {
	const target = new EventTarget() as EventTarget & { visibilityState: string };
	target.visibilityState = "visible";
	vi.stubGlobal("document", target);
	return {
		hide() {
			target.visibilityState = "hidden";
			target.dispatchEvent(new Event("visibilitychange"));
		},
		show() {
			target.visibilityState = "visible";
			target.dispatchEvent(new Event("visibilitychange"));
		}
	};
}

let store: MethanePlumesStore;
const stores: MethanePlumesStore[] = [];
function create(...args: Parameters<typeof createMethanePlumesStore>): MethanePlumesStore {
	const created = createMethanePlumesStore(...args);
	stores.push(created);
	return created;
}

beforeEach(() => {
	vi.useFakeTimers({
		toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"]
	});
	vi.setSystemTime(NOW);
	sdk.getRecentMethaneSources.mockReset().mockResolvedValue(collection(source("a")));
	sdk.getEmissionsMeta.mockReset().mockResolvedValue(EMISSIONS_META);
	store = create();
});

afterEach(() => {
	for (const created of stores.splice(0)) created.dispose();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("loading", () => {
	it("fetches every source, unfiltered, and shows the server's properties", async () => {
		await store.init();

		expect(sdk.getRecentMethaneSources).toHaveBeenCalledTimes(1);
		expect(sdk.getRecentMethaneSources).toHaveBeenCalledWith(
			{},
			{ signal: expect.any(AbortSignal) }
		);
		expect(store.initialized).toBe(true);
		expect(store.status).toEqual({ state: "ready" });
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(store.dataSource.scale).toBeNull();
		const [feature] = features(store)!.features;
		expect(feature.geometry).toEqual({ type: "Point", coordinates: [-119.5, 35.2] });
		expect(feature.properties).toEqual({
			...source("a").properties,
			refKey: "feature:a",
			name: "",
			value: null,
			lng: -119.5,
			lat: 35.2
		});
	});

	it("zero sources is ready with an empty collection", async () => {
		sdk.getRecentMethaneSources.mockResolvedValue(collection());
		await store.init();

		expect(store.status).toEqual({ state: "ready" });
		expect(features(store)).toEqual({ type: "FeatureCollection", features: [] });
	});
});

describe("refreshing", () => {
	it("refreshes every 6 hours, not sooner", async () => {
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		await store.init();
		expect(fetches()).toBe(1);

		await vi.advanceTimersByTimeAsync(SIX_HOURS - 60_000);
		expect(fetches()).toBe(1);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(fetches()).toBe(2);
	});

	it("shows what a refresh brings", async () => {
		await store.init();
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a"), source("b")));

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();

		expect(groups(store)!.map((group) => group.id)).toEqual(["a", "b"]);
	});

	it("caps the refresh interval at the longest timer delay", async () => {
		const intervals = vi.spyOn(globalThis, "setInterval");
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		store = create({ refreshIntervalMs: 50 * DAY });
		await store.init();

		expect(intervals.mock.calls.map((call) => call[1])).toEqual([MAX_DELAY]);
		await vi.advanceTimersByTimeAsync(MAX_DELAY - 1);
		expect(fetches()).toBe(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetches()).toBe(2);
	});

	it("refetches on becoming visible after the interval, and not before", async () => {
		const page = stubDocument();
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		let clock = NOW;
		store = create({ now: () => clock });
		await store.init();

		page.hide();
		clock = NOW + SIX_HOURS - 1;
		page.show();
		expect(fetches()).toBe(1);

		page.hide();
		clock = NOW + SIX_HOURS;
		page.show();
		expect(fetches()).toBe(2);
	});

	it("failed first load is unavailable (reason methane-plumes); the schedule retries", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getRecentMethaneSources.mockRejectedValueOnce(new Error("down"));
		await store.init();

		expect(store.initialized).toBe(true);
		expect(store.status).toEqual({
			state: "unavailable",
			reason: "methane-plumes",
			retry: expect.any(Function)
		});
		expect(features(store)).toBeNull();
		expect(errors).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(store.status).toEqual({ state: "ready" });
		expect(groups(store)).toHaveLength(1);
	});

	it("an unavailable store's retry loads it, and can be used again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const down = new Error("down");
		sdk.getRecentMethaneSources.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
		await store.init();
		const retry = () => {
			const { status } = store;
			if (status.state !== "unavailable") throw new Error(status.state);
			status.retry!();
		};
		const first = store.status;
		retry();
		expect(store.status).toEqual({ state: "loading" });
		await flush();
		expect(store.status.state).toBe("unavailable");
		retry();
		await flush();
		expect(store.status).toEqual({ state: "ready" });
		// An old status's retry does nothing once loaded.
		if (first.state === "unavailable") first.retry!();
		expect(store.status).toEqual({ state: "ready" });
		expect(sdk.getRecentMethaneSources).toHaveBeenCalledTimes(3);
	});

	it("a retry does nothing after dispose", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getRecentMethaneSources.mockRejectedValueOnce(new Error("down"));
		await store.init();
		const { status } = store;
		store.dispose();
		if (status.state === "unavailable") status.retry!();
		expect(store.status).toBe(status);
		expect(sdk.getRecentMethaneSources).toHaveBeenCalledTimes(1);
	});

	it("a short refresh interval doesn't keep a hung retry loading", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		store = create({ refreshIntervalMs: 30_000 });
		sdk.getRecentMethaneSources.mockRejectedValueOnce(new Error("down"));
		await store.init();
		sdk.getRecentMethaneSources.mockReturnValue(new Promise(() => {}));
		if (store.status.state === "unavailable") store.status.retry!();
		await vi.advanceTimersByTimeAsync(45_000);
		expect(store.status.state).toBe("unavailable");
	});

	it("a meta request with no answer counts as failed, and is asked for again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockReturnValueOnce(new Promise(() => {}));
		await store.init();
		await vi.advanceTimersByTimeAsync(45_000);
		expect(store.meta).toBeNull();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(store.meta).not.toBeNull();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
	});

	it("a request with no answer in 45 seconds counts as failed, on the first load and a retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getRecentMethaneSources.mockReturnValue(new Promise(() => {}));
		const loaded = store.init();
		await vi.advanceTimersByTimeAsync(44_999);
		expect(store.status).toEqual({ state: "loading" });
		await vi.advanceTimersByTimeAsync(1);
		await loaded;
		for (let i = 0; i < 2; i++) {
			const { status } = store;
			if (status.state !== "unavailable") throw new Error(status.state);
			status.retry!();
			expect(store.status).toEqual({ state: "loading" });
			await vi.advanceTimersByTimeAsync(45_000);
			expect(store.status.state).toBe("unavailable");
		}
	});

	it("a 404 (the server has no methane data) counts as failed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const missing = new Error("Not Found", {
			cause: { result: { status: 404, body: { error: "Not found" } } }
		});
		sdk.getRecentMethaneSources.mockRejectedValueOnce(missing);
		await store.init();

		expect(store.status).toEqual({
			state: "unavailable",
			reason: "methane-plumes",
			retry: expect.any(Function)
		});
	});

	it("a failed refresh keeps the plumes", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		await store.init();
		const shown = features(store);
		sdk.getRecentMethaneSources.mockRejectedValueOnce(new Error("down"));

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();

		expect(features(store)).toBe(shown);
		expect(store.status).toEqual({ state: "ready" });
		expect(errors).toHaveBeenCalledTimes(1);
	});

	it("paused store does not refresh; resume refreshes once", async () => {
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		await store.init();
		store.pauseAutoUpdate();
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(2 * SIX_HOURS);
		expect(fetches()).toBe(1);

		store.resumeAutoUpdate();
		expect(fetches()).toBe(2);
		store.resumeAutoUpdate();
		expect(fetches()).toBe(2);
		await flush();
		expect(vi.getTimerCount()).toBe(1);
	});

	it("a paused store ignores becoming visible", async () => {
		const page = stubDocument();
		let clock = NOW;
		store = create({ now: () => clock });
		await store.init();
		store.pauseAutoUpdate();

		page.hide();
		clock = NOW + SIX_HOURS;
		page.show();

		expect(fetches()).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("resume before init does nothing", async () => {
		store.resumeAutoUpdate();
		await flush();

		expect(fetches()).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("a pause during init sticks: the load is shown but nothing is scheduled", async () => {
		const first = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.pauseAutoUpdate();
		first.resolve(collection(source("a")));
		await run;

		expect(groups(store)).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("meta", () => {
	it("does not hold back the plumes while the meta is pending", async () => {
		const meta = deferred<unknown>();
		sdk.getEmissionsMeta.mockReturnValueOnce(meta.promise);
		await store.init();

		expect(store.status).toEqual({ state: "ready" });
		expect(groups(store)).toHaveLength(1);
		expect(store.meta).toBeNull();

		meta.resolve(EMISSIONS_META);
		await flush();
		expect(store.meta?.recent.months).toBe(12);
	});

	it("is the server's methane object", async () => {
		await store.init();
		// The meta isn't awaited by init: let every queued promise settle.
		await flush();

		expect(store.meta).toEqual(METHANE);
	});

	it("a failed meta leaves meta null but the plumes ready, and a refresh fetches it again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();

		expect(store.meta).toBeNull();
		expect(store.status).toEqual({ state: "ready" });

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(store.meta?.recent.months).toBe(12);
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);

		// Once loaded, it is not fetched again.
		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
	});

	it("a malformed meta is logged, leaves meta null and is fetched again", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockResolvedValueOnce({});
		await store.init();
		await flush();

		expect(store.status).toEqual({ state: "ready" });
		expect(groups(store)).toHaveLength(1);
		expect(store.meta).toBeNull();
		expect(errors).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(store.meta?.recent.months).toBe(12);
	});

	it("retries a failed meta once, a minute later", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		expect(store.meta).toBeNull();

		await vi.advanceTimersByTimeAsync(59_000);
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
		expect(store.meta?.recent.months).toBe(12);
		// The sources weren't fetched again for it.
		expect(fetches()).toBe(1);
	});

	it("a failed retry waits for the next refresh", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta
			.mockRejectedValueOnce(new Error("down"))
			.mockRejectedValueOnce(new Error("still down"));
		await store.init();
		await flush();
		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(SIX_HOURS - 120_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
		expect(store.meta).toBeNull();

		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(3);
		expect(store.meta?.recent.months).toBe(12);
	});

	it("a failed meta is fetched again when the page becomes visible", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = stubDocument();
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();

		page.hide();
		page.show();
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
		expect(store.meta?.recent.months).toBe(12);
		// Within the interval: the sources weren't fetched again.
		expect(fetches()).toBe(1);

		// Loaded: neither the minute's retry nor another return fetches it.
		await vi.advanceTimersByTimeAsync(60_000);
		page.hide();
		page.show();
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(2);
	});

	it("a meta failing while paused schedules no retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const meta = deferred<unknown>();
		sdk.getEmissionsMeta.mockReturnValueOnce(meta.promise);
		await store.init();
		store.pauseAutoUpdate();

		meta.reject(new Error("down"));
		await flush();
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(1);
	});

	it("retries nothing after dispose", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		store.dispose();

		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("failed sources are unavailable even when the meta loads", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getRecentMethaneSources.mockRejectedValueOnce(new Error("down"));
		await store.init();

		expect(store.status).toEqual({
			state: "unavailable",
			reason: "methane-plumes",
			retry: expect.any(Function)
		});
	});
});

describe("rules that keep requests apart", () => {
	it("a pause drops a pending meta retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		store.pauseAutoUpdate();

		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(1);
	});

	it("a meta loaded another way drops the pending retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = stubDocument();
		sdk.getEmissionsMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		expect(vi.getTimerCount()).toBe(2);
		page.show();
		await flush();
		expect(store.meta).not.toBeNull();
		expect(vi.getTimerCount()).toBe(1);
	});

	it("asks for the meta once while a request is in flight", async () => {
		const page = stubDocument();
		sdk.getEmissionsMeta.mockReturnValue(new Promise(() => {}));
		await store.init();
		page.show();
		expect(sdk.getEmissionsMeta).toHaveBeenCalledTimes(1);
	});

	it("writes no meta after dispose", async () => {
		const meta = deferred<unknown>();
		sdk.getEmissionsMeta.mockReturnValueOnce(meta.promise);
		await store.init();
		store.dispose();
		meta.resolve(EMISSIONS_META);
		await flush();
		expect(store.meta).toBeNull();
	});

	it("a newer refresh cancels the one before, which ends quietly", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		await store.init();
		const slow = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(slow.promise);
		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("b")));
		store.pauseAutoUpdate();
		store.resumeAutoUpdate();
		await flush();

		expect(sdk.getRecentMethaneSources.mock.calls[1][1].signal.aborted).toBe(true);
		slow.reject(new Error("aborted"));
		await flush();
		expect(groups(store)!.map((group) => group.id)).toEqual(["b"]);
		expect(errors).not.toHaveBeenCalled();
	});

	it("does nothing on becoming hidden, and starts the interval over after a return", async () => {
		const page = stubDocument();
		let clock = NOW;
		store = create({ now: () => clock });
		await store.init();
		await vi.advanceTimersByTimeAsync(SIX_HOURS - 60_000);
		clock = NOW + SIX_HOURS;
		page.hide();
		expect(fetches()).toBe(1);
		page.show();
		expect(fetches()).toBe(2);
		// The first interval would have ended here.
		await vi.advanceTimersByTimeAsync(60_000);
		expect(fetches()).toBe(2);
		await vi.advanceTimersByTimeAsync(SIX_HOURS - 60_000);
		expect(fetches()).toBe(3);
	});
});

describe("store.init", () => {
	it("shares one run between overlapping calls and is a no-op once initialized", async () => {
		await Promise.all([store.init(), store.init()]);
		await store.init();

		expect(fetches()).toBe(1);
	});

	it("an aborted caller rejects with its reason; the run continues for an unsignalled caller", async () => {
		const response = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(response.promise);
		const controller = new AbortController();
		const reason = new Error("caller gave up");

		const signalled = store.init({ signal: controller.signal });
		const unsignalled = store.init();
		controller.abort(reason);

		await expect(signalled).rejects.toBe(reason);
		response.resolve(collection(source("a")));
		await unsignalled;
		expect(store.initialized).toBe(true);
		expect(groups(store)).toHaveLength(1);
	});

	it("an already aborted signal rejects without starting a run", async () => {
		const controller = new AbortController();
		const reason = new Error("already");
		controller.abort(reason);

		await expect(store.init({ signal: controller.signal })).rejects.toBe(reason);
		expect(fetches()).toBe(0);
	});

	it("the run is cancelled when every signalled caller aborts", async () => {
		const response = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(response.promise);
		const controller = new AbortController();

		const run = store.init({ signal: controller.signal });
		await flush();
		controller.abort(new Error("gone"));
		await expect(run).rejects.toThrow("gone");
		expect(sdk.getRecentMethaneSources.mock.calls[0][1].signal.aborted).toBe(true);

		response.resolve(collection(source("a")));
		await flush();
		expect(features(store)).toBeNull();
		expect(store.initialized).toBe(false);
		expect(vi.getTimerCount()).toBe(0);

		await store.init();
		expect(fetches()).toBe(2);
		expect(store.initialized).toBe(true);
	});
});

describe("store.dispose", () => {
	it("a dispose during init leaves it unavailable and schedules nothing", async () => {
		const response = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(response.promise);
		const run = store.init();
		await flush();

		store.dispose();
		await expect(run).rejects.toBeDefined();
		expect(store.status).toEqual({ state: "unavailable", reason: "disposed" });
		response.resolve(collection(source("a")));
		await flush();
		expect(features(store)).toBeNull();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("dispose mid-refresh writes nothing, leaves no timer and stops listening", async () => {
		const page = stubDocument();
		let clock = NOW;
		sdk.getRecentMethaneSources.mockResolvedValue(collection(source("a")));
		store = create({ now: () => clock });
		await store.init();
		const shown = features(store);
		const refresh = deferred<unknown>();
		sdk.getRecentMethaneSources.mockReturnValueOnce(refresh.promise);

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		store.dispose();
		refresh.resolve(collection());
		await flush();

		expect(features(store)).toBe(shown);
		expect(store.status).toEqual({ state: "ready" });
		expect(vi.getTimerCount()).toBe(0);

		clock = NOW + 3 * SIX_HOURS;
		page.show();
		expect(fetches()).toBe(2);
	});
});
