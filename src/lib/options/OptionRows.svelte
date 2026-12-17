<script lang="ts">
	import type { Attachment } from "svelte/attachments";
	import Glyph from "./Glyph.svelte";
	import OptionIcon from "./OptionIcon.svelte";
	import Self from "./OptionRows.svelte";
	import { getToolbarContext } from "./toolbar-context.js";
	import type { OptionRow, OptionValues } from "./types.js";
	import {
		applyGroup,
		applyReset,
		applyValue,
		choiceFor,
		choiceRuns,
		groupStatus
	} from "./values.js";

	/** `menuId`: the group these rows are in, so a `closesMenu` radio can close it. */
	let { rows, menuId, groupLabel }: { rows: OptionRow[]; menuId: string; groupLabel?: string } =
		$props();

	const ctx = getToolbarContext();
	const ro = $derived(ctx.readonly || undefined);

	/** `indeterminate` is a DOM property with no attribute; re-runs when it changes. */
	const partly =
		(on: boolean): Attachment<HTMLInputElement> =>
		(input) => {
			input.indeterminate = on;
		};

	/** Read-only: a click on a checkbox or radio does nothing (it stays focusable and readable). */
	function guard(e: MouseEvent) {
		if (ctx.readonly) e.preventDefault();
	}

	const name = (id: string) => `${ctx.uid}-row-${id}`;

	/** The values as the rows show them (the basemap key reads what the map draws). */
	function shown(id: string): OptionValues {
		const value = ctx.valueOf(id);
		return value === undefined ? ctx.values : { ...ctx.values, [id]: value };
	}
</script>

{#each rows as row (`${row.kind}:${row.id}`)}
	{#if row.kind === "checkbox"}
		{@const on = ctx.valueOf(row.id) === true}
		<label class="mapsdk-option-row text-sm">
			<input
				type="checkbox"
				class="mapsdk-focus"
				checked={on}
				aria-disabled={ro}
				onclick={guard}
				onchange={(e) => {
					ctx.emit(applyValue(row.id, e.currentTarget.checked, shown(row.id)));
					// The host's values decide what shows; until they arrive, show what they were.
					e.currentTarget.checked = on;
				}}
			/>
			{#if row.icon}<OptionIcon icon={row.icon} />{/if}
			<span class="mapsdk-option-label">{row.label}</span>
			{#if row.children?.length}
				<span class="mapsdk-option-chevron" class:mapsdk-option-chevron-closed={!on}>
					<Glyph name="chevronDown" />
				</span>
			{/if}
		</label>
		{#if row.children?.length && on}
			<div class="mapsdk-option-children" data-under-icon={row.icon ? "" : undefined}>
				<Self rows={row.children} {menuId} {groupLabel} />
			</div>
		{/if}
	{:else if row.kind === "group"}
		{@const status = groupStatus(row, ctx.values)}
		{#if status !== "empty"}
			<!-- Open if a child is on the first time its menu opens (rows are drawn while the menu is
			     hidden, maybe before the host's values arrive); then as the person leaves it. -->
			{@const starting = status !== "unchecked"}
			<!-- Per menu: one group id may sit in two menus of a toolbar. -->
			{@const groupKey = `${menuId}:${row.id}`}
			{@const open = ctx.menus.groupOpen(groupKey, starting)}
			{@const listId = `${ctx.uid}-menu-${menuId}-row-${row.id}-list`}
			<div
				class="mapsdk-option-group"
				{@attach () => {
					if (ctx.menus.isOpen(menuId)) ctx.menus.showGroup(groupKey, starting);
				}}
			>
				<label class="mapsdk-option-row text-sm">
					<input
						type="checkbox"
						class="mapsdk-focus"
						checked={status === "checked"}
						aria-disabled={ro}
						{@attach partly(status === "indeterminate")}
						onclick={guard}
						onchange={(e) => {
							const on = status !== "checked";
							ctx.emit(applyGroup(row, ctx.values, on));
							// Turning them on shows them; turning them off leaves the list as it is.
							if (on && !ctx.readonly) ctx.menus.openGroup(groupKey);
							// The host's values decide what shows; until they arrive, show what they were.
							e.currentTarget.checked = status === "checked";
							e.currentTarget.indeterminate = status === "indeterminate";
						}}
					/>
					{#if row.icon}<OptionIcon icon={row.icon} />{/if}
					<span class="mapsdk-option-label">{row.label}</span>
				</label>
				<button
					type="button"
					class="mapsdk-option-group-toggle mapsdk-focus-inset"
					aria-expanded={open}
					aria-controls={open ? listId : undefined}
					aria-label={ctx.map.messages("mapsdk_options_group_toggle", { label: row.label })}
					onclick={(e) => {
						// Safari doesn't focus a clicked button; focus in the list it closes would fall
						// to the page.
						e.currentTarget.focus();
						ctx.menus.toggleGroup(groupKey, starting);
					}}
				>
					<span class="mapsdk-option-chevron" class:mapsdk-option-chevron-closed={!open}>
						<Glyph name="chevronDown" />
					</span>
				</button>
			</div>
			{#if open}
				<div id={listId} class="mapsdk-option-children" data-under-icon={row.icon ? "" : undefined}>
					<Self rows={row.children} {menuId} {groupLabel} />
				</div>
			{/if}
		{/if}
	{:else if row.kind === "radio"}
		{@const current = ctx.valueOf(row.id)}
		<div
			role="radiogroup"
			aria-label={row.label ?? groupLabel}
			class="mapsdk-option-radios"
			data-headed={row.label ? (row.icon ? "icon" : "text") : undefined}
		>
			{#if row.label}
				<p class="mapsdk-option-heading text-sm" aria-hidden="true">
					{#if row.icon}<OptionIcon icon={row.icon} />{/if}
					<span class="mapsdk-option-heading-text">{row.label}</span>
				</p>
			{/if}
			{#each row.choices as choice (choice.value)}
				<label class="mapsdk-option-row mapsdk-option-row-tall text-sm">
					<span class="mapsdk-option-line">
						<input
							type="radio"
							class="mapsdk-focus"
							name={name(row.id)}
							value={choice.value}
							checked={choice.value === current}
							aria-disabled={ro}
							onclick={guard}
							onchange={() => {
								ctx.emit(applyValue(row.id, choice.value, shown(row.id)));
								// Shows what the host has until its values say otherwise.
								for (const radio of document.getElementsByName(name(row.id))) {
									(radio as HTMLInputElement).checked =
										(radio as HTMLInputElement).value === current;
								}
								if (row.closesMenu && ctx.wide) ctx.menus.close(menuId);
							}}
						/>
						{#if choice.icon}<OptionIcon icon={choice.icon} />{/if}
						<span>
							{choice.label}
							{#if choice.unit}<span class="mapsdk-option-muted text-xs">({choice.unit})</span>{/if}
						</span>
					</span>
					{#if choice.help}
						<span class="mapsdk-option-help mapsdk-option-muted text-xs">{choice.help}</span>
					{/if}
				</label>
			{/each}
		</div>
	{:else if row.kind === "select"}
		{@const chosen = choiceFor(row, ctx.valueOf(row.id))?.value ?? ""}
		<div class="mapsdk-option-select" data-headed={row.icon ? "icon" : "text"}>
			<label for={name(row.id)} class="mapsdk-option-heading text-sm">
				{#if row.icon}<OptionIcon icon={row.icon} />{/if}
				<span class="mapsdk-option-heading-text">{row.label}</span>
			</label>
			<select
				id={name(row.id)}
				class="mapsdk-focus text-sm"
				value={chosen}
				aria-disabled={ro}
				onchange={(e) => {
					const picked = e.currentTarget.value;
					// Shows what the host has until the host's values say otherwise.
					e.currentTarget.value = chosen;
					ctx.emit(applyValue(row.id, picked, shown(row.id)));
				}}
			>
				{#each choiceRuns(row.choices) as run, i (i)}
					{#if run.group}
						<optgroup label={run.group}>
							{#each run.choices as choice (choice.value)}
								<option value={choice.value}>{choice.label}</option>
							{/each}
						</optgroup>
					{:else}
						{#each run.choices as choice (choice.value)}
							<option value={choice.value}>{choice.label}</option>
						{/each}
					{/if}
				{/each}
			</select>
		</div>
	{:else if row.kind === "action" || (row.kind === "reset" && ctx.defaults)}
		<div class="mapsdk-option-action">
			<button
				type="button"
				class="mapsdk-focus mapsdk-motion text-sm"
				aria-disabled={ro}
				onclick={() => {
					if (ctx.readonly) return;
					if (row.kind === "action") row.onclick();
					else if (ctx.defaults) ctx.emit(applyReset(ctx.defaults, ctx.values));
				}}
			>
				{#if row.icon}<OptionIcon icon={row.icon} />{/if}
				{row.label}
			</button>
		</div>
	{:else if row.kind === "separator"}
		<hr class="mapsdk-option-separator" />
	{/if}
{/each}

<style>
	.mapsdk-option-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem 0.375rem var(--mapsdk-option-inset, 0.75rem);
		cursor: pointer;
		white-space: nowrap;
		user-select: none;
	}

	.mapsdk-option-row:hover {
		background: var(--accent, var(--muted));
	}

	.mapsdk-option-row-tall {
		flex-direction: column;
		align-items: stretch;
		gap: 0.125rem;
	}

	.mapsdk-option-line {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.mapsdk-option-row input {
		width: 1rem;
		height: 1rem;
		flex-shrink: 0;
		margin: 0;
		accent-color: var(--primary);
	}

	.mapsdk-option-row input[aria-disabled="true"],
	.mapsdk-option-select select[aria-disabled="true"],
	.mapsdk-option-action button[aria-disabled="true"] {
		cursor: not-allowed;
	}

	.mapsdk-option-label {
		flex: 1;
	}

	.mapsdk-option-muted {
		color: var(--muted-foreground);
	}

	.mapsdk-option-help {
		padding-left: 1.5rem;
		white-space: normal;
	}

	.mapsdk-option-chevron {
		display: inline-flex;
		margin-left: 0.75rem;
		color: var(--muted-foreground);
	}

	/* A group row: its checkbox row, and the chevron button that opens its list, share one hover. */
	.mapsdk-option-group {
		display: flex;
		align-items: stretch;
	}

	.mapsdk-option-group:hover {
		background: var(--accent, var(--muted));
	}

	.mapsdk-option-group > .mapsdk-option-row {
		flex: 1;
		padding-right: 0;
	}

	.mapsdk-option-group-toggle {
		display: inline-flex;
		align-items: center;
		padding: 0 0.75rem;
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
	}

	.mapsdk-option-group-toggle .mapsdk-option-chevron {
		margin-left: 0;
	}

	.mapsdk-option-chevron-closed {
		transform: rotate(-90deg);
	}

	/* Columns, from --mapsdk-option-inset (0.75rem at the top, where a nested block's rows start
	   otherwise): a row's control at the inset, its icon 1.5rem in, its text 3.25rem in (a 1rem
	   control and a 1.25rem icon, 0.5rem gaps), or 1.5rem in with no icon. A heading has no
	   control: its icon, or its text when it has none, takes the icon column, and its choices start
	   where its text does. */
	.mapsdk-option-heading {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		padding: 0.375rem 0.75rem 0 calc(var(--mapsdk-option-inset, 0.75rem) + 1.5rem);
	}

	.mapsdk-option-radios[data-headed="text"] > .mapsdk-option-row {
		padding-left: calc(var(--mapsdk-option-inset, 0.75rem) + 1.5rem);
	}

	.mapsdk-option-radios[data-headed="icon"] > .mapsdk-option-row {
		padding-left: calc(var(--mapsdk-option-inset, 0.75rem) + 3.25rem);
	}

	/* A nested block's rows start where the parent's text starts: its inset is that, less where
	   the block begins. The block itself still reads the parent's inset: its guide line sits under
	   the parent's checkbox centre (the inset plus half of 1rem, less its 1px). The line is a
	   border outside the rows (a hovered row's background never covers it) that always takes its
	   1px, transparent without a --border, so the alignment holds either way. */
	.mapsdk-option-children {
		margin-left: calc(var(--mapsdk-option-inset, 0.75rem) + 0.5rem - 1px);
		border-left: 1px solid var(--border, transparent);
	}

	.mapsdk-option-children > :global(*) {
		--mapsdk-option-inset: 1rem;
	}

	.mapsdk-option-children[data-under-icon] > :global(*) {
		--mapsdk-option-inset: 2.75rem;
	}

	.mapsdk-option-select {
		padding-bottom: 0.375rem;
	}

	.mapsdk-option-select select {
		display: block;
		width: calc(100% - var(--mapsdk-option-inset, 0.75rem) - 2.25rem);
		margin: 0.25rem 0.75rem 0 calc(var(--mapsdk-option-inset, 0.75rem) + 1.5rem);
		padding: 0.375rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-control, var(--radius));
		background: var(--background);
		color: var(--foreground);
	}

	.mapsdk-option-select[data-headed="icon"] select {
		width: calc(100% - var(--mapsdk-option-inset, 0.75rem) - 4rem);
		margin-left: calc(var(--mapsdk-option-inset, 0.75rem) + 3.25rem);
	}

	.mapsdk-option-action {
		padding: 0.375rem 0.75rem;
	}

	.mapsdk-option-action button {
		display: flex;
		width: 100%;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-control, var(--radius));
		background: var(--background);
		color: var(--foreground);
		cursor: pointer;
	}

	.mapsdk-option-action button:hover {
		background: var(--accent, var(--muted));
	}

	.mapsdk-option-separator {
		margin: 0.25rem 0;
		border: 0;
		border-top: 1px solid var(--border);
	}
</style>
