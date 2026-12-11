import { finishLabels, type DeckCard, type Finish, type Printing } from './decks';
import type { PrintingIdentifier } from './scryfall';

interface SourceLine {
	line: number;
	text: string;
}

interface ImportRow extends SourceLine {
	identifier: PrintingIdentifier;
	name: string;
	quantity: number;
	finish: Finish;
}

interface ImportIssue extends SourceLine {
	message: string;
}

export function parseDeckList(text: string) {
	const rows: ImportRow[] = [];
	const issues: ImportIssue[] = [];
	for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
		// Accept Markdown hard breaks and escaped foil markers from pasted lists.
		const source = raw.trim();
		const entry = source.replace(/\\$/, '').trimEnd().replace(/\\\*/g, '*');
		if (!entry) continue;
		const line = index + 1;
		const match = /^(\d+)x\s+(.+?)\s+\(([a-z0-9]+)\)\s+([^\s*]+)(?:\s+\*([FE])\*)?$/i.exec(entry);
		const quantity = Number(match?.[1]);
		if (!match?.[2]?.trim() || !Number.isSafeInteger(quantity) || quantity < 1) {
			issues.push({ line, text: source, message: 'Expected a positive quantity, card name, set, and collector number.' });
			continue;
		}
		const [, , name = '', set = '', number = '', marker] = match;
		const finish = marker?.toUpperCase() === 'E' ? 'etched' : marker ? 'foil' : 'nonfoil';
		rows.push({
			line, text: source, name: name.trim(), quantity, finish,
			identifier: { set: set.toLowerCase(), collector_number: number },
		});
	}
	return { rows, issues };
}

function identifierKey({ set, collector_number }: PrintingIdentifier): string {
	return `${set.toLowerCase()}/${collector_number.toLowerCase()}`;
}

function withoutPadding(identifier: PrintingIdentifier): PrintingIdentifier {
	return { ...identifier, collector_number: identifier.collector_number.replace(/^0+(?=\d+$)/, '') };
}

export function normalizedName(name: string): string {
	return name.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

export async function resolveDeckList(text: string, lookup: (ids: PrintingIdentifier[]) => Promise<Printing[]>) {
	const { rows, issues } = parseDeckList(text);
	const identifiers = new Map<string, PrintingIdentifier>();
	for (const { identifier } of rows) identifiers.set(identifierKey(identifier), identifier);

	const printings = new Map<string, Printing>();
	const fetchPrintings = async (ids: PrintingIdentifier[]) => {
		for (const printing of await lookup(ids)) {
			printings.set(identifierKey({ set: printing.set, collector_number: printing.number }), printing);
		}
	};
	if (identifiers.size) await fetchPrintings([...identifiers.values()]);
	const fallbacks = new Map<string, PrintingIdentifier>();
	for (const [key, identifier] of identifiers) {
		const fallback = withoutPadding(identifier);
		const fallbackKey = identifierKey(fallback);
		if (fallbackKey !== key && !printings.has(key) && !identifiers.has(fallbackKey)) {
			fallbacks.set(fallbackKey, fallback);
		}
	}
	if (fallbacks.size) await fetchPrintings([...fallbacks.values()]);

	const cards: DeckCard[] = [];
	for (const row of rows) {
		const printing = printings.get(identifierKey(row.identifier))
			?? printings.get(identifierKey(withoutPadding(row.identifier)));
		let message: string;
		if (!printing) {
			message = 'Printing not found.';
		} else if (![printing.name, printing.name.split(' // ')[0] ?? ''].some(name => normalizedName(name) === normalizedName(row.name))) {
			message = `This printing is “${printing.name}”. Check the name, set, and collector number.`;
		} else if (!printing.finishes.includes(row.finish)) {
			message = `This printing is unavailable in ${finishLabels[row.finish].toLowerCase()}.`;
		} else {
			cards.push({ printing, quantity: row.quantity, finish: row.finish, commander: false });
			continue;
		}
		issues.push({ line: row.line, text: row.text, message });
	}
	return { cards, issues: issues.sort((a, b) => a.line - b.line) };
}
