import { mount, unmount, untrack } from "svelte";
import { Popup } from "@maptiler/sdk";
import type { MethaneMeta } from "@sjvair/sdk";
import { maptilerMap, MethanePlumeCard, type MapContext } from "../src/lib/index.js";
import type { MethanePlumeProperties } from "../src/lib/data/index.js";

const PLUGIN_ID = "methane-plumes";

/**
 * A host's own popup for a clicked plume, with the card's links on: it stays open, so they can be
 * reached. It closes with its Close button, or when the layer leaves the map. Call it during
 * component setup.
 */
export function methanePopup(map: MapContext, meta: () => MethaneMeta | null): void {
	let popup: Popup | null = null;
	const close = () => {
		const open = popup;
		popup = null;
		open?.remove();
	};

	$effect(() =>
		untrack(() =>
			map.on("featureclick", ({ pluginId, properties, lngLat }) => {
				const gl = maptilerMap(map);
				if (pluginId !== PLUGIN_ID || !properties || !gl) return;
				close();
				const content = document.createElement("div");
				// Read live: the explorer's link comes with the meta, which can arrive after the click.
				const props = {
					source: properties as unknown as MethanePlumeProperties,
					get meta() {
						return meta();
					},
					messages: map.messages,
					format: map.format,
					link: true
				};
				const card = mount(MethanePlumeCard, { target: content, props });
				popup = new Popup({ className: "plume-popup", closeOnClick: false, maxWidth: "none" })
					.setLngLat(lngLat)
					.setDOMContent(content);
				popup.on("close", () => void unmount(card));
				popup.addTo(gl);
			})
		)
	);
	$effect(() => {
		if (!map.plugins.some((plugin) => plugin.id === PLUGIN_ID)) untrack(close);
	});
	$effect(() => close);
}
