import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import type {
	DataSource,
	SprayNotice,
	SprayNoticeGroupProperties,
	SprayNoticesMeta
} from "../src/lib/data/index.js";
import type { createSprayNoticesStore } from "../src/lib/stores/index.js";

type SprayStore = ReturnType<typeof createSprayNoticesStore>;

const HOUR = 3_600_000;

/** Sample method labels and explainer, as the local stack's pesticides meta has them. */
const SAMPLE_META: SprayNoticesMeta = {
	methods: { G: "Ground", A: "Air", F: "Field fumigation", O: "Other", none: "Not reported" },
	explainer: {
		title: "Notice of intent",
		summary:
			"A notice of intent is a grower telling the county they plan to apply a restricted pesticide. It is a plan, not proof that spraying happened, and the grower may begin any time up to four days after the scheduled date.",
		sourceUrl: "https://spraydays.cdpr.ca.gov/Home/About"
	}
};

/** One sample notice `hours` from `now` (negative: already open). */
function notice(
	id: string,
	now: number,
	hours: number,
	extra: Partial<SprayNotice> = {}
): SprayNotice {
	const at = now + hours * HOUR;
	return {
		id,
		scheduled_application: new Date(at).toISOString(),
		scheduled_end: new Date(at + 96 * HOUR).toISOString(),
		county: "Fresno County",
		application_method: "Fumigation",
		aerial_ground: "F",
		treated_amount: 23.48,
		treated_units: "Acres",
		section: "MDM-T21S-R19E-05",
		section_id: "smp01",
		products: [{ id: "smpp1", name: "VAPAM HL" }],
		chemicals: [
			{
				id: "tv8e6",
				name: "POTASSIUM N-METHYLDITHIOCARBAMATE",
				display_name: "Potassium N-methyldithiocarbamate",
				is_of_concern: true
			}
		],
		state: hours > 0 ? "upcoming" : "open",
		...extra
	};
}

function group(
	at: [number, number],
	notices: SprayNotice[]
): Feature<Point, SprayNoticeGroupProperties> {
	const first = notices[0];
	return {
		type: "Feature",
		geometry: { type: "Point", coordinates: at },
		properties: {
			refKey: `feature:${first.section_id}`,
			name: "",
			value: "notice",
			section: first.section,
			sectionId: first.section_id,
			county: first.county,
			count: notices.length,
			notices
		}
	};
}

function sampleNotices(now: number): FeatureCollection<Geometry, SprayNoticeGroupProperties> {
	const ground: Partial<SprayNotice> = {
		application_method: "Ground",
		aerial_ground: "G",
		treated_amount: 12.5,
		products: [{ id: "smpp2", name: "MOVENTO" }],
		chemicals: [{ id: "ab9mx", name: "ABAMECTIN", display_name: "Abamectin", is_of_concern: false }]
	};
	return {
		type: "FeatureCollection",
		features: [
			group(
				[-120.08, 36.12],
				[notice("sample-1", now, -2), notice("sample-2", now, 3, { treated_amount: 40 })]
			),
			group(
				[-119.71, 36.62],
				[
					notice("sample-3", now, 20, {
						...ground,
						section: "MDM-T15S-R21E-17",
						section_id: "smp02"
					})
				]
			),
			group(
				[-119.35, 36.27],
				[
					notice("sample-4", now, 26, {
						...ground,
						county: "Tulare County",
						application_method: "Aerial",
						aerial_ground: "A",
						section: "MDM-T19S-R24E-30",
						section_id: "smp03"
					})
				]
			)
		]
	};
}

/**
 * The demo's spray notices: the store's, or a few samples (times from page load) when the local
 * stack has none or can't give them, so the layer always has something to show. Demo only: a host
 * passes the store's `dataSource` and `meta` straight to `sprayNoticesPlugin`. The samples'
 * states are fixed at page load (demo only); their sections and products differ from the e2e
 * fixture's, so the e2e can tell the store's notices from them.
 */
export class DemoSprayNotices implements DataSource<SprayNoticeGroupProperties> {
	#store: SprayStore;
	#sample = sampleNotices(Date.now());
	#useSample = $derived.by(() => {
		const { status, features } = this.#store.dataSource;
		if (status.state === "unavailable") return true;
		return status.state === "ready" && features?.features.length === 0;
	});

	constructor(store: SprayStore) {
		this.#store = store;
	}

	get status() {
		return this.#useSample ? { state: "ready" as const } : this.#store.dataSource.status;
	}

	get features() {
		return this.#useSample ? this.#sample : this.#store.dataSource.features;
	}

	get scale() {
		return this.#store.dataSource.scale;
	}

	meta = (): SprayNoticesMeta | null => this.#store.meta ?? (this.#useSample ? SAMPLE_META : null);
}
