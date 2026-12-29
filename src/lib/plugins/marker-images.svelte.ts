import { asDataURI } from "./icons.js";

/** How long markers wait for an image that neither loads nor fails, in milliseconds. */
const IMAGE_WAIT_MS = 5000;

/** Marker images are drawn at this multiple of their size and scaled down, for sharp HiDPI. */
export const IMAGE_RATIO = 2;

/**
 * One setup's marker images. A layer or its data goes on the map only once the images it uses are
 * there: MapLibre reloads the tiles that use an image added late, and two reloads while a tile
 * waits for its icons lose that tile's raw data (5.24). Its markers draw, but
 * `queryRenderedFeatures` throws there, so they take no hover or click.
 */
export class MarkerImages {
	/** Reactive: goes up when the last image waited for has settled. Read it to draw then. */
	settled = $state(0);

	readonly #add: (local: string, image: HTMLImageElement) => void;
	/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping; only `settled` is read reactively */
	readonly #known = new Set<string>();
	readonly #waiting = new Set<string>();
	/* eslint-enable svelte/prefer-svelte-reactivity */
	#timer: ReturnType<typeof setTimeout> | undefined;
	#disposed = false;

	constructor(add: (local: string, image: HTMLImageElement) => void) {
		this.#add = add;
	}

	/** Whether an image asked for has yet to load or fail. */
	get waiting(): boolean {
		return this.#waiting.size > 0;
	}

	has(local: string): boolean {
		return this.#known.has(local);
	}

	/** Loads an image once, and adds it to the map when it's ready. */
	load(local: string, svg: string, width: number, height = width): void {
		if (this.has(local) || this.#disposed || typeof Image === "undefined") return;
		this.#known.add(local);
		this.#waiting.add(local);
		const image = new Image(width * IMAGE_RATIO, height * IMAGE_RATIO);
		image.onload = () => {
			if (this.#disposed || !this.has(local)) return;
			this.#add(local, image);
			this.#settle([local]);
		};
		// Its markers draw without it, as MapLibre does for any missing image.
		image.onerror = () => this.#settle([local]);
		image.src = asDataURI(svg);
		clearTimeout(this.#timer);
		if (this.waiting)
			this.#timer = setTimeout(() => this.#settle([...this.#waiting]), IMAGE_WAIT_MS);
	}

	/** Forgets the images named `prefix…` that are still loading: nothing will use them. */
	drop(prefix: string): void {
		const dropped = [...this.#waiting].filter((local) => local.startsWith(prefix));
		for (const local of dropped) {
			this.#waiting.delete(local);
			this.#known.delete(local);
		}
	}

	dispose(): void {
		this.#disposed = true;
		this.#waiting.clear();
		clearTimeout(this.#timer);
	}

	#settle(locals: string[]): void {
		let changed = false;
		for (const local of locals) changed = this.#waiting.delete(local) || changed;
		if (!changed || this.waiting) return;
		clearTimeout(this.#timer);
		this.settled++;
	}
}
