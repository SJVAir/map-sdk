import type { GeoJSONSourceSpecification, LayerSpecification } from "@maptiler/sdk";
import type { FeatureCollection } from "geojson";
import { readableColor } from "color2k";
import { flushSync, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InteractionRouter } from "../../../src/lib/core/interactions.svelte.js";
import type { LegendData, Providers } from "../../../src/lib/core/plugin.js";
import { PluginHost } from "../../../src/lib/core/plugin-host.svelte.js";
import { createDefaultFormat } from "../../../src/lib/data/format.js";
import { defaultMessages } from "../../../src/lib/data/messages.js";
import type { MetadataProvider } from "../../../src/lib/data/metadata.js";
import type { Scale } from "../../../src/lib/data/scale-types.js";
import {
	SPRAY_NOTICES_SCALE,
	type SprayNoticeGroupProperties,
	type SprayNoticesMeta
} from "../../../src/lib/data/spray-notices.js";
import {
	sprayLegendNoteLines,
	sprayNoticesPlugin
} from "../../../src/lib/presets/spray-notices.svelte.js";
import { createFakeGl, type FakeGl } from "../../fixtures/fake-gl.js";
import { sprayNoticeScale } from "../../fixtures/scales.js";
import { points, TestSource } from "../../fixtures/sources.svelte.js";
import { SPRAY_META, sprayGroup, sprayNotice } from "../../fixtures/spray-notices.js";

type Sym = Extract<LayerSpecification, { type: "symbol" }>;
type Symbols = Extract<LegendData, { symbols: unknown }>;

const format = createDefaultFormat("America/Los_Angeles");

function provider(scale: Scale | "unavailable" = sprayNoticeScale) {
	return {
		scale: vi.fn(() => Promise.resolve(scale)),
		entryType: vi.fn(() => Promise.resolve({ label: "Spray Notices", units: "", precision: null }))
	} as unknown as MetadataProvider;
}

async function settle() {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	flushSync();
}

/** Three notices in one section, one in another with no section or county. */
function groups(): SprayNoticeGroupProperties[] {
	return [
		sprayGroup([
			sprayNotice("n1"),
			sprayNotice("n2", { hours: 1 }),
			sprayNotice("n3", { hours: 2 })
		]),
		sprayGroup([sprayNotice("n4", { section: null, section_id: null, county: null })])
	];
}

async function setup(
	rows: SprayNoticeGroupProperties[] = groups(),
	options: {
		cluster?: boolean;
		meta?: () => SprayNoticesMeta | null;
		scale?: Scale | "unavailable";
	} = {}
) {
	const source = new TestSource<SprayNoticeGroupProperties>({
		features: points(rows),
		scale: SPRAY_NOTICES_SCALE
	});
	const providers: Providers = {
		metadata: provider(options.scale),
		messages: defaultMessages,
		format
	};
	const host = new PluginHost({
		mapUid: "m1",
		providers,
		router: new InteractionRouter(),
		selectedKeys: () => new Set()
	});
	const plugin = sprayNoticesPlugin({
		source,
		meta: options.meta ?? (() => SPRAY_META),
		layerLabel: "Pesticide Sprays",
		cluster: options.cluster
	});
	host.add(plugin);
	const gl = createFakeGl({ styleLoaded: true });
	host.attach(gl);
	await tick();
	await settle();
	await settle();
	return { host, plugin, gl, source };
}

const ID = (local: string) => `m1:spray-notices:${local}`;
const layerIds = (gl: FakeGl) => gl.layers.map((l) => l.id);
const layer = (gl: FakeGl, id: string) => gl.layers.find((l) => l.id === id) as Sym;
const sourceSpec = (gl: FakeGl) => gl.sources.get(ID("points")) as GeoJSONSourceSpecification;

let svgs: string[];
let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	svgs = [];
	vi.stubGlobal(
		"Image",
		class {
			onload: (() => void) | null = null;
			set src(v: string) {
				svgs.push(decodeURIComponent(v.replace(/^data:image\/svg\+xml;utf8,/, "")));
				this.onload?.();
			}
		}
	);
});
afterEach(() => {
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
	vi.unstubAllGlobals();
});

describe("sprayNoticesPlugin", () => {
	it("plugin flags: id, not selectable, names in the card, tooltip on touch, marks no places", async () => {
		const { plugin } = await setup();
		expect(plugin.id).toBe("spray-notices");
		expect(plugin.label).toBe("Pesticide Sprays");
		expect(plugin.selectable).toBe(false);
		expect(plugin.tooltipShowsName).toBe(true);
		expect(plugin.tooltipOnTouch).toBe(true);
		expect(plugin.tooltip).toBeTypeOf("function");
		expect(plugin.drawnAt).toBeUndefined();
		expect(plugin.hoverTooltip).toBeUndefined();
	});

	it("adds its layers under the plugin id, with the count chip on `count`", async () => {
		const { gl } = await setup();
		expect(layerIds(gl)).toEqual([ID("points"), ID("chip"), ID("selected")]);
		const chip = layer(gl, ID("chip"));
		expect(JSON.stringify(chip.layout!["text-field"])).toContain('["get","count"]');
		expect(sourceSpec(gl).cluster).toBeUndefined();
	});

	it("draws pink badges in the level color, with the paint gun glyph", async () => {
		await setup();
		const badge = svgs.find((s) => s.includes("#e64980"));
		expect(badge).toBeDefined();
		expect(badge).toContain('<rect x="2" y="10" width="11" height="4" rx="1"/>');
		expect(badge).toContain('stroke="#ffffff"');
		// White outline only: no other fixed color.
		expect(badge).not.toContain("rgba(");
	});

	it("lists each section with the count, section and county, or the variants", async () => {
		const { plugin } = await setup([
			...groups(),
			sprayGroup([sprayNotice("n5", { section_id: "s5", county: null })]),
			sprayGroup([sprayNotice("n6", { section: null, section_id: null })])
		]);
		expect(plugin.features!().map((i) => i.name)).toEqual([
			"3 spray notices, MDM-T29S-R25E-08, Kern County",
			"1 spray notice",
			"1 spray notice, MDM-T29S-R25E-08",
			"1 spray notice, Kern County"
		]);
	});

	it("clustered: sums the notices and shows the sum on pink bubbles", async () => {
		const { gl, plugin } = await setup(groups(), { cluster: true });
		const spec = sourceSpec(gl);
		expect(spec.cluster).toBe(true);
		expect(spec.clusterProperties).toEqual({ notices: ["+", ["get", "count"]] });
		const bubble = layer(gl, ID("clusters"));
		expect(bubble.type).toBe("symbol");
		expect(JSON.stringify(bubble.layout!["icon-image"])).toContain("bubble");
		expect(JSON.stringify(bubble.layout!["text-field"])).toContain('["get","notices"]');
		// Black or white by the bubble's color, as count markers' numbers (WCAG 1.4.3).
		expect(bubble.paint!["text-color"]).toBe(readableColor("#e64980"));
		expect(bubble.paint!["text-color"]).not.toBe("#ffffff");
		expect(svgs.some((s) => s.includes("#e64980") && !s.includes("<g "))).toBe(true);
		expect(plugin.hoverTooltip).toBeTypeOf("function");
	});

	it("legend: one badge row titled by the layer, the units text as its symbol, and the explainer", async () => {
		const { plugin } = await setup();
		const data = plugin.legend!() as Symbols;
		expect(data.title).toBe("Pesticide Sprays");
		expect(data.symbols).toHaveLength(1);
		expect(data.symbols[0].label).toBe("Numbered: how many notices");
		expect(data.symbols[0].markup).toContain("#e64980");
		expect(data.symbols[0].markup).toContain('aria-hidden="true"');
		expect(data.unitsLine).toBeUndefined();
		expect(data.note).toBeTypeOf("function");
	});

	it("legend: says there are none right now when ready and empty", async () => {
		const { plugin, source } = await setup();
		const full = (plugin.legend!() as Symbols).note;
		source.features = points([]);
		await settle();
		const empty = (plugin.legend!() as Symbols).note;
		expect(empty).toBeTypeOf("function");
		expect(empty).not.toBe(full);
		expect(sprayLegendNoteLines(SPRAY_META, true, defaultMessages)).toEqual([
			SPRAY_META.explainer!.summary,
			"No spray notices right now"
		]);
		expect(sprayLegendNoteLines(SPRAY_META, false, defaultMessages)).toEqual([
			SPRAY_META.explainer!.summary
		]);
		expect(sprayLegendNoteLines(null, true, defaultMessages)).toEqual([
			"No spray notices right now"
		]);
		expect(sprayLegendNoteLines(null, false, defaultMessages)).toEqual([]);
	});

	it("legend: no note without the meta and with notices", async () => {
		const { plugin } = await setup(groups(), { meta: () => null });
		expect((plugin.legend!() as Symbols).note).toBeUndefined();
	});

	it("legend: loading while the source loads", async () => {
		const { plugin, source } = await setup();
		source.status = { state: "loading" };
		await settle();
		expect(plugin.legend!()).toEqual({ pluginId: "spray-notices", status: { state: "loading" } });
	});

	it("legend: an unavailable status carries the couldn't-be-loaded message and the explainer", async () => {
		const { plugin, source } = await setup();
		source.status = { state: "unavailable", reason: "spray-notices" };
		source.features = null;
		await settle();
		const data = plugin.legend!() as Extract<LegendData, { status: unknown }>;
		expect(data.status).toEqual({
			state: "unavailable",
			reason: "spray-notices",
			message: "Spray notices couldn't be loaded."
		});
		expect(data.note).toBeTypeOf("function");
	});

	it("legend: an unavailable scale reads the same message", async () => {
		const { plugin } = await setup(groups(), { scale: "unavailable" });
		const data = plugin.legend!() as Extract<LegendData, { status: unknown }>;
		expect(data.status).toMatchObject({
			state: "unavailable",
			message: "Spray notices couldn't be loaded."
		});
	});

	it("keeps the store's own source untouched: names only on the preset's copy", async () => {
		const { source, gl } = await setup();
		expect(source.features!.features[0].properties.name).toBe("");
		const data = sourceSpec(gl).data as FeatureCollection;
		expect(data.features[0].properties!.name).toBe(
			"3 spray notices, MDM-T29S-R25E-08, Kern County"
		);
	});
});
