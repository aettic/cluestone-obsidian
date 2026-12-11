import type { GoldfishCombatBoard } from './goldfish-combat';
import type { GoldfishOpponent } from './goldfish-removal';
import type { Deck, Printing } from './decks';
import { advanceTurn, newLifeGame, type LifeGame } from './life-game';

export const goldfishZones = ['library', 'hand', 'command', 'battlefield', 'graveyard', 'exile'] as const;
export type GoldfishZone = typeof goldfishZones[number];
export const goldfishZoneNames: Record<GoldfishZone, string> = {
	library: 'Library', hand: 'Hand', command: 'Command zone', battlefield: 'Battlefield', graveyard: 'Graveyard', exile: 'Exile',
};

export interface GoldfishCard {
	id: string;
	print: number;
	token?: boolean;
	tokenQuantity?: number;
	tapped?: boolean;
	attachedTo?: string;
	groupId?: string;
	faceDown?: boolean;
	back?: boolean;
	unlockedRoomDoors?: number;
	counters?: Record<string, number>;
	x?: number;
	y?: number;
}

export const goldfishChipColors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
export type GoldfishChipColor = typeof goldfishChipColors[number];

export interface GoldfishChip {
	id: string;
	label: string;
	x: number;
	y: number;
	color?: GoldfishChipColor;
	attachedTo?: string;
}

export interface GoldfishPosition {
	zones: Record<GoldfishZone, GoldfishCard[]>;
	phase: 'opening' | 'bottom' | 'playing';
	revealLibraryTop?: boolean;
	revealedLibraryCard?: string;
	mulligans: number;
	toBottom?: number;
	life: LifeGame;
	opponent?: GoldfishOpponent;
	combatBoard?: GoldfishCombatBoard;
	chips?: GoldfishChip[];
}

export interface GoldfishAction {
	turn: number;
	text: string;
}

export interface GoldfishSession {
	version: 1;
	deck: string;
	printings: Printing[];
	tokens: number[];
	position: GoldfishPosition;
	history: GoldfishAction[];
	endedAt?: string;
	undo?: GoldfishPosition;
	undoHistoryLength?: number;
	revision: string;
}

export function shuffle<T>(cards: T[]): void {
	for (let i = cards.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		const card = cards[i]!;
		cards[i] = cards[j]!;
		cards[j] = card;
	}
}

export function newGoldfish(deck: Deck): GoldfishSession {
	const printings: Printing[] = [];
	const zones: GoldfishPosition['zones'] = { library: [], hand: [], command: [], battlefield: [], graveyard: [], exile: [] };
	for (const { printing, quantity, commander } of deck.cards) {
		const print = printings.push(printing) - 1;
		for (let i = 0; i < quantity; i++) {
			zones[commander ? 'command' : 'library'].push({ id: `${print}-${i}`, print });
		}
	}
	const tokens = (deck.tokens ?? []).map(({ printing }) => printings.push(printing) - 1);
	const life = newLifeGame(2);
	life.startingPlayer = life.player = 0;
	life.history[1] = { round: 1, player: 0, life: [...life.life], damage: life.damage.map(row => [...row]) };
	shuffle(zones.library);
	zones.hand = zones.library.splice(0, 7);
	return {
		version: 1, deck: deck.name, printings, tokens, position: { zones, phase: 'opening', mulligans: 0, life },
		history: [{ turn: 0, text: `Shuffled and drew ${zones.hand.length} cards.` }], revision: crypto.randomUUID(),
	};
}

export function bottomCount(position: GoldfishPosition): number {
	return Math.min(position.zones.hand.length, Math.max(0, position.mulligans - 1));
}

export function mulligan(position: GoldfishPosition): void {
	const { hand, library } = position.zones;
	library.push(...hand.splice(0));
	shuffle(library);
	hand.push(...library.splice(0, 7));
	position.mulligans++;
}

export function keepGoldfishHand(position: GoldfishPosition): void {
	if (position.phase !== 'opening') return;
	const count = bottomCount(position);
	position.phase = count ? 'bottom' : 'playing';
	position.toBottom = count || undefined;
}

export function bottomGoldfishCard(position: GoldfishPosition, id: string): void {
	if (position.phase !== 'bottom' || !position.toBottom) return;
	const card = position.zones.hand.find(item => item.id === id);
	if (!card) return;
	moveGoldfishCard(position, 'hand', card, 'library', true);
	position.toBottom--;
	if (!position.toBottom) {
		delete position.toBottom;
		position.phase = 'playing';
	}
}

export function nextGoldfishTurn(position: GoldfishPosition): void {
	advanceTurn(position.life, true);
	// Each advance starts the next player turn.
	position.life.round = position.life.turn;
	const snapshot = position.life.history[position.life.turn];
	if (snapshot) snapshot.round = position.life.round;
	for (const card of position.zones.battlefield) delete card.tapped;
	const top = position.zones.library[0];
	if (top) moveGoldfishCard(position, 'library', top, 'hand');
}

export function canMoveGoldfishCard(card: GoldfishCard, target: GoldfishZone): boolean {
	return !card.token || target === 'battlefield' || target === 'graveyard' || target === 'exile';
}

export function moveGoldfishCard(position: GoldfishPosition, source: GoldfishZone, card: GoldfishCard, target: GoldfishZone, bottom = false): void {
	const cards = position.zones[source];
	const index = cards.indexOf(card);
	if (index === -1 || source === target || !canMoveGoldfishCard(card, target)) return;
	if (source === 'battlefield') {
		for (const chip of position.chips ?? []) {
			if (chip.attachedTo === card.id) delete chip.attachedTo;
		}
		for (const attachment of cards) {
			if (attachment.attachedTo === card.id) delete attachment.attachedTo;
		}
	}
	cards.splice(index, 1);
	if (card.token && target !== 'battlefield') return;
	const moved = { id: card.id, print: card.print, ...(card.token ? { token: true } : {}) };
	if (target === 'library' && !bottom) position.zones.library.unshift(moved);
	else position.zones[target].push(moved);
}


export function addDeckTokenTemplates(session: GoldfishSession, deck: Pick<Deck, 'tokens'>): GoldfishSession {
	const printings = [...session.printings];
	const tokens = [...session.tokens];
	const savedIds = new Set(tokens.map(index => printings[index]?.id));
	for (const { printing } of deck.tokens ?? []) {
		if (savedIds.has(printing.id)) continue;
		savedIds.add(printing.id);
		tokens.push(printings.push(printing) - 1);
	}
	return tokens.length === session.tokens.length ? session : { ...session, printings, tokens };
}

export function createGoldfishToken(session: GoldfishSession, token: number | string, point?: { x: number; y: number }): GoldfishSession {
	const printings = [...session.printings];
	let print: number;
	if (typeof token === 'number') {
		if (!printings[token] || (!session.tokens.includes(token)
			&& !session.position.zones.battlefield.some(card => card.token && card.print === token))) return session;
		print = token;
	} else {
		const name = token.trim();
		if (!name) return session;
		print = printings.push({
			id: crypto.randomUUID(), name, set: '', setName: '', number: '', language: 'en',
			finishes: [], images: [], printsUrl: '',
		}) - 1;
	}
	const position = structuredClone(session.position);
	position.zones.battlefield.push({ id: crypto.randomUUID(), print, token: true, ...point });
	return {
		...session, printings, position, undo: session.position, undoHistoryLength: session.history.length,
		history: [...session.history, { turn: position.life.turn, text: `Created ${printings[print]!.name}.` }],
	};
}
