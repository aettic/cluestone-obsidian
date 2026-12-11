import { normalizedName, resolveDeckList } from './deck-import';
import { putCard, type Deck } from './decks';
import type { Scryfall } from './scryfall';

const colorNames: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

export async function prepareDeck(api: Scryfall, name: string, commanderName: string, tags: string[], list: string): Promise<Deck> {
	const { cards, issues } = await resolveDeckList(list, ids => api.collection(ids));
	if (issues.length) {
		throw new Error(issues.map(issue => `Line ${issue.line} · ${issue.text} · ${issue.message}`).join('\n'));
	}
	const deck: Deck = { name, tags, cards: [] };
	if (commanderName) {
		const match = cards.find(({ printing }) => [printing.name, printing.name.split(' // ')[0] ?? '']
			.some(candidate => normalizedName(candidate) === normalizedName(commanderName)));
		const printing = match?.printing ?? await api.named(commanderName);
		if (!printing) throw new Error(`Scryfall could not find “${commanderName}”. Use the exact card name.`);
		if (!printing.colorIdentity) throw new Error('Scryfall did not provide a color identity for the commander.');
		const finish = match?.finish ?? (printing.finishes.includes('nonfoil') ? 'nonfoil' : printing.finishes[0]);
		if (!finish) throw new Error('The commander printing has no supported finish.');
		deck.commanderNames = [printing.name];
		const identity = new Set(printing.colorIdentity);
		deck.colorIdentity = Object.entries(colorNames).filter(([code]) => identity.has(code)).map(([, name]) => name);
		putCard(deck, { printing, quantity: 1, finish, commander: true });
		if (match) match.quantity--;
	}
	for (const card of cards) {
		if (card.quantity > 0) putCard(deck, card);
	}
	return deck;
}
