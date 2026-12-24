import { describe, expect, it } from "vitest";
import { createMap } from "../../../src/lib/core/create-map.svelte.js";
import { methanePlumesOptions } from "../../../src/lib/options/methane-plumes-options.js";

const map = () => createMap({ config: { maptilerKey: "k" } });

describe("methanePlumesOptions", () => {
	it("builds the default row, off", () => {
		const { row, defaults } = methanePlumesOptions(map());
		expect(row).toEqual({ kind: "checkbox", id: "methanePlumes", label: "Methane Plumes" });
		expect(defaults).toEqual({ methanePlumes: false });
	});

	it("takes a custom key", () => {
		const { row, defaults } = methanePlumesOptions(map(), { key: "plumes" });
		expect(row.id).toBe("plumes");
		expect(defaults).toEqual({ plumes: false });
	});

	it("passes the icon through", () => {
		const icon = { svg: "<svg></svg>" };
		expect(methanePlumesOptions(map(), { icons: { row: icon } }).row.icon).toBe(icon);
	});

	it("reads the label through the host's message provider", () => {
		const m = createMap({
			config: { maptilerKey: "k" },
			messages: (key) => (key === "mapsdk_methane_row" ? "Penachos de metano" : key)
		});
		expect(methanePlumesOptions(m).row.label).toBe("Penachos de metano");
	});
});
