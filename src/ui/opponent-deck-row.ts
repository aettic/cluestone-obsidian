import { setIcon, setTooltip, type App, type TFile } from 'obsidian';
import { deckArtworkFile } from '../deck-artwork-file';
import type { OpponentDeck } from '../opponent-decks';
import { colorIdentitySymbols } from './mana-symbols';

export function showOpponentDeckDetails(
	app: App, row: HTMLButtonElement, details: HTMLElement, file: TFile, deck?: OpponentDeck,
	getArtwork?: () => Promise<string | undefined>,
	pipsContainer = details,
): void {
	if (!deck) {
		details.createEl('small', { text: 'Could not read deck details.' });
		return;
	}
	const showArtwork = (src: string, onError?: () => void) => {
		const image = row.createEl('img', { cls: 'edh-opponent-art', attr: { alt: '' } });
		image.onerror = () => { image.remove(); onError?.(); };
		image.src = src;
		row.prepend(image);
	};
	const showSavedArtwork = () => {
		if (!row.isConnected) return;
		const image = deckArtworkFile(app, { artwork: deck.artwork, notePath: file.path });
		if (image) showArtwork(app.vault.getResourcePath(image));
	};
	if (getArtwork) {
		void getArtwork().then(src => {
			if (!row.isConnected) return;
			if (src) showArtwork(src, showSavedArtwork);
			else showSavedArtwork();
		}).catch(showSavedArtwork);
	} else showSavedArtwork();
	const metadata = [deck.commander, deck.bracket ? `Bracket ${deck.bracket}` : ''].filter(Boolean);
	if (metadata.length) details.createEl('small', { text: metadata.join(' · ') });
	if (deck.colorIdentity.length) {
		const pips = pipsContainer.createSpan({ cls: 'edh-deck-color-pips' });
		for (const color of colorIdentitySymbols(deck.colorIdentity)) {
			pips.createEl('img', { attr: { src: color.src, alt: color.name, title: color.name } });
		}
	}
}

export function showOpponentLink(row: HTMLButtonElement): void {
	const label = 'Linked deck list';
	const icon = row.createSpan({ cls: 'edh-opponent-link', attr: { role: 'img', 'aria-label': label } });
	setIcon(icon, 'link');
	setTooltip(icon, label);
}
