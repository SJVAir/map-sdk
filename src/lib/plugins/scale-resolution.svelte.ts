import { untrack } from "svelte";
import type { LegendData, PluginContext } from "../core/plugin.js";
import type { Scale, ScaleRef } from "../data/scale-types.js";
import type { DataSource, DataStatus, MapFeatureProperties } from "../data/types.js";

/** For a `null` source scale: features still draw, all neutral, with no legend. */
export const NO_SCALE: Scale = {
	id: "",
	label: "",
	units: "",
	kind: "category",
	source: null,
	averaging_hours: null,
	daily_statistic: null,
	daily_statistic_label: null,
	period_statistic: null,
	period_statistic_label: null,
	levels: []
};

type ScaleInput = ScaleRef | Scale | null;
export type Resolved = Scale | "unavailable";

/** When an "unavailable" answer is asked for again: soon once, then at a steady, slow pace. */
export const FIRST_REPEAT_MS = 15_000;
export const REPEAT_MS = 60_000;

/** The dataset of a source whose scale is a `ScaleRef`; `undefined` for a literal scale or none. */
export function datasetOf(source: DataSource): string | undefined {
	const input = source.scale;
	return input !== null && !("levels" in input) ? input.dataset : undefined;
}

/** Equal for scales equal by value. */
export function scaleKey(scale: Scale): string {
	return JSON.stringify(scale);
}

function isScale(input: ScaleInput): input is Scale {
	return input !== null && "levels" in input;
}

/** The scale for `input` when it is available synchronously. */
function immediate(input: ScaleInput): Resolved | null {
	if (input === null) return NO_SCALE;
	return isScale(input) ? input : null;
}

export interface ScaleResolver {
	/** The scale for the source's current input, or null while it resolves. */
	current(): Resolved | null;
	/** The legend entry for the source's status and scale. */
	legend(): LegendData | null;
	/**
	 * Decimal places for the source's values: the metadata's display precision for a `ScaleRef`
	 * once known, else 0 on a range scale and 1 otherwise.
	 */
	precision(): number;
	/** Resolves a `ScaleRef` through the metadata provider whenever the input changes. */
	track(ctx: PluginContext, isDead: () => boolean): void;
}

/** Scale resolution shared by the plugins: abort on change, ignore late results. */
export function createScaleResolver<P extends MapFeatureProperties>(
	pluginId: string,
	layerLabel: string,
	source: DataSource<P>,
	/** Title the legend with the entry type's label from the metadata once known. */
	entryTypeTitle = false
): ScaleResolver {
	/** The scale resolved for a source scale input, from the latest setup. */
	let resolution = $state.raw<{ input: ScaleInput; scale: Resolved } | null>(null);
	/** The metadata's display precision and label for a source scale input, once known. */
	let hint = $state.raw<{
		input: ScaleInput;
		precision: number | null;
		label: string | null;
		/** The metadata had an answer; an "unavailable" one is asked for again. */
		known: boolean;
	} | null>(null);
	/** Only the change matters: a poll's fresh "ready" status asks nothing again. */
	const ready = $derived(source.status.state === "ready");

	function current(): Resolved | null {
		const input = source.scale;
		const now = immediate(input);
		if (now) return now;
		return resolution?.input === input ? resolution.scale : null;
	}

	/** Not reactive: `legend` sets it as it reads the features. */
	let everLoaded = false;

	function legend(): LegendData | null {
		const status = source.status;
		if (status.state === "error" || status.state === "unavailable") {
			return { pluginId, status };
		}
		// Nothing has loaded yet: a full scale would read as a layer with nothing on it. Once something
		// has, a reload keeps the scale, so it doesn't flash away at every new pollutant or day.
		const loading = status.state === "loading";
		if (source.features !== null) everLoaded = true;
		if (loading && !everLoaded) return { pluginId, status };
		const scale = current();
		if (scale === null) return { pluginId, status: { state: "loading" } };
		if (scale === "unavailable") {
			const unavailable: DataStatus = { state: "unavailable", reason: "scale" };
			return { pluginId, status: unavailable };
		}
		if (scale === NO_SCALE) return null;
		const input = source.scale;
		const label = hint !== null && hint.input === input && hint.label ? hint.label : null;
		const title = entryTypeTitle && label ? label : layerLabel;
		return {
			pluginId,
			title,
			units: scale.units,
			scale,
			...(loading && { loading }),
			...(input !== null && !isScale(input) && { scaleRef: input }),
			...(label && { scaleLabel: label })
		};
	}

	function precision(): number {
		if (hint !== null && hint.input === source.scale && hint.precision !== null) {
			return hint.precision;
		}
		const scale = current();
		return scale !== null && scale !== "unavailable" && scale.kind === "range" ? 0 : 1;
	}

	/**
	 * Asks for the scale input's metadata in a plugin effect, and again while it is "unavailable" (a
	 * request may only have failed): after 15 seconds, then every minute. It also asks again when the
	 * source becomes ready, so markers that come back with a retry get their scale right away.
	 */
	function trackAnswer<T>(
		ctx: PluginContext,
		isDead: () => boolean,
		known: (input: ScaleRef) => boolean,
		ask: (input: ScaleRef, signal: AbortSignal) => Promise<T | "unavailable">,
		store: (input: ScaleRef, answer: T | "unavailable") => void
	): void {
		ctx.effect(() => {
			const input = source.scale;
			if (input === null || isScale(input)) return;
			void ready;
			if (untrack(() => known(input))) return;
			const controller = new AbortController();
			const gone = () => isDead() || controller.signal.aborted;
			let timer: ReturnType<typeof setTimeout> | undefined;
			let delay = FIRST_REPEAT_MS;
			let warned = false;
			const run = () => {
				const unavailable = () => {
					store(input, "unavailable");
					timer = setTimeout(run, delay);
					delay = REPEAT_MS;
				};
				ask(input, controller.signal).then(
					(answer) => {
						if (gone()) return;
						if (answer === "unavailable") unavailable();
						else store(input, answer);
					},
					(error: unknown) => {
						if (gone()) return;
						if (!warned) {
							console.warn(`map-sdk: plugin "${pluginId}" could not read its metadata`, error);
						}
						warned = true;
						unavailable();
					}
				);
			};
			run();
			return () => {
				controller.abort();
				clearTimeout(timer);
			};
		});
	}

	function track(ctx: PluginContext, isDead: () => boolean): void {
		// For a map whose legend isn't shown yet when the data comes.
		ctx.effect(() => {
			if (source.features !== null) everLoaded = true;
		});
		// A display hint only: without an answer, the defaults stay.
		trackAnswer(
			ctx,
			isDead,
			(input) => hint?.input === input && hint.known,
			(input, signal) => ctx.metadata.entryType(input, signal),
			(input, info) => {
				if (info !== "unavailable") {
					hint = { input, precision: info.precision, label: info.label, known: true };
				} else if (hint?.input !== input) {
					hint = { input, precision: null, label: null, known: false };
				}
			}
		);
		trackAnswer(
			ctx,
			isDead,
			(input) => resolution?.input === input && resolution.scale !== "unavailable",
			(input, signal) => ctx.metadata.scale(input, signal),
			(input, scale) => {
				// The same "unavailable" again changes nothing on the map.
				if (scale === "unavailable" && current() === "unavailable") return;
				resolution = { input, scale };
			}
		);
	}

	return { current, legend, precision, track };
}
