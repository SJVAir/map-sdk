import { describe, expect, it } from "vitest";
import {
	calendarDateOf,
	createDefaultFormat,
	shortDateOf,
	shortDateTimeOf,
	type FormatProvider
} from "../../../src/lib/data/format.js";

describe("default format", () => {
	const format = createDefaultFormat("America/Los_Angeles");

	it("formats like the old map, in Pacific time", () => {
		expect(format.dateTime("2026-11-07T00:00:00Z")).toBe("4:00 pm Friday Nov 06, 2026");
	});

	it("shows noon as 12:00 pm and midnight as 12:00 am", () => {
		expect(format.dateTime("2026-11-06T20:00:00Z")).toBe("12:00 pm Friday Nov 06, 2026");
		expect(format.dateTime("2026-11-06T08:00:00Z")).toBe("12:00 am Friday Nov 06, 2026");
	});

	it("uses daylight time in summer", () => {
		expect(format.dateTime(new Date("2026-07-01T19:30:00Z"))).toBe(
			"12:30 pm Wednesday Jul 01, 2026"
		);
	});

	it("stays in Pacific time on a device elsewhere", () => {
		const elsewhere = createDefaultFormat("America/New_York");
		expect(elsewhere.dateTime("2026-11-07T00:00:00Z")).toBe("4:00 pm Friday Nov 06, 2026");
		expect(elsewhere.zoneLabel()).toBe("PT");
	});

	it("labels the zone only when the device isn't Pacific", () => {
		expect(format.zoneLabel()).toBeNull();
		expect(createDefaultFormat("America/New_York").zoneLabel()).toBe("PT");
	});

	it("formats numbers", () => {
		expect(format.number(38.25, { maximumFractionDigits: 1 })).toBe("38.3");
	});

	describe("relativeTime", () => {
		const now = new Date("2026-11-03T21:00:00Z");

		it("counts minutes under an hour", () => {
			expect(format.relativeTime("2026-11-03T20:55:00Z", now)).toBe("5 minutes ago");
			expect(format.relativeTime(new Date("2026-11-03T20:59:40Z"), now)).toBe("0 minutes ago");
		});

		it("counts hours under a day", () => {
			expect(format.relativeTime("2026-11-03T19:00:00Z", now)).toBe("2 hours ago");
			expect(format.relativeTime("2026-11-02T22:00:00Z", now)).toBe("23 hours ago");
		});

		it("counts days from a day", () => {
			expect(format.relativeTime("2026-11-02T21:00:00Z", now)).toBe("1 day ago");
			expect(format.relativeTime("2026-10-24T21:00:00Z", now)).toBe("10 days ago");
		});

		it("says in for a future time", () => {
			expect(format.relativeTime("2026-11-03T21:30:00Z", now)).toBe("in 30 minutes");
		});

		it("defaults now to the current time", () => {
			expect(format.relativeTime(new Date(Date.now() - 3 * 60_000))).toBe("3 minutes ago");
		});
	});

	describe("short dates", () => {
		it("formats a short date and time in Pacific time", () => {
			expect(format.shortDateTime!("2026-12-14T15:30:00Z")).toBe("Mon Dec 14, 7:30 am");
			expect(format.shortDateTime!("2026-07-01T07:05:00Z")).toBe("Wed Jul 1, 12:05 am");
		});

		it("formats a short date in Pacific time", () => {
			expect(format.shortDate!("2026-12-13T15:00:00Z")).toBe("Dec 13");
			expect(format.shortDate!(new Date("2026-12-14T07:00:00Z"))).toBe("Dec 13");
		});

		it("falls back to dateTime when a host provides no short formats", () => {
			const host: FormatProvider = { ...format, shortDateTime: undefined, shortDate: undefined };
			const value = "2026-12-14T15:30:00Z";
			expect(shortDateTimeOf(host, value)).toBe(format.dateTime(value));
			expect(shortDateOf(host, value)).toBe(format.dateTime(value));
		});

		it("uses the provider's own short formats when present", () => {
			expect(shortDateTimeOf(format, "2026-12-14T15:30:00Z")).toBe("Mon Dec 14, 7:30 am");
			expect(shortDateOf(format, "2026-12-13T15:00:00Z")).toBe("Dec 13");
		});
	});
});

describe("calendarDate", () => {
	const format = createDefaultFormat("Asia/Tokyo");

	it("shows the day as given, with its year, whatever the zone", () => {
		expect(format.calendarDate!("2026-09-13")).toBe("Sep 13, 2026");
		expect(format.calendarDate!("2026-01-01")).toBe("Jan 1, 2026");
	});

	it("shows an unreadable day as given", () => {
		for (const day of ["soon", "", "2026-13-40", "2026-02-31"]) {
			expect(format.calendarDate!(day)).toBe(day);
		}
	});

	it("uses the host's form, or the default without one", () => {
		const host: FormatProvider = { ...format, calendarDate: undefined };
		expect(calendarDateOf(host, "2026-09-13")).toBe("Sep 13, 2026");
		expect(calendarDateOf({ ...format, calendarDate: (d) => `day ${d}` }, "2026-09-13")).toBe(
			"day 2026-09-13"
		);
	});
});
