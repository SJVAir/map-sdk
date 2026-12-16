import type { ActivePesticideNoticeFeature } from "@sjvair/sdk";
import type { ScaleRef } from "./scale-types.js";
import type { MapFeatureProperties } from "./types.js";

/** The catalog dataset the spray notices (SprayDays notices of intent) belong to. */
export const SPRAY_NOTICES_DATASET = "pesticide-notices";

/** The entry type, and the id of the server's scale in the pesticides meta. */
export const SPRAY_NOTICE_ENTRY_TYPE = "spray-notice";

export const SPRAY_NOTICES_SCALE: ScaleRef = Object.freeze({
	dataset: SPRAY_NOTICES_DATASET,
	entryType: SPRAY_NOTICE_ENTRY_TYPE
});

/**
 * Where a notice stands against the clock: `upcoming` before its scheduled time, `open` from then
 * until its window ends.
 */
export type SprayNoticeState = "upcoming" | "open";

/** One notice of intent: the server's properties plus its state now. */
export type SprayNotice = ActivePesticideNoticeFeature["properties"] & {
	state: SprayNoticeState;
};

/** A section's notices on the map; `value` is the scale level's `value`, `"notice"`. */
export interface SprayNoticeGroupProperties extends MapFeatureProperties {
	section: string | null;
	sectionId: string | null;
	county: string | null;
	count: number;
	notices: SprayNotice[];
}

/** What the pesticides meta adds for the notice card: method labels and the explainer. */
export interface SprayNoticesMeta {
	/** Method label by `aerial_ground` code. */
	methods: Record<string, string>;
	explainer: { title: string; summary: string; sourceUrl: string } | null;
}
