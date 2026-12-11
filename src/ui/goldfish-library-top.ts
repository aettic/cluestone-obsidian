import type { App } from 'obsidian';
import type { GoldfishCard, GoldfishSession } from '../goldfish';
import type { ImageCache } from '../image-cache';
import { CluestoneModal } from './cluestone-modal';
import { goldfishCardButton } from './goldfish-board';

export function lookAtLibraryTop(
	app: App, session: GoldfishSession, images: ImageCache,
	apply: (original: GoldfishCard[], ordered: GoldfishCard[]) => boolean,
): void {
	const modal = new CluestoneModal(app);
	const library = session.position.zones.library;
	modal.setTitle('Look at the top cards');
	modal.modalEl.addClass('edh-goldfish-top-modal');
	const form = modal.contentEl.createEl('form', { cls: 'edh-goldfish-actions' });
	const label = form.createEl('label', { text: 'Number of cards' });
	const count = label.createEl('input', { type: 'number', value: '1',
		attr: { required: '', min: '1', max: String(library.length), step: '1' } });
	form.createEl('button', { cls: 'mod-cta', text: 'Look', attr: { type: 'submit' } });
	form.onsubmit = event => {
		event.preventDefault();
		if (!form.reportValidity()) return;
		const original = library.slice(0, Number(count.value));
		if (!original.length) return;
		const ordered = [...original];
		form.remove();
		modal.contentEl.createEl('p', { text: 'Drag cards or use the arrow keys to reorder them. The top card is first.' });
		const grid = modal.contentEl.createDiv({ cls: 'edh-goldfish-top-grid' });
		const entries: HTMLElement[] = [];
		let dragging: HTMLElement | undefined;
		const reposition = (entry: HTMLElement, index: number) => {
			const from = entries.indexOf(entry);
			if (from < 0 || index < 0 || index >= entries.length || from === index) return;
			const target = entries[index]!;
			const focused = entry.contains(grid.ownerDocument.activeElement);
			grid.insertBefore(entry, from < index ? target.nextSibling : target);
			entries.splice(from, 1);
			entries.splice(index, 0, entry);
			const [card] = ordered.splice(from, 1);
			if (card) ordered.splice(index, 0, card);
			for (const [slot, element] of entries.entries()) {
				element.querySelector('.edh-goldfish-top-order')?.setText(String(slot + 1));
			}
			if (focused) entry.querySelector('button')?.focus();
		};
		for (const [index, card] of original.entries()) {
			const entry = grid.createDiv({ cls: 'edh-goldfish-top-card', attr: { draggable: 'true' } });
			entries.push(entry);
			const printing = session.printings[card.print];
			const button = printing ? goldfishCardButton(entry, card, printing, images, false)
				: entry.createEl('button', { text: 'Card image unavailable', attr: { type: 'button' } });
			entry.createSpan({ cls: 'edh-goldfish-top-order', text: String(index + 1) });
			button.onkeydown = key => {
				const delta = ['ArrowLeft', 'ArrowUp'].includes(key.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(key.key) ? 1 : 0;
				if (!delta) return;
				key.preventDefault();
				reposition(entry, entries.indexOf(entry) + delta);
			};
			entry.ondragstart = drag => {
				dragging = entry;
				drag.dataTransfer?.setData('text/plain', 'playtest-library-card');
				if (drag.dataTransfer) drag.dataTransfer.effectAllowed = 'move';
			};
			entry.ondragover = drag => {
				if (!dragging) return;
				drag.preventDefault();
				if (drag.dataTransfer) drag.dataTransfer.dropEffect = 'move';
			};
			entry.ondrop = drag => {
				if (!dragging) return;
				drag.preventDefault();
				reposition(dragging, entries.indexOf(entry));
				dragging = undefined;
			};
			entry.ondragend = () => { dragging = undefined; };
			for (const image of Array.from(entry.querySelectorAll('img'))) image.draggable = false;
		}
		const actions = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
		actions.createEl('button', { text: 'Cancel' }).onclick = () => modal.close();
		actions.createEl('button', { cls: 'mod-cta', text: 'Done' }).onclick = () => {
			if (ordered.every((card, index) => card === original[index]) || apply(original, ordered)) modal.close();
		};
		grid.querySelector('button')?.focus();
	};
	modal.open();
	count.select();
}
