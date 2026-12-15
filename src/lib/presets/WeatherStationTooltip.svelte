<script lang="ts">
	import { formatValue } from "../ui/value-format.js";
	import type { FeatureListItem } from "../core/plugin.js";
	import type { FormatProvider } from "../data/format.js";
	import type { MessageProvider } from "../data/messages.js";
	import { NO_LEVEL, numericValue } from "../data/scale.js";
	import type { Scale } from "../data/scale-types.js";
	import type { WeatherStationProperties } from "../data/types.js";
	import MonitorReadingBox from "./MonitorReadingBox.svelte";
	import { compassPoint } from "./wind-direction.js";

	// A weather station's tooltip, laid out as MonitorTooltip is: the reading's name, value and
	// units in a level-colored box (neutral when the station is inactive or the scale is not known
	// yet), beside when it was taken, the station's name, the level, and how long ago. Wind with a
	// direction says where it blows from; precipitation, a day's total, says since midnight.

	interface Props {
		item: FeatureListItem;
		station: WeatherStationProperties;
		scale: Scale | null;
		messages: MessageProvider;
		format: FormatProvider;
	}

	let { item, station, scale, messages, format }: Props = $props();

	/** Readings whose markers show whole numbers. */
	const WHOLE: ReadonlySet<string> = new Set(["temperature", "dewpoint", "humidity"]);

	const level = $derived(item.level !== NO_LEVEL ? item.level : null);
	const number = $derived(numericValue(item.value));
	const units = $derived(scale?.units ?? item.units);
	// Temperature, dew point and humidity read as their markers do: whole numbers (never "-0").
	const shown = $derived.by(() => {
		if (number === null) return null;
		if (WHOLE.has(station.reading)) return formatValue(Math.round(number) || 0, 0, format);
		return formatValue(number, item.precision, format);
	});
	const current = $derived(station.isActive && shown !== null);

	const time = $derived.by(() => {
		if (!station.timestamp || Number.isNaN(Date.parse(station.timestamp))) return null;
		const formatted = format.dateTime(station.timestamp);
		const zone = format.zoneLabel();
		return {
			at: zone ? messages("mapsdk_time_with_zone", { time: formatted, zone }) : formatted,
			ago: messages("mapsdk_monitor_updated", { when: format.relativeTime(station.timestamp) })
		};
	});

	const value = $derived.by(() => {
		if (!station.isActive) return messages("mapsdk_weather_no_recent_reading");
		if (shown === null) return messages("mapsdk_no_reading");
		return messages("mapsdk_weather_value", { value: shown, units });
	});

	const direction = $derived(numericValue(station.direction));
	/** Under the level: where the wind blows from, or that a precipitation total is today's. */
	const note = $derived.by(() => {
		if (!current) return null;
		if (station.reading === "wind") {
			return direction !== null && level && level.key !== "calm"
				? messages(`mapsdk_weather_wind_from_${compassPoint(direction)}`)
				: null;
		}
		return station.reading === "precipitation" ? messages("mapsdk_weather_since_midnight") : null;
	});
</script>

<div class="mapsdk-weather-tip mapsdk-tooltip-wide">
	<MonitorReadingBox
		{messages}
		color={current ? level?.color || null : null}
		header={messages(`mapsdk_weather_reading_${station.reading}`)}
		{value}
		large={current}
	/>
	<div class="mapsdk-weather-detail">
		{#if time}
			<span>{time.at}</span>
		{/if}
		<span class="mapsdk-weather-name text-lg">{item.name}</span>
		{#if current && level}
			<span>{level.label}</span>
		{/if}
		{#if note}
			<span>{note}</span>
		{/if}
		{#if time}
			<span class="mapsdk-weather-ago text-base">{time.ago}</span>
		{/if}
	</div>
</div>

<style>
	.mapsdk-weather-tip {
		display: flex;
		gap: 0.5rem;
	}

	.mapsdk-weather-name {
		font-weight: 700;
		text-decoration: underline;
	}

	.mapsdk-weather-ago {
		margin-top: auto;
	}

	.mapsdk-weather-detail {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
</style>
