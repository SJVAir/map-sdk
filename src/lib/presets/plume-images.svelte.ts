import { SvelteMap } from "svelte/reactivity";
import type { Trim } from "./plume-geometry.js";
import { createPlumeCanvas, drawPlume } from "./plume-image.js";

/** How many images download at once. */
const MAX_DOWNLOADS = 8;

export interface PlumeImage {
	/** The trimmed image, or one transparent pixel until it is `ready`. The same for its life. */
	readonly canvas: HTMLCanvasElement;
	readonly state: "loading" | "ready" | "failed";
	/** Where in the image the shading was, once `ready`. */
	readonly trim: Trim | null;
}

/**
 * The plume images a layer shows, by address: downloaded a few at a time while started, and kept
 * while wanted, so a basemap switch downloads nothing. An image that couldn't be read, or has
 * nothing in it, is `failed` until a later `sync` tries it again.
 */
export class PlumeImages {
	#images = new SvelteMap<string, PlumeImage>();
	// Bookkeeping, never rendered.
	/* eslint-disable svelte/prefer-svelte-reactivity */
	#queue = new Set<string>();
	#downloads = new Map<string, AbortController>();
	/* eslint-enable svelte/prefer-svelte-reactivity */
	#started = false;

	/** The image at `url`, if it is wanted. Reactive. */
	get(url: string): PlumeImage | undefined {
		return this.#images.get(url);
	}

	/** Sets which images are wanted: drops the others, and tries failed ones again. */
	sync(urls: readonly string[]): void {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local, not reactive
		const wanted = new Set(urls);
		for (const url of [...this.#images.keys()]) {
			if (wanted.has(url)) continue;
			this.#images.delete(url);
			this.#queue.delete(url);
			this.#downloads.get(url)?.abort();
			this.#downloads.delete(url);
		}
		for (const url of wanted) {
			const image = this.#images.get(url);
			if (!image) {
				this.#images.set(url, { canvas: createPlumeCanvas(), state: "loading", trim: null });
			}
			if (image?.state !== "ready" && !this.#downloads.has(url)) this.#queue.add(url);
		}
		this.#next();
	}

	/** Downloads what is waiting. */
	start(): void {
		this.#started = true;
		this.#next();
	}

	/** Cancels the downloads; they wait for the next `start`. */
	stop(): void {
		this.#started = false;
		const cancelled = [...this.#downloads];
		this.#downloads.clear();
		for (const [url, controller] of cancelled) {
			this.#queue.add(url);
			controller.abort();
		}
	}

	#next(): void {
		if (!this.#started) return;
		for (const url of this.#queue) {
			if (this.#downloads.size >= MAX_DOWNLOADS) return;
			this.#queue.delete(url);
			void this.#download(url);
		}
	}

	async #download(url: string): Promise<void> {
		const controller = new AbortController();
		this.#downloads.set(url, controller);
		const { canvas } = this.#images.get(url)!;
		let trim: Trim | null = null;
		try {
			trim = await drawPlume(url, canvas, controller.signal);
		} catch (error) {
			if (!controller.signal.aborted) console.error(error);
		}
		// Dropped, stopped, or already started again.
		if (this.#downloads.get(url) !== controller) return;
		this.#downloads.delete(url);
		this.#images.set(url, { canvas, state: trim ? "ready" : "failed", trim });
		this.#next();
	}
}
