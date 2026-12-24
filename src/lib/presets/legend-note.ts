import { createRawSnippet, type Snippet } from "svelte";

/** A legend note: plain text paragraphs, never markup. */
function textSnippet(lines: string[]): Snippet {
	return createRawSnippet(() => ({
		render: () => `<div>${"<p></p>".repeat(lines.length)}</div>`,
		setup(element) {
			lines.forEach((line, i) => (element.children[i].textContent = line));
		}
	}));
}

/**
 * Makes a plugin's legend notes: one snippet per text, so a re-read legend hands back the same
 * snippet. No lines, no note.
 */
export function legendNotes(): (lines: string[]) => Snippet | undefined {
	const snippets = new Map<string, Snippet>();
	return (lines) => {
		if (lines.length === 0) return undefined;
		const key = JSON.stringify(lines);
		let snippet = snippets.get(key);
		if (!snippet) snippets.set(key, (snippet = textSnippet(lines)));
		return snippet;
	};
}
