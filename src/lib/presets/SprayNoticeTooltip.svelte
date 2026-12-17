<script lang="ts">
	import { shortDateOf, shortDateTimeOf, type FormatProvider } from "../data/format.js";
	import type { MessageProvider } from "../data/messages.js";
	import { levelFor, NO_LEVEL } from "../data/scale.js";
	import type { Scale } from "../data/scale-types.js";
	import type {
		SprayNotice,
		SprayNoticeGroupProperties,
		SprayNoticesMeta
	} from "../data/spray-notices.js";
	import { chemicalName, methodLabel, summarize } from "./spray-summary.js";

	// A section's spray notices card, shown on hover and on a tap (it follows the pointer, so it
	// can't scroll or take focus). A header chip (the level's swatch and label, or the count), the
	// county, and the section, said to be the square mile and not the field. One notice: its tag
	// and a label/value list. Several: a compact row each (products left out), at most five, then
	// one summary line for the rest. The foot: the server's whole explainer (its "a plan, not
	// proof" caveat is not in the first sentence) and the source. Kept short: the frame clips
	// anything taller than the map.

	interface Props {
		group: SprayNoticeGroupProperties;
		/** The resolved scale: the swatch's color, the level label, and the source's name. */
		scale: Scale | null;
		meta: SprayNoticesMeta | null;
		messages: MessageProvider;
		format: FormatProvider;
	}

	let { group, scale, meta, messages, format }: Props = $props();

	type Chemical = { name: string; concern: boolean };

	/** A space between inline tags, where whitespace in the markup would also open a gap. */
	const SPACE = " ";
	/** The summary template's placeholder for the chemicals' markup. */
	const CHEMICALS = "{chemicals}";

	const level = $derived.by(() => {
		if (!scale) return null;
		const found = levelFor(group.value, scale);
		return found !== NO_LEVEL ? found : null;
	});
	const notices = $derived(group.notices);
	const single = $derived(notices.length === 1 ? notices[0] : null);
	const methods = $derived(meta?.methods ?? {});

	const chip = $derived(
		single && level?.label
			? level.label
			: messages("mapsdk_spray_notice_count", { count: notices.length })
	);
	const title = $derived(group.county?.trim() || messages("mapsdk_spray_no_county"));
	const where = $derived(
		group.section?.trim()
			? messages("mapsdk_spray_section", { section: group.section.trim() })
			: messages("mapsdk_spray_no_section")
	);
	const summary = $derived(single ? null : summarize(notices, methods));
	const separator = $derived(messages("mapsdk_spray_list_separator"));
	const ofConcern = $derived(messages("mapsdk_spray_of_concern"));

	/** The server's explainer, whole. */
	const explainer = $derived(meta?.explainer?.summary.trim() || null);
	const source = $derived(
		scale?.source?.name ? messages("mapsdk_spray_source", { source: scale.source.name }) : null
	);

	const tag = (notice: SprayNotice) =>
		messages(notice.state === "open" ? "mapsdk_spray_open" : "mapsdk_spray_upcoming");

	/** A short date and time ("Wed Dec 16, 7:00 am"), with "PT" off a Pacific device. */
	function when(value: string): string {
		const formatted = shortDateTimeOf(format, value);
		const zone = format.zoneLabel();
		return zone ? messages("mapsdk_time_with_zone", { time: formatted, zone }) : formatted;
	}

	/** "23.48 Acres", or null with no amount. */
	function amount(notice: SprayNotice): string | null {
		if (typeof notice.treated_amount !== "number") return null;
		const value = format.number(notice.treated_amount);
		const units = notice.treated_units.trim();
		return units ? messages("mapsdk_spray_amount", { amount: value, units }) : value;
	}

	function rowDetail(notice: SprayNotice): string {
		const method = methodLabel(notice, methods);
		const treated = amount(notice);
		return treated ? messages("mapsdk_spray_row_detail", { method, amount: treated }) : method;
	}

	/** A row's second line, split where the translated template places the chemicals. */
	function rowParts(notice: SprayNotice): string[] {
		const detail = rowDetail(notice);
		if (notice.chemicals.length === 0) return [detail];
		return messages("mapsdk_spray_row_chemicals", { detail, chemicals: CHEMICALS }).split(
			CHEMICALS
		);
	}

	const chemicalsOf = (notice: SprayNotice): Chemical[] =>
		notice.chemicals.map((c) => ({ name: chemicalName(c), concern: c.is_of_concern }));

	const restLine = $derived.by(() => {
		const rest = summary?.rest;
		if (!rest) return null;
		const first = shortDateOf(format, rest.first);
		const last = shortDateOf(format, rest.last);
		const dates = first === last ? first : messages("mapsdk_spray_date_range", { first, last });
		const counts = rest.methods
			.map(({ label, count }) => messages("mapsdk_spray_summary_method", { count, method: label }))
			.join(separator);
		const params = { count: rest.count, dates, methods: counts };
		if (rest.chemicals.length === 0) {
			return { parts: [messages("mapsdk_spray_summary_no_chemicals", params)], chemicals: [] };
		}
		// The translated template places the chemicals: split on the placeholder (passed through
		// as itself, so any provider keeps it) and put the list's markup there.
		const text = messages("mapsdk_spray_summary", { ...params, chemicals: CHEMICALS });
		return { parts: text.split(CHEMICALS), chemicals: rest.chemicals };
	});
</script>

<!-- A chemical list; "of concern" visible (`spelled`) or for screen readers beside the glyph.
     No whitespace between the tags: it would show as gaps before the separators. -->
{#snippet chemicalList(chemicals: Chemical[], spelled: boolean)}
	{#each chemicals as chemical, i (i)}{#if i > 0}{separator}{/if}<span class="mapsdk-spray-chemical"
			>{chemical.name}{#if chemical.concern}{SPACE}<span class="mapsdk-spray-concern"
					><span aria-hidden="true">⚠</span>{#if spelled}{` ${ofConcern}`}{:else}<span
							class="sr-only">{` ${ofConcern}`}</span
						>{/if}</span
				>{/if}</span
		>{/each}
{/snippet}

<!-- A section left with no notices shows nothing (the store drops such groups). -->
{#if notices.length > 0}
	<div class="mapsdk-spray-tip mapsdk-tooltip-wide">
		<span class="mapsdk-spray-chip text-xs">
			<span
				class="mapsdk-spray-swatch"
				class:neutral={!level?.color}
				style:background={level?.color || null}
				aria-hidden="true"
			></span>
			{chip}
			{#if single}
				<!-- One notice's tag shares the header row, to keep the card short. -->
				<span class="mapsdk-spray-tag text-xs" class:open={single.state === "open"}
					>{tag(single)}</span
				>
			{/if}
		</span>
		<span class="mapsdk-spray-title text-lg">{title}</span>
		<span class="mapsdk-spray-where text-xs">{where}</span>

		{#if single}
			<dl class="mapsdk-spray-facts text-xs">
				<dt>{messages("mapsdk_spray_scheduled")}</dt>
				<dd>{when(single.scheduled_application)}</dd>
				<dt>{messages("mapsdk_spray_through")}</dt>
				<dd>{when(single.scheduled_end)}</dd>
				<dt>{messages("mapsdk_spray_method")}</dt>
				<dd>{methodLabel(single, methods)}</dd>
				<dt>{messages("mapsdk_spray_treated")}</dt>
				<dd>{amount(single) ?? messages("mapsdk_spray_not_given")}</dd>
				<dt>{messages("mapsdk_spray_products", { count: single.products.length })}</dt>
				<dd>
					{single.products.length
						? single.products.map((p) => p.name).join(separator)
						: messages("mapsdk_spray_none_listed")}
				</dd>
				<dt>{messages("mapsdk_spray_chemicals", { count: single.chemicals.length })}</dt>
				<dd>
					{#if single.chemicals.length}
						{@render chemicalList(chemicalsOf(single), true)}
					{:else}
						{messages("mapsdk_spray_none_listed")}
					{/if}
				</dd>
			</dl>
		{:else if summary}
			<ul class="mapsdk-spray-rows text-sm">
				{#each summary.rows as notice (notice.id)}
					<li class="mapsdk-spray-row">
						<span class="mapsdk-spray-row-head">
							<strong>{shortDateTimeOf(format, notice.scheduled_application)}</strong>
							<span class="mapsdk-spray-tag text-xs" class:open={notice.state === "open"}
								>{tag(notice)}</span
							>
						</span>
						<span class="text-xs">
							{#each rowParts(notice) as part, i (i)}{#if i > 0}{@render chemicalList(
										chemicalsOf(notice),
										false
									)}{/if}{part}{/each}
						</span>
					</li>
				{/each}
			</ul>
			{#if restLine}
				<p class="mapsdk-spray-rest text-xs">
					{#each restLine.parts as part, i (i)}{#if i > 0}{@render chemicalList(
								restLine.chemicals,
								false
							)}{/if}{part}{/each}
				</p>
			{/if}
		{/if}

		{#if explainer || source}
			<div class="mapsdk-spray-foot text-xs">
				{#if explainer}<p>{explainer}</p>{/if}
				{#if source}<p>{source}</p>{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.mapsdk-spray-tip {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		/* Phone-sized: the card never scrolls. */
		max-width: 20rem;
	}

	.mapsdk-spray-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		font-weight: 600;
	}

	.mapsdk-spray-swatch {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 0.1875rem;
		border: var(--swatch-outline-width, 1px) solid
			var(--swatch-outline-color, color-mix(in srgb, var(--foreground) 75%, var(--background)));
	}

	.mapsdk-spray-swatch.neutral {
		background: var(--muted);
	}

	.mapsdk-spray-title {
		font-weight: 700;
		line-height: 1.25;
	}

	.mapsdk-spray-where,
	.mapsdk-spray-foot {
		color: var(--muted-foreground);
	}

	.mapsdk-spray-tag {
		padding: 0 0.375rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--muted);
		color: var(--muted-foreground);
		font-weight: 600;
		white-space: nowrap;
	}

	.mapsdk-spray-tag.open {
		border-color: var(--foreground);
		background: var(--background);
		color: var(--foreground);
	}

	.mapsdk-spray-facts {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0 0.5rem;
		margin: 0.125rem 0 0;
	}

	.mapsdk-spray-facts dt {
		color: var(--muted-foreground);
	}

	.mapsdk-spray-facts dd {
		margin: 0;
		font-weight: 500;
	}

	.mapsdk-spray-rows {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		margin: 0.125rem 0 0;
		padding: 0;
		list-style: none;
	}

	.mapsdk-spray-row {
		display: flex;
		flex-direction: column;
	}

	.mapsdk-spray-row-head {
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.mapsdk-spray-concern {
		font-weight: 600;
	}

	.mapsdk-spray-rest {
		margin: 0;
	}

	.mapsdk-spray-foot {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		margin-top: 0.125rem;
	}

	.mapsdk-spray-foot p {
		margin: 0;
	}
</style>
