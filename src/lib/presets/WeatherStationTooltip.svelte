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

	// A weather station's tooltip: its latest reading in a level-colored box (neutral when the
	// station is inactive or the scale is not known yet), the station's name and device, and when
	// the reading was taken. A wind reading with a direction also says where it blows from.

	interface Props {
		item: FeatureListItem;
		station: WeatherStationProperties;
		scale: Scale | null;
		messages: MessageProvider;
		format: FormatProvider;
	}

	let { item, station, scale, messages, format }: Props = $props();

	const level = $derived(item.level !== NO_LEVEL ? item.level : null);
	const number = $derived(numericValue(item.value));
	const units = $derived(scale?.units ?? item.units);
	const shown = $derived(number === null ? null : formatValue(number, item.precision, format));

	const time = $derived.by(() => {
		if (!station.timestamp || Number.isNaN(Date.parse(station.timestamp))) return null;
		const formatted = format.dateTime(station.timestamp);
		const zone = format.zoneLabel();
		return zone ? messages("mapsdk_time_with_zone", { time: formatted, zone }) : formatted;
	});

	const direction = $derived(numericValue(station.direction));
	const windFrom = $derived(
		shown !== null && direction !== null && level && level.key !== "calm"
			? messages(`mapsdk_weather_wind_from_${compassPoint(direction)}`, {
					speed: shown,
					units
				})
			: null
	);

	const asOf = $derived(time ? messages("mapsdk_weather_as_of", { time }) : null);

	const box = $derived.by(() => {
		if (!station.isActive) {
			return {
				color: null,
				value: messages("mapsdk_weather_no_recent_reading"),
				large: false,
				figure: time ? messages("mapsdk_weather_last_reading", { time }) : undefined
			};
		}
		if (shown === null) {
			return {
				color: null,
				value: messages("mapsdk_no_reading"),
				large: false,
				figure: asOf ?? undefined
			};
		}
		const params = { value: shown, units, level: level?.label ?? "" };
		let figure: string | undefined = windFrom ?? asOf ?? undefined;
		if (!windFrom && station.reading === "precipitation" && time) {
			figure = messages("mapsdk_weather_today_since_midnight", { time });
		}
		return {
			color: level?.color || null,
			value: level
				? messages("mapsdk_weather_value", params)
				: messages("mapsdk_weather_value_no_level", params),
			large: true,
			figure
		};
	});
	// With a wind line in the box, the time goes under it.
	const under = $derived(station.isActive && shown !== null && windFrom ? asOf : null);
</script>

<div class="mapsdk-weather-tip mapsdk-tooltip-wide">
	<MonitorReadingBox
		{messages}
		color={box.color}
		header={item.name}
		value={box.value}
		large={box.large}
		figure={box.figure}
		subheading={station.device}
	/>
	{#if under}
		<span>{under}</span>
	{/if}
</div>

<style>
	.mapsdk-weather-tip {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
	}
</style>
