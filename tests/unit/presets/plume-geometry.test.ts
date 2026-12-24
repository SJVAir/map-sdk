import { describe, expect, it } from "vitest";
import {
	boxCenter,
	plumeCorners,
	targetCorners,
	sizeAtZoom0,
	trimBox,
	type Box
} from "../../../src/lib/presets/plume-geometry.js";

const box: Box = [-119.5, 35.2, -119.48, 35.21];

/** Web Mercator pixels at `zoom`, with MapLibre's 512 px world. */
function px([lng, lat]: [number, number], zoom: number): [number, number] {
	const world = 512 * 2 ** zoom;
	const sin = Math.sin((lat * Math.PI) / 180);
	return [
		((lng + 180) / 360) * world,
		(0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world
	];
}

function drawn(zoom: number, minPx?: number) {
	const corners = plumeCorners(box, zoom, minPx);
	const [[left, top], , [right, bottom]] = corners.map((corner) => px(corner, zoom));
	return {
		corners,
		width: right - left,
		height: bottom - top,
		x: (left + right) / 2,
		y: (top + bottom) / 2
	};
}

/** The drawn center of `box` in pixels, which is not its middle latitude. */
function center(zoom: number) {
	const [left, top] = px([box[0], box[3]], zoom);
	const [right, bottom] = px([box[2], box[1]], zoom);
	return {
		x: (left + right) / 2,
		y: (top + bottom) / 2,
		width: right - left,
		height: bottom - top
	};
}

describe("trimBox", () => {
	it("cuts the box to fractions measured from the image's top left", () => {
		const [w, s, e, n] = trimBox([0, 0, 10, 10], [0.2, 0.1, 0.6, 0.5]);
		expect(w).toBeCloseTo(2);
		expect(s).toBeCloseTo(5, 1);
		expect(e).toBeCloseTo(6);
		expect(n).toBeCloseTo(9, 1);
	});

	it("keeps the whole box for a whole image", () => {
		const same = trimBox(box, [0, 0, 1, 1]);
		same.forEach((value, i) => expect(value).toBeCloseTo(box[i], 9));
	});
});

describe("plumeCorners", () => {
	it("is the true box, untouched, once that is large enough", () => {
		expect(plumeCorners(box, 14)).toEqual([
			[-119.5, 35.21],
			[-119.48, 35.21],
			[-119.48, 35.2],
			[-119.5, 35.2]
		]);
	});

	it.each([0, 7, 9])("is 24 px on its longer side at zoom %i, about its own center", (zoom) => {
		const plume = drawn(zoom);
		const truth = center(zoom);
		expect(Math.max(plume.width, plume.height)).toBeCloseTo(24, 2);
		expect(plume.x).toBeCloseTo(truth.x, 2);
		expect(plume.y).toBeCloseTo(truth.y, 2);
		expect(plume.width / plume.height).toBeCloseTo(truth.width / truth.height, 2);
		for (const [, lat] of plume.corners) expect(Math.abs(lat)).toBeLessThanOrEqual(85.06);
	});

	it("doesn't jump where the true size reaches 24 px", () => {
		const zoom = Math.log2(24 / sizeAtZoom0(box));
		const before = drawn(zoom - 1e-6);
		const after = drawn(zoom + 1e-6);
		expect(before.width).toBeCloseTo(after.width, 3);
		// Each about its own zoom's center: the world itself grows between the two zooms.
		expect(before.y - center(zoom - 1e-6).y).toBeCloseTo(0, 3);
		expect(after.y - center(zoom + 1e-6).y).toBeCloseTo(0, 3);
	});

	it("measures the longer side when the plume is taller than wide", () => {
		const tall: Box = [-119.5, 35.2, -119.495, 35.23];
		const [[, top], , [, bottom]] = plumeCorners(tall, 7).map((corner) => px(corner, 7));
		expect(bottom - top).toBeCloseTo(24, 2);
	});

	it("takes another smallest size", () => {
		expect(drawn(7, 40).width).toBeCloseTo(40, 2);
	});
});

describe("targetCorners", () => {
	const spans = (corners: ReturnType<typeof plumeCorners>, zoom: number) => {
		const [[left, top], , [right, bottom]] = corners.map((corner) => px(corner, zoom));
		return [right - left, bottom - top];
	};

	it("is the drawn plume, widened to 24 px where the plume is narrower", () => {
		const tall: Box = [-119.502, 35.19, -119.498, 35.21];
		const drawn = plumeCorners(tall, 7);
		const target = targetCorners(tall, 7);
		expect(spans(drawn, 7)[0]).toBeLessThan(10);
		expect(spans(target, 7)[0]).toBeCloseTo(24, 3);
		expect(spans(target, 7)[1]).toBeCloseTo(spans(drawn, 7)[1], 3);
		expect(targetCorners(tall, 18)).toEqual(plumeCorners(tall, 18));
	});

	it("is 24 px square around a point", () => {
		const target = targetCorners([-119.5, 35.2, -119.5, 35.2], 9);
		for (const span of spans(target, 9)) expect(span).toBeCloseTo(24, 3);
	});
});

describe("boxCenter", () => {
	it("is where the drawn plume's center is", () => {
		const [x, y] = px(boxCenter(box), 9);
		expect(x).toBeCloseTo(center(9).x, 4);
		expect(y).toBeCloseTo(center(9).y, 4);
	});
});
