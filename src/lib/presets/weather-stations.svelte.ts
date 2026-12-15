import { createRawSnippet, type Snippet } from "svelte";
import type { LegendData, MapPlugin, PluginContext } from "../core/plugin.js";
import { defaultMessages, type MessageKey, type MessageProvider } from "../data/messages.js";
import type { MetadataProvider } from "../data/metadata.js";
import { levelFor, NO_LEVEL } from "../data/scale.js";
import type { Scale } from "../data/scale-types.js";
import type { DataSource, WeatherStationProperties } from "../data/types.js";
import type { WeatherReading } from "../data/weather.js";
import { circle, strokeFor } from "../plugins/icons.js";
import { pointsPlugin, type PointsTooltipEnv } from "../plugins/points.svelte.js";
import { formatValue } from "../ui/value-format.js";
import { componentSnippet, MONITOR_INACTIVE_COLOR } from "./monitors.js";
import WeatherStationTooltip from "./WeatherStationTooltip.svelte";

export interface WeatherStationsPluginOptions {
	/** Default "weather-stations". */
	id?: string;
	/** The stations with the chosen reading's values, e.g. the weather stations store's. */
	source: DataSource<WeatherStationProperties>;
	/** Already-translated layer name for the list and summary, and the legend until it loads. */
	layerLabel: string;
}

const ICON_SIZE = 30;
const BORDER_WIDTH = 2;
/** Where an arrow's number sits: beside it, in ems, so the arrow stays readable. */
const BESIDE_ARROW: [number, number] = [1.6, 0];

/** The marker readings with their own text key (wind's text is the number alone). */
const MARKER_KEYS: Partial<Record<WeatherReading, MessageKey>> = {
	temperature: "mapsdk_weather_marker_temperature",
	dewpoint: "mapsdk_weather_marker_dewpoint",
	humidity: "mapsdk_weather_marker_humidity",
	precipitation: "mapsdk_weather_marker_precipitation"
};

/** The entry types the dataset's siting note can apply to. */
const SITED = new Set(["temperature", "humidity", "dewpoint"]);

/** A north-pointing arrow filled with `color`; rotated to the way the wind blows. */
function arrow(color: string): string {
	return `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 2 L20 21 L12 16.5 L4 21 Z" fill="${color}" stroke="${strokeFor(color)}" stroke-width="${BORDER_WIDTH}" stroke-linejoin="round"/>
  </svg>`;
}

/**
 * The legend section's note for an entry type: which way the wind arrows point for wind speed,
 * the dataset's siting note for temperature, humidity and dew point, else none.
 */
export function weatherLegendNote(
	entryType: string,
	messages: MessageProvider,
	sitingNote: string | null
): string | null {
	if (entryType === "windspeed") return messages("mapsdk_weather_legend_wind_note");
	if (SITED.has(entryType)) return sitingNote;
	return null;
}

/** A legend note: plain text, never markup. */
function textSnippet(text: string): Snippet {
	return createRawSnippet(() => ({
		render: () => "<p></p>",
		setup(element) {
			element.textContent = text;
		}
	}));
}

/** The marker's text for a reading: whole numbers (never "−0"), precipitation at its precision. */
function markerText(value: number, env: PointsTooltipEnv, props: WeatherStationProperties): string {
	const key = MARKER_KEYS[props.reading];
	if (props.reading === "precipitation" && key) {
		return env.messages(key, { value: formatValue(value, env.precision, env.format) });
	}
	const whole = formatValue(Math.round(value) || 0, 0, env.format);
	return key ? env.messages(key, { value: whole }) : whole;
}

/** An arrow for a wind reading with a direction whose level is known and not calm. */
function isArrow(props: WeatherStationProperties, scale: Scale | null): boolean {
	if (props.reading !== "wind" || typeof props.direction !== "number" || !scale) return false;
	const level = levelFor(props.value, scale);
	return level !== NO_LEVEL && level.key !== "calm";
}

/**
 * Weather stations, coloured by the chosen reading's level: a round marker with the value on it,
 * or for wind with a direction an arrow pointing the way the wind blows with the speed beside it.
 * Inactive stations are drawn in the inactive monitors' gray, unlabelled. Not selectable and
 * never clustered. The legend shows the scale's levels as blocks with the wind note or the
 * dataset's siting note, and a weather server that can't serve the data reads as such.
 */
export function weatherStationsPlugin(options: WeatherStationsPluginOptions): MapPlugin {
	const pluginId = options.id ?? "weather-stations";
	const { source } = options;

	/** Each drawn station's category, for `beside` (which has no scale): set by `category`. */
	const categories = new WeakMap<WeatherStationProperties, string>();
	/** The dataset's note per entry type once asked: null when none applies. */
	let notes = $state.raw<Readonly<Record<string, string | null>>>({});
	/** The running setup's messages; the defaults before setup. */
	let messages = $state.raw<MessageProvider>(defaultMessages);

	const plugin = pointsPlugin<WeatherStationProperties>({
		id: pluginId,
		source,
		layerLabel: options.layerLabel,
		selectable: false,
		tooltipShowsName: true,
		marksPlaces: true,
		tooltipOnTouch: true,
		legendDisplay: "blocks",
		legendTitle: "entry-type",
		icon: {
			category(props, scale) {
				const category = isArrow(props, scale) ? "arrow" : "round";
				categories.set(props, category);
				return category;
			},
			draw: (category, color) =>
				category === "arrow" ? arrow(color) : circle(color, BORDER_WIDTH),
			size: ICON_SIZE,
			muted: (props) => !props.isActive,
			mutedColor: MONITOR_INACTIVE_COLOR
		},
		rotate: { property: "direction", offset: 180 },
		label: {
			property: "value",
			format: markerText,
			beside: (props) => (categories.get(props) === "arrow" ? BESIDE_ARROW : null)
		},
		tooltip: (item, props, env) =>
			componentSnippet(WeatherStationTooltip, {
				item,
				station: props,
				scale: env.scale,
				messages: env.messages,
				format: env.format
			})
	});

	/** One note snippet per text, so a re-read legend hands back the same snippet. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, not reactive
	const noteSnippets = new Map<string, Snippet>();
	function noteFor(text: string): Snippet {
		let snippet = noteSnippets.get(text);
		if (!snippet) noteSnippets.set(text, (snippet = textSnippet(text)));
		return snippet;
	}

	const legend = plugin.legend!;
	plugin.legend = (): LegendData | null => {
		const data = legend();
		if (!data) return data;
		if ("status" in data) {
			if (data.status.state !== "unavailable") return data;
			const message = data.status.message ?? messages("mapsdk_weather_unavailable");
			return { ...data, status: { ...data.status, message } };
		}
		if (!("scale" in data) || !data.scaleRef) return data;
		const entryType = data.scaleRef.entryType;
		const text = weatherLegendNote(entryType, messages, notes[entryType] ?? null);
		return text ? { ...data, note: noteFor(text) } : data;
	};

	const setup = plugin.setup;
	plugin.setup = (ctx: PluginContext) => {
		messages = ctx.messages;
		const { metadata } = ctx;
		ctx.effect(() => {
			const ref = source.scale;
			if (!ref || "levels" in ref || !metadata.datasetNote) return;
			const { dataset, entryType } = ref;
			const controller = new AbortController();
			void askNote(metadata, dataset, entryType, controller.signal);
			return () => controller.abort();
		});
		return setup(ctx);
	};

	async function askNote(
		metadata: MetadataProvider,
		dataset: string,
		entryType: string,
		signal: AbortSignal
	): Promise<void> {
		try {
			const note = await metadata.datasetNote!(dataset, entryType, signal);
			if (signal.aborted) return;
			notes = { ...notes, [entryType]: note === "unavailable" || !note.trim() ? null : note };
		} catch {
			// An abort or a failed provider: no note.
		}
	}

	return plugin;
}
