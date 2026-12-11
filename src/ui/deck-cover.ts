import type { App } from 'obsidian';
import { deckArtworkFile } from '../deck-artwork-file';
import type { Deck } from '../decks';
import type { ImageCache } from '../image-cache';

export function showDeckCover(cover: HTMLElement, app: App, deck: Deck, images: ImageCache): void {
	const commander = deck.cards.find(card => card.commander) ?? deck.cards.find(({ printing }) =>
		deck.commanderNames?.some(name => name.toLowerCase() === printing.name.toLowerCase()));
	const showArt = (src: string, onError?: () => void) => {
		if (!cover.isConnected) return;
		const image = cover.createEl('img', { attr: { alt: '', decoding: 'async' } });
		image.onerror = () => { image.remove(); onError?.(); };
		image.src = src;
	};
	const showCommander = () => {
		if (!commander) return;
		void images.getArt(commander.printing).then(src => { if (src) showArt(src); }).catch(() => {});
	};
	const artwork = deckArtworkFile(app, deck);
	if (artwork) showArt(app.vault.getResourcePath(artwork), showCommander);
	else showCommander();
}
