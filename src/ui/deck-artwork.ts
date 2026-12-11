import { type App, type TFile } from 'obsidian';
import { deckArtworkFile } from '../deck-artwork-file';
import type { Deck, Printing } from '../decks';
import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import { schemeDeckArtwork } from './scheme-artwork';
import { printingLabel } from './card-image';
import { cardSearch, printingResults, showUniversesBeyondBadge } from './card-search';

export function showDeckArtworkPicker(
	container: HTMLElement, app: App, deck: Deck, api: Scryfall, images: ImageCache, online: boolean,
	choose: (artwork?: string) => void,
): void {
	const results = container.createDiv({ cls: 'edh-search-results' });
	const selection = container.createDiv();
	const actions = container.createDiv({ cls: 'edh-toolbar' });
	const { load, clear } = printingResults(results, () => container.isConnected, images);
	const selectArtwork = (file?: TFile) => choose(file ? `[[${file.path}]]` : undefined);
	const showPreview = (src: string, alt: string, scheme = false) => {
		const cover = selection.createDiv({ cls: 'edh-deck-cover edh-deck-artwork-preview' });
		if (scheme) cover.addClass('edh-scheme-artwork-preview');
		cover.createEl('img', { attr: { src, alt } });
	};
	const current = deckArtworkFile(app, deck);
	if (current) showPreview(app.vault.getResourcePath(current), 'Current deck artwork', current.basename.endsWith('-scheme-cover'));
	if (deck.artwork) {
		actions.createEl('button', { text: 'Use commander artwork' }).onclick = () => selectArtwork();
	}
	const select = async (printing: Printing) => {
		clear();
		selection.empty();
		const preview = selection.createDiv();
		preview.createEl('p', { text: `${printing.name} · ${printingLabel(printing)}` });
		showUniversesBeyondBadge(preview, printing.promoTypes);
		const printings = preview.createDiv({ cls: 'edh-toolbar' })
			.createEl('button', { text: 'Browse printings', attr: { type: 'button' } });
		printings.onclick = () => {
			void load(() => api.printings(printing, 'artwork'), card => { void select(card); });
		};
		const loading = preview.createEl('p', { text: 'Loading artwork…', attr: { role: 'status' } });
		const scheme = /^(?:ongoing\s+)?scheme\b/i.test(printing.type ?? '');
		const src = await images.getArtPreview(printing);
		if (!preview.isConnected) return;
		if (!src) {
			loading.setText('Artwork is unavailable for this printing.');
			return;
		}
		loading.remove();
		showPreview(src, `${printing.name} artwork`, scheme);
		const use = selection.createDiv({ cls: 'edh-toolbar' })
			.createEl('button', { text: 'Use this artwork', cls: 'mod-cta' });
		const status = selection.createDiv({ attr: { role: 'status' } });
		use.onclick = async () => {
			use.disabled = true;
			try {
				const art = await images.getArtFile(printing);
				if (!preview.isConnected) return;
				if (!art) throw new Error('Could not save the artwork.');
				const file = scheme ? await schemeDeckArtwork(app.vault, art, preview.ownerDocument).catch(() => art) : art;
				if (preview.isConnected) selectArtwork(file);
			} catch (error) {
				if (preview.isConnected) status.setText(error instanceof Error ? error.message : 'Could not save the artwork.');
			} finally {
				use.disabled = false;
			}
		};
	};
	if (online) {
		cardSearch(container, query => {
			selection.empty();
			void load(() => api.search(query, 'artwork'), printing => { void select(printing); });
		});
	} else {
		container.createEl('p', { text: 'Enable Scryfall search and images to choose new artwork.' });
	}
}
