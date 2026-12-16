import { mix } from "color2k";
import type { Snippet } from "svelte";
import type { LegendData } from "../core/plugin.js";
import type { FormatProvider } from "../data/format.js";
import type { Level, ScaleRef } from "../data/scale-types.js";
import type { DataStatus } from "../data/types.js";

export type LegendBar =
	| { kind: "gradient"; stops: Array<{ color: string; label: string; tick: string }> }
	| {
			kind: "blocks";
			blocks: Array<{ color: string; opacity: number | null; label: string; tick: string }>;
	  };

export interface LegendSection {
	pluginId: string;
	title: string;
	units: string;
	bar: LegendBar;
	/** The plugin's scale reference; sections with equal references are shown as one. */
	scaleRef?: ScaleRef;
	/** The entry type's label: a shared section's title. */
	scaleLabel?: string;
	/** The scale's own label: a shared section's title until a `scaleLabel` is known. */
	scaleName?: string;
	/** Ends with a "No data" row: a member draws features with no figure as outlines. */
	noFigure: boolean;
	/** The no-figure row's text in place of "No data". */
	noFigureLabel?: string;
	/** A unit line under the title, in place of `units` after it. */
	unitsLine?: string;
	/** Levels drawn as outlined swatches in the level's color (an outline-style layer). */
	swatch?: "outline";
	/** `false`: a blocks legend shows each level's label without its threshold text. */
	thresholds?: false;
	/** Host content at the section's foot, below "No data". */
	note?: Snippet;
}

export type LegendEntry =
	| { kind: "scale"; section: LegendSection }
	| {
			kind: "symbols";
			pluginId: string;
			title: string;
			symbols: Array<{ label: string; markup: string }>;
			unitsLine?: string;
			note?: Snippet;
	  }
	| { kind: "status"; pluginId: string; layer: string; status: DataStatus; note?: Snippet };

/** The entry for a `symbols` legend, with its units line and note when the plugin gave them. */
export function symbolsEntry(
	data: Extract<LegendData, { symbols: unknown }>
): Extract<LegendEntry, { kind: "symbols" }> {
	const { pluginId, title, symbols, unitsLine, note } = data;
	return {
		kind: "symbols",
		pluginId,
		title,
		symbols,
		...(unitsLine && { unitsLine }),
		...(note && { note })
	};
}

/** The most decimals a level bound is shown with. */
const MAX_TICK_DECIMALS = 4;

/** How many decimals a number is written with (0 for an integer), capped. */
function decimalsOf(n: number): number {
	for (let d = 0; d < MAX_TICK_DECIMALS; d++) {
		if (Math.abs(Math.round(n * 10 ** d) - n * 10 ** d) < 1e-9) return d;
	}
	return MAX_TICK_DECIMALS;
}

/** `n` rounded down to `d` decimals, tolerant of binary fractions (0.29 * 100 is 28.999…). */
function floorTo(n: number, d: number): number {
	const f = 10 ** d;
	return Math.floor(n * f + 1e-9) / f;
}

/**
 * The levels' lower bounds as tick text ("" for an unbounded one): rounded down to whole numbers
 * (PM2.5's 9.1 reads "9"), unless that makes two bounds read the same, as precipitation's 0, 0.01
 * and 0.10 would; then the fewest decimals, up to the bounds' own, that keep them apart.
 */
function boundTicks(levels: readonly Level[], format: FormatProvider): string[] {
	const mins = levels.map((level) => level.min);
	const bounded = mins.filter((min): min is number => min !== null);
	const most = Math.max(0, ...bounded.map(decimalsOf));
	let decimals = 0;
	while (
		decimals < most &&
		new Set(bounded.map((min) => floorTo(min, decimals))).size < new Set(bounded).size
	) {
		decimals++;
	}
	const options = { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
	return mins.map((min) => (min === null ? "" : format.number(floorTo(min, decimals), options)));
}

/** One legend section from a plugin's legend data; null for status-only data or no levels. */
export function legendSection(data: LegendData, format: FormatProvider): LegendSection | null {
	if (!("scale" in data)) return null;
	const { scale } = data;
	if (scale.levels.length === 0) return null;
	const ticks = scale.kind === "range" ? boundTicks(scale.levels, format) : [];
	const bar: LegendBar =
		scale.kind === "range" && data.display !== "blocks"
			? {
					kind: "gradient",
					stops: scale.levels.map((level, i) => ({
						color: level.color ?? "",
						label: level.label,
						tick: ticks[i]
					}))
				}
			: {
					kind: "blocks",
					blocks: scale.levels.map((level, i) => ({
						color: level.color ?? "",
						opacity: level.opacity,
						label: level.label,
						// A range scale's lower bound, for screen readers; categories have none.
						tick: ticks[i] ?? ""
					}))
				};
	return {
		pluginId: data.pluginId,
		title: data.title,
		units: data.units,
		bar,
		...(data.scaleRef && { scaleRef: data.scaleRef }),
		...(data.scaleLabel && { scaleLabel: data.scaleLabel }),
		...(scale.label && { scaleName: scale.label }),
		noFigure: data.noFigure === true,
		...(data.noFigureLabel?.trim() && { noFigureLabel: data.noFigureLabel.trim() }),
		...(data.unitsLine && { unitsLine: data.unitsLine }),
		...(data.note && { note: data.note }),
		...(data.swatch && { swatch: data.swatch }),
		...(data.thresholds === false && { thresholds: false as const })
	};
}

const sameRef = (a: LegendSection, b: LegendSection) =>
	a.scaleRef!.dataset === b.scaleRef!.dataset &&
	a.scaleRef!.entryType === b.scaleRef!.entryType &&
	a.swatch === b.swatch &&
	a.thresholds === b.thresholds;

/**
 * One section per shared scale reference, at its first member's place; the others close up. A
 * shared section is titled with the first member's `scaleLabel` that is set (else the scale's
 * own label, else the first title), and has the "No data" row when any member does, labeled with
 * the first member's `noFigureLabel` that is set. A section that shares with none, and status
 * and symbol entries, are kept as they are.
 */
export function shareSections(entries: LegendEntry[]): LegendEntry[] {
	const groups: LegendSection[][] = [];
	const out: Array<LegendEntry | LegendSection[]> = [];
	for (const entry of entries) {
		const ref = entry.kind === "scale" ? entry.section.scaleRef : undefined;
		const group = ref && groups.find((g) => entry.kind === "scale" && sameRef(g[0], entry.section));
		if (entry.kind !== "scale" || !ref) out.push(entry);
		else if (group) group.push(entry.section);
		else {
			const created = [entry.section];
			groups.push(created);
			out.push(created);
		}
	}
	return out.map((item): LegendEntry => {
		if (!Array.isArray(item)) return item;
		const [first] = item;
		if (item.length === 1) return { kind: "scale", section: first };
		// The scale's own label stands in until the metadata's arrives, so the title doesn't flip.
		const title = item.find((s) => s.scaleLabel)?.scaleLabel ?? (first.scaleName || first.title);
		const noFigure = item.some((s) => s.noFigure);
		const noFigureLabel = item.find((s) => s.noFigureLabel)?.noFigureLabel;
		const unitsLine = item.find((s) => s.unitsLine)?.unitsLine;
		const note = item.find((s) => s.note)?.note;
		return {
			kind: "scale",
			section: {
				...first,
				title,
				noFigure,
				...(noFigureLabel && { noFigureLabel }),
				...(unitsLine && { unitsLine }),
				...(note && { note })
			}
		};
	});
}

/**
 * How a translucent fill looks over the page background (`background` is the computed
 * `--background`, in a form color2k parses). An empty color or no opacity returns the color.
 */
export function swatchOverBackground(
	color: string,
	opacity: number | null,
	background: string
): string {
	if (!color || opacity === null) return color;
	return mix(background, color, opacity);
}
