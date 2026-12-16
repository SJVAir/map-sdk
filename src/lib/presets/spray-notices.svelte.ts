import { createRawSnippet, type Snippet } from "svelte";
import type { ExpressionSpecification } from "@maptiler/sdk";
import type { FeatureCollection, Geometry } from "geojson";
import type { LegendData, MapPlugin, PluginContext } from "../core/plugin.js";
import { defaultMessages, type MessageProvider } from "../data/messages.js";
import type { SprayNoticeGroupProperties, SprayNoticesMeta } from "../data/spray-notices.js";
import type { DataSource, DataStatus } from "../data/types.js";
import { CLUSTERED, type ClusterLayers } from "../plugins/points-clusters.js";
import { pointsPlugin } from "../plugins/points.svelte.js";
import { levelChip } from "../ui/level-chip.js";
import { CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, componentSnippet } from "./monitors.js";
import { inBox } from "./school-icons.js";
import {
	SPRAY_BADGE_SIZE,
	SPRAY_ICON_BOX,
	sprayBadge,
	sprayBadgeMarkup,
	sprayBubble
} from "./spray-icons.js";
import SprayNoticeClusterTooltip from "./SprayNoticeClusterTooltip.svelte";
import SprayNoticeTooltip from "./SprayNoticeTooltip.svelte";

export interface SprayNoticesPluginOptions {
	/** Default "spray-notices". */
	id?: string;
	/** The sections and their notices: the spray notices store's `dataSource`. */
	source: DataSource<SprayNoticeGroupProperties>;
	/** The method labels and the explainer, read live: the store's `meta`. */
	meta: () => SprayNoticesMeta | null;
	/** Already-translated layer name for the list, summary, and legend title. */
	layerLabel: string;
	/** Gather sections into bubbles that sum their notices, at the monitors' radius and zoom. */
	cluster?: boolean;
}

/** The cluster aggregate: the notices a bubble holds (not its sections). */
const NOTICES = "notices";
/** The legend's badge size in pixels. */
const LEGEND_BADGE_SIZE = 16;

/** A section's name for the list and accessible names: the count, section, and county. */
function groupName(props: SprayNoticeGroupProperties, messages: MessageProvider): string {
	const notices = messages("mapsdk_spray_notice_count", { count: props.count });
	const { section, county } = props;
	if (section && county) return messages("mapsdk_spray_name", { notices, section, county });
	if (section) return messages("mapsdk_spray_name_section", { notices, section });
	if (county) return messages("mapsdk_spray_name_county", { notices, county });
	return notices;
}

/** The store's source with each section named through the running map's messages. */
class SprayNoticePoints implements DataSource<SprayNoticeGroupProperties> {
	#host: DataSource<SprayNoticeGroupProperties>;
	#messages: () => MessageProvider;
	readonly features = $derived.by(
		(): FeatureCollection<Geometry, SprayNoticeGroupProperties> | null => {
			const collection = this.#host.features;
			if (!collection) return null;
			const messages = this.#messages();
			return {
				type: "FeatureCollection",
				features: collection.features.map((feature) =>
					feature.properties
						? {
								...feature,
								properties: { ...feature.properties, name: groupName(feature.properties, messages) }
							}
						: feature
				)
			};
		}
	);

	constructor(host: DataSource<SprayNoticeGroupProperties>, messages: () => MessageProvider) {
		this.#host = host;
		this.#messages = messages;
	}

	get status(): DataStatus {
		return this.#host.status;
	}

	get scale() {
		return this.#host.scale;
	}
}

/**
 * The legend note's lines: the explainer's summary, then "No spray notices right now" when the
 * notices loaded and there are none.
 */
export function sprayLegendNoteLines(
	meta: SprayNoticesMeta | null,
	empty: boolean,
	messages: MessageProvider
): string[] {
	const lines: string[] = [];
	const summary = meta?.explainer?.summary.trim();
	if (summary) lines.push(summary);
	if (empty) lines.push(messages("mapsdk_spray_none_now"));
	return lines;
}

/** A legend note: plain text paragraphs, never markup. */
function textSnippet(lines: string[]): Snippet {
	return createRawSnippet(() => ({
		render: () => `<div>${"<p></p>".repeat(lines.length)}</div>`,
		setup(element) {
			lines.forEach((line, i) => (element.children[i].textContent = line));
		}
	}));
}

/**
 * Spray notices (SprayDays notices of intent to apply a restricted pesticide): one pink badge
 * with Lucide's paint gun per square-mile section, at the section's centre (not the field), with
 * a count chip when the section holds more than one notice. Optionally clustered into bubbles that
 * sum the notices. The hover (and tap) card lists the notices, each "Window open" or "Upcoming".
 * Not selectable, and marks no places: a notice is an area. The legend shows the badge with the
 * explainer, says when there are none, and reads "Spray notices couldn't be loaded." when the
 * store can't load them.
 */
export function sprayNoticesPlugin(options: SprayNoticesPluginOptions): MapPlugin {
	const pluginId = options.id ?? "spray-notices";
	const { layerLabel, meta } = options;

	/** The running setup's messages; the defaults before setup. */
	let messages = $state.raw<MessageProvider>(defaultMessages);
	const source = new SprayNoticePoints(options.source, () => messages);

	const plugin = pointsPlugin<SprayNoticeGroupProperties>({
		id: pluginId,
		source,
		layerLabel,
		selectable: false,
		tooltipShowsName: true,
		tooltipOnTouch: true,
		marksPlaces: false,
		icon: {
			category: () => "badge",
			// "badge" is a section's marker; "bubble" the cluster bubbles'.
			draw: (category, color) =>
				category === "bubble"
					? sprayBubble(color)
					: inBox(sprayBadge(color), SPRAY_BADGE_SIZE, SPRAY_ICON_BOX),
			size: SPRAY_ICON_BOX
		},
		countChip: { property: "count" },
		cluster: options.cluster
			? {
					radius: CLUSTER_RADIUS,
					maxZoom: CLUSTER_MAX_ZOOM,
					properties: { [NOTICES]: ["+", ["get", "count"]] },
					layers: ({ sourceId, scale, theme, iconImage, iconSizeScale }): ClusterLayers => {
						// The scale's one level: the bubbles take its color, as the badges do.
						const level = scale.levels[0];
						const levelKey = level?.key ?? "";
						// Black or white by that color, as `readableTextExpression` picks for count
						// markers (a cluster has no `value` for it to read).
						const ink =
							levelChip(level?.color)?.text ?? levelChip(theme.neutral)?.text ?? "#000000";
						return [
							{
								local: "clusters",
								spec: {
									type: "symbol",
									source: sourceId,
									filter: CLUSTERED,
									layout: {
										"icon-image": iconImage("bubble", [
											"literal",
											levelKey
										] as unknown as ExpressionSpecification),
										"icon-size": iconSizeScale,
										"icon-allow-overlap": true,
										"icon-ignore-placement": true,
										"text-field": ["to-string", ["get", NOTICES]],
										"text-size": 12,
										// MapTiler's basemaps' own bold stack, as the school bubbles.
										"text-font": ["Roboto Bold", "Noto Sans Bold"],
										"text-allow-overlap": true,
										"text-ignore-placement": true
									},
									paint: { "text-color": ink }
								}
							}
						];
					},
					tooltip: (cluster, env) =>
						componentSnippet(SprayNoticeClusterTooltip, {
							notices: Number(cluster.properties[NOTICES]) || 0,
							sections: cluster.pointCount,
							messages: env.messages
						})
				}
			: undefined,
		tooltip: (_item, props, env) =>
			componentSnippet(SprayNoticeTooltip, {
				group: props,
				scale: env.scale,
				meta: meta(),
				messages: env.messages,
				format: env.format
			})
	});

	plugin.tooltipOnTouch = true;

	/** One note snippet per text, so a re-read legend hands back the same snippet. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, not reactive
	const noteSnippets = new Map<string, Snippet>();
	function noteFor(lines: string[]): Snippet | undefined {
		if (lines.length === 0) return undefined;
		const key = JSON.stringify(lines);
		let snippet = noteSnippets.get(key);
		if (!snippet) noteSnippets.set(key, (snippet = textSnippet(lines)));
		return snippet;
	}

	const legend = plugin.legend!;
	plugin.legend = (): LegendData | null => {
		const data = legend();
		if (!data) return data;
		if ("status" in data) {
			if (data.status.state !== "unavailable") return data;
			const message = data.status.message ?? messages("mapsdk_spray_unavailable");
			const note = noteFor(sprayLegendNoteLines(meta(), false, messages));
			return { ...data, status: { ...data.status, message }, ...(note && { note }) };
		}
		const status = source.status;
		if (status.state !== "ready") return { pluginId, status };
		if (!("scale" in data)) return data;
		const level = data.scale.levels[0];
		const empty = source.features?.features.length === 0;
		const note = noteFor(sprayLegendNoteLines(meta(), empty, messages));
		return {
			pluginId,
			title: layerLabel,
			symbols: [
				{
					label: level?.label || layerLabel,
					markup: sprayBadgeMarkup(level?.color, LEGEND_BADGE_SIZE)
				}
			],
			unitsLine: messages("mapsdk_spray_legend_units"),
			...(note && { note })
		};
	};

	const setup = plugin.setup;
	plugin.setup = (ctx: PluginContext) => {
		messages = ctx.messages;
		return setup(ctx);
	};

	return plugin;
}
