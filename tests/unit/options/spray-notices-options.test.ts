import { describe, expect, it } from "vitest";
import { createMap } from "../../../src/lib/core/create-map.svelte.js";
import { sprayNoticesOptions } from "../../../src/lib/options/spray-notices-options.js";

const map = () => createMap({ config: { maptilerKey: "k" } });

describe("sprayNoticesOptions", () => {
	it("builds the default row, off", () => {
		const { row, defaults } = sprayNoticesOptions(map());
		expect(row).toEqual({ kind: "checkbox", id: "sprayNotices", label: "Pesticide Sprays" });
		expect(defaults).toEqual({ sprayNotices: false });
	});

	it("takes a custom key", () => {
		const { row, defaults } = sprayNoticesOptions(map(), { key: "sprays" });
		expect(row.id).toBe("sprays");
		expect(defaults).toEqual({ sprays: false });
	});

	it("passes the icon through", () => {
		const icon = { svg: "<svg></svg>" };
		expect(sprayNoticesOptions(map(), { icons: { row: icon } }).row.icon).toBe(icon);
	});

	it("reads the label through the host's message provider", () => {
		const m = createMap({
			config: { maptilerKey: "k" },
			messages: (key) => (key === "mapsdk_spray_notices_row" ? "Pulverizaciones" : key)
		});
		expect(sprayNoticesOptions(m).row.label).toBe("Pulverizaciones");
	});
});
