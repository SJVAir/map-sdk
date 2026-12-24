import type { MapContext } from "../core/create-map.svelte.js";
import type { OptionCheckbox, OptionIcon, OptionValues } from "./types.js";

export interface MethanePlumesOptionsOptions {
	/** The values key and row id (default `"methanePlumes"`). */
	key?: string;
	icons?: { row?: OptionIcon };
}

/** A Methane Plumes row (default key `"methanePlumes"`, off), for `methanePlumesPlugin`. */
export function methanePlumesOptions(
	map: MapContext,
	options: MethanePlumesOptionsOptions = {}
): { row: OptionCheckbox; defaults: OptionValues } {
	const key = options.key ?? "methanePlumes";
	const row: OptionCheckbox = {
		kind: "checkbox",
		id: key,
		label: map.messages("mapsdk_methane_row")
	};
	if (options.icons?.row) row.icon = options.icons.row;
	return { row, defaults: { [key]: false } };
}
