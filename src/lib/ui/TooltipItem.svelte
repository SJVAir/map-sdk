<script lang="ts">
	import type { FormatProvider } from "../data/format.js";
	import type { MessageProvider } from "../data/messages.js";
	import type { FeatureListItem } from "../core/plugin.js";
	import { NO_LEVEL } from "../data/scale.js";
	import { levelText, shownReading } from "./feature-list.js";
	import { levelChip } from "./level-chip.js";

	// The generic tooltip body under a feature's name: its value and a chip with its level. Shared
	// by MapTooltip and by plugins that show it for features they don't list.

	interface Props {
		item: FeatureListItem;
		messages: MessageProvider;
		format: FormatProvider;
	}

	let { item, messages, format }: Props = $props();

	// A level with an empty color shows its label on the neutral chip.
	const level = $derived(item.level !== NO_LEVEL ? item.level : null);
	// The level's label, else the item's detail (plain text, no chip), else "No level". A
	// no-figure item's detail goes under its chip.
	const levelPlace = $derived(levelText(item, messages));
	const chipColors = $derived.by(() => {
		const chip = levelChip(level?.color);
		return chip ? `background:${chip.background};color:${chip.text}` : "";
	});
	// A category reading shows only its level chip: its value is the level's code.
	const reading = $derived(shownReading(item, format));
</script>

{#if levelPlace.kind !== "omit"}
	<div class="mapsdk-tooltip-item">
		{#if reading !== null}
			<div class="mapsdk-tooltip-value">
				{reading.value}{#if reading.units}&nbsp;{reading.units}{/if}
			</div>
		{/if}
		{#if levelPlace.kind === "detail"}
			<span class="mapsdk-tooltip-detail text-xs">{levelPlace.text}</span>
		{:else}
			<span class="mapsdk-tooltip-chip text-xs" class:neutral={!chipColors} style={chipColors}>
				{levelPlace.text}
			</span>
			{#if levelPlace.detail}
				<span class="mapsdk-tooltip-detail text-xs">{levelPlace.detail}</span>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.mapsdk-tooltip-item {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
	}

	.mapsdk-tooltip-chip {
		padding: 0.0625rem 0.5rem;
		border: var(--swatch-outline-width, 1px) solid
			var(--swatch-outline-color, color-mix(in srgb, var(--foreground) 75%, var(--background)));
		border-radius: 999px;
	}

	.mapsdk-tooltip-chip.neutral {
		background: var(--muted);
		color: var(--muted-foreground);
	}
</style>
