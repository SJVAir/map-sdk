import type { MapContext } from "../core/create-map.svelte.js";
import type { OptionCheckbox, OptionIcon, OptionValues } from "./types.js";

export interface SprayNoticesOptionsOptions {
	/** The values key and row id (default `"sprayNotices"`). */
	key?: string;
	icons?: { row?: OptionIcon };
}

/** A Pesticide Sprays row (default key `"sprayNotices"`, off), for `sprayNoticesPlugin`. */
export function sprayNoticesOptions(
	map: MapContext,
	options: SprayNoticesOptionsOptions = {}
): { row: OptionCheckbox; defaults: OptionValues } {
	const key = options.key ?? "sprayNotices";
	const row: OptionCheckbox = {
		kind: "checkbox",
		id: key,
		label: map.messages("mapsdk_spray_notices_row")
	};
	if (options.icons?.row) row.icon = options.icons.row;
	return { row, defaults: { [key]: false } };
}
