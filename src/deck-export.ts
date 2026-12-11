import { roleDefinitions, rolesForCard, type CardRoleIndex } from './card-roles';
import { cardStatuses, type CardStatus } from './card-status';
import { cardColorGroup, manaValue } from './deck-card-sort';
import { primaryCardType } from './card-rules';
import type { DeckCard, Finish } from './decks';

export const exportFields = [
	{ key: 'quantity', label: 'Quantity', enabled: true },
	{ key: 'set', label: 'Set code', enabled: true },
	{ key: 'number', label: 'Collector number', enabled: true },
	{ key: 'finish', label: 'Finish indicator', enabled: true },
	{ key: 'roles', label: 'Card roles', enabled: false },
	{ key: 'statuses', label: 'Card status tags', enabled: false },
] as const;

export type ExportField = typeof exportFields[number]['key'];

export const exportSorts = [
	{ key: 'name', label: 'Alphabetic' },
	{ key: 'manaValue', label: 'Mana value' },
	{ key: 'type', label: 'Type' },
	{ key: 'color', label: 'Color' },
	{ key: 'set', label: 'Set' },
	{ key: 'status', label: 'Card status' },
] as const;

export type ExportSort = typeof exportSorts[number]['key'];

const statusColors: Partial<Record<CardStatus, string>> = {
	owned: '#388456',
	proxy: '#b95616',
	missing: '#bd4450',
	ordered: '#258495',
	contender: '#8058b0',
	'possible-cut': '#73336f',
};

interface ExportLine {
	name: string;
	quantity: number;
	set: string;
	number: string;
	finish: Finish;
	roles: string[];
	statuses: string[];
}

function formatLine(card: ExportLine, fields: ReadonlySet<ExportField>): string {
	const parts: string[] = [];
	if (fields.has('quantity')) parts.push(`${card.quantity}x`);
	parts.push(card.name);
	if (fields.has('set') && card.set) parts.push(`(${card.set.toLowerCase()})`);
	if (fields.has('number') && card.number) parts.push(card.number);
	if (fields.has('finish') && card.finish !== 'nonfoil') parts.push(card.finish === 'etched' ? '*E*' : '*F*');
	if (fields.has('roles') && card.roles.length) parts.push(`[${card.roles.join(', ')}]`);
	if (fields.has('statuses')) parts.push(...card.statuses);
	return parts.join(' ');
}

export function exportExample(fields: ReadonlySet<ExportField>): string {
	return formatLine({
		name: 'Example Card', quantity: 1, set: 'set', number: '123', finish: 'foil',
		roles: ['Example role'], statuses: [`^Owned,${statusColors.owned}^`],
	}, fields);
}

function exportGroup({ printing, statuses }: DeckCard, sort: ExportSort): { label: string; order: number } {
	switch (sort) {
		case 'name': {
			const initial = printing.name.normalize('NFD').trim().match(/^\p{L}/u)?.[0]?.toUpperCase();
			return { label: initial ?? '#', order: initial ? 1 : 0 };
		}
		case 'set':
			return { label: printing.setName || 'Unknown set', order: printing.setName ? 0 : 1 };
		case 'manaValue': {
			const value = manaValue(printing);
			return { label: `MV: ${value ?? 'Unknown'}`, order: value ?? Infinity };
		}
		case 'type':
			return { label: primaryCardType(printing.type), order: 0 };
		case 'color':
			return cardColorGroup(printing);
		case 'status': {
			const labels = cardStatuses.filter(({ id }) => statuses?.includes(id)).map(({ label }) => label);
			return { label: labels.length ? labels.join(' / ') : 'Untagged', order: labels.length ? 0 : 1 };
		}
	}
}

export function exportDeckText(cards: readonly DeckCard[], fields: ReadonlySet<ExportField>, sort: ExportSort,
	sectionHeaders: boolean, roleIndex?: CardRoleIndex): string {
	const roleLabels = roleDefinitions(cards);
	const entries = cards.map(card => ({ card, ...exportGroup(card, sort) }));
	entries.sort((a, b) => (a.order - b.order) || a.label.localeCompare(b.label)
		|| a.card.printing.name.localeCompare(b.card.printing.name));
	const lines: string[] = [];
	let section: string | undefined;
	for (const { card, label } of entries) {
		if (sectionHeaders && label !== section) {
			if (section !== undefined) lines.push('');
			lines.push(label);
			section = label;
		}
		const roles = [...rolesForCard(card, roleIndex)].map(id => roleLabels.get(id) ?? id)
			.sort((a, b) => a.localeCompare(b));
		const statuses = cardStatuses.filter(({ id }) => card.statuses?.includes(id))
			.map(({ id, label, color }) => `^${label},${statusColors[id] ?? color}^`);
		lines.push(formatLine({ ...card.printing, quantity: card.quantity, finish: card.finish, roles, statuses }, fields));
	}
	return lines.join('\n');
}
