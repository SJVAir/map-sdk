<script lang="ts">
	import "../ui/controls.css";
	import { methaneLinkUrl, type MethaneMeta } from "@sjvair/sdk";
	import { calendarDateOf, type FormatProvider } from "../data/format.js";
	import type { MessageProvider } from "../data/messages.js";
	import type { MethanePlumeProperties } from "../data/methane.js";
	import { httpUrl } from "../ui/http-url.js";

	// A methane source's card: on hover, in the map's pinned card, and in a host's own popup, so it
	// reads no context. The newest plume's figures and the source's are kept in two named groups:
	// they are different rates, and easy to mistake for each other.

	interface Props {
		source: MethanePlumeProperties;
		/** The store's `meta`: the credit and the explorer's address. */
		meta: MethaneMeta | null;
		messages: MessageProvider;
		format: FormatProvider;
		/** Shows the links. Only where the card can be clicked: a hover card can't be reached. */
		link?: boolean;
	}

	let { source, meta, messages, format, link = false }: Props = $props();

	/** Before the link's arrow, where whitespace in the markup would be trimmed. */
	const SPACE = " ";
	const uid = $props.id();
	const sector = $derived(source.sector?.trim());
	const county = $derived(source.county?.trim());

	const explorer = $derived.by(() => {
		if (!link || !meta) return null;
		try {
			return httpUrl(methaneLinkUrl(meta, "source_area", { lat: source.lat, lng: source.lng }));
		} catch {
			// A server without this link: the card stands without it.
			return null;
		}
	});
	const credit = $derived(meta?.attribution?.text || messages("mapsdk_methane_credit"));
	const creditUrl = $derived(link ? httpUrl(meta?.attribution?.url) : null);
</script>

<div class="mapsdk-methane-card mapsdk-tooltip-wide">
	<span class="mapsdk-methane-title text-base"
		>{sector
			? messages("mapsdk_methane_title", { sector })
			: messages("mapsdk_methane_title_no_sector")}</span
	>
	{#if county}<span class="mapsdk-methane-muted text-xs">{county}</span>{/if}

	<div class="mapsdk-methane-group text-xs" role="group" aria-labelledby="{uid}-newest">
		<div class="mapsdk-methane-row">
			<span id="{uid}-newest" class="mapsdk-methane-heading"
				>{messages("mapsdk_methane_newest")}</span
			>
			<span class="mapsdk-methane-value">{calendarDateOf(format, source.plume.date)}</span>
		</div>
		{#if source.plume.rate_text}
			<dl class="mapsdk-methane-row">
				<dt>{messages("mapsdk_methane_rate")}</dt>
				<dd class="mapsdk-methane-value">{source.plume.rate_text}</dd>
			</dl>
		{/if}
	</div>

	<div class="mapsdk-methane-group text-xs" role="group" aria-labelledby="{uid}-all">
		<span id="{uid}-all" class="mapsdk-methane-heading">{messages("mapsdk_methane_all")}</span>
		{#if source.rate_text}
			<dl class="mapsdk-methane-row">
				<dt>{messages("mapsdk_methane_average")}</dt>
				<dd class="mapsdk-methane-value">{source.rate_text}</dd>
			</dl>
		{/if}
		<dl class="mapsdk-methane-row">
			<dt>{messages("mapsdk_methane_detected")}</dt>
			<dd class="mapsdk-methane-value">
				{messages("mapsdk_methane_days", {
					seen: format.number(source.det),
					observed: format.number(source.obs)
				})}
			</dd>
		</dl>
		{#if source.rate_text}
			<p class="mapsdk-methane-muted">{messages("mapsdk_methane_average_help")}</p>
		{/if}
	</div>

	<div class="mapsdk-methane-foot text-xs">
		{#if explorer}
			<a
				class="mapsdk-focus"
				href={explorer}
				title={messages("mapsdk_methane_link_title")}
				target="_blank"
				rel="noopener noreferrer"
				>{messages("mapsdk_methane_link")}<span aria-hidden="true">{SPACE}→</span></a
			>
		{/if}
		{#if creditUrl}
			<a
				class="mapsdk-focus mapsdk-methane-muted"
				href={creditUrl}
				target="_blank"
				rel="noopener noreferrer">{credit}</a
			>
		{:else}
			<span class="mapsdk-methane-muted">{credit}</span>
		{/if}
	</div>
</div>

<style>
	.mapsdk-methane-card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		/* Phone-sized: the card never scrolls. */
		max-width: 20rem;
	}

	.mapsdk-methane-title {
		font-weight: 700;
		line-height: 1.25;
	}

	.mapsdk-methane-muted,
	.mapsdk-methane-row dt {
		color: var(--muted-foreground);
	}

	.mapsdk-methane-group {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		margin-top: 0.375rem;
	}

	.mapsdk-methane-row {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		margin: 0;
	}

	.mapsdk-methane-row dt {
		padding-left: 0.75rem;
	}

	.mapsdk-methane-row dd {
		margin: 0;
	}

	.mapsdk-methane-heading {
		font-weight: 600;
	}

	.mapsdk-methane-value {
		font-weight: 500;
		text-align: right;
	}

	.mapsdk-methane-group p {
		margin: 0.125rem 0 0;
	}

	.mapsdk-methane-foot {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		margin-top: 0.375rem;
	}

	/* In the card's text color, underlined, so it reads on whatever the host's popup sets. */
	.mapsdk-methane-foot a {
		text-decoration: underline;
	}

	.mapsdk-methane-foot a:not(.mapsdk-methane-muted) {
		color: inherit;
	}
</style>
