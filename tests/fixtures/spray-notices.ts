import type {
	SprayNotice,
	SprayNoticeGroupProperties,
	SprayNoticesMeta
} from "../../src/lib/data/spray-notices.js";

export const SPRAY_METHODS: Record<string, string> = {
	G: "Ground",
	A: "Air",
	F: "Field fumigation",
	O: "Other",
	none: "Not reported"
};

export const SPRAY_META: SprayNoticesMeta = {
	methods: SPRAY_METHODS,
	explainer: {
		title: "What a notice of intent means",
		summary:
			"A notice of intent is a grower telling the county they plan to apply a restricted pesticide. It is a plan, not proof that spraying happened, and the grower may begin any time up to four days after the scheduled date.",
		sourceUrl: "https://example.org/noi"
	}
};

const HOUR = 3_600_000;
const START = Date.parse("2026-12-14T15:30:00Z");

/** A notice `hours` after 7:30 am Pacific on Mon Dec 14, 2026; its window ends 4 days later. */
export function sprayNotice(
	id: string,
	extra: Partial<SprayNotice> & { hours?: number } = {}
): SprayNotice {
	const { hours = 0, ...rest } = extra;
	const at = START + hours * HOUR;
	return {
		id,
		scheduled_application: new Date(at).toISOString(),
		scheduled_end: new Date(at + 96 * HOUR).toISOString(),
		county: "Kern County",
		application_method: "Field Fumigation",
		aerial_ground: "F",
		treated_amount: 23.48,
		treated_units: "Acres",
		section: "MDM-T29S-R25E-08",
		section_id: "sec1",
		products: [{ id: "p1", name: "K-PAM HL" }],
		chemicals: [
			{ id: "c1", name: "METAM-POTASSIUM", display_name: "Metam-potassium", is_of_concern: true }
		],
		state: "open",
		...rest
	};
}

/** A section's group properties, as the store builds them (`name` left empty). */
export function sprayGroup(
	notices: SprayNotice[],
	extra: Partial<SprayNoticeGroupProperties> = {}
): SprayNoticeGroupProperties {
	const first = notices[0];
	const sectionId = first?.section_id ?? null;
	return {
		refKey: `feature:${sectionId ?? `notice:${first?.id}`}`,
		name: "",
		value: "notice",
		section: first?.section ?? null,
		sectionId,
		county: first?.county ?? null,
		count: notices.length,
		notices,
		...extra
	};
}
