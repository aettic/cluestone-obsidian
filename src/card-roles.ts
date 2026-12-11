import type { Vault } from 'obsidian';
import type { Scryfall } from './scryfall';
import { ensureFolder } from './vault-folders';

export const cardRoles = [
	{ id: 'ramp', label: 'Ramp' },
	{ id: 'draw', label: 'Draw' },
	{ id: 'removal', label: 'Removal' },
	{ id: 'board-wipe', label: 'Board wipes' },
	{ id: 'recursion', label: 'Recursion' },
	{ id: 'protection', label: 'Protection' },
] as const;
export type CardRole = typeof cardRoles[number]['id'];

const folder = 'Cluestone/Assets';
const path = `${folder}/Card roles.json`;
const maxAge = 30 * 24 * 60 * 60 * 1000;

interface CardRoleData {
	version: 1;
	updatedAt: number;
	roles: Record<CardRole, string[]>;
}

function cardKey(name: string): string {
	return name.normalize('NFC').trim().toLowerCase();
}

export class CardRoleIndex {
	private byName = new Map<string, CardRole[]>();

	constructor(private data: CardRoleData) {
		for (const { id } of cardRoles) {
			for (const name of new Set(data.roles[id].map(cardKey))) {
				const roles = this.byName.get(name) ?? [];
				roles.push(id);
				this.byName.set(name, roles);
			}
		}
	}

	get updatedAt(): number { return this.data.updatedAt; }

	rolesFor(name: string): readonly CardRole[] {
		return this.byName.get(cardKey(name)) ?? [];
	}
}

export class CardRoleCache {
	private cached?: Promise<CardRoleIndex | undefined>;
	private refreshing?: Promise<CardRoleIndex | undefined>;

	constructor(private vault: Vault, private api: Scryfall, private online: () => boolean) {}

	read(): Promise<CardRoleIndex | undefined> {
		return this.cached ??= this.readIndex();
	}

	private async readIndex(): Promise<CardRoleIndex | undefined> {
		try {
			const data = JSON.parse(await this.vault.adapter.read(path)) as Partial<CardRoleData> | null;
			if (data?.version !== 1 || !Number.isFinite(data.updatedAt)) return;
			for (const { id } of cardRoles) {
				const names = data.roles?.[id];
				if (!Array.isArray(names) || !names.length || names.some(name => typeof name !== 'string')) return undefined;
			}
			return new CardRoleIndex(data as CardRoleData);
		} catch {
			return undefined;
		}
	}

	async refreshIfStale(): Promise<CardRoleIndex | undefined> {
		const current = await this.read();
		if (!this.online() || (current && Date.now() - current.updatedAt < maxAge)) return current;
		return this.refreshing ??= this.download().finally(() => { this.refreshing = undefined; });
	}

	private async download(): Promise<CardRoleIndex | undefined> {
		const roles = {} as CardRoleData['roles'];
		for (const { id } of cardRoles) {
			const names = await this.api.cardNamesWithRole(id, this.online);
			if (!this.online()) return;
			if (!names.length) throw new Error('Scryfall returned an empty role list.');
			roles[id] = names;
		}
		const data: CardRoleData = { version: 1, updatedAt: Date.now(), roles };
		await ensureFolder(this.vault, folder);
		if (!this.online()) return;
		await this.vault.adapter.write(path, JSON.stringify(data));
		const index = new CardRoleIndex(data);
		this.cached = Promise.resolve(index);
		return index;
	}
}

export const customRoleProperty = 'card_roles';
export const excludedRoleProperty = 'excluded_card_roles';

export interface CardRoleEdits {
	customRoles?: string[];
	excludedRoles?: string[];
}

export function customRoleValues(value: unknown): string[] {
	const values = Array.isArray(value) ? value : [value];
	return values.flatMap(role => typeof role === 'string' && role.trim() ? [role.trim()] : []);
}

function roleKey(label: string): string {
	return cardKey(label).replace(/[-\s]+/g, ' ');
}

function customRole(label: string): { id: string; label: string } {
	const key = roleKey(label);
	return cardRoles.find(role => roleKey(role.label) === key || roleKey(role.id) === key)
		?? { id: `custom:${key}`, label };
}

export function roleDefinitions(cards: readonly { customRoles?: string[] }[]): Map<string, string> {
	const labels = new Map<string, string>(cardRoles.map(({ id, label }) => [id, label]));
	for (const card of cards) {
		for (const value of card.customRoles ?? []) {
			const { id, label } = customRole(value);
			if (!labels.has(id)) labels.set(id, label);
		}
	}
	return labels;
}

export function rolesForCard(card: { printing: { name: string } } & CardRoleEdits, index?: CardRoleIndex): Set<string> {
	return new Set([
		...(index?.rolesFor(card.printing.name) ?? []).filter(role => !card.excludedRoles?.includes(role)),
		...(card.customRoles ?? []).map(role => customRole(role).id),
	]);
}

export function editCardRoles(values: string[], defaults: readonly string[], previous: CardRoleEdits): Required<CardRoleEdits> {
	const selected = new Map(values.map(label => [customRole(label).id, label]));
	const previousCustom = new Set((previous.customRoles ?? []).map(label => customRole(label).id));
	return {
		customRoles: [...selected].filter(([id]) => !defaults.includes(id) || previousCustom.has(id)).map(([, label]) => label),
		excludedRoles: [...new Set([...(previous.excludedRoles ?? []), ...defaults])].filter(id => !selected.has(id)),
	};
}
