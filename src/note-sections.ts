import { getFrontMatterInfo } from 'obsidian';

export function sectionRange(note: string, title: string): { start: number; end: number } | undefined {
	const lines = /^(?: {0,3})(#{1,6}[ \t]+[^\r\n]*|(?:`{3,}|~{3,})[^\r\n]*)(?:\r?\n|$)/gm;
	lines.lastIndex = getFrontMatterInfo(note).contentStart;
	let fence: string | undefined;
	let start: number | undefined;
	let level = 0;
	for (let match = lines.exec(note); match; match = lines.exec(note)) {
		const line = match[1] ?? '';
		const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
		if (fence) {
			if (marker?.[0] === fence[0] && marker && marker.length >= fence.length && !line.slice(marker.length).trim()) {
				fence = undefined;
			}
			continue;
		}
		if (marker) {
			fence = marker;
			continue;
		}
		const heading = /^(#{1,6})[ \t]+(.+?)\s*#*\s*$/.exec(line);
		const depth = heading?.[1]?.length ?? 0;
		if (start !== undefined && depth <= level) return { start, end: match.index };
		if (start === undefined && heading?.[2]?.toLowerCase() === title.toLowerCase()) {
			start = lines.lastIndex;
			level = depth;
		}
	}
	return start === undefined ? undefined : { start, end: note.length };
}

export function readNoteSection(note: string, title: string): string | undefined {
	const range = sectionRange(note, title);
	return range && note.slice(range.start, range.end).replace(/(?:\r?\n)+$/, '');
}

export function readNotes(note: string): string | undefined {
	return readNoteSection(note, 'Notes');
}

export function updateNotes(note: string, expected: string | undefined, replacement: string): string {
	if (readNotes(note) !== expected) throw new Error('These notes changed in the vault. Copy your draft and reopen the popup to review the latest version.');
	return writeNoteSection(note, 'Notes', replacement);
}

export function writeNoteSection(note: string, title: string, replacement: string, level = 1): string {
	const range = sectionRange(note, title);
	const newline = note.includes('\r\n') ? '\r\n' : '\n';
	const text = replacement.replace(/(?:\r?\n)+$/, '').replace(/\r?\n/g, newline);
	if (!range) {
		const separator = !note || note.endsWith(newline + newline) ? '' : note.endsWith(newline) ? newline : newline + newline;
		return note + separator + `${'#'.repeat(level)} ${title}` + newline + (text ? text + newline : '');
	}
	const before = note.slice(0, range.start);
	const after = note.slice(range.end);
	return before + (before.endsWith(newline) ? '' : newline)
		+ (text ? text + newline + (after ? newline : '') : '') + after;
}
