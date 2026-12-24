import type { FeatureCollection, Geometry } from "geojson";
import {
	hmsFirePlugin,
	hmsOptions,
	hmsSmokePlugin,
	methanePlumesOptions,
	methanePlumesPlugin,
	monitorsOptions,
	monitorsPlugin,
	weatherStationsOptions,
	weatherStationsPlugin,
	settingsGroup,
	sprayNoticesOptions,
	sprayNoticesPlugin,
	type ClusterType,
	type MapContext,
	type OptionGroup,
	type OptionValues,
	type WeatherReading
} from "../src/lib/index.js";
import type { DataSource, MonitorFeatureProperties } from "../src/lib/data/index.js";
import type {
	createHmsFireStore,
	createHmsSmokeStore,
	createMethanePlumesStore,
	createMonitorsStore,
	createSprayNoticesStore,
	createWeatherStationsStore
} from "../src/lib/stores/index.js";
import { DemoSprayNotices } from "./spray-sample.svelte.js";
import { ICONS } from "./toolbar-icons.js";

/** The demo's layers that cluster, each with its own Marker Clusters switch. */
const CLUSTER_TYPES: ClusterType[] = [
	{ id: "monitors", icon: ICONS.monitors },
	{ id: "sprayNotices", icon: ICONS.spray }
];

type MonitorsStore = ReturnType<typeof createMonitorsStore>;

/** The monitors the toolbar's rows leave on: their type, Inactive, and Inside. */
class FilteredMonitors implements DataSource<MonitorFeatureProperties> {
	#store: MonitorsStore;
	#values: () => OptionValues;
	constructor(store: MonitorsStore, values: () => OptionValues) {
		this.#store = store;
		this.#values = values;
	}
	get status() {
		return this.#store.dataSource.status;
	}
	get scale() {
		return this.#store.dataSource.scale;
	}
	features = $derived.by((): FeatureCollection<Geometry, MonitorFeatureProperties> | null => {
		const all = this.#store.dataSource.features;
		if (!all) return null;
		const v = this.#values();
		return {
			...all,
			features: all.features.filter(({ properties: p }) => {
				if (v[`type:${p.type}`] === false) return false;
				if (!p.isActive && v.inactive !== true) return false;
				if (p.location === "inside" && v.inside !== true) return false;
				return true;
			})
		};
	});
}

/**
 * The demo's monitor-map setup driven by an options toolbar, as a host wires one: the host owns
 * the values, builds the groups from map-sdk's presets, and applies each change to its plugins.
 */
export class TodayOptions {
	#own = $state.raw<OptionValues>({});
	/**
	 * The host's values, with a type that arrived after the defaults were made counted as on (as a
	 * host fills defaults in for data that loads later).
	 */
	values = $derived.by((): OptionValues => {
		const filled: OptionValues = {};
		for (const type of this.#types) filled[`type:${type}`] = true;
		return { ...filled, ...this.#own };
	});
	defaults = $state.raw<OptionValues>({});
	#map: MapContext;
	#monitors: MonitorsStore;
	#smoke: ReturnType<typeof createHmsSmokeStore>;
	#fire: ReturnType<typeof createHmsFireStore>;
	#weather: ReturnType<typeof createWeatherStationsStore>;
	#spray: ReturnType<typeof createSprayNoticesStore>;
	#methane: ReturnType<typeof createMethanePlumesStore>;
	#openPlume: () => string | null;
	#spraySource: DemoSprayNotices;
	#presets: ReturnType<typeof monitorsOptions>;
	#filtered: FilteredMonitors;
	#types = $derived.by(() => {
		const seen: string[] = [];
		for (const f of this.#monitors.dataSource.features?.features ?? []) {
			if (!seen.includes(f.properties.type)) seen.push(f.properties.type);
		}
		return seen.sort();
	});

	constructor(
		map: MapContext,
		stores: {
			monitors: MonitorsStore;
			smoke: ReturnType<typeof createHmsSmokeStore>;
			fire: ReturnType<typeof createHmsFireStore>;
			weather: ReturnType<typeof createWeatherStationsStore>;
			spray: ReturnType<typeof createSprayNoticesStore>;
			methane: ReturnType<typeof createMethanePlumesStore>;
			/** The methane source the host's popup shows. */
			openPlume: () => string | null;
		}
	) {
		this.#map = map;
		this.#monitors = stores.monitors;
		this.#smoke = stores.smoke;
		this.#fire = stores.fire;
		this.#weather = stores.weather;
		this.#spray = stores.spray;
		this.#methane = stores.methane;
		this.#openPlume = stores.openPlume;
		this.#spraySource = new DemoSprayNotices(stores.spray);
		this.#presets = monitorsOptions(map);
		this.#filtered = new FilteredMonitors(stores.monitors, () => this.values);
	}

	groups = $derived.by((): OptionGroup[] => {
		const features = this.#monitors.dataSource.features?.features ?? [];
		const monitors = this.#presets.groups({
			types: this.#types,
			pollutants: [...this.#monitors.availableEntryTypes],
			pollutant: (this.values.pollutant as string | undefined) ?? this.#monitors.entryType,
			hasInactive: features.some((f) => !f.properties.isActive),
			hasInside: features.some((f) => f.properties.location === "inside"),
			icons: { monitors: ICONS.monitors }
		});
		const fire = hmsOptions(this.#map, { icon: ICONS.fire });
		const spray = sprayNoticesOptions(this.#map, { icons: { row: ICONS.spray } });
		const methane = methanePlumesOptions(this.#map, { icons: { row: ICONS.methane } });
		const weather = weatherStationsOptions(this.#map, { icons: { row: ICONS.weather } });
		const layers: OptionGroup = {
			id: "layers",
			label: this.#map.messages("mapsdk_options_layers"),
			icon: ICONS.layers,
			cluster: "options",
			rows: [fire.row, spray.row, methane.row, weather.row]
		};
		const settings = settingsGroup(this.#map, {
			icon: ICONS.settings,
			clusters: { icon: ICONS.clusters, types: CLUSTER_TYPES },
			basemap: { icons: { basemap: ICONS.basemap, theme: ICONS.theme } },
			reset: { icon: ICONS.reset }
		});
		return [...monitors.groups, layers, ...settings.groups];
	});

	/** The first values: every preset's defaults. */
	start(): void {
		const monitors = this.#presets.groups({
			types: this.#types,
			pollutants: [...this.#monitors.availableEntryTypes],
			pollutant: this.#monitors.entryType
		});
		const defaults = {
			...monitors.defaults,
			pollutant: this.#monitors.entryType ?? "pm25",
			...hmsOptions(this.#map).defaults,
			...sprayNoticesOptions(this.#map).defaults,
			...methanePlumesOptions(this.#map).defaults,
			...weatherStationsOptions(this.#map).defaults,
			...settingsGroup(this.#map, { clusters: { types: CLUSTER_TYPES } }).defaults
		};
		this.defaults = defaults;
		this.apply(defaults, Object.keys(defaults));
	}

	/** A change from the toolbar (or the host): store it, then apply what changed. */
	apply = (values: OptionValues, changed: string[]): void => {
		this.#own = values;
		const map = this.#map;
		if (changed.includes("pollutant") && typeof values.pollutant === "string") {
			if (values.pollutant !== this.#monitors.entryType)
				this.#monitors.entryTypeFor(values.pollutant);
		}
		if (changed.includes("basemap") && typeof values.basemap === "string") {
			map.basemap.select(values.basemap);
		}
		if (changed.includes("weatherStations:reading")) {
			this.#weather.setReading(values["weatherStations:reading"] as WeatherReading);
		}
		const weatherOn = values.weatherStations === true;
		const weatherChanged = changed.includes("weatherStations");
		if (weatherChanged && weatherOn) {
			this.#weather.init().catch(() => {});
			this.#weather.resumeAutoUpdate();
			if (!map.plugins.some((p) => p.id === "weather-stations")) {
				map.addPlugin(
					weatherStationsPlugin({
						source: this.#weather.dataSource,
						layerLabel: "Weather stations",
						id: "weather-stations"
					})
				);
			}
		} else if (weatherChanged) {
			this.#weather.pauseAutoUpdate();
			map.removePlugin("weather-stations");
		}
		if (
			changed.includes("clustered:monitors") ||
			(weatherChanged && weatherOn) ||
			!map.plugins.some((p) => p.id === "monitors")
		) {
			map.removePlugin("monitors");
			map.addPlugin(
				monitorsPlugin({
					source: this.#filtered,
					layerLabel: "Monitors",
					id: "monitors",
					selectable: true,
					selectedStyle: "enlarge",
					clustered: values["clustered:monitors"] !== false
				}),
				{
					selectionMode: "single",
					// Weather stations go on top; monitors sit just below them.
					...(map.plugins.some((p) => p.id === "weather-stations")
						? { before: "weather-stations" }
						: {})
				}
			);
		}
		// Spray notices: below the monitors, with their own Marker Clusters switch; loaded on the
		// first turn-on.
		const sprayOn = values.sprayNotices === true;
		if (
			changed.includes("sprayNotices") ||
			(sprayOn && changed.includes("clustered:sprayNotices"))
		) {
			const shown = map.plugins.some((p) => p.id === "spray-notices");
			if (shown) map.removePlugin("spray-notices");
			if (sprayOn) {
				this.#spray.init().catch(() => {});
				this.#spray.resumeAutoUpdate();
				map.addPlugin(
					sprayNoticesPlugin({
						source: this.#spraySource,
						meta: this.#spraySource.meta,
						layerLabel: map.messages("mapsdk_spray_notices_row"),
						cluster: values["clustered:sprayNotices"] !== false
					}),
					{ before: "monitors" }
				);
			} else if (shown) {
				this.#spray.pauseAutoUpdate();
			}
		}
		// Methane plumes: below the monitors. A tap opens the demo's popup, so it leaves no tooltip.
		if (changed.includes("methanePlumes")) {
			if (values.methanePlumes === true) {
				this.#methane.init().catch(() => {});
				this.#methane.resumeAutoUpdate();
				if (!map.plugins.some((p) => p.id === "methane-plumes")) {
					map.addPlugin(
						methanePlumesPlugin({
							source: this.#methane.dataSource,
							meta: () => this.#methane.meta,
							layerLabel: map.messages("mapsdk_methane_row"),
							tooltipOnTouch: false,
							showsTooltip: (refKey) => refKey !== this.#openPlume()
						}),
						{ before: "monitors" }
					);
				}
			} else {
				this.#methane.pauseAutoUpdate();
				map.removePlugin("methane-plumes");
			}
		}
		if (changed.includes("fireAndSmoke")) {
			if (values.fireAndSmoke) {
				if (!map.plugins.some((p) => p.id === "hms-smoke")) {
					map.addPlugin(
						hmsSmokePlugin({
							source: this.#smoke.dataSource,
							layerLabel: "Smoke",
							id: "hms-smoke"
						}),
						{ before: "collocation-sites" }
					);
					map.addPlugin(
						hmsFirePlugin({
							source: this.#fire.groups,
							hotspots: this.#fire.hotspots,
							layerLabel: "Fires",
							id: "hms-fire"
						}),
						{ before: "collocation-sites" }
					);
				}
			} else {
				map.removePlugin("hms-smoke");
				map.removePlugin("hms-fire");
			}
		}
	};
}
