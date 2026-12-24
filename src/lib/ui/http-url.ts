/** `value` as an address a link may use: normalized when it is http(s), else null. */
export function httpUrl(value: string | null | undefined): string | null {
	if (!value) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
}
