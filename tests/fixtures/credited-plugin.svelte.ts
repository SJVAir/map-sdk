import type { MapPlugin, PluginCredit } from "../../src/lib/core/plugin.js";

/** A plugin that draws nothing and carries its own credit, which a test can change. */
export class CreditedPlugin implements MapPlugin {
	readonly id: string;
	readonly label: string;
	credit = $state.raw<PluginCredit | null>(null);

	constructor(id: string, credit: PluginCredit | null) {
		this.id = id;
		this.label = id;
		this.credit = credit;
	}

	setup() {
		return () => {};
	}
}
