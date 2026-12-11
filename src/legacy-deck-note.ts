import type { Printing } from './decks';
import { parseDeckList } from './deck-import';

export const deckBlock = /^```edh-deck[ \t]*\r?\n([\s\S]*?)^```[ \t]*(?=\r?$)/m;
const metadataBlock = /^<!-- edh-printings\r?\n(.*?)\r?\n-->[ \t]*(?=\r?$)/m;

export function printingKey(set: string, number: string, language: string): string {
	return `${set.toLowerCase()}/${number.toLowerCase()}/${language.toLowerCase()}`;
}

export function readDeckNote(note: string) {
	const block = deckBlock.exec(note);
	if (!block) return undefined;
	const metadata = metadataBlock.exec(note)?.[1];
	const printings = new Map<string, Printing>();
	if (metadata) {
		const saved = JSON.parse(metadata) as Printing[];
		for (const printing of saved) {
			printings.set(printingKey(printing.set, printing.number, printing.language), printing);
		}
	}
	const rows = [];
	for (const [index, line] of (block[1] ?? '').split(/\r?\n/).entries()) {
		if (!line.trim()) continue;
		let text = line.trim();
		const commander = /\s+\*C\*$/i.test(text);
		if (commander) text = text.replace(/\s+\*C\*$/i, '');
		const language = /\s+\[([a-z-]+)\]$/i.exec(text)?.[1]?.toLowerCase() ?? 'en';
		text = text.replace(/\s+\[[a-z-]+\]$/i, '');
		const row = parseDeckList(text).rows[0];
		if (!row) throw new Error(`Check line ${index + 1} in the deck list.`);
		rows.push({ ...row, commander, language });
	}
	return { rows, printings };
}

