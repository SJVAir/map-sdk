import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureCollection, Point } from "geojson";
import type { SprayNoticeGroupProperties } from "../../../src/lib/data/spray-notices.js";
import { SPRAY_NOTICES_SCALE } from "../../../src/lib/data/spray-notices.js";
import { encodeRef } from "../../../src/lib/data/refs.js";
import {
	createSprayNoticesStore,
	type SprayNoticesStore
} from "../../../src/lib/stores/spray-notices-store.svelte.js";

const sdk = vi.hoisted(() => ({
	getActivePesticideNotices: vi.fn(),
	getPesticidesMeta: vi.fn()
}));
vi.mock("@sjvair/sdk", () => sdk);

type Features = FeatureCollection<Point, SprayNoticeGroupProperties>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SIX_HOURS = 6 * HOUR;
const MAX_DELAY = 2_147_483_647;
const NOW = Date.parse("2026-12-16T20:00:00Z");

const iso = (time: number) => new Date(time).toISOString();

const PESTICIDES_META = {
	methods: [
		{ key: "G", label: "Ground" },
		{ key: "A", label: "Air" },
		{ key: "F", label: "Field fumigation" },
		{ key: "O", label: "Other" },
		{ key: "none", label: "Not reported" }
	],
	notes: {
		noi_meaning: {
			key: "noi_meaning",
			title: "What a notice of intent means",
			summary: "A grower plans to apply a restricted pesticide.",
			detail: null,
			source_url: "https://example.org/noi"
		}
	},
	scales: {}
};

interface NoticeOptions {
	/** Milliseconds from NOW to the scheduled application. Default 1 hour. */
	at?: number;
	sectionId?: string | null;
	section?: string | null;
	county?: string | null;
	geometry?: Point | null;
}

/** A notice as `getActivePesticideNotices()` returns it; it ends four days after it starts. */
function notice(id: string, options: NoticeOptions = {}) {
	const at = NOW + (options.at ?? HOUR);
	const sectionId = options.sectionId === undefined ? `s-${id}` : options.sectionId;
	return {
		type: "Feature",
		id,
		geometry:
			options.geometry === undefined
				? { type: "Point", coordinates: [-119.7, 36.8] }
				: options.geometry,
		properties: {
			id,
			scheduled_application: iso(at),
			scheduled_end: iso(at + 4 * DAY),
			county: options.county === undefined ? "Fresno" : options.county,
			application_method: "Ground",
			aerial_ground: "G",
			treated_amount: 10,
			treated_units: "A",
			section: options.section === undefined ? (sectionId ? `M15S20E01` : null) : options.section,
			section_id: sectionId,
			products: [],
			chemicals: []
		}
	};
}

function collection(...features: ReturnType<typeof notice>[]) {
	return { type: "FeatureCollection", as_of: iso(NOW), features };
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

const features = (store: SprayNoticesStore) => store.dataSource.features as Features | null;
const groups = (store: SprayNoticesStore) =>
	features(store)?.features.map((feature) => feature.properties) ?? null;
const fetches = () => sdk.getActivePesticideNotices.mock.calls.length;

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

let store: SprayNoticesStore;
const stores: SprayNoticesStore[] = [];
function create(...args: Parameters<typeof createSprayNoticesStore>): SprayNoticesStore {
	const created = createSprayNoticesStore(...args);
	stores.push(created);
	return created;
}

beforeEach(() => {
	vi.useFakeTimers({
		toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"]
	});
	vi.setSystemTime(NOW);
	sdk.getActivePesticideNotices.mockReset().mockResolvedValue(collection(notice("a")));
	sdk.getPesticidesMeta.mockReset().mockResolvedValue(PESTICIDES_META);
	store = create();
});

afterEach(() => {
	for (const created of stores.splice(0)) created.dispose();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("loading", () => {
	it("fetches the notices with no params and shows them with the spray notices scale", async () => {
		await store.init();

		expect(sdk.getActivePesticideNotices).toHaveBeenCalledTimes(1);
		const [params] = sdk.getActivePesticideNotices.mock.calls[0];
		expect(Object.keys(params)).toEqual(["signal"]);
		expect(store.initialized).toBe(true);
		expect(store.status).toEqual({ state: "ready" });
		expect(store.dataSource.status).toEqual({ state: "ready" });
		expect(store.dataSource.scale).toBe(SPRAY_NOTICES_SCALE);
		const [feature] = features(store)!.features;
		expect(feature.geometry).toEqual({ type: "Point", coordinates: [-119.7, 36.8] });
		expect(feature.properties).toMatchObject({
			refKey: encodeRef({ kind: "feature", id: "s-a" }),
			name: "",
			value: "notice",
			section: "M15S20E01",
			sectionId: "s-a",
			county: "Fresno",
			count: 1
		});
		expect(feature.properties.notices[0]).toMatchObject({ id: "a", state: "upcoming" });
	});

	it("groups notices per section, soonest first", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(
				notice("late", { at: 3 * HOUR, sectionId: "s1" }),
				notice("other", { at: 2 * HOUR, sectionId: "s2" }),
				notice("soon", { at: HOUR, sectionId: "s1" })
			)
		);
		await store.init();

		const shown = groups(store)!;
		expect(shown.map((group) => [group.sectionId, group.count])).toEqual([
			["s1", 2],
			["s2", 1]
		]);
		expect(shown[0].notices.map((entry) => entry.id)).toEqual(["soon", "late"]);
	});

	it("gives a notice without a section its own feature", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(
				notice("x", { sectionId: null }),
				notice("y", { sectionId: null }),
				notice("z", { sectionId: "s1" })
			)
		);
		await store.init();

		expect(groups(store)!.map((group) => group.refKey)).toEqual([
			encodeRef({ kind: "feature", id: "notice:x" }),
			encodeRef({ kind: "feature", id: "notice:y" }),
			encodeRef({ kind: "feature", id: "s1" })
		]);
		expect(groups(store)![0]).toMatchObject({ section: null, sectionId: null, count: 1 });
	});

	it("drops notices without geometry and already-expired notices", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(
				notice("kept"),
				notice("nowhere", { geometry: null }),
				// Started four days and one hour ago: its window ended an hour ago.
				notice("expired", { at: -4 * DAY - HOUR })
			)
		);
		await store.init();

		expect(groups(store)!.flatMap((group) => group.notices.map((entry) => entry.id))).toEqual([
			"kept"
		]);
	});

	it("removes a notice whose window ends exactly now", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(notice("kept"), notice("ended", { at: -4 * DAY }))
		);
		await store.init();

		expect(groups(store)!.flatMap((group) => group.notices.map((entry) => entry.id))).toEqual([
			"kept"
		]);
	});

	it("zero notices is ready with an empty collection", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(collection());
		await store.init();

		expect(store.status).toEqual({ state: "ready" });
		expect(features(store)).toEqual({ type: "FeatureCollection", features: [] });
	});

	it("reads the states from the injected clock", async () => {
		const early = create({ now: () => NOW + 2 * HOUR });
		await early.init();

		expect(groups(early)![0].notices[0].state).toBe("open");
	});
});

describe("time", () => {
	it("tags upcoming then open, then removes", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(notice("a", { sectionId: "s1" }), notice("b", { at: 10 * DAY, sectionId: "s2" }))
		);
		store = create({ refreshIntervalMs: 20 * DAY });
		await store.init();
		expect(groups(store)![0].notices[0].state).toBe("upcoming");

		await vi.advanceTimersByTimeAsync(HOUR - 1);
		expect(groups(store)![0].notices[0].state).toBe("upcoming");
		await vi.advanceTimersByTimeAsync(1);
		expect(groups(store)![0].notices[0].state).toBe("open");

		await vi.advanceTimersByTimeAsync(4 * DAY);
		// Its group went with it.
		expect(groups(store)!.map((group) => group.sectionId)).toEqual(["s2"]);
		expect(fetches()).toBe(1);
	});

	it("arms one timer", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(notice("a", { at: HOUR }), notice("b", { at: 2 * HOUR }), notice("c"))
		);
		await store.init();

		// The refresh interval and one transition timer.
		expect(vi.getTimerCount()).toBe(2);
		await vi.advanceTimersByTimeAsync(HOUR);
		expect(vi.getTimerCount()).toBe(2);
	});

	it("never loops at 0 ms when the next transition is 40 days away", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("far", { at: 40 * DAY })));
		const timeouts = vi.spyOn(globalThis, "setTimeout");
		/** The clock's timers, without the requests' own 45 s limits. */
		const clockDelays = () =>
			timeouts.mock.calls.map((call) => call[1] as number).filter((delay) => delay !== 45_000);
		store = create({ refreshIntervalMs: 20 * DAY });
		await store.init();

		// Capped, not overflowing into an immediate timer.
		expect(clockDelays()).toEqual([MAX_DELAY]);

		await vi.advanceTimersByTimeAsync(40 * DAY - 1);
		expect(groups(store)![0].notices[0].state).toBe("upcoming");
		// Re-armed after each refresh and capped delay, never at 0 ms.
		const delays = clockDelays();
		expect(delays.length).toBeLessThan(5);
		expect(delays.every((delay) => delay > 0 && delay <= MAX_DELAY)).toBe(true);

		await vi.advanceTimersByTimeAsync(1);
		expect(groups(store)![0].notices[0].state).toBe("open");
	});

	it("arms no transition timer with no notices", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(collection());
		await store.init();

		expect(vi.getTimerCount()).toBe(1);
	});
});

describe("refreshing", () => {
	it("refreshes every 6 hours, not sooner", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: DAY })));
		await store.init();
		expect(fetches()).toBe(1);

		await vi.advanceTimersByTimeAsync(SIX_HOURS - 60_000);
		expect(fetches()).toBe(1);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(fetches()).toBe(2);
	});

	it("shows what a refresh brings", async () => {
		await store.init();
		sdk.getActivePesticideNotices.mockResolvedValue(
			collection(notice("a", { at: DAY }), notice("b", { at: DAY }))
		);

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();

		expect(groups(store)!.map((group) => group.sectionId)).toEqual(["s-a", "s-b"]);
	});

	it("caps the refresh interval at the longest timer delay", async () => {
		const intervals = vi.spyOn(globalThis, "setInterval");
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: 100 * DAY })));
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
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: 10 * DAY })));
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

	it("recomputes the states on becoming visible", async () => {
		const page = stubDocument();
		let clock = NOW;
		store = create({ now: () => clock });
		await store.init();

		page.hide();
		// The timer was throttled: the clock moved past the start without it firing.
		clock = NOW + 2 * HOUR;
		page.show();

		expect(groups(store)![0].notices[0].state).toBe("open");
	});

	it("failed first load is unavailable (reason spray-notices); the schedule retries", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getActivePesticideNotices.mockRejectedValueOnce(new Error("down"));
		await store.init();

		expect(store.initialized).toBe(true);
		expect(store.status).toEqual({
			state: "unavailable",
			reason: "spray-notices",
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
		sdk.getActivePesticideNotices.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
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
		expect(sdk.getActivePesticideNotices).toHaveBeenCalledTimes(3);
	});

	it("a retry does nothing after dispose", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getActivePesticideNotices.mockRejectedValueOnce(new Error("down"));
		await store.init();
		const { status } = store;
		store.dispose();
		if (status.state === "unavailable") status.retry!();
		expect(store.status).toBe(status);
		expect(sdk.getActivePesticideNotices).toHaveBeenCalledTimes(1);
	});

	it("a short refresh interval doesn't keep a hung retry loading", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		store = create({ refreshIntervalMs: 30_000 });
		sdk.getActivePesticideNotices.mockRejectedValueOnce(new Error("down"));
		await store.init();
		sdk.getActivePesticideNotices.mockReturnValue(new Promise(() => {}));
		if (store.status.state === "unavailable") store.status.retry!();
		await vi.advanceTimersByTimeAsync(45_000);
		expect(store.status.state).toBe("unavailable");
	});

	it("a meta request with no answer counts as failed, and is asked for again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta.mockReturnValueOnce(new Promise(() => {}));
		await store.init();
		await vi.advanceTimersByTimeAsync(45_000);
		expect(store.meta).toBeNull();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(store.meta).not.toBeNull();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
	});

	it("a request with no answer in 45 seconds counts as failed, on the first load and a retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getActivePesticideNotices.mockReturnValue(new Promise(() => {}));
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

	it("a 400 response counts as failed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const tooMany = new Error("Bad Request", {
			cause: { result: { status: 400, body: { error: "bbox too large; zoom in" } } }
		});
		sdk.getActivePesticideNotices.mockRejectedValueOnce(tooMany);
		await store.init();

		expect(store.status).toEqual({
			state: "unavailable",
			reason: "spray-notices",
			retry: expect.any(Function)
		});
	});

	it("a failed refresh keeps the notices", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: DAY })));
		await store.init();
		const shown = features(store);
		sdk.getActivePesticideNotices.mockRejectedValueOnce(new Error("down"));

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();

		expect(features(store)).toBe(shown);
		expect(store.status).toEqual({ state: "ready" });
		expect(errors).toHaveBeenCalledTimes(1);
	});

	it("paused store does not refresh; resume refreshes once", async () => {
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: 10 * DAY })));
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
		expect(vi.getTimerCount()).toBe(2);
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
		sdk.getActivePesticideNotices.mockReturnValueOnce(first.promise);
		const run = store.init();
		await flush();

		store.pauseAutoUpdate();
		first.resolve(collection(notice("a")));
		await run;

		expect(groups(store)).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("meta", () => {
	it("does not hold back the notices while the meta is pending", async () => {
		const meta = deferred<unknown>();
		sdk.getPesticidesMeta.mockReturnValueOnce(meta.promise);
		await store.init();

		expect(store.status).toEqual({ state: "ready" });
		expect(groups(store)).toHaveLength(1);
		expect(store.meta).toBeNull();

		meta.resolve(PESTICIDES_META);
		await flush();
		expect(store.meta?.methods.G).toBe("Ground");
	});

	it("maps the method labels and the explainer", async () => {
		await store.init();
		// The meta isn't awaited by init: let every queued promise settle.
		await flush();

		expect(store.meta).toEqual({
			methods: {
				G: "Ground",
				A: "Air",
				F: "Field fumigation",
				O: "Other",
				none: "Not reported"
			},
			explainer: {
				title: "What a notice of intent means",
				summary: "A grower plans to apply a restricted pesticide.",
				sourceUrl: "https://example.org/noi"
			}
		});
	});

	it("has a null explainer without noi_meaning", async () => {
		sdk.getPesticidesMeta.mockResolvedValue({ ...PESTICIDES_META, notes: {} });
		await store.init();
		await flush();

		expect(store.meta?.methods.G).toBe("Ground");
		expect(store.meta?.explainer).toBeNull();
	});

	it("a failed meta leaves meta null but the notices ready, and a refresh fetches it again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();

		expect(store.meta).toBeNull();
		expect(store.status).toEqual({ state: "ready" });

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(store.meta?.methods.G).toBe("Ground");
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);

		// Once loaded, it is not fetched again.
		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
	});

	it("a malformed meta is logged, leaves meta null and is fetched again", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta.mockResolvedValueOnce({});
		await store.init();
		await flush();

		expect(store.status).toEqual({ state: "ready" });
		expect(groups(store)).toHaveLength(1);
		expect(store.meta).toBeNull();
		expect(errors).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(SIX_HOURS);
		await flush();
		expect(store.meta?.methods.G).toBe("Ground");
	});

	it("retries a failed meta once, a minute later", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		expect(store.meta).toBeNull();

		await vi.advanceTimersByTimeAsync(59_000);
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
		expect(store.meta?.methods.G).toBe("Ground");
		// The notices weren't fetched again for it.
		expect(fetches()).toBe(1);
	});

	it("a failed retry waits for the next refresh", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta
			.mockRejectedValueOnce(new Error("down"))
			.mockRejectedValueOnce(new Error("still down"));
		await store.init();
		await flush();
		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(SIX_HOURS - 120_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
		expect(store.meta).toBeNull();

		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(3);
		expect(store.meta?.methods.G).toBe("Ground");
	});

	it("a failed meta is fetched again when the page becomes visible", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = stubDocument();
		sdk.getPesticidesMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();

		page.hide();
		page.show();
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
		expect(store.meta?.methods.G).toBe("Ground");
		// Within the interval: the notices weren't fetched again.
		expect(fetches()).toBe(1);

		// Loaded: neither the minute's retry nor another return fetches it.
		await vi.advanceTimersByTimeAsync(60_000);
		page.hide();
		page.show();
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(2);
	});

	it("a meta failing while paused schedules no retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const meta = deferred<unknown>();
		sdk.getPesticidesMeta.mockReturnValueOnce(meta.promise);
		await store.init();
		store.pauseAutoUpdate();

		meta.reject(new Error("down"));
		await flush();
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(1);
	});

	it("retries nothing after dispose", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getPesticidesMeta.mockRejectedValueOnce(new Error("down"));
		await store.init();
		await flush();
		store.dispose();

		await vi.advanceTimersByTimeAsync(60_000);
		await flush();
		expect(sdk.getPesticidesMeta).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("failed notices are unavailable even when the meta loads", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		sdk.getActivePesticideNotices.mockRejectedValueOnce(new Error("down"));
		await store.init();

		expect(store.status).toEqual({
			state: "unavailable",
			reason: "spray-notices",
			retry: expect.any(Function)
		});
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
		sdk.getActivePesticideNotices.mockReturnValueOnce(response.promise);
		const controller = new AbortController();
		const reason = new Error("caller gave up");

		const signalled = store.init({ signal: controller.signal });
		const unsignalled = store.init();
		controller.abort(reason);

		await expect(signalled).rejects.toBe(reason);
		response.resolve(collection(notice("a")));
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
		sdk.getActivePesticideNotices.mockReturnValueOnce(response.promise);
		const controller = new AbortController();

		const run = store.init({ signal: controller.signal });
		await flush();
		controller.abort(new Error("gone"));
		await expect(run).rejects.toThrow("gone");
		expect(sdk.getActivePesticideNotices.mock.calls[0][0].signal.aborted).toBe(true);

		response.resolve(collection(notice("a")));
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
		sdk.getActivePesticideNotices.mockReturnValueOnce(response.promise);
		const run = store.init();
		await flush();

		store.dispose();
		await expect(run).rejects.toBeDefined();
		expect(store.status).toEqual({ state: "unavailable", reason: "disposed" });
		response.resolve(collection(notice("a")));
		await flush();
		expect(features(store)).toBeNull();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("dispose mid-refresh writes nothing, leaves no timer and stops listening", async () => {
		const page = stubDocument();
		let clock = NOW;
		sdk.getActivePesticideNotices.mockResolvedValue(collection(notice("a", { at: DAY })));
		store = create({ now: () => clock });
		await store.init();
		const shown = features(store);
		const refresh = deferred<unknown>();
		sdk.getActivePesticideNotices.mockReturnValueOnce(refresh.promise);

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
