import { setIcon } from 'obsidian';
import { cardTagIcon } from './ui/card-tag-icons';

const builtInCardStatuses = [
	{ id: 'owned', label: 'Owned', color: 'green', icon: 'check' },
	{ id: 'proxy', label: 'Proxy', color: 'orange', icon: 'copy' },
	{ id: 'missing', label: 'Missing', color: 'salmon', icon: 'ban' },
	{ id: 'ordered', label: 'Ordered', color: 'cyan', icon: 'truck' },
	{ id: 'contender', label: 'Contender', color: 'purple', icon: 'star' },
	{ id: 'possible-cut', label: 'Possible cut', color: 'maroon', icon: 'scissors' },
] as const;

export type BuiltInCardStatus = typeof builtInCardStatuses[number]['id'];
export type CardStatus = BuiltInCardStatus | `custom-${string}`;
export interface CustomCardStatus {
	id: `custom-${string}`;
	label: string;
	icon: string;
	color: string;
}

type CardStatusDefinition = typeof builtInCardStatuses[number] | CustomCardStatus;
const definitions: CardStatusDefinition[] = [...builtInCardStatuses];
export const cardStatuses: readonly CardStatusDefinition[] = definitions;

export function readCustomCardStatuses(value: unknown): CustomCardStatus[] {
	if (!Array.isArray(value)) return [];
	return value.filter((entry: Partial<CustomCardStatus> | null): entry is CustomCardStatus =>
		!!entry && typeof entry.id === 'string' && /^custom-[\w-]+$/.test(entry.id)
		&& typeof entry.label === 'string' && !!entry.label.trim()
		&& typeof entry.icon === 'string' && /^[\w-]+$/.test(entry.icon)
		&& typeof entry.color === 'string' && /^#[\da-f]{6}$/i.test(entry.color));
}

export function setCustomCardStatuses(custom: readonly CustomCardStatus[]): void {
	definitions.splice(builtInCardStatuses.length, Infinity, ...custom);
}

export function styleCardStatus(element: HTMLElement, color: string): void {
	if (!color.startsWith('#')) return;
	element.addClass('edh-custom-card-status');
	element.style.setProperty('--edh-custom-card-status-color', color);
	const channels = [1, 3, 5].map(index => {
		const value = parseInt(color.slice(index, index + 2), 16) / 255;
		return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
	});
	const luminance = .2126 * channels[0]! + .7152 * channels[1]! + .0722 * channels[2]!;
	element.style.setProperty('--edh-custom-card-status-ink', luminance > .179 ? '#000' : '#fff');
}

export function setCardStatusIcon(element: HTMLElement, icon: string): void {
	element.empty();
	const svg = cardTagIcon(element.ownerDocument, icon);
	if (svg) element.append(svg);
	else setIcon(element, 'tag');
}
export const gameChangerStatus = { id: 'game-changer', label: 'Game Changer', color: 'gold', icon: 'zap' } as const;
export type CardStatusFilter = CardStatus | typeof gameChangerStatus.id | 'untagged';
export const cardStatusProperty = 'card_status';

export function cardStatusValues(value: unknown): string[] {
	if (typeof value === 'string') return [value];
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
