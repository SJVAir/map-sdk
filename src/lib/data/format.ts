const PACIFIC = "America/Los_Angeles";

export interface FormatProvider {
	number(value: number, options?: Intl.NumberFormatOptions): string;
	/** Formats in Pacific time like sjvair.com's map: "4:00 pm Friday Nov 06, 2026". */
	dateTime(value: Date | string): string;
	/** Short Pacific date and time without the year: "Mon Dec 14, 7:30 am". */
	shortDateTime?(value: Date | string): string;
	/** Short Pacific date without the year: "Dec 13". */
	shortDate?(value: Date | string): string;
	/** A calendar day (`YYYY-MM-DD`, no time or zone) with its year: "Sep 13, 2026". */
	calendarDate?(day: string): string;
	/** "PT" only when the device zone isn't Pacific. */
	zoneLabel(): string | null;
	/** How long ago (or until) `value` is from `now` (default: the current time), e.g. "5 minutes ago". */
	relativeTime(value: Date | string, now?: Date): string;
}

/** `format.shortDateTime`, or `format.dateTime` when the host's provider has no short form. */
export function shortDateTimeOf(format: FormatProvider, value: Date | string): string {
	return format.shortDateTime ? format.shortDateTime(value) : format.dateTime(value);
}

/** `format.shortDate`, or `format.dateTime` when the host's provider has no short form. */
export function shortDateOf(format: FormatProvider, value: Date | string): string {
	return format.shortDate ? format.shortDate(value) : format.dateTime(value);
}

// The day carries no zone, so it is read and written in UTC: no zone can shift it.
const calendarFormat = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	month: "short",
	day: "numeric",
	year: "numeric"
});

/** The default `calendarDate`. An unreadable day is returned as given. */
function calendarDate(day: string): string {
	const date = new Date(`${day}T00:00:00Z`);
	// A day that doesn't exist (Feb 31) may roll over; that is unreadable too.
	if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return day;
	return calendarFormat.format(date);
}

/** `format.calendarDate`, or the default form when the host's provider has none. */
export function calendarDateOf(format: FormatProvider, day: string): string {
	return format.calendarDate ? format.calendarDate(day) : calendarDate(day);
}

export function createDefaultFormat(
	deviceZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): FormatProvider {
	const dateFormat = new Intl.DateTimeFormat("en-US", {
		timeZone: PACIFIC,
		hour: "numeric",
		minute: "2-digit",
		hour12: true,
		weekday: "long",
		month: "short",
		day: "2-digit",
		year: "numeric"
	});
	// date-fns' "h:mm aaa EEEE MMM dd, yyyy", assembled from the parts.
	const dateTime = (value: Date | string): string => {
		const date = typeof value === "string" ? new Date(value) : value;
		const part: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
		for (const { type, value: text } of dateFormat.formatToParts(date)) part[type] = text;
		return `${part.hour}:${part.minute} ${part.dayPeriod?.toLowerCase()} ${part.weekday} ${part.month} ${part.day}, ${part.year}`;
	};
	const shortFormat = new Intl.DateTimeFormat("en-US", {
		timeZone: PACIFIC,
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		hour12: true
	});
	const shortDateTime = (value: Date | string): string => {
		const date = typeof value === "string" ? new Date(value) : value;
		const part: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
		for (const { type, value: text } of shortFormat.formatToParts(date)) part[type] = text;
		return `${part.weekday} ${part.month} ${part.day}, ${part.hour}:${part.minute} ${part.dayPeriod?.toLowerCase()}`;
	};
	const shortDateFormat = new Intl.DateTimeFormat("en-US", {
		timeZone: PACIFIC,
		month: "short",
		day: "numeric"
	});
	const shortDate = (value: Date | string): string =>
		shortDateFormat.format(typeof value === "string" ? new Date(value) : value);
	const relative = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });
	return {
		number: (value, options) => new Intl.NumberFormat("en-US", options).format(value),
		dateTime,
		shortDateTime,
		shortDate,
		calendarDate,
		zoneLabel: () => (deviceZone === PACIFIC ? null : "PT"),
		relativeTime: (value, now = new Date()) => {
			const ms = (typeof value === "string" ? new Date(value) : value).getTime() - now.getTime();
			const minutes = Math.round(ms / 60_000);
			if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
			const hours = Math.round(ms / 3_600_000);
			if (Math.abs(hours) < 24) return relative.format(hours, "hour");
			return relative.format(Math.round(ms / 86_400_000), "day");
		}
	};
}
