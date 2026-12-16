import { defaultMessages } from "../data/messages.js";
import type { OptionCheckbox, OptionIcon, OptionValues } from "./types.js";

export interface SprayNoticesOptionsOptions {
	/** The values key and row id (default `"sprayNotices"`). */
	key?: string;
	icons?: { row?: OptionIcon };
	/** The row's help text; hosts pass the store's explainer summary. */
	help?: string;
}

/** A Pesticide Sprays row (default key `"sprayNotices"`, off), for `sprayNoticesPlugin`. */
export function sprayNoticesOptions(options: SprayNoticesOptionsOptions = {}): {
	row: OptionCheckbox;
	defaults: OptionValues;
} {
	const key = options.key ?? "sprayNotices";
	const row: OptionCheckbox = {
		kind: "checkbox",
		id: key,
		label: defaultMessages("mapsdk_spray_notices_row")
	};
	if (options.icons?.row) row.icon = options.icons.row;
	if (options.help) row.help = options.help;
	return { row, defaults: { [key]: false } };
}
