import type { SprayNotice } from "../data/spray-notices.js";

/** The card's notice rows, and past them what the rest add up to. */
export interface SpraySummary {
	/** The first `shown` notices, in the given (scheduled) order. */
	rows: SprayNotice[];
	/** Null when every notice has a row. */
	rest: null | {
		count: number;
		/** The earliest and latest scheduled times among the rest (the server's ISO strings). */
		first: string;
		last: string;
		/** How many of the rest per method label, largest first (ties in order of appearance). */
		methods: Array<{ label: string; count: number }>;
		/** Every distinct chemical among the rest, in order of appearance; `concern` if of concern. */
		chemicals: Array<{ name: string; concern: boolean }>;
	};
}

/** A notice's method: the meta's label for its code, else SprayDays' wording, else the code. */
export function methodLabel(notice: SprayNotice, methods: Record<string, string>): string {
	const code = notice.aerial_ground;
	if (Object.hasOwn(methods, code) && methods[code]) return methods[code];
	return notice.application_method.trim() || code;
}

/** A chemical's name for display: its display name, else its CDPR name. */
export function chemicalName(chemical: SprayNotice["chemicals"][number]): string {
	return chemical.display_name.trim() || chemical.name;
}

/**
 * A crowded section's card: rows for the first `shown` notices (the user's decision: 5), and one
 * summary of the rest so the card stays phone-sized.
 */
export function summarize(
	notices: SprayNotice[],
	methods: Record<string, string>,
	shown = 5
): SpraySummary {
	if (notices.length <= shown) return { rows: notices, rest: null };
	const rest = notices.slice(shown);
	const times = rest.map((n) => ({ at: Date.parse(n.scheduled_application), raw: n }));
	let first = times[0];
	let last = times[0];
	for (const t of times) {
		if (t.at < first.at) first = t;
		if (t.at > last.at) last = t;
	}
	const counts = new Map<string, number>();
	const chemicals = new Map<string, { name: string; concern: boolean }>();
	for (const notice of rest) {
		const label = methodLabel(notice, methods);
		counts.set(label, (counts.get(label) ?? 0) + 1);
		for (const chemical of notice.chemicals) {
			const seen = chemicals.get(chemical.id);
			if (seen) seen.concern ||= chemical.is_of_concern;
			else
				chemicals.set(chemical.id, {
					name: chemicalName(chemical),
					concern: chemical.is_of_concern
				});
		}
	}
	return {
		rows: notices.slice(0, shown),
		rest: {
			count: rest.length,
			first: first.raw.scheduled_application,
			last: last.raw.scheduled_application,
			// A stable sort keeps ties in order of appearance.
			methods: [...counts]
				.map(([label, count]) => ({ label, count }))
				.sort((a, b) => b.count - a.count),
			chemicals: [...chemicals.values()]
		}
	};
}
