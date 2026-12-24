/* eslint-disable svelte/prefer-svelte-reactivity -- derived sets only dedupe; never mutated */
import { onDestroy, untrack } from "svelte";
import type { MapContext } from "../core/create-map.svelte.js";
import type { PluginCredit } from "../core/plugin.js";

/** An unavailable attribution is tried again on a later moveend, at most once a minute. */
const RETRY_MS = 60_000;

/**
 * The credits of the map's plugins, each text once: every dataset they declare, as its credit
 * arrives from the metadata provider, and the plugins' own (`MapPlugin.credit`). The attribution
 * control orders them itself. Call during a component's initialization: the fetching runs in an effect
 * and stops with the component.
 */
export function createDataCredits(map: MapContext): { readonly list: PluginCredit[] } {
	const datasets = $derived([
		...new Set(map.plugins.flatMap((plugin) => (plugin.dataset ? [plugin.dataset] : [])))
	]);
	let fetched = $state.raw<Record<string, string>>({});
	const list = $derived.by(() => {
		const byText = new Map<string, PluginCredit>();
		for (const dataset of datasets) {
			const text = fetched[dataset];
			if (text) byText.set(text, { text });
		}
		for (const { credit } of map.plugins) {
			// The first with a text keeps its place, but a link from a later one isn't lost.
			if (credit?.text && !byText.get(credit.text)?.url) byText.set(credit.text, credit);
		}
		return [...byText.values()];
	});

	const controller = new AbortController();
	onDestroy(() => controller.abort());
	// Plain collections: bookkeeping, never rendered.
	const inflight = new Set<string>();
	const failedAt = new Map<string, number>();

	$effect(() => {
		void map.bounds;
		const wanted = datasets;
		untrack(() => {
			for (const dataset of wanted) {
				if (fetched[dataset] || inflight.has(dataset)) continue;
				const failed = failedAt.get(dataset);
				if (failed !== undefined && Date.now() - failed < RETRY_MS) continue;
				inflight.add(dataset);
				map.metadata.attribution(dataset, controller.signal).then(
					(text) => {
						inflight.delete(dataset);
						if (controller.signal.aborted) return;
						if (text === "unavailable") failedAt.set(dataset, Date.now());
						else fetched = { ...fetched, [dataset]: text };
					},
					() => {
						inflight.delete(dataset);
						failedAt.set(dataset, Date.now());
					}
				);
			}
		});
	});

	return {
		get list() {
			return list;
		}
	};
}
