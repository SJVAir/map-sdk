<script lang="ts">
	import type { MessageProvider } from "../data/messages.js";

	// A spray notices bubble's content: how many notices it gathers, in how many sections.

	interface Props {
		/** The notices the bubble sums (its `notices` aggregate). */
		notices: number;
		/** The sections it gathers (its point count). */
		sections: number;
		messages: MessageProvider;
	}

	let { notices, sections, messages }: Props = $props();

	const text = $derived(
		messages("mapsdk_spray_cluster", {
			notices: messages("mapsdk_spray_notice_count", { count: notices }),
			sections: messages("mapsdk_spray_section_count", { count: sections })
		})
	);
</script>

<p class="mapsdk-spray-cluster text-sm">{text}</p>

<style>
	.mapsdk-spray-cluster {
		margin: 0;
	}
</style>
