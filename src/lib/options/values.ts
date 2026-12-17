import type { OptionChoice, OptionRow, OptionsPreset, OptionValues } from "./types.js";

/**
 * Marks settingsGroup's Marker Clusters group row, so carryClustered finds that row and never a
 * host's own group shaped like it. A symbol key: `{ ...row }` keeps it; it isn't public.
 */
export const CLUSTERS_ROW: unique symbol = Symbol("mapsdk:clusters-row");

type GroupRow = Extract<OptionRow, { kind: "group" }>;

export type GroupStatus = "checked" | "unchecked" | "indeterminate" | "empty";

/** One user action's outcome: the next values, and the keys that changed (none: no event). */
export interface OptionChange {
	values: OptionValues;
	changed: string[];
}

/** A select-all row's state, from its children's values. */
export function groupStatus(row: GroupRow, values: OptionValues): GroupStatus {
	if (row.children.length === 0) return "empty";
	const on = row.children.filter((child) => values[child.id] === true).length;
	if (on === 0) return "unchecked";
	return on === row.children.length ? "checked" : "indeterminate";
}

/** Sets every child of a select-all row to `on`, as one change. */
export function applyGroup(row: GroupRow, values: OptionValues, on: boolean): OptionChange {
	const next = { ...values };
	const changed: string[] = [];
	for (const child of row.children) {
		if ((values[child.id] === true) === on) continue;
		next[child.id] = on;
		changed.push(child.id);
	}
	return { values: changed.length ? next : values, changed };
}

export function applyValue(
	id: string,
	value: boolean | string,
	values: OptionValues
): OptionChange {
	if (values[id] === value) return { values, changed: [] };
	return { values: { ...values, [id]: value }, changed: [id] };
}

/** Puts `defaults` back over `values`, as one change. Keys `defaults` doesn't name are kept. */
export function applyReset(defaults: OptionValues, values: OptionValues): OptionChange {
	const changed = Object.keys(defaults).filter((key) => values[key] !== defaults[key]);
	return { values: changed.length ? { ...values, ...defaults } : values, changed };
}

/** The choice showing as chosen for `value`: by its value, then by its `matches`. */
export function choiceFor(
	row: { choices: OptionChoice[] },
	value: unknown
): OptionChoice | undefined {
	if (typeof value !== "string") return undefined;
	return (
		row.choices.find((c) => c.value === value) ??
		row.choices.find((c) => c.matches?.includes(value))
	);
}

/** A select's choices split into runs of consecutive choices with the same (trimmed) group. */
export function choiceRuns(
	choices: readonly OptionChoice[]
): Array<{ group: string | null; choices: OptionChoice[] }> {
	const runs: Array<{ group: string | null; choices: OptionChoice[] }> = [];
	for (const choice of choices) {
		const group = choice.group?.trim() || null;
		const last = runs[runs.length - 1];
		if (last && last.group === group) last.choices.push(choice);
		else runs.push({ group, choices: [choice] });
	}
	return runs;
}

/**
 * Saved values from before per-type Marker Clusters: a boolean at the clusters key becomes each
 * of the settings preset's `${key}:<type>` keys (a type's own saved value is kept), and the key is
 * dropped. The key is the id of the Marker Clusters group that settingsGroup made (`clusters.key`),
 * found wherever it sits among the host's groups, else `"clustered"`; pass `key` to override it. Values without one, or a preset without per-type
 * keys, come back as they were. Call it on saved values before checking them against the defaults.
 */
export function carryClustered(
	values: OptionValues,
	settings: OptionsPreset,
	key = clustersKeyOf(settings) ?? "clustered"
): OptionValues {
	const saved = values[key];
	const types = Object.keys(settings.defaults).filter((k) => k.startsWith(`${key}:`));
	if (typeof saved !== "boolean" || types.length === 0) return values;
	const next: OptionValues = { ...values };
	delete next[key];
	for (const type of types) if (!(type in values)) next[type] = saved;
	return next;
}

/** The id of settingsGroup's Marker Clusters group row, marked with `CLUSTERS_ROW`. */
function clustersKeyOf(settings: OptionsPreset): string | undefined {
	for (const group of settings.groups) {
		for (const row of group.rows) {
			if (row.kind === "group" && (row as { [CLUSTERS_ROW]?: true })[CLUSTERS_ROW]) return row.id;
		}
	}
	return undefined;
}
