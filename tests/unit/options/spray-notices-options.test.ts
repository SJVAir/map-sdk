import { describe, expect, it } from "vitest";
import { sprayNoticesOptions } from "../../../src/lib/options/spray-notices-options.js";

describe("sprayNoticesOptions", () => {
	it("builds the default row, off", () => {
		const { row, defaults } = sprayNoticesOptions();
		expect(row).toEqual({ kind: "checkbox", id: "sprayNotices", label: "Pesticide Sprays" });
		expect(defaults).toEqual({ sprayNotices: false });
	});

	it("takes a custom key", () => {
		const { row, defaults } = sprayNoticesOptions({ key: "sprays" });
		expect(row.id).toBe("sprays");
		expect(defaults).toEqual({ sprays: false });
	});

	it("passes the icon and help through", () => {
		const icon = { svg: "<svg></svg>" };
		const { row } = sprayNoticesOptions({ icons: { row: icon }, help: "What a notice means" });
		expect(row.icon).toBe(icon);
		expect(row.help).toBe("What a notice means");
	});
});
