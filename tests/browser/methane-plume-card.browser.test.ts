import axe from "axe-core";
import { mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import { createDefaultFormat } from "../../src/lib/data/format.js";
import { defaultMessages } from "../../src/lib/data/messages.js";
import { MethanePlumeCard } from "../../src/lib/index.js";
import { reactiveProps } from "../../src/lib/presets/reactive-props.svelte.js";
import { METHANE_META, methaneSource } from "../fixtures/methane.js";

vi.mock("esm-env", () => ({ BROWSER: true, DEV: true, NODE: false }));

const EXPLORER = "See this area in the explorer";
const providers = {
	messages: defaultMessages,
	// A device far from Pacific: the plume's day must not move.
	format: createDefaultFormat("Pacific/Kiritimati")
};
const props = (extra: object = {}) => ({
	source: methaneSource("a"),
	meta: METHANE_META,
	...providers,
	...extra
});
const text = (el: Element) => el.textContent!.replace(/\s+/g, " ").trim();

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe("MethanePlumeCard", () => {
	it("keeps the plume's own rate apart from the source's average", async () => {
		const { container } = await render(MethanePlumeCard, props());
		expect(text(container)).toMatch(/^Oil & gas methane source Kern County/);

		const group = (name: string) => text(page.getByRole("group", { name }).element());
		expect(group("Newest plume")).toBe("Newest plume Sep 13, 2026 Rate 1,490 ± 142 kg/h");
		expect(group("All observations")).toBe(
			"All observations Average rate 85 ± 11 kg/h Plume seen 4 of 30 days observed " +
				"Carbon Mapper's estimate for this source over all the days it was observed, " +
				"not this plume's rate."
		);
	});

	it("has the credit and no link by default", async () => {
		const { container } = await render(MethanePlumeCard, props());
		expect(container.querySelector("a")).toBeNull();
		expect(text(container)).toContain("Data by Carbon Mapper®");
		expect(text(container)).not.toContain(EXPLORER);
	});

	it("links to the explorer and the credit's site where it can be clicked", async () => {
		await render(MethanePlumeCard, props({ link: true }));
		const explorer = page.getByRole("link", { name: EXPLORER }).element();
		expect(explorer.getAttribute("href")).toBe(
			"https://www.sjvair.com/tools/emissions/near/methane/?radius=1&lat=35.2&lng=-119.5"
		);
		// The browser's own tooltip, which screen readers get as the link's description.
		expect(explorer.getAttribute("title")).toBe("Sign-in required");
		expect(explorer.textContent).not.toContain("ign-in");
		const credit = page.getByRole("link", { name: "Data by Carbon Mapper®" }).element();
		expect(credit.getAttribute("href")).toBe("https://carbonmapper.org/");
		for (const link of [explorer, credit]) {
			expect(link.getAttribute("target")).toBe("_blank");
			expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		}
	});

	it("works mounted outside a map, and gains its link when the meta arrives", async () => {
		const target = document.body.appendChild(document.createElement("div"));
		const live = reactiveProps({
			source: methaneSource("a"),
			meta: null as typeof METHANE_META | null,
			...providers,
			link: true
		});
		const card = mount(MethanePlumeCard, { target, props: live });
		await vi.waitFor(() => expect(text(target)).toContain("Data by Carbon Mapper®"));
		expect(target.querySelector("a")).toBeNull();
		live.meta = METHANE_META;
		await vi.waitFor(() => expect(target.querySelectorAll("a")).toHaveLength(2));
		live.source = methaneSource("b", { county: "Fresno County", lat: 36.5 });
		await vi.waitFor(() => expect(text(target)).toContain("Fresno County"));
		expect(target.querySelector("a")!.href).toContain("lat=36.5");
		await unmount(card);
	});

	it.each([
		["a script address", { links: { ...METHANE_META.links, source_area: "javascript:alert(1)" } }],
		["no link params", { link_params: undefined }],
		["no links", { links: undefined }]
	])("leaves the explorer link out with %s", async (_name, extra) => {
		const errors = vi.spyOn(console, "error");
		const { container } = await render(
			MethanePlumeCard,
			props({ link: true, meta: { ...METHANE_META, ...extra } })
		);
		expect(text(container)).not.toContain(EXPLORER);
		expect(text(container)).toContain("Kern County");
		expect(errors).not.toHaveBeenCalled();
	});

	it("reads sensibly with blanks and an unreadable day", async () => {
		const { container } = await render(
			MethanePlumeCard,
			props({
				source: methaneSource("a", {
					county: " ",
					sector: "",
					rate_text: "",
					plume: { date: "soon", rate_text: "" }
				})
			})
		);
		expect(text(container)).toMatch(/^Methane source Newest plume soon All observations/);
		expect(text(container)).not.toMatch(/undefined|Invalid|Average rate/);
		expect([...container.querySelectorAll("p, dd")].filter((el) => !text(el))).toEqual([]);
	});

	it.each([false, true])("has no axe violations (link %s)", async (link) => {
		const { container } = await render(MethanePlumeCard, props({ link }));
		expect((await axe.run(container)).violations).toEqual([]);
	});
});
