import type { FeatureCollection, Point } from "geojson";
import type { MethaneMeta } from "@sjvair/sdk";
import type { MethanePlumeProperties } from "../../src/lib/data/methane.js";

/** A made-up methane metadata, in the server's shape. */
export const METHANE_META: MethaneMeta = {
	groups: [
		{ key: "oil-gas", label: "Oil & gas", color: "#0f766e", order: 1 },
		{ key: "livestock", label: "Dairies & livestock", color: "#7c3aed", order: 2 }
	],
	attribution: {
		text: "Data by Carbon Mapper®",
		url: "https://carbonmapper.org",
		license: "Terms",
		license_url: "https://carbonmapper.org/terms"
	},
	recent: { months: 12, label: "Plumes seen in the last 12 months" },
	links: {
		source_area: "https://www.sjvair.com/tools/emissions/near/methane/?radius=1",
		methane_page: "https://www.sjvair.com/tools/emissions/methane/"
	},
	link_params: {
		source_area: [
			{ param: "lat", from: "lat" },
			{ param: "lng", from: "lng" }
		],
		methane_page: [{ param: "sector", from: "group" }]
	}
};

type Extra = Partial<Omit<MethanePlumeProperties, "plume">> & {
	plume?: Partial<MethanePlumeProperties["plume"]>;
};

/** A made-up source as the store gives it: Kern County, 4 of 30 days, newest plume Sep 13, 2026. */
export function methaneSource(id: string, extra: Extra = {}): MethanePlumeProperties {
	const { plume, ...rest } = extra;
	return {
		refKey: `feature:${id}`,
		name: "",
		value: null,
		id,
		group: "oil-gas",
		sector: "Oil & gas",
		rate: 85,
		unc: 11,
		rate_text: "85 ± 11 kg/h",
		persistence: 0.13,
		obs: 30,
		det: 4,
		county: "Kern County",
		lng: -119.5,
		lat: 35.2,
		...rest,
		plume: {
			image_url: `https://example.org/${id}.png`,
			bbox: [-119.51, 35.19, -119.49, 35.21],
			date: "2026-09-13",
			rate: 1490,
			unc: 142,
			rate_text: "1,490 ± 142 kg/h",
			...plume
		}
	};
}

export function methaneFeatures(
	...sources: MethanePlumeProperties[]
): FeatureCollection<Point, MethanePlumeProperties> {
	return {
		type: "FeatureCollection",
		features: sources.map((properties) => ({
			type: "Feature",
			geometry: { type: "Point", coordinates: [properties.lng, properties.lat] },
			properties
		}))
	};
}
