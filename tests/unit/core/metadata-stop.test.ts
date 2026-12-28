import { afterEach, beforeEach, expect, it, vi } from "vitest";

const getMonitorsMeta = vi.hoisted(() => vi.fn());
vi.mock("@sjvair/sdk", async (original) => ({
	...(await original<typeof import("@sjvair/sdk")>()),
	getMonitorsMeta
}));

const { createMap } = await import("../../../src/lib/core/create-map.svelte.js");

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("destroy() ends the default metadata provider's requests and their repeats", async () => {
	getMonitorsMeta.mockImplementation(() => new Promise(() => {}));
	const map = createMap({ config: { maptilerKey: "k" } });
	void map.metadata.scale({ dataset: "air-quality", entryType: "pm25" });
	await vi.advanceTimersByTimeAsync(20_000);
	expect(getMonitorsMeta).toHaveBeenCalledTimes(2);

	map.destroy();
	await vi.advanceTimersByTimeAsync(120_000);

	expect(getMonitorsMeta).toHaveBeenCalledTimes(2);
	expect(getMonitorsMeta.mock.calls.every(([o]) => o.signal.aborted)).toBe(true);
	expect(vi.getTimerCount()).toBe(0);
});
