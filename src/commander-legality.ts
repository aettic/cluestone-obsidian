import type { DeckCard, Printing } from './decks';

export const commanderLegalities = ['legal', 'not_legal', 'banned', 'restricted'] as const;
export type CommanderLegality = typeof commanderLegalities[number];

export function readCommanderLegality(value: unknown): CommanderLegality | undefined {
	return commanderLegalities.find(status => status === value);
}

const writtenLimits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

function singletonLimit(printing: Printing): number {
	const types = printing.type?.split(/[—–]/, 1)[0]?.trim().split(/\s+/) ?? [];
	if (types.includes('Basic') && types.includes('Land')) return Infinity;
	for (const line of printing.cardText?.split(/\r?\n/) ?? []) {
		const rule = /^A deck can have (any number of|up to ([\w]+)) cards? named (.+)\.$/i.exec(line.trim());
		if (!rule || !printing.name.split(' // ').some(name => name.toLowerCase() === rule[3]?.toLowerCase())) continue;
		if (!rule[2]) return Infinity;
		const limit = /^\d+$/.test(rule[2]) ? Number(rule[2]) : writtenLimits.indexOf(rule[2].toLowerCase());
		if (Number.isSafeInteger(limit) && limit > 0) return limit;
	}
	return 1;
}

export function commanderWarnings(cards: readonly DeckCard[],
	fetched: ReadonlyMap<string, Printing> = new Map()): Map<DeckCard, string> {
	const entries = cards.map(card => ({ card, printing: fetched.get(card.printing.id) ?? card.printing }));
	const names = new Map(entries.flatMap(({ printing }) =>
		printing.oracleId ? [[printing.name.toLowerCase(), printing.oracleId] as const] : []));
	const key = (printing: Printing) => printing.oracleId ?? names.get(printing.name.toLowerCase()) ?? printing.name.toLowerCase();
	const quantities = new Map<string, number>();
	const limits = new Map<string, number>();
	for (const { card, printing } of entries) {
		const id = key(printing);
		quantities.set(id, (quantities.get(id) ?? 0) + card.quantity);
		limits.set(id, Math.max(limits.get(id) ?? 1, singletonLimit(printing)));
	}
	const warnings = new Map<DeckCard, string>();
	for (const { card, printing } of entries) {
		const reasons: string[] = [];
		if (printing.commanderLegality === 'banned') reasons.push('Banned in Commander');
		if (printing.commanderLegality === 'not_legal') reasons.push('Not legal in Commander');
		const id = key(printing);
		const quantity = quantities.get(id) ?? 0;
		const limit = limits.get(id) ?? 1;
		if (quantity > limit) reasons.push(`Commander copy limit exceeded (${quantity}/${limit})`);
		if (reasons.length) warnings.set(card, reasons.join(' · '));
	}
	return warnings;
}
