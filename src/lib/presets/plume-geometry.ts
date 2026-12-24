/** `[west, south, east, north]` in degrees. */
export type Box = [west: number, south: number, east: number, north: number];
/** What an image's shading covers: fractions of the image, from its top left. */
export type Trim = [left: number, top: number, right: number, bottom: number];
type LngLat = [number, number];
/** An image source's `coordinates`: top left, top right, bottom right, bottom left. */
export type Corners = [LngLat, LngLat, LngLat, LngLat];

/** The smallest a plume is drawn, in pixels along its longer side. */
export const MIN_PLUME_PX = 24;

/** MapLibre's world is 512 px wide at zoom 0. */
const WORLD_PX = 512;

// Web Mercator, as fractions of the world: x from the west edge, y from the north one. Sizes and
// centers are worked out in it, since that is what the map draws.
const toX = (lng: number) => (lng + 180) / 360;
const toLng = (x: number) => x * 360 - 180;
const toY = (lat: number) => {
	const sin = Math.sin((lat * Math.PI) / 180);
	return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
};
const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** The part of an image's `bbox` that `trim` covers. */
export function trimBox([w, s, e, n]: Box, [left, top, right, bottom]: Trim): Box {
	// The image is stretched evenly over its box on the map, so down it goes evenly in Mercator.
	const y0 = toY(n);
	const height = toY(s) - y0;
	return [
		w + (e - w) * left,
		toLat(y0 + height * bottom),
		w + (e - w) * right,
		toLat(y0 + height * top)
	];
}

/** The box's center as drawn. */
export function boxCenter([w, s, e, n]: Box): LngLat {
	return [(w + e) / 2, toLat((toY(s) + toY(n)) / 2)];
}

/** The box's longer side in pixels at zoom 0; it doubles with each zoom. */
export function sizeAtZoom0([w, s, e, n]: Box): number {
	return Math.max(toX(e) - toX(w), toY(s) - toY(n)) * WORLD_PX;
}

/**
 * Where to draw a plume at `zoom`: its true box, or, while that is smaller than `minPx` along its
 * longer side, the box grown to `minPx` about its own center.
 */
export function plumeCorners(box: Box, zoom: number, minPx: number = MIN_PLUME_PX): Corners {
	const size = sizeAtZoom0(box) * 2 ** zoom;
	let [w, s, e, n] = box;
	if (size > 0 && size < minPx) {
		const k = minPx / size / 2;
		const x = (toX(w) + toX(e)) / 2;
		const y = (toY(s) + toY(n)) / 2;
		const halfWidth = (toX(e) - toX(w)) * k;
		const halfHeight = (toY(s) - toY(n)) * k;
		w = toLng(x - halfWidth);
		e = toLng(x + halfWidth);
		n = toLat(y - halfHeight);
		s = toLat(y + halfHeight);
	}
	return [
		[w, n],
		[e, n],
		[e, s],
		[w, s]
	];
}
