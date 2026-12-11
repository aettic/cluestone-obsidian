import { enableCardHoverPreview } from './card-hover-preview';
import type { ImageCache } from '../image-cache';
import { setIcon, setTooltip } from 'obsidian';
import type { Printing } from '../decks';
import type { CardPage } from '../scryfall';
import { printingLabel } from './card-image';
import { colorIdentitySymbols, showManaCost } from './mana-symbols';

export function showUniversesBeyondBadge(container: HTMLElement, promoTypes?: string[]): void {
	if (promoTypes?.includes('universesbeyond')) {
		const icon = container.createSpan({
			cls: 'edh-universes-beyond', attr: { role: 'img', 'aria-label': 'Universes Beyond' },
		});
		setIcon(icon, 'orbit');
		setTooltip(icon, 'Universes Beyond');
	}
}

export function printingResults(results: HTMLElement, isOpen: () => boolean, images: ImageCache,
	decorate?: (container: HTMLElement, card: Printing) => void) {
	let request = 0;

	const load = async (getPage: () => Promise<CardPage>, choose: (card: Printing) => void,
		addAction?: (row: HTMLElement, card: Printing) => void, append = false) => {
		const current = ++request;
		if (!append) results.empty();
		const status = results.createDiv({ text: 'Loading…', attr: { role: 'status' } });
		try {
			const page = await getPage();
			if (!isOpen() || current !== request) return;
			status.remove();
			if (!page.cards.length) results.createDiv({ text: 'No matching cards.' });
			for (const card of page.cards) {
				const row = addAction ? results.createDiv({ cls: 'edh-search-result-row' }) : results;
				const button = row.createEl('button', { cls: 'edh-search-result', attr: { type: 'button' } });
				const thumbnail = card.thumbnail;
				if (thumbnail && /^https:\/\/cards\.scryfall\.io\//i.test(thumbnail)) {
					button.addClass('edh-search-result-with-preview');
					const image = button.createEl('img', { cls: 'edh-printing-thumbnail',
						attr: { src: thumbnail, alt: '', loading: 'lazy', decoding: 'async' } });
					enableCardHoverPreview(image, '.edh-plugin-modal', () => images.getPreview(card));
					image.onerror = () => {
						image.remove();
						button.removeClass('edh-search-result-with-preview');
					};
				}
				const title = button.createSpan({ cls: 'edh-search-result-title' });
				title.createEl('strong', { text: card.name });
				showUniversesBeyondBadge(title, card.promoTypes);
				const details = button.createSpan({ cls: 'edh-search-result-details' });
				details.createEl('small', { text: printingLabel(card) });
				decorate?.(details, card);
				if (card.manaCost) {
					showManaCost(details, card.manaCost);
				} else {
					const identity = card.colorIdentity?.length ? card.colorIdentity : card.colors ?? card.colorIdentity;
					const colors = colorIdentitySymbols(identity);
					if (colors.length) {
						const pips = details.createSpan({ cls: 'edh-deck-color-pips' });
						for (const { src, name } of colors) pips.createEl('img', { attr: { src, alt: name, title: name } });
					}
				}
				const stats = card.powerToughness?.filter(Boolean).join(' // ');
				if (stats) {
					details.createSpan({ cls: 'edh-search-result-stats', text: stats, attr: { title: 'Power / toughness' } });
				}
				button.onclick = () => choose(card);
				addAction?.(row, card);
			}
			const next = page.next;
			if (next) {
				const more = results.createEl('button', { text: 'Load more' });
				more.onclick = () => {
					more.remove();
					void load(next, choose, addAction, true);
				};
			}
		} catch (error) {
			if (isOpen() && current === request) {
				status.setText(error instanceof Error ? error.message : 'Could not reach Scryfall.');
				if (append) {
					const retry = results.createEl('button', { text: 'Retry' });
					retry.onclick = () => {
						status.remove();
						retry.remove();
						void load(getPage, choose, addAction, true);
					};
				}
			}
		}
	};
	return { load, clear: () => { request++; results.empty(); } };
}

export function cardSearch(container: HTMLElement, searchCards: (query: string) => void,
	placeholder = 'Sol Ring or t:dragon f:commander',
): void {
	const search = container.createEl('form', { cls: 'edh-search' });
	container.prepend(search);
	const field = search.createDiv({ cls: 'edh-card-search-field' });
	const input = field.createEl('input', {
		type: 'search', placeholder,
		attr: { 'aria-label': 'Card name or Scryfall query', required: '' },
	});
	const clear = field.createEl('button', {
		cls: 'edh-card-search-clear', attr: { type: 'button', 'aria-label': 'Clear search' },
	});
	setIcon(clear, 'x');
	clear.hidden = true;
	input.oninput = () => { clear.hidden = input.value.length === 0; };
	clear.onclick = () => {
		input.value = '';
		clear.hidden = true;
		input.focus();
	};
	search.createEl('button', { text: 'Search', attr: { type: 'submit' } });
	search.onsubmit = event => {
		event.preventDefault();
		const query = input.value.trim();
		if (!query) return;
		searchCards(query);
	};
	input.focus();
}
