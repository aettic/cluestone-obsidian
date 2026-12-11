import { Menu } from 'obsidian';
import type { Deck, DeckCard } from '../decks';
import { toolbarIcon } from './deck-toolbar';
import { addDeckCategoryHeading } from './deck-category';

export function maybeboardCardKey(card: DeckCard): string | undefined {
	return card.notePath?.split('/').at(-1);
}

export function maybeboardCategory(deck: Deck, card: DeckCard): string | undefined {
	const key = maybeboardCardKey(card);
	const category = key && Object.prototype.hasOwnProperty.call(deck.maybeboardAssignments ?? {}, key)
		? deck.maybeboardAssignments?.[key] : undefined;
	return category && deck.maybeboardCategories?.includes(category) ? category : undefined;
}

export function showMaybeboardCategories(
	parent: HTMLElement, deck: Deck, addCategory: (name: string) => void,
	moveCards: (keys: readonly string[], category?: string) => void,
	selectedKeys: (key: string) => readonly string[],
	renderCards: (group: HTMLElement, category?: string) => void,
	rememberCategory: (group: HTMLDetailsElement, category?: string) => void,
): void {
	const form = parent.createEl('form', { cls: 'edh-toolbar edh-maybeboard-category-form' });
	const input = form.createEl('input', { type: 'text', placeholder: 'Category name', attr: { 'aria-label': 'Category name', required: '' } });
	form.createEl('button', { text: 'Add category', type: 'submit' });
	form.onsubmit = event => {
		event.preventDefault();
		const name = input.value.trim().replace(/\s+/g, ' ');
		if (name) addCategory(name);
	};
	let dragging: readonly string[] | undefined;
	const groups: HTMLElement[] = [];
	const clearDrag = () => {
		dragging = undefined;
		for (const group of groups) group.removeClass('is-drop-target');
	};
	const categories = [undefined, ...(deck.maybeboardCategories ?? [])];
	const quantities = new Map<string | undefined, number>();
	for (const card of deck.maybeboard ?? []) {
		const category = maybeboardCategory(deck, card);
		quantities.set(category, (quantities.get(category) ?? 0) + card.quantity);
	}
	for (const category of categories) {
		const group = parent.createEl('details', { cls: 'edh-maybeboard-category' });
		groups.push(group);
		addDeckCategoryHeading(group, category ?? 'Uncategorized', quantities.get(category) ?? 0);
		rememberCategory(group, category);
		renderCards(group, category);
		if (!group.querySelector('.edh-gallery, .edh-list')) group.createEl('small', { text: 'No cards in this category.' });
		group.ondragover = event => {
			if (!dragging) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			group.addClass('is-drop-target');
		};
		group.ondragleave = event => {
			if (event.relatedTarget instanceof Node && group.contains(event.relatedTarget)) return;
			group.removeClass('is-drop-target');
		};
		group.ondrop = event => {
			if (!dragging) return;
			event.preventDefault();
			const keys = dragging;
			clearDrag();
			moveCards(keys, category);
		};
		for (const tile of group.querySelectorAll<HTMLElement>('[data-maybeboard-card]')) {
			const key = tile.dataset.maybeboardCard;
			if (!key || categories.length < 2) continue;
			const button = toolbarIcon(tile, 'folder-input', 'Move to category');
			button.addClass('edh-maybeboard-move');
			button.draggable = true;
			button.ondragstart = event => {
				event.stopPropagation();
				if (!event.dataTransfer) return;
				dragging = selectedKeys(key);
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData('text/plain', key);
			};
			button.ondragend = clearDrag;
			button.onclick = () => {
				const menu = new Menu().setUseNativeMenu(false);
				const keys = selectedKeys(key);
				for (const destination of categories) {
					menu.addItem(item => item.setTitle(destination ?? 'Uncategorized')
						.setChecked(keys.every(key => (deck.maybeboardAssignments?.[key] ?? undefined) === destination))
						.onClick(() => moveCards(keys, destination)));
				}
				const bounds = button.getBoundingClientRect();
				menu.showAtPosition({ x: bounds.right, y: bounds.bottom, left: true }, button.ownerDocument);
			};
		}
	}
}
