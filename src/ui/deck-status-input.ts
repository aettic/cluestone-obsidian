import { setIcon } from 'obsidian';
import { deckStatusLabels, type DeckStatus } from '../decks';
import { cardTagMenuIcon } from './card-tag-icons';
import { deckStatusIcons, showDeckStatusIcon } from './deck-status-icon';
import { toolbarMenu } from './deck-toolbar';

export function deckStatusInput(parent: HTMLElement, status?: DeckStatus): () => DeckStatus | undefined {
	const row = parent.createDiv({ cls: 'edh-deck-settings-field' });
	row.createSpan({ text: 'Deck status' });
	const input = row.createEl('button', { cls: 'edh-deck-status-picker', attr: { type: 'button' } });
	const labels = { unspecified: 'Unspecified', ...deckStatusLabels };
	let selected: keyof typeof labels = status ?? 'unspecified';
	const render = () => {
		input.empty();
		const label = labels[selected];
		input.setAttribute('aria-label', `Deck status: ${label}`);
		showDeckStatusIcon(input, selected === 'unspecified' ? undefined : selected);
		input.createSpan({ text: label });
		setIcon(input.createSpan({ cls: 'edh-deck-status-picker-chevron', attr: { 'aria-hidden': 'true' } }), 'chevron-down');
	};
	toolbarMenu(input, menu => {
		for (const value of Object.keys(labels) as (keyof typeof labels)[]) {
			menu.addItem(item => item.setTitle(labels[value])
				.setIcon(cardTagMenuIcon(input.ownerDocument, deckStatusIcons[value]))
				.setChecked(value === selected).onClick(() => {
					selected = value;
					render();
					input.focus();
				}));
		}
	});
	render();
	return () => selected === 'unspecified' ? undefined : selected;
}
