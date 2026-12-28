import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createMonitorsStore,
	type MonitorsStore
} from "../../../src/lib/stores/monitors-store.svelte.js";

// A server that stops answering: each request below can be left hanging for good.

const sdk = vi.hoisted(() => ({
	getMonitors: vi.fn(),
	getMonitorsList: vi.fn(),
	getMonitorsMeta: vi.fn()
}));
vi.mock("@sjvair/sdk", () => sdk);

const monitor = (id: string) => ({
	id,
	name: `Monitor ${id}`,
	type: "purpleair",
	is_active: true,
	is_sjvair: false,
	location: "outside",
	position: { type: "Point", coordinates: [-119.7, 36.8] }
});
const LIST = [monitor("a")];
const META = { default_pollutant: "pm25", available_pollutants: ["o3", "pm25"] };
const readings = (entryType: string) => [
	{ ...monitor("a"), latest: { entry_type: entryType, value: "5", timestamp: entryType } }
];

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => (resolve = res));
	return { promise, resolve };
}

const hang = () => new Promise<never>(() => {});
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

function answering() {
	sdk.getMonitorsList.mockReset().mockResolvedValue(LIST);
	sdk.getMonitorsMeta.mockReset().mockResolvedValue(META);
	sdk.getMonitors.mockReset().mockImplementation(async (entryType: string) => readings(entryType));
}

function hanging() {
	for (const request of Object.values(sdk)) request.mockReset().mockImplementation(hang);
}

const state = () => store.dataSource.status.state;

function retry() {
	const { status } = store.dataSource;
	if (status.state !== "error") throw new Error(`expected an error, got ${status.state}`);
	status.retry();
}

let store: MonitorsStore;

beforeEach(() => {
	vi.useFakeTimers();
	answering();
	store = createMonitorsStore();
});

afterEach(() => {
	store.dispose();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("init, when the server stops answering", () => {
	it.each(["getMonitorsMeta", "getMonitorsList", "getMonitors"] as const)(
		"gives up on a hung %s after 45 seconds and reports the failure",
		async (request) => {
			sdk[request].mockImplementation(hang);
			const rejected = vi.fn();
			store.init().catch(rejected);

			await seconds(44);
			expect(state()).toBe("loading");
			expect(rejected).not.toHaveBeenCalled();

			await seconds(2);
			expect(state()).toBe("error");
			expect(rejected).toHaveBeenCalledTimes(1);
			expect(rejected.mock.calls[0][0]).toMatchObject({ name: "TimeoutError" });
			expect(vi.getTimerCount()).toBe(0);
		}
	);

	it("gives readings that start after the metadata their own 45 seconds", async () => {
		const meta = deferred<typeof META>();
		const late = deferred<ReturnType<typeof readings>>();
		sdk.getMonitorsMeta.mockReturnValue(meta.promise);
		sdk.getMonitors.mockReturnValue(late.promise);
		const init = store.init();

		await seconds(40);
		meta.resolve(META);
		await seconds(40);
		expect(state()).toBe("loading");
		late.resolve(readings("pm25"));
		await init;
		expect(state()).toBe("ready");
	});

	it("retry() asks afresh, more than once, with the failed call's entry type and polling", async () => {
		hanging();
		store.init("o3", { autoUpdate: false }).catch(() => {});
		await seconds(46);
		retry();
		expect(state()).toBe("loading");
		await seconds(46);
		expect(state()).toBe("error");
		expect(sdk.getMonitorsList).toHaveBeenCalledTimes(2);

		answering();
		retry();
		await seconds(0);
		expect(state()).toBe("ready");
		expect(store.entryType).toBe("o3");
		// No poll was asked for, and no time limit is left.
		expect(vi.getTimerCount()).toBe(0);
	});

	it("a later init() starts afresh", async () => {
		hanging();
		store.init(undefined, { autoUpdate: false }).catch(() => {});
		await seconds(46);

		answering();
		await store.init("pm25");
		expect(state()).toBe("ready");
	});

	it("a call that joins late fails with the run it joined", async () => {
		hanging();
		const launch = vi.fn();
		const map = vi.fn();
		store.init(undefined, { autoUpdate: false }).catch(launch);
		await seconds(40);
		store.init("pm25").catch(map);
		await seconds(6);
		expect(launch).toHaveBeenCalledTimes(1);
		expect(map).toHaveBeenCalledTimes(1);

		// The retry keeps what the late caller asked for.
		answering();
		retry();
		await seconds(0);
		expect(store.entryType).toBe("pm25");
		expect(vi.getTimerCount()).toBe(1);
	});

	it("cancels the other requests of a failed load, and drops their late answers", async () => {
		const list = deferred<typeof LIST>();
		sdk.getMonitorsList.mockReturnValue(list.promise);
		sdk.getMonitors.mockRejectedValue(new Error("down"));
		await expect(store.init("pm25")).rejects.toThrow("down");
		expect(sdk.getMonitorsList.mock.calls[0][0].signal.aborted).toBe(true);

		list.resolve(LIST);
		await seconds(0);
		expect(store.monitors.size).toBe(0);
		expect(store.meta).toBeNull();
		expect(state()).toBe("error");
	});

	it("drops an answer that arrives after the limit", async () => {
		const list = deferred<typeof LIST>();
		sdk.getMonitorsList.mockReturnValue(list.promise);
		store.init().catch(() => {});
		await seconds(46);
		list.resolve(LIST);
		await seconds(0);
		expect(store.monitors.size).toBe(0);
		expect(state()).toBe("error");
	});

	it("leaves no timer when every caller cancels, and stays loading", async () => {
		hanging();
		const controller = new AbortController();
		const init = store.init("pm25", { signal: controller.signal });
		controller.abort("gone");
		await expect(init).rejects.toBe("gone");
		await seconds(0);
		expect(vi.getTimerCount()).toBe(0);
		expect(state()).toBe("loading");
	});

	it("leaves no timer when disposed", async () => {
		hanging();
		store.init().catch(() => {});
		store.dispose();
		await seconds(0);
		expect(vi.getTimerCount()).toBe(0);
		expect(store.dataSource.status).toEqual({ state: "unavailable", reason: "disposed" });
	});
});

describe("update, when the server stops answering", () => {
	beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

	it("reports the failure while the markers are blank, and retry() works", async () => {
		await store.init("pm25", { autoUpdate: false });
		sdk.getMonitors.mockImplementation(hang);
		store.entryTypeFor("o3");
		await seconds(44);
		expect(state()).toBe("loading");
		await seconds(2);
		expect(state()).toBe("error");
		expect(vi.getTimerCount()).toBe(0);

		answering();
		retry();
		await seconds(0);
		expect(state()).toBe("ready");
		expect(store.latest.get("a")?.timestamp).toBe("o3");
	});

	it("keeps the readings shown when a background refresh hangs", async () => {
		await store.init("pm25", { autoUpdate: false });
		hanging();
		const update = expect(store.update()).rejects.toMatchObject({ name: "TimeoutError" });
		await seconds(46);
		await update;
		expect(state()).toBe("ready");
		expect(store.latest.size).toBe(1);
	});

	it("reports the failure even when polling is more frequent than the limit", async () => {
		store.dispose();
		store = createMonitorsStore({ pollIntervalMs: 10_000 });
		await store.init("pm25");
		sdk.getMonitors.mockImplementation(hang);
		store.entryTypeFor("o3");
		await seconds(46);
		expect(state()).toBe("error");
	});

	it("rejects with the caller's reason when the caller aborts first", async () => {
		await store.init("pm25", { autoUpdate: false });
		hanging();
		const controller = new AbortController();
		const update = store.update({ signal: controller.signal });
		controller.abort("gone");
		await expect(update).rejects.toBe("gone");
		expect(vi.getTimerCount()).toBe(0);
	});
});
