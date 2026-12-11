import type { Printing } from '../decks';
import { goldfishZoneNames, goldfishZones, type GoldfishCard, type GoldfishZone } from '../goldfish';
import { syncGoldfishCards } from './goldfish-board';
import { toolbarIcon } from './deck-toolbar';

export function showGoldfishPileSearch(
	parent: HTMLElement, zone: GoldfishZone | 'tokens', cards: GoldfishCard[], printings: Printing[], query: string,
	updateQuery: (value: string) => void, close: () => void,
	renderCard: (grid: HTMLElement, card: GoldfishCard) => HTMLButtonElement | undefined,
	createCustom?: (name: string) => void,
): { input: HTMLInputElement; update: (cards: GoldfishCard[], printings: Printing[]) => void } {
	const name = zone === 'tokens' ? 'tokens' : goldfishZoneNames[zone].toLowerCase();
	const searchLabel = `Search ${name} by name or type`;
	const panel = parent.createEl('section', { cls: 'edh-goldfish-pile-search-browser', attr: { 'aria-label': `Search ${name}` } });
	const header = panel.createDiv({ cls: 'edh-goldfish-pile-search-header' });
	const input = header.createEl('input', {
		type: 'search', value: query, placeholder: searchLabel, attr: { 'aria-label': searchLabel },
	});
	toolbarIcon(header, 'x', `Close ${name} search`).onclick = close;
	const destinations = panel.createDiv({ cls: 'edh-goldfish-pile-search-destinations', attr: { 'aria-label': 'Drop destinations' } });
	for (const target of goldfishZones) {
		if (target === zone || (zone === 'tokens' && target !== 'battlefield')) continue;
		destinations.createSpan({ cls: 'edh-goldfish-pile-search-destination', text: goldfishZoneNames[target],
			attr: { 'data-goldfish-zone': target } });
	}
	if (createCustom) {
		const form = panel.createEl('form', { cls: 'edh-goldfish-pile-search-header' });
		const input = form.createEl('input', { type: 'text', placeholder: 'Custom token name',
			attr: { 'aria-label': 'Custom token name', required: '', maxlength: '80' } });
		form.createEl('button', { text: 'Create', attr: { type: 'submit' } });
		form.onsubmit = event => {
			event.preventDefault();
			if (input.value.trim()) createCustom(input.value);
			input.value = '';
		};
	}
	const grid = panel.createDiv({ cls: 'edh-goldfish-pile-search-grid' });
	const empty = grid.createEl('p', { attr: { role: 'status' } });
	let contents = cards;
	let prints = printings;
	const refresh = () => {
		const terms = input.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
		const matches = contents.filter(card => {
			const printing = prints[card.print];
			if (!printing) return false;
			const searchable = `${printing.name} ${printing.type ?? ''}`.toLocaleLowerCase();
			return terms.every(term => searchable.includes(term));
		});
		empty.hidden = matches.length > 0;
		empty.setText(contents.length ? 'No matching cards.' : `The ${zone === 'tokens' ? 'token drawer' : name} is empty.`);
		syncGoldfishCards(grid, matches, card => renderCard(grid, card));
	};
	input.oninput = () => {
		updateQuery(input.value);
		refresh();
		grid.scrollTop = 0;
	};
	refresh();
	return { input, update: (cards, printings) => {
		contents = cards;
		prints = printings;
		refresh();
	} };
}
