import { describe, expect, it } from "vitest";
import { httpUrl } from "../../../src/lib/ui/http-url.js";

describe("httpUrl", () => {
	it("gives an http(s) address", () => {
		expect(httpUrl("https://carbonmapper.org")).toBe("https://carbonmapper.org/");
		expect(httpUrl("http://127.0.0.1:8000/a?b=1&c=2")).toBe("http://127.0.0.1:8000/a?b=1&c=2");
	});

	it("refuses anything else", () => {
		for (const bad of ["javascript:alert(1)", "data:text/html,x", "/path", "", null, undefined]) {
			expect(httpUrl(bad)).toBeNull();
		}
	});
});
