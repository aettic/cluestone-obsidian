import { cardRoles, rolesForCard, type CardRoleIndex } from './card-roles';
import { primaryCardType } from './card-rules';
import { costSymbols } from './deck-stats';
import type { DeckCard, Printing } from './decks';

export const deckCardSorts = [
	{ key: 'name', label: 'Name' },
	{ key: 'type', label: 'Type' },
	{ key: 'manaValue', label: 'Mana value' },
	{ key: 'color', label: 'Color' },
	{ key: 'role', label: 'Card role' },
] as const;
export type DeckCardSort = typeof deckCardSorts[number]['key'];

const colors = [['W', 'White'], ['U', 'Blue'], ['B', 'Black'], ['R', 'Red'], ['G', 'Green']] as const;

export function inferCardColors(name: string, manaCost?: string, text?: string): string[] {
	const lines = text?.split(/\r?\n/).map(line => line.trim()) ?? [];
	if (lines.some(line => /^devoid\b/i.test(line))) return [];
	const pips = new Set(costSymbols(manaCost ?? '').flat().map(pip => pip.toUpperCase()));
	if (pips.size) return colors.flatMap(([code]) => pips.has(code) ? [code] : []);
	const names = name.toLowerCase().split(' // ');
	const colorLine = lines.map(line => line.toLowerCase()).find(line =>
		line.startsWith('this card is ') || names.some(face => line.startsWith(`${face} is `)));
	const description = colorLine?.split(' is ').at(-1)?.match(/^(?:(?:white|blue|black|red|green|colorless)(?:,?\s+and\s+|,\s+|\s+or\s+)?)+(?=\.|\s*$)/)?.[0];
	return description ? colors.flatMap(([code, label]) => new RegExp(`\\b${label}\\b`, 'i').test(description) ? [code] : []) : [];
}

export function manaValue(printing: Printing): number | undefined {
	if (printing.manaValue !== undefined) return printing.manaValue;
	if (printing.manaCost === undefined) return primaryCardType(printing.type) === 'Land' ? 0 : undefined;
	return costSymbols(printing.manaCost).reduce((total, parts) => total + Math.max(0, ...parts.map(part => {
		if (/^\d+$/.test(part)) return Number(part);
		if (part === '½' || /^H[WUBRG]$/i.test(part)) return 0.5;
		return /^[XYZ]$/i.test(part) ? 0 : 1;
	})), 0);
}

interface CardGroup {
	label: string;
	order: number;
}

export function deckCardGroups(card: DeckCard, sort: DeckCardSort, roleIndex: CardRoleIndex | undefined,
	labels: ReadonlyMap<string, string>): (CardGroup | undefined)[] {
	if (sort !== 'role') return [deckCardGroup(card.printing, sort)];
	const roles = rolesForCard(card, roleIndex);
	const groups = [...roles].map(id => {
		const order = cardRoles.findIndex(role => role.id === id);
		return { label: labels.get(id) ?? id, order: order < 0 ? cardRoles.length : order };
	});
	return groups.length ? groups : [{
		label: roleIndex ? 'Uncategorized' : 'Card roles unavailable', order: cardRoles.length + 1,
	}];
}

function deckCardGroup(printing: Printing, sort: Exclude<DeckCardSort, 'role'>): CardGroup | undefined {
	if (sort === 'name') return;
	if (sort === 'type') return { label: primaryCardType(printing.type), order: 0 };
	if (sort === 'manaValue') {
		const value = manaValue(printing);
		return value === undefined ? { label: 'Unknown mana value', order: Infinity }
			: { label: `Mana value ${value}`, order: value };
	}
	if (primaryCardType(printing.type) === 'Land') return { label: 'Lands', order: colors.length + 2 };
	return cardColorGroup(printing);
}

export function cardColorGroup(printing: Printing): CardGroup {
	const codes = new Set(printing.colors ?? inferCardColors(printing.name, printing.manaCost, printing.cardText));
	const matches = colors.filter(([code]) => codes.has(code));
	if (matches.length > 1) return { label: 'Multicolored', order: colors.length };
	const color = matches[0];
	return color ? { label: color[1], order: colors.indexOf(color) } : { label: 'Colorless', order: colors.length + 1 };
}
