import { untrack } from "svelte";
import {
	AttributionControl,
	AttributionControlMLGL,
	Map as MaptilerMap,
	MapStyle,
	config as maptilerConfig
} from "@maptiler/sdk";
import type { ReferenceMapStyle, StyleSpecification } from "@maptiler/sdk";
import type { BasemapConfig } from "../core/basemap.svelte.js";
import type { MapContext } from "../core/create-map.svelte.js";
import type { GlMapLike } from "../core/gl.js";
import type { PluginCredit } from "../core/plugin.js";
import { themeSignature } from "../plugins/style.js";
import { httpUrl } from "../ui/http-url.js";

/**
 * Calls `onChange` when the host's theme changes the tokens map colors are read from: on a
 * `prefers-color-scheme` change, or a `data-theme`, `class`, or `style` change on `<html>`.
 * Changes that leave the tokens on `container` as they were (e.g. a scroll lock's inline style)
 * are ignored. Returns the stop function.
 */
export function watchTheme(container: Element, onChange: () => void): () => void {
	let last = themeSignature(container);
	const check = () => {
		const next = themeSignature(container);
		if (next === last) return;
		last = next;
		onChange();
	};
	const media = matchMedia("(prefers-color-scheme: dark)");
	media.addEventListener("change", check);
	const observer = new MutationObserver(check);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme", "class", "style"]
	});
	return () => {
		media.removeEventListener("change", check);
		observer.disconnect();
	};
}

/** The busy POI label layers today's live map removes from Streets v4. */
const STREETS_POI_LAYERS = ["Sport", "Tourism", "Culture", "Shopping", "Food", "Transport"];

/** A MapTiler variant's `deprecated` flag (set on styles MapTiler will remove). */
function deprecated(variant: object): boolean {
	return (variant as { deprecated?: unknown }).deprecated === true;
}

/**
 * Every MapTiler style at its newest `_V<n>` version, sorted by name (monitor-map's list), less
 * what MapTiler has deprecated: a deprecated variant, and a basemap whose default variant is.
 */
function latestStyles(): ReferenceMapStyle[] {
	const latest = new Map<string, { version: number; style: ReferenceMapStyle }>();
	for (const style of Object.values(MapStyle) as ReferenceMapStyle[]) {
		const match = style.getId().match(/^(.+?)_V(\d+)$/i);
		const baseName = match ? match[1] : style.getId();
		const version = match ? parseInt(match[2], 10) : 0;
		const existing = latest.get(baseName);
		if (!existing || version > existing.version) latest.set(baseName, { version, style });
	}
	return Array.from(latest.values(), (e) => e.style)
		.filter((style) => !style.getVariants().some((v) => v.getType() === "DEFAULT" && deprecated(v)))
		.sort((a, b) => a.getName().localeCompare(b.getName()));
}

/**
 * Every MapTiler basemap and its variants, opening on Streets v4's default. The Streets v4
 * variants lose the busy POI label layers, as on today's live map, unless `keepPoiLabels`
 * (sjvair.com's setup); the other basemaps keep all their layers.
 */
export function defaultBasemaps(options: { keepPoiLabels?: boolean } = {}): BasemapConfig {
	const dropPoi = !options.keepPoiLabels;
	const styles: BasemapConfig["styles"] = [];
	for (const style of latestStyles()) {
		for (const variant of style.getVariants()) {
			if (deprecated(variant)) continue;
			const id = variant.getId();
			styles.push({
				id,
				// Style URLs, not variant objects: the basemap fallback matches a failed style by its URL.
				style: variant.getExpandedStyleURL(),
				basemap: style.getName(),
				name: variant.getName(),
				isDefault: variant.getType() === "DEFAULT",
				...(dropPoi && id.startsWith("streets-v4") && { excludedLayers: STREETS_POI_LAYERS })
			});
		}
	}
	return { styles, defaultId: MapStyle.STREETS_V4.getDefaultVariant().getId() };
}

/**
 * A `transformRequest` that adds `key` to MapTiler API requests that have none. The SDK's own
 * transform runs after it and only adds its global `config.apiKey` when `key` is missing, so
 * each map's requests carry its own key, and two maps with different keys don't clash.
 */
export function maptilerKeyTransform(key: string): (url: string) => { url: string } {
	return (url) => {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return { url };
		}
		if (parsed.host !== maptilerConfig.apiHost || parsed.searchParams.has("key")) return { url };
		parsed.searchParams.append("key", key);
		return { url: parsed.href };
	};
}

type SetStyle = MaptilerMap["setStyle"];
/**
 * A private field of MapTiler's `Map` (SDK 4.2). `GlMap` depends on 4.2 internals: this field,
 * `setStyle(null)`'s fallback, `monitorStyleUrl` and `styleInProcess`. That is why package.json pins
 * `~4.2.0`: check all four again on any SDK upgrade.
 */
type SpaceboxLoadingState = { styleLoadedCallbackFired: boolean };

/** MapLibre's own `setStyle`, which MapTiler's `Map` overrides. */
const clearStyle = (Object.getPrototypeOf(MaptilerMap.prototype) as { setStyle: SetStyle })
	.setStyle;

/**
 * MapLibre's `remove()` clears the style with `setStyle(null)`. MapTiler's `setStyle` turns
 * `null` into its default Streets style when no style has loaded yet, so removing a map that is
 * still loading (hiding it quickly) would request that style for nothing; and once one has
 * loaded it keeps it, so the style's requests and worker sources outlive the map. `null` goes to
 * MapLibre's `setStyle` instead (nothing else here passes `null`), and MapTiler's pending
 * space and halo setup, which would read the cleared style, is marked done.
 */
class GlMap extends MaptilerMap {
	/**
	 * The attribution control now on the map: the SDK's own, until `setDataCredits` replaces it.
	 * Declared without an initializer, which would run after the constructor and drop the SDK's.
	 */
	declare attribution: {
		control: InstanceType<typeof AttributionControlMLGL>;
		credits: string;
	} | null;

	/**
	 * Whether the person has the compact credits open (by the ⓘ button), until a drag folds them.
	 * Declared without an initializer, like `attribution` (read as false until set).
	 */
	declare creditsOpen: boolean | undefined;
	/** Watches each attribution control on the map, to keep it folded unless opened. */
	declare creditsWatches: Map<HTMLElement, MutationObserver> | undefined;

	/** Notes the SDK's own attribution control, which it adds while constructing the map. */
	override addControl(...args: Parameters<MaptilerMap["addControl"]>): this {
		const [control] = args;
		const isAttribution = control instanceof AttributionControlMLGL;
		if (isAttribution && !this.attribution) this.attribution = { control, credits: "[]" };
		super.addControl(...args);
		if (isAttribution) this.keepCreditsFolded();
		return this;
	}

	override removeControl(...args: Parameters<MaptilerMap["removeControl"]>): this {
		super.removeControl(...args);
		// The removed control's container has left the page: stop watching it.
		for (const [container, watch] of this.creditsWatches ?? []) {
			if (container.isConnected) continue;
			watch.disconnect();
			this.creditsWatches!.delete(container);
		}
		return this;
	}

	/** MapLibre removes its controls directly here, not through `removeControl`. */
	override remove(): void {
		for (const watch of this.creditsWatches?.values() ?? []) watch.disconnect();
		this.creditsWatches?.clear();
		super.remove();
	}

	/**
	 * MapLibre opens the compact credits whenever a control first goes compact (a narrow map), and
	 * `setDataCredits` makes a new control. Fold them each time, as MapLibre's own button leaves them
	 * (no `open`, no `maplibregl-compact-show`), unless the person opened them: then the new
	 * control stays open, as MapLibre leaves it. A drag clears the choice, as it folds them.
	 */
	private keepCreditsFolded(): void {
		if (this.creditsOpen === undefined) {
			this.creditsOpen = false;
			this.on("drag", () => (this.creditsOpen = false));
		}
		this.creditsWatches ??= new Map();
		const containers = this.getContainer().querySelectorAll<HTMLElement>(".maplibregl-ctrl-attrib");
		for (const container of containers) {
			if (!this.creditsWatches.has(container)) this.watchCredits(container);
		}
	}

	/** Keeps one attribution control's container folded unless the person opened it. */
	private watchCredits(container: HTMLElement): void {
		const SHOW = "maplibregl-compact-show";
		const fold = () => {
			if (this.creditsOpen || !container.classList.contains(SHOW)) return;
			// Folded as MapLibre's button leaves it: no `open`, so the summary reads collapsed.
			container.removeAttribute("open");
			container.classList.remove(SHOW);
		};
		// The person's choice, before MapLibre's button handler toggles it (the fold would run
		// between that handler and a later listener, at the microtask checkpoint).
		container.addEventListener(
			"click",
			(event) => {
				const onButton = (event.target as Element).closest(".maplibregl-ctrl-attrib-button");
				if (onButton && container.classList.contains("maplibregl-compact")) {
					this.creditsOpen = !container.classList.contains(SHOW);
				}
			},
			{ capture: true }
		);
		const watch = new MutationObserver(fold);
		watch.observe(container, { attributes: true, attributeFilter: ["class"] });
		this.creditsWatches!.set(container, watch);
		fold();
	}

	override setStyle(...args: Parameters<SetStyle>): this {
		if (args[0] !== null) {
			super.setStyle(...args);
			// No fallback of the SDK's own (see `monitorStyleUrl` below).
			Object.assign(this, { styleInProcess: false });
			return this;
		}
		const pending = (this as unknown as { spaceboxLoadingState?: SpaceboxLoadingState })
			.spaceboxLoadingState;
		if (pending) pending.styleLoadedCallbackFired = true;
		return clearStyle.apply(this, args) as this;
	}

	/**
	 * MapTiler's telemetry timer calls this 2 s after the map is created, even when it has been
	 * removed since (a map hidden quickly), and a removed map has no style to ask.
	 */
	override isGlobeProjection(): boolean {
		if (!(this as unknown as { style?: unknown }).style) return false;
		return super.isGlobeProjection();
	}
}

/**
 * MapTiler loads its default Streets style when a style fails and the map has none. `BasemapState`
 * decides what a failure leads to, so the SDK is kept from noticing one: it never notes which URLs to
 * watch (this method, which its constructor calls too), nor that a style is loading (`setStyle`
 * above). Set here, not in the class, since TypeScript doesn't let a private method be overridden.
 */
Object.defineProperty(GlMap.prototype, "monitorStyleUrl", { value: () => {} });

/** The style of `ctx`'s current basemap. Throws when there is none, rather than letting MapTiler fall back to its own default style. */
function styleOf(ctx: MapContext): string | StyleSpecification {
	const id = ctx.basemap.current;
	const entry = ctx.config.basemaps?.styles.find((s) => s.id === id);
	if (!entry) throw new Error(`map-sdk: no basemap style for "${id}"`);
	return entry.style as string | StyleSpecification;
}

function recordView(gl: MaptilerMap, ctx: MapContext): void {
	const center = gl.getCenter();
	const bounds = gl.getBounds();
	ctx.updateView(
		{
			center: [center.lng, center.lat],
			zoom: gl.getZoom(),
			bearing: gl.getBearing(),
			pitch: gl.getPitch()
		},
		{
			west: bounds.getWest(),
			south: bounds.getSouth(),
			east: bounds.getEast(),
			north: bounds.getNorth()
		}
	);
}

/**
 * Creates the MapTiler map for `ctx` in `container`, at `ctx`'s camera with its current basemap.
 * Reads `ctx` untracked, so calling this in an effect doesn't make it depend on the camera or
 * basemap. With `engineControls`, the MapTiler SDK adds its default zoom/compass and locate-me
 * controls at the top right; they go with the map.
 * Records the camera and bounds once the map loads and after every move.
 */
export function createGlMap(
	container: HTMLElement,
	ctx: MapContext,
	engineControls = false
): GlMapLike {
	const { camera, style, cooperativeGestures } = untrack(() => ({
		camera: ctx.camera,
		style: styleOf(ctx),
		cooperativeGestures: ctx.cooperativeGestures
	}));
	// Before the map exists, so its telemetry timer finds it off. Sessions stay on: MapTiler
	// bills SDK maps by session, and without one every tile request counts on its own.
	if (ctx.config.telemetry === false) maptilerConfig.telemetry = false;
	const gl = new GlMap({
		container,
		style,
		center: camera.center,
		zoom: camera.zoom,
		bearing: camera.bearing,
		pitch: camera.pitch,
		// The key goes on each request, not on the SDK's global config (the `apiKey` option
		// sets that global).
		transformRequest: maptilerKeyTransform(ctx.config.maptilerKey),
		cooperativeGestures,
		keyboard: true,
		// The engine's attribution control (and MapTiler's logo, when the key's plan requires it),
		// at its automatic size: full on wide maps, collapsed on narrow ones. The SDK's default is
		// always full, so ask for its automatic mode.
		attributionControl: { compact: "auto" },
		// `controls: "engine"` gets the SDK's own zoom/compass and locate-me controls, with its
		// defaults (as monitor-map has today); otherwise MapView draws the controls.
		navigationControl: engineControls ? "top-right" : false,
		geolocateControl: engineControls ? "top-right" : false,
		logSDKVersion: false,
		// Only when set, so a map without them gets today's constructor options.
		...(ctx.config.projection ? { projection: ctx.config.projection } : {}),
		...(ctx.config.space ? { space: ctx.config.space } : {})
	});
	gl.on("load", () => recordView(gl, ctx));
	gl.on("moveend", () => recordView(gl, ctx));
	return gl;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A credit as the attribution control's HTML: escaped text, linked when it has an http(s) address. */
function creditHtml({ text, url }: PluginCredit): string {
	const href = httpUrl(url);
	if (!href) return escapeHtml(text);
	return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
}

/**
 * Shows `credits` (plain text, linked where one has an address) in the map's attribution control, after the
 * style's own credits. The control is replaced, not edited: MapLibre reads its custom
 * attribution once. Does nothing for a map that isn't one of `createGlMap`'s or has no change.
 */
export function setDataCredits(gl: GlMapLike, credits: PluginCredit[]): void {
	const map = gl as GlMap;
	const current = map.attribution;
	if (!current || !(map instanceof GlMap)) return;
	const key = JSON.stringify(credits);
	if (key === current.credits) return;
	map.removeControl(current.control);
	map.attribution = null;
	const next = new AttributionControl({
		compact: undefined,
		customAttribution: credits.map(creditHtml)
	});
	map.addControl(next);
	map.attribution = { control: next, credits: key };
}
