import type { RecentMethaneSourceProperties } from "@sjvair/sdk";
import type { MapFeatureProperties } from "./types.js";

/**
 * A methane source on the map (Carbon Mapper's data), with its newest plume: the server's
 * properties as they are. `rate` is the source's average; `plume.rate` is that plume's own.
 * `name` is left empty: the server's name is a code, and the preset names the source.
 */
export type MethanePlumeProperties = Omit<RecentMethaneSourceProperties, "name"> &
	MapFeatureProperties & {
		/** A methane source has no level, so no value. */
		value: null;
		/** The source's point (the card's explorer link needs it). */
		lng: number;
		lat: number;
	};
