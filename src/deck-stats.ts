import { primaryCardType } from './card-rules';
import type { DeckCard, Printing } from './decks';

export const pipCodes = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
export type Pip = typeof pipCodes[number];

export function manaBucket(printing: Printing): number | undefined {
	if (primaryCardType(printing.type) === 'Land' || printing.manaValue === undefined) return undefined;
	return Math.min(8, Math.floor(printing.manaValue));
}

export function costSymbols(cost: string): string[][] {
	return Array.from(cost.matchAll(/\{([^}]+)\}/g), ([, token]) => token?.split('/') ?? []);
}

export function matchesCostColor(printing: Printing, color: Pip): boolean {
	if (primaryCardType(printing.type) === 'Land' || !printing.manaCost) return false;
	const symbols = costSymbols(printing.manaCost).flat();
	const hasColor = pipCodes.some(code => code !== 'C' && symbols.includes(code));
	return symbols.includes(color) || !hasColor;
}

export function manaStats(cards: DeckCard[]) {
	const curve = Array<number>(9).fill(0);
	const pips: Record<Pip, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
	let manaTotal = 0;
	let counted = 0;
	let missing = 0;
	for (const { printing, quantity } of cards) {
		if (primaryCardType(printing.type) === 'Land') continue;
		if (printing.manaValue === undefined || printing.manaCost === undefined) missing += quantity;
		const bucket = manaBucket(printing);
		if (bucket !== undefined && printing.manaValue !== undefined) {
			curve[bucket] = (curve[bucket] ?? 0) + quantity;
			manaTotal += printing.manaValue * quantity;
			counted += quantity;
		}
		for (const parts of costSymbols(printing.manaCost ?? '')) {
			for (const code of pipCodes) if (parts.includes(code)) pips[code] += quantity;
		}
	}
	return { curve, pips, manaTotal, counted, missing };
}
