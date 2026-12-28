import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/** A server that stops answering while the map opens: the monitors requests are held, not failed. */

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url));

test("a held monitors load ends in an error, and Try again brings the markers", async ({
	page
}) => {
	let answering = false;
	await page.clock.install();
	await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
	await page.route("**/api/2.0/monitors/**", async (route) => {
		if (!answering) return;
		const name = new URL(route.request().url()).pathname
			.replace(/^\/api\/2\.0\/|\/$/g, "")
			.replaceAll("/", "-");
		await route.fulfill({ contentType: "application/json", body: fixture(name) });
	});
	await page.route(/^https:\/\/api\.maptiler\.com\//, (route) =>
		new URL(route.request().url()).pathname.endsWith("/style.json")
			? route.fulfill({ contentType: "application/json", body: fixture("maptiler-empty-style") })
			: route.fulfill({ status: 204, body: "" })
	);
	await page.goto("/");

	const status = page.getByTestId("today-status");
	const panel = page.getByRole("region", { name: "Live map (monitor-map setup)", exact: true });
	const scaleHeading = panel.getByRole("heading", { level: 3, name: /^PM2\.5/ });
	await expect(status).toHaveText("loading");
	await page.clock.fastForward(30_000);
	await expect(status).toHaveText("loading");
	await page.clock.fastForward(16_000);
	await expect(status).toHaveText("error");

	answering = true;
	await panel
		.locator(".mapsdk-legend-status", { hasText: "Monitors isn't available" })
		.getByRole("button", { name: "Try again" })
		.click();
	await expect(status).toHaveText("5 features");
	// The metadata provider's hung request is replaced too: without the scale, no marker is drawn.
	await page.clock.fastForward(16_000);
	await expect(scaleHeading).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() => {
				type Gl = { queryRenderedFeatures(): Array<{ layer: { id: string } }> };
				const demo = (window as unknown as { __mapsdkDemo: Record<string, { gl: Gl }> })
					.__mapsdkDemo;
				return demo.today.gl
					.queryRenderedFeatures()
					.filter(({ layer }) => layer.id.includes(":monitors:")).length;
			})
		)
		.toBeGreaterThan(0);
});
