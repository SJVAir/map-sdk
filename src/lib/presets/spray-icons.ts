/*
 * The `paint-gun` glyph below is Lucide's (lucide.dev, version 1.75.0), embedded as path data so
 * markers can be drawn into GL images. It is not one of Lucide's Feather-derived icons. Lucide's
 * license:
 *
 * ISC License
 *
 * Copyright (c) 2026 Lucide Icons and Contributors
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */

import { FALLBACK_THEME_COLORS } from "../plugins/style.js";

/** The badge's size in pixels. */
export const SPRAY_BADGE_SIZE = 26;

/** The images' box: a cluster bubble fills it; a badge sits centered in it at its size. */
export const SPRAY_ICON_BOX = 32;

/** The rounded square, in a 24-unit box (drawn in a -1…25 view for the outline). */
const SQUARE = '<rect x="1" y="1" width="22" height="22" rx="5"';

const PAINT_GUN = [
	'<path d="M11 10v-.172a2 2 0 0 1 .586-1.414l.828-.828A2 2 0 0 0 13 6.172V3a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v3.172a2 2 0 0 0 .586 1.414l.828.828A2 2 0 0 1 7 9.828V10"/>',
	'<path d="m12 14-.81 3.242a1 1 0 0 1-.97.758H7"/>',
	'<path d="M13 12h1"/>',
	'<path d="M18.01 10h.01"/>',
	'<path d="M18.01 14h.01"/>',
	'<path d="M22.01 12h.01"/>',
	'<path d="M22.01 16h.01"/>',
	'<path d="M22.01 8h.01"/>',
	'<path d="m4 14-1.845 7.379A.5.5 0 0 0 2.64 22h2.58a1 1 0 0 0 .97-.758L8 14"/>',
	'<rect x="2" y="10" width="11" height="4" rx="1"/>'
];

/** The rounded square: its fill, a white outline, and a faint dark edge. */
function outline(fill: string): string {
	return (
		`${SQUARE} ${fill} stroke="#ffffff" stroke-width="1.5"/>` +
		`${SQUARE} fill="none" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>`
	);
}

/** The badge's shapes: the square, then the white glyph. */
function inner(fill: string): string {
	return (
		outline(fill) +
		'<g transform="translate(3 3) scale(.75)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
		PAINT_GUN.join("") +
		"</g>"
	);
}

/** A color fit to put in an attribute: anything else (quotes, brackets) gives `fallback`. */
function safeColor(color: string, fallback: string): string {
	return /^[#\w(),.%\s-]+$/.test(color) ? color : fallback;
}

/** A standalone SVG of the badge filled with `fill` (a concrete color), for a GL image. */
export function sprayBadge(fill: string, size = SPRAY_BADGE_SIZE): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1 -1 26 26">${inner(`fill="${safeColor(fill, FALLBACK_THEME_COLORS.neutral)}"`)}</svg>`;
}

/**
 * The badge as inline DOM markup, decorative, for the legend: filled with the level's color, or
 * the `--muted` token without one.
 */
export function sprayBadgeMarkup(color: string | null | undefined, size: number): string {
	const fill = color ? safeColor(color, "var(--muted)") : "var(--muted)";
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1 -1 26 26" aria-hidden="true" focusable="false">${inner(`style="fill: ${fill}"`)}</svg>`;
}

/** A cluster bubble: the rounded square with no glyph, so the count fits; filled with `fill`. */
export function sprayBubble(fill: string, size = SPRAY_ICON_BOX): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1 -1 26 26">${outline(`fill="${safeColor(fill, FALLBACK_THEME_COLORS.neutral)}"`)}</svg>`;
}
