import type { MethaneMeta } from "@sjvair/sdk";

/** A methane metadata that can arrive or change, as a store's does. */
export class MetaBox {
	meta = $state.raw<MethaneMeta | null>(null);

	constructor(meta: MethaneMeta | null) {
		this.meta = meta;
	}
}
