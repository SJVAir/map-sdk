import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { createDefaultFormat } from "../../src/lib/data/format.js";
import { defaultMessages } from "../../src/lib/data/messages.js";
import type { Scale } from "../../src/lib/data/scale-types.js";
import type { SprayNoticeGroupProperties } from "../../src/lib/data/spray-notices.js";
import SprayNoticeClusterTooltip from "../../src/lib/presets/SprayNoticeClusterTooltip.svelte";
import SprayNoticeTooltip from "../../src/lib/presets/SprayNoticeTooltip.svelte";
import { sprayNoticeScale } from "../fixtures/scales.js";
import { SPRAY_META, sprayGroup, sprayNotice } from "../fixtures/spray-notices.js";

// The host's Tailwind utilities the card uses (Tailwind 4's defaults), so heights read as in a host.
const HOST_CSS = `
	.text-xs { font-size: 0.75rem; line-height: 1rem; }
	.text-sm { font-size: 0.875rem; line-height: 1.25rem; }
	.text-lg { font-size: 1.125rem; line-height: 1.75rem; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
		overflow: hidden; clip-path: inset(50%); white-space: nowrap; border-width: 0; }
	body { font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.5; }
	p { margin: 0; }
`;
document.head.append(Object.assign(document.createElement("style"), { textContent: HOST_CSS }));

const format = createDefaultFormat("America/Los_Angeles");
const SOURCE = "Source: California Department of Pesticide Regulation, SprayDays";
const EXPLAINER = SPRAY_META.explainer!.summary;

const text = (root: Element) => root.textContent!.replace(/\s+/g, " ").trim();

function show(
	group: SprayNoticeGroupProperties,
	scale: Scale | null = sprayNoticeScale,
	formatter = format
) {
	render(SprayNoticeTooltip, {
		group,
		scale,
		meta: SPRAY_META,
		messages: defaultMessages,
		format: formatter
	});
	return [...document.querySelectorAll<HTMLElement>(".mapsdk-spray-tip")].at(-1)!;
}

const rows = (root: HTMLElement) => root.querySelectorAll(".mapsdk-spray-row");

/** `n` notices half a day apart, all field fumigation of K-PAM HL. */
const many = (n: number) =>
	Array.from({ length: n }, (_, i) => sprayNotice(`n${i + 1}`, { hours: i * 12 }));

describe("SprayNoticeTooltip", () => {
	it("one notice: the level, county, section, tag, and every fact", async () => {
		const root = show(sprayGroup([sprayNotice("n1")]));
		const all = text(root);
		expect(all).toContain("Spray notice");
		expect(root.querySelector(".mapsdk-spray-title")!.textContent).toBe("Kern County");
		expect(all).toContain("Section MDM-T29S-R25E-08 (the square mile, not the field)");
		expect(all).toContain("Window open");
		expect(all).toContain("Scheduled Mon Dec 14, 7:30 am");
		expect(all).toContain("May begin through Fri Dec 18, 7:30 am");
		expect(all).toContain("Method Field fumigation");
		expect(all).toContain("Treated 23.48 Acres");
		expect(all).toContain("Product K-PAM HL");
		expect(all).toContain("Chemical Metam-potassium ⚠ of concern");
		// The whole explainer, caveat included: "a plan, not proof" is its second sentence.
		expect(all).toContain(EXPLAINER);
		expect(all).toContain("plan, not proof");
		expect(all).toContain(SOURCE);
	});

	it("the swatch takes the level's color", async () => {
		const root = show(sprayGroup([sprayNotice("n1")]));
		const swatch = root.querySelector(".mapsdk-spray-swatch") as HTMLElement;
		expect(getComputedStyle(swatch).backgroundColor).toBe("rgb(230, 73, 128)");
	});

	it("an upcoming notice reads Upcoming", async () => {
		const root = show(sprayGroup([sprayNotice("n1", { state: "upcoming" })]));
		expect(text(root)).toContain("Upcoming");
		expect(text(root)).not.toContain("Window open");
	});

	it("empty lists read None listed; no amount reads Not given", async () => {
		const root = show(
			sprayGroup([sprayNotice("n1", { products: [], chemicals: [], treated_amount: null })])
		);
		expect(text(root)).toContain("Products None listed");
		expect(text(root)).toContain("Chemicals None listed");
		expect(text(root)).toContain("Treated Not given");
	});

	it("missing section and county read the variants", async () => {
		const root = show(sprayGroup([sprayNotice("n1", { section: null, county: null })]));
		expect(root.querySelector(".mapsdk-spray-title")!.textContent).toBe("County not given");
		expect(text(root)).toContain("Section not given");
	});

	it("several notices: the count, one row each, no products", async () => {
		const notices = many(3);
		notices[1] = { ...notices[1], state: "upcoming", aerial_ground: "G" };
		const root = show(sprayGroup(notices));
		const all = text(root);
		expect(all).toContain("3 spray notices");
		expect(rows(root)).toHaveLength(3);
		expect([...rows(root)[0].children].map(text)).toEqual([
			"Mon Dec 14, 7:30 am Window open",
			"Field fumigation · 23.48 Acres · Metam-potassium ⚠ of concern"
		]);
		expect(text(rows(root)[1])).toContain("Upcoming Ground · 23.48 Acres");
		expect(all).not.toContain("K-PAM HL");
		expect(all).not.toContain("+");
		expect(all).toContain(SOURCE);
		expect(all).toContain("plan, not proof");
	});

	it("off a Pacific device, times say PT in both forms", async () => {
		const eastern = createDefaultFormat("America/New_York");
		const one = show(sprayGroup([sprayNotice("n1")]), sprayNoticeScale, eastern);
		expect(text(one)).toContain("Scheduled Mon Dec 14, 7:30 am PT");
		expect(text(one)).toContain("May begin through Fri Dec 18, 7:30 am PT");
		const several = show(sprayGroup(many(2)), sprayNoticeScale, eastern);
		expect(text(rows(several)[0].firstElementChild!)).toBe("Mon Dec 14, 7:30 am PT Window open");
		expect(text(rows(several)[1].firstElementChild!)).toBe("Mon Dec 14, 7:30 pm PT Window open");
	});

	it("a row's of concern is for screen readers only, beside the glyph", async () => {
		const root = show(sprayGroup(many(2)));
		const hidden = rows(root)[0].querySelector(".sr-only") as HTMLElement;
		expect(hidden.textContent!.trim()).toBe("of concern");
		// Read as shown: no gap between the glyph and the next separator.
		const two = [
			{ id: "c1", name: "A", display_name: "Alpha", is_of_concern: true },
			{ id: "c2", name: "B", display_name: "Beta", is_of_concern: false }
		];
		const shown = show(sprayGroup([sprayNotice("n1", { chemicals: two }), sprayNotice("n2")]));
		const line = rows(shown)[0].lastElementChild!.cloneNode(true) as Element;
		for (const words of line.querySelectorAll(".sr-only")) words.remove();
		expect(line.textContent).toBe("Field fumigation · 23.48 Acres · Alpha ⚠, Beta");
	});

	it("13 notices: five rows and a summary of the other eight", async () => {
		const notices = many(13).map((n, i) =>
			i === 9
				? {
						...n,
						aerial_ground: "G" as const,
						chemicals: [
							{ id: "c3", name: "CHLOROPICRIN", display_name: "Chloropicrin", is_of_concern: true }
						]
					}
				: n
		);
		const root = show(sprayGroup(notices));
		expect(rows(root)).toHaveLength(5);
		const rest = text(root.querySelector(".mapsdk-spray-rest")!);
		expect(rest).toBe(
			"+ 8 more, Dec 16–Dec 20: 7 Field fumigation, 1 Ground · Metam-potassium ⚠ of concern, Chloropicrin ⚠ of concern"
		);
	});

	it("the rest's chemicals sit where the translated template puts them", async () => {
		const messages = ((key, params) =>
			key === "mapsdk_spray_summary"
				? `{chemicals} | ${params!.count} more`
				: defaultMessages(key, params)) as typeof defaultMessages;
		render(SprayNoticeTooltip, {
			group: sprayGroup(many(7)),
			scale: sprayNoticeScale,
			meta: SPRAY_META,
			messages,
			format
		});
		const root = [...document.querySelectorAll<HTMLElement>(".mapsdk-spray-tip")].at(-1)!;
		expect(text(root.querySelector(".mapsdk-spray-rest")!)).toBe(
			"Metam-potassium ⚠ of concern | 2 more"
		);
	});

	it("the rest with no chemicals reads the template without them", async () => {
		const notices = many(7).map((n) => ({ ...n, chemicals: [] }));
		const root = show(sprayGroup(notices));
		expect(text(root.querySelector(".mapsdk-spray-rest")!)).toBe(
			"+ 2 more, Dec 16–Dec 17: 2 Field fumigation"
		);
	});

	it("a group with no notices shows nothing", async () => {
		const { container } = await render(SprayNoticeTooltip, {
			group: sprayGroup([]),
			scale: sprayNoticeScale,
			meta: SPRAY_META,
			messages: defaultMessages,
			format
		});
		expect(container.querySelector(".mapsdk-spray-tip")).toBeNull();
		expect(container.textContent!.trim()).toBe("");
	});

	it("no scale yet: the count chip and no source line", async () => {
		const root = show(sprayGroup([sprayNotice("n1")]), null);
		expect(text(root)).toContain("1 spray notice");
		expect(text(root)).not.toContain("Source:");
		expect(root.querySelector(".mapsdk-spray-swatch")).toHaveClass("neutral");
	});

	it("stays short: five rows at most, one summary line, nothing scrolls", async () => {
		// The structure keeps the card short; the heights are ceilings with room for a line or two
		// of wrap, since they depend on the machine's system-ui font (measured 277px and 403px in
		// Chromium on Linux at the phone-sized 20rem). A tight bound would fail on another font.
		const one = show(sprayGroup([sprayNotice("n1")]));
		expect(one.scrollHeight).toBeLessThanOrEqual(one.clientHeight);
		expect(one.getBoundingClientRect().height).toBeLessThanOrEqual(340);
		const crowded = show(sprayGroup(many(13)));
		expect(rows(crowded)).toHaveLength(5);
		expect(crowded.querySelectorAll(".mapsdk-spray-rest")).toHaveLength(1);
		for (const box of [crowded, ...crowded.querySelectorAll<HTMLElement>("*")]) {
			expect(getComputedStyle(box).overflowY).not.toMatch(/auto|scroll/);
		}
		expect(crowded.scrollHeight).toBeLessThanOrEqual(crowded.clientHeight);
		expect(crowded.getBoundingClientRect().height).toBeLessThanOrEqual(460);
	});

	it("has no axe violations", async () => {
		const one = show(sprayGroup([sprayNotice("n1")]));
		expect((await axe.run(one)).violations).toEqual([]);
		const several = show(sprayGroup(many(13)));
		expect((await axe.run(several)).violations).toEqual([]);
	});
});

describe("SprayNoticeClusterTooltip", () => {
	it("says how many notices in how many sections", async () => {
		render(SprayNoticeClusterTooltip, { notices: 7, sections: 3, messages: defaultMessages });
		const root = [...document.querySelectorAll(".mapsdk-spray-cluster")].at(-1)!;
		expect(text(root)).toBe("7 spray notices in 3 sections");
	});
});
