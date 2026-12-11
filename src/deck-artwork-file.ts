import { getLinkpath, TFile, type App } from 'obsidian';
import type { Deck } from './decks';

export function deckArtworkFile(app: App, deck: Pick<Deck, 'artwork' | 'notePath'>): TFile | undefined {
	if (!deck.artwork) return;
	const link = /^\[\[(.+)\]\]$/.exec(deck.artwork)?.[1] ?? deck.artwork;
	const path = getLinkpath(link.split('|')[0] ?? '');
	if (!path) return;
	const file = app.vault.getAbstractFileByPath(path)
		?? app.metadataCache.getFirstLinkpathDest(path, deck.notePath ?? '');
	return file instanceof TFile && /^(avif|gif|jpe?g|png|svg|webp)$/i.test(file.extension) ? file : undefined;
}
