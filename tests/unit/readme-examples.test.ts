import { describe, expect, it } from "vitest";
import { SvelteSet } from "svelte/reactivity";
import type { ComponentProps } from "svelte";
import {
	carryClustered,
	circle,
	collocationSitesPlugin,
	CROSSHAIR_ICON_SIZE,
	createMap,
	defaultBasemaps,
	focusAreaPlugin,
	hmsFirePlugin,
	hmsSmokePlugin,
	Legend,
	maptilerMap,
	MapView,
	monitorsOptions,
	monitorsPlugin,
	settingsGroup,
	pointsPlugin,
	regionsPlugin,
	schoolsPlugin,
	shapesLens,
	shapesPlugin,
	MethanePlumeCard,
	methanePlumesOptions,
	methanePlumesPlugin,
	sprayNoticesOptions,
	sprayNoticesPlugin,
	weatherStationsOptions,
	weatherStationsPlugin,
	withCrosshair
} from "../../src/lib/index.js";
import type {
	CustomLayerInterface,
	FeatureListItem,
	FeatureListOptions,
	MapContext,
	MapPlugin,
	OptionRow,
	OptionValues,
	PluginContext
} from "../../src/lib/index.js";
import {
	decodeRef,
	NO_LEVEL,
	SPRAY_NOTICES_SCALE,
	staticSource,
	WEATHER_DATASET,
	weatherEntryType,
	type FeatureRef,
	type MessageKey,
	type MessageParams,
	type MessageProvider,
	type SchoolsSource,
	type SpatialSelection
} from "../../src/lib/data/index.js";
import {
	createCollocationSitesStore,
	createHmsFireStore,
	createHmsSmokeStore,
	createMonitorsStore,
	createMethanePlumesStore,
	createSprayNoticesStore,
	createWeatherStationsStore
} from "../../src/lib/stores/index.js";
import type { MethanePlumeProperties } from "../../src/lib/data/index.js";
import type { FeatureCollection, Point } from "geojson";

// The README's examples, compiled by `npm run check` (they are type-checked against the real
// exports) and run here where they need no map engine.

describe("README examples", () => {
	it("minimal map: createMap, monitorsPlugin on a store", () => {
		const store = createMonitorsStore();
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		map.addPlugin(
			monitorsPlugin({ source: store.dataSource, layerLabel: "Monitors", selectable: true }),
			{
				selectionMode: "multiple",
				onselectionchange: (selection: SpatialSelection | null) => void selection
			}
		);
		expect(map.plugins.map((p) => p.id)).toEqual(["monitors"]);
		map.destroy();
		store.dispose();
	});

	it("MapView's featureList options, as monitor-map uses them", () => {
		const featureList: FeatureListOptions = { position: "top-right", reveal: "focus" };
		expect(featureList).toEqual({ position: "top-right", reveal: "focus" });
	});

	it("MapView's layoutRoot, as monitor-map's shell uses it", () => {
		const props: Pick<ComponentProps<typeof MapView>, "layoutRoot"> = { layoutRoot: null };
		expect(props.layoutRoot).toBeNull();
	});

	it("today's basemaps without the POI layer filter", () => {
		const basemaps = defaultBasemaps({ keepPoiLabels: true });
		const map = createMap({ config: { maptilerKey: "your-maptiler-key", basemaps } });
		expect(basemaps.styles.length).toBeGreaterThan(0);
		expect(basemaps.styles.some((s) => s.excludedLayers)).toBe(false);
		map.destroy();
	});

	it("cooperative gestures: a starting value, then switched while the map runs", () => {
		const map = createMap({ config: { maptilerKey: "", cooperativeGestures: true } });
		const fullscreen = true;
		map.setCooperativeGestures(!fullscreen);
		expect(map.cooperativeGestures).toBe(false);
		expect(map.config.cooperativeGestures).toBe(true);
		map.destroy();
	});

	it("maptilerMap is null while detached", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		expect(map.ready).toBe(false);
		expect(maptilerMap(map)).toBeNull();
		map.destroy();
	});

	it("static GeoJSON through shapesPlugin and staticSource", () => {
		const places: FeatureCollection<Point, { refKey: string; name: string; value: number }> = {
			type: "FeatureCollection",
			features: []
		};
		const map = createMap({ config: { maptilerKey: "" } });
		const source = staticSource(places, { dataset: "air-quality", entryType: "pm25" });
		map.addPlugin(shapesPlugin({ id: "sites", source, layerLabel: "Sites", mode: "choropleth" }));
		map.addPlugin(regionsPlugin({ source, layerLabel: "Counties" }), { before: "sites" });
		map.movePlugin("sites");
		expect(map.plugins.map((p) => p.id)).toEqual(["regions", "sites"]);
		map.destroy();
	});

	it("townships that open into sections: shapesLens", () => {
		const empty = { type: "FeatureCollection" as const, features: [] };
		const townshipSource = staticSource(empty, { dataset: "pesticides", entryType: "township" });
		const lensSource = staticSource(empty, { dataset: "pesticides", entryType: "section" });
		const sectionSource = staticSource(empty, { dataset: "pesticides", entryType: "section" });
		const neighbourhood = (refKey: string) => [refKey];
		const loadedBlocks = new SvelteSet<string>();
		const townshipOf = (props: { refKey: string }) => props.refKey.replace(/-\d+$/, "");
		const map = createMap({ config: { maptilerKey: "" } });
		const townships = shapesPlugin({
			id: "townships",
			source: townshipSource,
			layerLabel: "Townships",
			mode: "choropleth",
			zoomRange: { max: 11 },
			legendUnits: "lbs per township"
		});
		const lens = shapesLens({
			id: "lens",
			parents: townships,
			source: lensSource,
			block: (refKey) => neighbourhood(refKey),
			parentOf: (props) => townshipOf(props),
			// The host's loaded blocks (a SvelteSet, so the lens sees each one added): a township is
			// complete once a block that holds it has loaded.
			childrenLoaded: (key) =>
				[...loadedBlocks].some((centre) => neighbourhood(centre).includes(key)),
			layerLabel: "Sections",
			legendUnits: "lbs per section"
		});
		const sections = shapesPlugin({
			id: "sections",
			source: sectionSource,
			layerLabel: "Sections",
			mode: "choropleth",
			zoomRange: { min: 11 }
		});
		for (const plugin of [townships, lens, sections]) map.addPlugin(plugin);
		expect(map.plugins.map((p) => p.id)).toEqual(["townships", "lens", "sections"]);
		expect(lens.center).toBeNull();
		expect(lens.pinned).toBe(false);
		// A section card's "In township": refused here, since no MapView turned the card on.
		const townshipOfSection = (refKey: string) => refKey.replace(/-\d+$/, "");
		expect(map.pin("townships", townshipOfSection("T1-2"))).toBe(false);
		// With the card on (MapView's `card` turns it on), a listed township pins.
		const listed = createMap({ config: { maptilerKey: "" } });
		listed.addPlugin({
			id: "townships",
			setup: () => () => {},
			features: () => [
				{
					refKey: "T1",
					ref: { kind: "feature", id: "T1" },
					name: "Township T1",
					value: null,
					level: NO_LEVEL,
					units: "",
					lngLat: [-119.7, 36.7],
					selectable: false
				}
			]
		});
		listed.setCardEnabled(true);
		expect(listed.pin("townships", townshipOfSection("T1-2"))).toBe(true);
		expect(listed.pinned?.hit.name).toBe("Township T1");
		listed.destroy();
		map.destroy();
	});

	it("notice markers with a count, summed in clusters", () => {
		const notices = staticSource(
			{ type: "FeatureCollection" as const, features: [] },
			{ dataset: "pesticides", entryType: "notices" }
		);
		const plugin = pointsPlugin({
			id: "notices",
			source: notices,
			layerLabel: "Spray notices",
			count: { property: "count" },
			cluster: { radius: 40, maxZoom: 8 }
		});
		expect(plugin.id).toBe("notices");
	});

	it("regions with no figure drawn as outlines", () => {
		const regions: FeatureCollection<
			Point,
			{ refKey: string; name: string; value: number | null }
		> = { type: "FeatureCollection", features: [] };
		const map = createMap({ config: { maptilerKey: "k" } });
		const source = staticSource(regions, { dataset: "air-quality", entryType: "pm25" });
		map.addPlugin(regionsPlugin({ source, layerLabel: "Counties", noFigure: "outline" }));
		expect(map.plugins[0].id).toBe("regions");
		map.destroy();
	});

	it("monitors with a detail and a figure label", () => {
		const monitors = createMonitorsStore();
		const map = createMap({ config: { maptilerKey: "k" } });
		map.addPlugin(
			monitorsPlugin({
				source: monitors.dataSource,
				layerLabel: "Monitors",
				detail: (props) => (props.value === null ? "Not enough data" : undefined),
				figureLabel: "24-hour average"
			})
		);
		expect(map.plugins[0].id).toBe("monitors");
		map.destroy();
	});

	it("a no-figure region's label and reason", () => {
		const regions: FeatureCollection<
			Point,
			{ refKey: string; name: string; value: number | null }
		> = { type: "FeatureCollection", features: [] };
		const map = createMap({ config: { maptilerKey: "k" } });
		const source = staticSource(regions, { dataset: "air-quality", entryType: "pm25" });
		map.addPlugin(
			regionsPlugin({
				source,
				layerLabel: "Counties",
				noFigure: "outline",
				noFigureLabel: "Not enough data",
				detail: (props) => (props.value === null ? "Only 3 of 30 days had a figure" : undefined)
			})
		);
		expect(map.plugins[0].id).toBe("regions");
		const row: Pick<FeatureListItem, "noFigure" | "noFigureLabel"> = {
			noFigure: true,
			noFigureLabel: "Not enough data"
		};
		expect(row.noFigureLabel).toBe("Not enough data");
		map.destroy();
	});

	it("the figure's name in the monitors legend", () => {
		const monitors = createMonitorsStore();
		const map = createMap({ config: { maptilerKey: "k" } });
		map.addPlugin(
			monitorsPlugin({
				source: monitors.dataSource,
				layerLabel: "Monitors",
				figureLabel: "Average of daily highest 1-hour averages",
				legendUnits: "ppb · Average of daily highest 1-hour averages"
			})
		);
		expect(map.plugins[0].id).toBe("monitors");
		map.destroy();
	});

	it("a shapes layer that takes no hover", () => {
		const plumes: FeatureCollection<Point, { refKey: string; name: string; value: string }> = {
			type: "FeatureCollection",
			features: []
		};
		const map = createMap({ config: { maptilerKey: "k" } });
		const source = staticSource(plumes, { dataset: "hms-smoke", entryType: "smoke-density" });
		map.addPlugin(
			shapesPlugin({
				id: "plumes",
				source,
				layerLabel: "Plumes",
				mode: "choropleth",
				hoverable: false
			})
		);
		expect(map.plugins[0].hoverable).toBe(false);
		map.destroy();
	});

	it("shapes: outline style, not pickable, value text", () => {
		const tracts: FeatureCollection<Point, { refKey: string; name: string; value: string }> = {
			type: "FeatureCollection",
			features: []
		};
		const map = createMap({ config: { maptilerKey: "k" } });
		const source = staticSource(tracts, { dataset: "hpi", entryType: "hpi" });
		const leastHealthy = staticSource(tracts, { dataset: "hpi", entryType: "hpi" });
		map.addPlugin(
			shapesPlugin({
				id: "tract-hpi",
				source,
				layerLabel: "Healthy Places Index",
				mode: "choropleth",
				valueText: (props) => `Healthier than ${props.value}% of California tracts`
			})
		);
		map.addPlugin(
			shapesPlugin({
				id: "tract-hpi-edge",
				source: leastHealthy,
				layerLabel: "Least healthy tracts",
				mode: "choropleth",
				style: "outline",
				pickable: false,
				listed: false
			})
		);
		expect(map.plugins.map((p) => p.id)).toEqual(["tract-hpi", "tract-hpi-edge"]);
		map.destroy();
	});

	it("a select with grouped choices", () => {
		const row: OptionRow = {
			kind: "select",
			id: "indicator",
			label: "Indicator",
			choices: [
				{ value: "hpi", label: "Overall", group: "Healthy Places Index" },
				{ value: "economic", label: "Economic", group: "Healthy Places Index" },
				{ value: "pm25", label: "PM2.5", group: "Air quality" },
				{ value: "none", label: "None" }
			]
		};
		expect(row.kind === "select" && row.choices[2].group).toBe("Air quality");
	});

	it("a frameless legend inside a host's card", () => {
		const map = createMap({ config: { maptilerKey: "k" } });
		const props: ComponentProps<typeof Legend> = { map, framed: false };
		expect(props.framed).toBe(false);
		map.destroy();
	});

	it("a detail for features with no level", () => {
		type Charger = { refKey: string; name: string; value: null; level: 2 | 3 };
		const plugin = pointsPlugin<Charger>({
			id: "ev",
			layerLabel: "EV chargers",
			circle: { radius: 6 },
			detail: (p) => `Level ${p.level} charger`,
			source: staticSource({ type: "FeatureCollection", features: [] }, null)
		});
		expect(plugin.id).toBe("ev");
		const row: Pick<FeatureListItem, "detail"> = { detail: "Level 2 charger" };
		expect(row.detail).toBe("Level 2 charger");
		const region: Pick<FeatureListItem, "noFigure"> = { noFigure: true };
		expect(region.noFigure).toBe(true);
	});

	it("writing a plugin: setup through the context, features for the list", () => {
		type Sites = FeatureCollection<Point, { refKey: string; name: string }>;

		function sitesPlugin(sites: Sites): MapPlugin {
			return {
				id: "sites",
				label: "Sites",
				setup(ctx: PluginContext) {
					const source = ctx.addSource("sites", { type: "geojson", data: sites });
					const layer = ctx.addLayer("dots", {
						type: "circle",
						source,
						paint: { "circle-radius": 5 }
					});
					ctx.interactive([layer], (props) => {
						const ref = decodeRef(String(props.refKey));
						const name = String(props.name);
						return ref && { pluginId: "sites", ref, refKey: String(props.refKey), name };
					});
					return () => {};
				},
				features: (): FeatureListItem[] =>
					sites.features.flatMap(({ properties: { refKey, name }, geometry }) => {
						const ref = decodeRef(refKey);
						const [lng, lat] = geometry.coordinates;
						if (!ref) return [];
						const lngLat: [number, number] = [lng, lat];
						return [
							{
								refKey,
								ref,
								name,
								value: null,
								level: NO_LEVEL,
								units: "",
								lngLat,
								selectable: false
							}
						];
					})
			};
		}

		const sites: Sites = {
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					geometry: { type: "Point", coordinates: [-119.8, 36.7] },
					properties: { refKey: "feature:fresno", name: "Fresno" }
				}
			]
		};
		const map = createMap({ config: { maptilerKey: "" } });
		map.addPlugin(sitesPlugin(sites));
		expect(map.plugins[0].features!()).toEqual([
			expect.objectContaining({ name: "Fresno", ref: { kind: "feature", id: "fresno" } })
		]);
		map.destroy();
	});

	it("writing a plugin: a custom layer", () => {
		class WindLayer implements CustomLayerInterface {
			readonly type = "custom";
			constructor(readonly id: string) {}
			onAdd() {}
			render() {}
			onRemove() {}
		}

		const windPlugin: MapPlugin = {
			id: "wind",
			label: "Wind",
			setup(ctx: PluginContext) {
				ctx.addCustomLayer("particles", (id) => new WindLayer(id));
				return () => {};
			}
		};

		const map = createMap({ config: { maptilerKey: "" } });
		map.addPlugin(windPlugin);
		expect(map.plugins.map((p) => p.id)).toEqual(["wind"]);
		map.destroy();
	});

	it("selection: host-owned, featureclick, featuresAt, featureForElement", () => {
		const map: MapContext = createMap({ config: { maptilerKey: "" } });
		const store = createMonitorsStore();
		const plugin: MapPlugin = monitorsPlugin({
			source: store.dataSource,
			layerLabel: "Monitors",
			tooltipOnTouch: false
		});
		expect(plugin.tooltipOnTouch).toBe(false);
		map.addPlugin(plugin);
		map.setSelection("monitors", { kind: "monitors", ids: ["abc"] });
		const off = map.on(
			"featureclick",
			({ pluginId, ref, touch }: { pluginId: string; ref: FeatureRef; touch: boolean }) =>
				void [pluginId, ref, touch]
		);
		const onContextMenu = (event: MouseEvent) => {
			const hits = map.featuresAt({ x: event.offsetX, y: event.offsetY });
			const row = event.target instanceof Element ? map.featureForElement(event.target) : null;
			return [hits, row];
		};
		expect(onContextMenu).toBeTypeOf("function");
		map.flyTo({ center: [-119.7, 36.7], zoom: 16 });
		map.easeTo({ center: [-119.7, 36.7], minZoom: 12 });
		expect(map.getSelection("monitors")).toEqual({ kind: "monitors", ids: ["abc"] });
		expect(decodeRef("monitor:abc")).toEqual({ kind: "monitor", id: "abc" });
		off();
		map.destroy();
		store.dispose();
	});

	it("selection: modifier picks, a cap through canSelect, and togglePick", () => {
		const map: MapContext = createMap({ config: { maptilerKey: "" } });
		const store = createMonitorsStore();
		map.addPlugin(monitorsPlugin({ source: store.dataSource, layerLabel: "Monitors" }), {
			selectionMode: "multiple",
			pickWith: "modifier",
			canSelect: (next) => (next?.ids.length ?? 0) <= 3 || "Up to 3 monitors"
		});
		map.setSelection("monitors", { kind: "monitors", ids: ["a", "b", "c"] });
		map.togglePick("monitors", { kind: "monitor", id: "d" });
		expect(map.getSelection("monitors")?.ids).toEqual(["a", "b", "c"]);
		expect(map.notice?.message).toBe("Up to 3 monitors");
		expect(map.getPickWith("monitors")).toBe("modifier");
		map.destroy();
		store.dispose();
	});

	it("a message provider (Paraglide-shaped)", () => {
		const catalog: Record<string, (params?: MessageParams) => string> = {
			mapsdk_list_button: () => "Lista"
		};
		const messages: MessageProvider = (key: MessageKey, params) => catalog[key]?.(params) ?? key;
		const map = createMap({ config: { maptilerKey: "" }, messages });
		expect(map.messages("mapsdk_list_button")).toBe("Lista");
		map.destroy();
	});

	it("HMS stores feed the HMS plugins", () => {
		const smoke = createHmsSmokeStore();
		const fires = createHmsFireStore();
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		map.addPlugin(hmsSmokePlugin({ source: smoke.dataSource, layerLabel: "Smoke" }));
		map.addPlugin(
			hmsFirePlugin({ source: fires.groups, hotspots: fires.hotspots, layerLabel: "Fires" })
		);
		expect(map.plugins.map((p) => p.id)).toEqual(["hms-smoke", "hms-fire"]);
		smoke.dispose();
		fires.dispose();
	});

	it("collocation sites draw under the monitors from a store joined to them", () => {
		const monitors = createMonitorsStore();
		const collocations = createCollocationSitesStore({ monitors });
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		map.addPlugin(
			collocationSitesPlugin({ source: collocations.dataSource, layerLabel: "Collocation sites" })
		);
		map.addPlugin(monitorsPlugin({ source: monitors.dataSource, layerLabel: "Monitors" }));
		expect(map.plugins.map((p) => p.id)).toEqual(["collocation-sites", "monitors"]);
		expect(collocations.dataSource.features).toBeNull();
		collocations.dispose();
		monitors.dispose();
		map.destroy();
	});

	it("marker shapes in a crosshair", () => {
		const svg = withCrosshair(circle("#00e400", 2), "#4A5FC6");
		expect(svg).toContain(`width="${CROSSHAIR_ICON_SIZE}"`);
	});

	it("focus area: added under the data, set in place", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		map.addPlugin(monitorsPlugin({ source: createMonitorsStore().dataSource, layerLabel: "M" }));
		const focus = focusAreaPlugin({ layerLabel: "Places" });
		map.addPlugin(focus, { before: "monitors" });
		focus.set({
			geometry: { type: "Point", coordinates: [-119.79, 36.74] },
			label: "Your location"
		});
		expect(map.plugins.map((p) => p.id)).toEqual(["focus-area", "monitors"]);
		expect(focus.features!()[0].name).toBe("Your location");
		map.destroy();
	});

	it("schools: getPesticideLocations' features as they are, a type filter, featureclick properties", async () => {
		// Stands in for @sjvair/sdk's getPesticideLocations({ region }): one site in any region.
		const site: NonNullable<SchoolsSource["features"]>["features"][number] = {
			type: "Feature",
			geometry: { type: "Point", coordinates: [-119.8, 36.75] },
			properties: {
				id: "s1",
				source: "cde-public",
				external_id: "10621666006068",
				name: "Addams Elementary",
				type: "public_school",
				type_label: "Public school"
			}
		};
		const getPesticideLocations = async (params: { region: string }) =>
			({ type: "FeatureCollection", features: params.region ? [site] : [] }) as const;
		const region = "rb2rf";
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		map.addPlugin(monitorsPlugin({ source: createMonitorsStore().dataSource, layerLabel: "M" }));
		const schools = schoolsPlugin({
			source: { status: { state: "ready" }, features: await getPesticideLocations({ region }) },
			layerLabel: "Schools and child care",
			types: ["public_school", "private_school"]
		});
		map.addPlugin(schools, { before: "monitors" });
		const seen: unknown[] = [];
		map.on("featureclick", (e) => {
			if (e.pluginId === "schools") seen.push(e.properties?.external_id);
		});
		map.pickFromList("schools", "feature:s1", false);
		expect(seen).toEqual(["10621666006068"]);
		map.destroy();
	});

	it("weather stations: the store, the plugin and the toolbar row", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		const weather = createWeatherStationsStore();
		const plugin = weatherStationsPlugin({
			source: weather.dataSource,
			layerLabel: "Weather stations"
		});
		map.addPlugin(plugin);
		const { row, defaults } = weatherStationsOptions(map);
		expect(plugin.id).toBe("weather-stations");
		expect(row.id).toBe("weatherStations");
		expect(defaults).toEqual({ weatherStations: false, "weatherStations:reading": "temperature" });
		// On a change of the reading row: weather.setReading(String(values["weatherStations:reading"]))
		weather.setReading("wind");
		expect(weather.reading).toBe("wind");
		// Off: pause polling; back on: resume it.
		weather.pauseAutoUpdate();
		weather.resumeAutoUpdate();
		expect({ dataset: WEATHER_DATASET, entryType: weatherEntryType("wind") }).toEqual({
			dataset: "weather",
			entryType: "windspeed"
		});
		weather.dispose();
		map.destroy();
	});

	it("methane plumes: the store, the plugin, the toolbar row and the popup's card", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		const plumes = createMethanePlumesStore();
		// On the row's first turn-on: await plumes.init();
		map.addPlugin(
			monitorsPlugin({ source: createMonitorsStore().dataSource, layerLabel: "Monitors" })
		);
		const openKey: string | null = null;
		const plugin = methanePlumesPlugin({
			source: plumes.dataSource,
			meta: () => plumes.meta,
			layerLabel: map.messages("mapsdk_methane_row"),
			tooltipOnTouch: false,
			showsTooltip: (refKey) => refKey !== openKey
		});
		map.addPlugin(plugin, { before: "monitors" });
		expect(plugin.id).toBe("methane-plumes");
		expect(map.plugins.map((p) => p.id)).toEqual(["methane-plumes", "monitors"]);
		const { row, defaults } = methanePlumesOptions(map);
		expect(row).toMatchObject({ kind: "checkbox", id: "methanePlumes", label: "Methane Plumes" });
		expect(defaults).toEqual({ methanePlumes: false });
		// The popup's card, mounted on `featureclick`.
		const cardProps = (properties: Readonly<Record<string, unknown>>) =>
			({
				source: properties as unknown as MethanePlumeProperties,
				meta: plumes.meta,
				messages: map.messages,
				format: map.format,
				link: true
			}) satisfies ComponentProps<typeof MethanePlumeCard>;
		expect(cardProps({}).meta).toBeNull();
		// Off: pause the refresh and remove the plugin; back on: resume it.
		plumes.pauseAutoUpdate();
		map.removePlugin(plugin.id);
		plumes.resumeAutoUpdate();
		plumes.dispose();
		map.destroy();
	});

	it("spray notices: the store, the plugin and the toolbar row", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		const notices = createSprayNoticesStore();
		// On the row's first turn-on: await notices.init();
		map.addPlugin(
			monitorsPlugin({ source: createMonitorsStore().dataSource, layerLabel: "Monitors" })
		);
		const plugin = sprayNoticesPlugin({
			source: notices.dataSource,
			meta: () => notices.meta,
			layerLabel: map.messages("mapsdk_spray_notices_row"),
			cluster: true
		});
		map.addPlugin(plugin, { before: "monitors" });
		expect(plugin.id).toBe("spray-notices");
		expect(map.plugins.map((p) => p.id)).toEqual(["spray-notices", "monitors"]);
		const { row, defaults } = sprayNoticesOptions(map);
		expect(row).toMatchObject({ kind: "checkbox", id: "sprayNotices", label: "Pesticide Sprays" });
		expect(defaults).toEqual({ sprayNotices: false });
		expect(notices.dataSource.scale).toBe(SPRAY_NOTICES_SCALE);
		expect(SPRAY_NOTICES_SCALE).toEqual({
			dataset: "pesticide-notices",
			entryType: "spray-notice"
		});
		// Off: pause the refresh and remove the plugin; back on: resume it.
		notices.pauseAutoUpdate();
		map.removePlugin(plugin.id);
		notices.resumeAutoUpdate();
		notices.dispose();
		map.destroy();
	});

	it("options toolbar: presets build the groups; the host applies a change", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		const monitors = monitorsOptions(map);
		const settings = settingsGroup(map);
		let values: OptionValues = { ...settings.defaults, pollutant: "pm25" };
		const groups = [
			...monitors.groups({ types: ["airnow"], pollutants: ["pm25", "o3"], pollutant: "pm25" })
				.groups,
			...settings.groups
		];
		expect(groups.map((g) => g.id)).toEqual(["pollutant", "monitors", "settings"]);
		function onchange(next: OptionValues, changed: string[]) {
			values = next;
			if (changed.includes("basemap")) map.basemap.select(String(next.basemap));
		}
		onchange({ ...values, basemap: "streets-v4-dark" }, ["basemap"]);
		expect(map.basemap.current).toBe("streets-v4-dark");
		map.destroy();
	});

	it("options toolbar: Marker Clusters per layer, with values saved before it", () => {
		const map = createMap({ config: { maptilerKey: "your-maptiler-key" } });
		const store = createMonitorsStore();
		const source = store.dataSource;
		const saved: OptionValues = { clustered: false };
		const settings = settingsGroup(map, {
			clusters: {
				types: [{ id: "monitors" }, { id: "sprayNotices" }, { id: "ev", label: "EV Chargers" }]
			}
		});
		// `saved` held `clustered: false`: now every type's key is false.
		const values = { ...settings.defaults, ...carryClustered(saved, settings) };
		map.addPlugin(
			monitorsPlugin({
				source,
				layerLabel: "Monitors",
				clustered: values["clustered:monitors"] !== false
			})
		);
		expect(values).toMatchObject({
			"clustered:monitors": false,
			"clustered:sprayNotices": false,
			"clustered:ev": false
		});
		expect("clustered" in values).toBe(false);
		store.dispose();
		map.destroy();
	});
});
