import { SvelteMap } from "svelte/reactivity";
import type { MapContext } from "../core/create-map.svelte.js";
import {
	WEATHER_DATASET,
	WEATHER_READINGS,
	weatherEntryType,
	type WeatherReading
} from "../data/weather.js";
import type { OptionCheckbox, OptionChoice, OptionIcon, OptionValues } from "./types.js";

export interface WeatherStationsOptionsOptions {
	/** The checkbox's values key (default `weatherStations`). */
	key?: string;
	/** The reading radios' values key (default `weatherStations:reading`). */
	readingKey?: string;
	/** Host icons: the row's, and one per reading. */
	icons?: { row?: OptionIcon } & Partial<Record<WeatherReading, OptionIcon>>;
}

/** The labels the metadata has answered, per map, so two maps never share. */
interface Answers {
	labels: SvelteMap<WeatherReading, string>;
	asked: Set<WeatherReading>;
}

const answersByMap = new WeakMap<MapContext, Answers>();

function answersFor(map: MapContext): Answers {
	const known = answersByMap.get(map);
	if (known) return known;
	// Svelte doesn't track a state created inside the reading effect or derived (the host's first
	// call), so create it in a root of its own. The root holds no effects: nothing to clean up.
	const make = (): Answers => ({ labels: new SvelteMap(), asked: new Set() });
	let created: Answers | undefined;
	$effect.root(() => {
		created = make();
	});
	// A server compile never runs the root's callback: nothing is tracked there, so a plain one
	// will do.
	created ??= make();
	answersByMap.set(map, created);
	return created;
}

/**
 * The Weather Stations row for one map: a checkbox with a radio child choosing the reading the
 * stations are coloured by. Reading labels come from the map's metadata provider (the weather
 * scales' labels), falling back to messages until they arrive or when they're unavailable; wind is
 * always its message. Reads state the provider fills, so call it in a `$derived`. The answers are
 * cached per `MapContext` (a `WeakMap`), so two maps never share them and they are collected with
 * the map.
 */
export function weatherStationsOptions(
	map: MapContext,
	options: WeatherStationsOptionsOptions = {}
): { row: OptionCheckbox; defaults: OptionValues } {
	const key = options.key ?? "weatherStations";
	const readingKey = options.readingKey ?? "weatherStations:reading";
	const { labels, asked } = answersFor(map);

	const choices: OptionChoice[] = WEATHER_READINGS.map((reading) => {
		if (reading !== "wind" && !asked.has(reading)) {
			asked.add(reading);
			// Outside the caller's tracking: the answer is written after a fetch, never mid-read.
			queueMicrotask(() => {
				let p: ReturnType<typeof map.metadata.entryType> | undefined;
				try {
					p = map.metadata.entryType({
						dataset: WEATHER_DATASET,
						entryType: weatherEntryType(reading)
					});
				} catch (error) {
					console.error("map-sdk: a metadata provider method failed", error);
					asked.delete(reading);
					return;
				}
				p.then(
					(v) => {
						if (v !== "unavailable" && v.label) labels.set(reading, v.label);
					},
					() => asked.delete(reading)
				);
			});
		}
		const icon = options.icons?.[reading];
		return {
			value: reading,
			label: labels.get(reading) ?? map.messages(`mapsdk_weather_reading_${reading}`),
			...(icon && { icon })
		};
	});

	const row: OptionCheckbox = {
		kind: "checkbox",
		id: key,
		label: map.messages("mapsdk_options_weather_stations"),
		...(options.icons?.row && { icon: options.icons.row }),
		children: [{ kind: "radio", id: readingKey, choices }]
	};
	return { row, defaults: { [key]: false, [readingKey]: "temperature" } };
}
