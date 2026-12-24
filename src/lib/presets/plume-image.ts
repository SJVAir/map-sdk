import type { Trim } from "./plume-geometry.js";

/** The canvas a plume's image will be drawn on: one transparent pixel until then. */
export function createPlumeCanvas(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	// MapLibre can't upload a canvas that never had a context.
	canvas.getContext("2d");
	return canvas;
}

/**
 * Downloads a plume's image and draws the part with shading on `canvas`, sized to it. The images
 * are mostly empty, so what the map sizes and places is the shading, not the image. Resolves to
 * where the shading was, or null when nothing in the image is visible; rejects when it can't be
 * fetched or read, or once `signal` aborts.
 *
 * Its pixels are read, so it is loaded with `fetch`: the mobile app's `fetch` isn't held to the
 * image server's allowed origins, and an `Image` would be.
 */
export async function drawPlume(
	url: string,
	canvas: HTMLCanvasElement,
	signal: AbortSignal
): Promise<Trim | null> {
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error(`map-sdk: a plume image failed to load (${response.status})`);
	const bitmap = await createImageBitmap(await response.blob());
	try {
		signal.throwIfAborted();
		const { width, height } = bitmap;
		const whole = document.createElement("canvas");
		whole.width = width;
		whole.height = height;
		const context = whole.getContext("2d", { willReadFrequently: true })!;
		context.drawImage(bitmap, 0, 0);
		const { data } = context.getImageData(0, 0, width, height);
		let left = width;
		let top = height;
		let right = 0;
		let bottom = 0;
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				if (data[(y * width + x) * 4 + 3] === 0) continue;
				left = Math.min(left, x);
				right = Math.max(right, x + 1);
				top = Math.min(top, y);
				bottom = Math.max(bottom, y + 1);
			}
		}
		if (right === 0) return null;
		const w = right - left;
		const h = bottom - top;
		// Two pixels at least: MapLibre uploads a still canvas again only when its size changes, and
		// the blank one is a single pixel.
		canvas.width = Math.max(w, 2);
		canvas.height = Math.max(h, 2);
		const trimmed = canvas.getContext("2d")!;
		trimmed.imageSmoothingEnabled = false;
		trimmed.drawImage(whole, left, top, w, h, 0, 0, canvas.width, canvas.height);
		return [left / width, top / height, right / width, bottom / height];
	} finally {
		bitmap.close();
	}
}
