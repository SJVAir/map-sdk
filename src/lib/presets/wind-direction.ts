export type CompassPoint = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

const POINTS: readonly CompassPoint[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

/**
 * The compass point a wind blows from: 45° sectors centred on north, so 22.5° is the first
 * degree of northeast. Any finite number of degrees is wrapped into 0-360.
 */
export function compassPoint(degrees: number): CompassPoint {
	const wrapped = ((degrees % 360) + 360) % 360;
	return POINTS[Math.floor((wrapped + 22.5) / 45) % 8];
}
