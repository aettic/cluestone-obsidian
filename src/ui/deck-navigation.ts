import type { App } from 'obsidian';
import type { DeckCard } from '../decks';
import type { DeckManager } from './deck-manager';

export const deckManagerViewType = 'edh-deck-manager';

export async function openDeckView(app: App, deckPath: string, reveal = false, card?: DeckCard | string): Promise<void> {
	const workspace = app.workspace;
	let leaf = workspace.getLeavesOfType(deckManagerViewType)[0];
	if (!leaf) {
		leaf = workspace.getLeaf('tab');
		await leaf.setViewState({ type: deckManagerViewType, active: false });
	}
	await leaf.loadIfDeferred();
	if (leaf.view.getViewType() !== deckManagerViewType) throw new Error('Could not open Deck view.');
	const view = leaf.view as DeckManager;
	await view.showDeck(deckPath);
	if (reveal) await workspace.revealLeaf(leaf);
	if (card) view.revealCard(deckPath, card);
}
