import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlumeCanvas, drawPlume } from "../../src/lib/presets/plume-image.js";

/** A transparent PNG with one filled block. */
async function png(
	width: number,
	height: number,
	block?: { x: number; y: number; w: number; h: number; color: string }
): Promise<Blob> {
	const canvas = new OffscreenCanvas(width, height);
	const g = canvas.getContext("2d")!;
	if (block) {
		g.fillStyle = block.color;
		g.fillRect(block.x, block.y, block.w, block.h);
	}
	return canvas.convertToBlob({ type: "image/png" });
}

function serve(response: Response) {
	return vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
}

const URL_ = "https://example.org/plume.png";
const signal = () => new AbortController().signal;

afterEach(() => vi.restoreAllMocks());

describe("createPlumeCanvas", () => {
	it("is one transparent pixel", () => {
		const canvas = createPlumeCanvas();
		expect([canvas.width, canvas.height]).toEqual([1, 1]);
		expect(canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data[3]).toBe(0);
	});
});

describe("drawPlume", () => {
	it("trims the image to its shading and says where that was", async () => {
		serve(new Response(await png(100, 100, { x: 30, y: 40, w: 20, h: 10, color: "#ff0000" })));
		const canvas = createPlumeCanvas();
		expect(await drawPlume(URL_, canvas, signal())).toEqual([0.3, 0.4, 0.5, 0.5]);
		expect([canvas.width, canvas.height]).toEqual([20, 10]);
		expect([...canvas.getContext("2d")!.getImageData(10, 5, 1, 1).data]).toEqual([255, 0, 0, 255]);
	});

	it("finds shading that touches the image's edges", async () => {
		serve(new Response(await png(10, 8, { x: 0, y: 0, w: 10, h: 8, color: "#00f" })));
		expect(await drawPlume(URL_, createPlumeCanvas(), signal())).toEqual([0, 0, 1, 1]);
	});

	it("draws one-pixel shading on two, so the map sees the canvas change size", async () => {
		serve(new Response(await png(10, 10, { x: 4, y: 4, w: 1, h: 1, color: "#f00" })));
		const canvas = createPlumeCanvas();
		expect(await drawPlume(URL_, canvas, signal())).toEqual([0.4, 0.4, 0.5, 0.5]);
		expect([canvas.width, canvas.height]).toEqual([2, 2]);
		expect([...canvas.getContext("2d")!.getImageData(1, 1, 1, 1).data]).toEqual([255, 0, 0, 255]);
	});

	it("gives null, and leaves the canvas alone, for an image with nothing in it", async () => {
		serve(new Response(await png(50, 50)));
		const canvas = createPlumeCanvas();
		expect(await drawPlume(URL_, canvas, signal())).toBeNull();
		expect([canvas.width, canvas.height]).toEqual([1, 1]);
	});

	it("rejects for a failed request and for a body that isn't an image", async () => {
		serve(new Response("gone", { status: 404 }));
		await expect(drawPlume(URL_, createPlumeCanvas(), signal())).rejects.toThrow("404");
		serve(new Response("<html></html>", { status: 200 }));
		await expect(drawPlume(URL_, createPlumeCanvas(), signal())).rejects.toBeDefined();
	});

	it("fetches with the signal, and draws nothing once aborted", async () => {
		const controller = new AbortController();
		const response = Promise.withResolvers<Response>();
		const fetched = vi.spyOn(globalThis, "fetch").mockReturnValue(response.promise);
		const canvas = createPlumeCanvas();
		const drawing = drawPlume(URL_, canvas, controller.signal);
		expect(fetched).toHaveBeenCalledWith(URL_, { signal: controller.signal });
		controller.abort(new Error("gone"));
		// A response that ignored the signal.
		response.resolve(new Response(await png(10, 10, { x: 0, y: 0, w: 5, h: 5, color: "#f00" })));
		await expect(drawing).rejects.toThrow("gone");
		expect([canvas.width, canvas.height]).toEqual([1, 1]);
	});
});
