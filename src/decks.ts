import type { CommanderLegality } from './commander-legality';
import { readCustomCardStatuses, type CustomCardStatus } from './card-status';

export type Finish = 'nonfoil' | 'foil' | 'etched';

export const finishLabels: Record<Finish, string> = {
	nonfoil: 'Nonfoil',
	foil: 'Foil',
	etched: 'Etched foil',
};

export interface Printing {
	id: string;
	oracleId?: string;
	commanderLegality?: CommanderLegality;
	gameChanger?: boolean;
	tokenIds?: string[];
	name: string;
	set: string;
	setName: string;
	number: string;
	language: string;
	finishes: Finish[];
	promoTypes?: string[];
	images: string[];
	thumbnail?: string;
	artCrop?: string;
	type?: string;
	colors?: string[];
	colorIdentity?: string[];
	cardText?: string;
	artist?: string;
	manaValue?: number;
	manaCost?: string;
	powerToughness?: string[];
	printsUrl: string;
}

export interface DeckCard {
	copyNoteFrom?: string;
	statuses?: string[];
	customRoles?: string[];
	excludedRoles?: string[];
	notePath?: string;
	printing: Printing;
	quantity: number;
	finish: Finish;
	commander: boolean;
}

export const sideCardSections = ['tokens', 'maybeboard'] as const;
export type SideCardSection = typeof sideCardSections[number];
export const sideCardSectionNames: Record<SideCardSection, string> = { tokens: 'Tokens', maybeboard: 'Maybeboard' };
export type DeckCardSection = 'cards' | SideCardSection;

export const deckStatusLabels = {
	'wip': 'Work in progress',
	ready: 'Ready',
	archived: 'Archived',
} as const;
export type DeckStatus = keyof typeof deckStatusLabels;

export function readDeckStatus(value: unknown): DeckStatus | undefined {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(deckStatusLabels, value)
		? value as DeckStatus : undefined;
}

export interface Deck {
	name: string;
	bracket?: string;
	theorycrafting?: boolean;
	status?: DeckStatus;
	owner?: string;
	opponentDeck?: string;
	overview?: string;
	primer?: string;
	notes?: string;
	artwork?: string;
	cards: DeckCard[];
	tokens?: DeckCard[];
	tokensIssue?: string;
	maybeboard?: DeckCard[];
	maybeboardCategories?: string[];
	maybeboardAssignments?: Record<string, string>;
	maybeboardIssue?: string;
	notePath?: string;
	noteIssue?: string;
	tags?: string[];
	colorIdentity?: string[];
	commanderNames?: string[];
}

export interface DeckData {
	decks: Deck[];
	scryfallEnabled: boolean;
	customCardStatuses: CustomCardStatus[];
}

export class DeckStore {
	data: DeckData;
	private pending = Promise.resolve();

	constructor(raw: Partial<DeckData> | null, private write: (data: DeckData, previous: DeckData) => Promise<void>) {
		this.data = {
			decks: Array.isArray(raw?.decks) ? raw.decks : [],
			scryfallEnabled: raw?.scryfallEnabled !== false,
			customCardStatuses: readCustomCardStatuses(raw?.customCardStatuses),
		};
	}

	async reload(read: () => Promise<Deck[]>): Promise<void> {
		const load = this.pending.then(async () => {
			this.data = { ...this.data, decks: await read() };
		});
		this.pending = load.catch(() => {});
		await load;
	}

	update(change: (data: DeckData) => void): Promise<void> {
		const save = this.pending.then(async () => {
			const next = structuredClone(this.data);
			change(next);
			await this.write(next, this.data);
			this.data = next;
		});
		this.pending = save.catch(() => {});
		return save;
	}
}

export function putCard(deck: Pick<Deck, 'cards'>, entry: DeckCard, replace?: number): DeckCard {
	if (replace !== undefined) {
		const original = deck.cards[replace];
		if (!original) throw new Error('This card is unavailable.');
		entry = { ...entry, notePath: original.notePath, statuses: original.statuses, customRoles: original.customRoles, excludedRoles: original.excludedRoles };
		if (entry.notePath && original.printing.id !== entry.printing.id) {
			const shared = deck.cards.filter(card => card !== original && card.notePath === entry.notePath);
			if (shared.some(card => !entry.printing.finishes.includes(card.finish))) {
				throw new Error('The new printing does not support a finish used by another entry linked to this note.');
			}
			for (const card of shared) card.printing = entry.printing;
		}
		deck.cards.splice(replace, 1);
	}
	const existing = deck.cards.find(card => card.printing.id === entry.printing.id
		&& (!card.notePath || !entry.notePath || card.notePath === entry.notePath)
		&& card.finish === entry.finish && card.commander === entry.commander);
	if (existing) {
		const total = existing.quantity + entry.quantity;
		if (!Number.isSafeInteger(total)) throw new Error('Quantity is too large.');
		existing.quantity = total;
		if (entry.printing.cardText) {
			existing.printing = {
				...existing.printing,
				type: existing.printing.type ?? entry.printing.type,
				colors: existing.printing.colors ?? entry.printing.colors,
				cardText: entry.printing.cardText,
				promoTypes: entry.printing.promoTypes ?? existing.printing.promoTypes,
				manaValue: existing.printing.manaValue ?? entry.printing.manaValue,
				manaCost: existing.printing.manaCost ?? entry.printing.manaCost,
			};
		}
		return existing;
	}
	deck.cards.splice(replace ?? deck.cards.length, 0, entry);
	return entry;
}
