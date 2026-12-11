import { CluestoneModal } from './cluestone-modal';
import { toolbarIcon } from './deck-toolbar';
import type { DeckCard } from '../decks';
import type { ImageCache } from '../image-cache';
import { bindCardNoteLinks } from './card-note-links';
import { Component, MarkdownRenderer, TFile, type App } from 'obsidian';
import { readNoteSection } from '../note-sections';

export async function renderDeckSummary(app: App, path: string, overviewContainer: HTMLElement, primerContainer: HTMLElement, component: Component, cards: DeckCard[], images: ImageCache,
	openCard: (card: DeckCard) => void,
	save: (section: 'Primer' | 'Notes', expected: string | undefined, draft: string) => Promise<void>): Promise<void> {
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;
	try {
		const note = await app.vault.read(file);
		if (!overviewContainer.isConnected) return;
		const overview = readNoteSection(note, 'Overview')?.trim();
		if (overview) {
			overviewContainer.createEl('h3', { text: 'Overview' });
			await MarkdownRenderer.render(app, overview, overviewContainer.createDiv({ cls: 'markdown-rendered edh-selectable-text' }), file.path, component);
		}
		for (const title of ['Primer', 'Notes'] as const) {
			if (!primerContainer.isConnected) return;
			let text = readNoteSection(note, title);
			const accordion = primerContainer.createEl('details', { cls: 'edh-deck-note-section' });
			accordion.createEl('summary').createEl('h3', { text: title });
			const toolbar = accordion.createDiv({ cls: 'edh-deck-note-controls' });
			const edit = toolbarIcon(toolbar, 'pencil', `Edit ${title.toLowerCase()}`);
			const body = accordion.createDiv({ cls: 'markdown-rendered edh-selectable-text' });
			let preview: Component | undefined;
			const render = async () => {
				if (preview) component.removeChild(preview);
				const current = component.addChild(new Component());
				preview = current;
				body.empty();
				if (text?.trim()) {
					await MarkdownRenderer.render(app, text.trim(), body, file.path, current);
					if (body.isConnected && preview === current) bindCardNoteLinks(body, app, current, file, images, { cards, open: openCard });
				} else body.createEl('p', { text: `No ${title.toLowerCase()} yet.` });
			};
			let dialog: CluestoneModal | undefined;
			component.register(() => dialog?.close());
			edit.onclick = () => {
				const modal = new CluestoneModal(app);
				dialog = modal;
				modal.setTitle(`Edit ${title.toLowerCase()}`);
				const form = modal.contentEl.createEl('form', { cls: 'edh-notes-form' });
				const input = form.createEl('textarea', { attr: { rows: '12', 'aria-label': title } });
				input.value = text ?? '';
				const controls = form.createDiv({ cls: 'edh-toolbar' });
				const cancel = controls.createEl('button', { type: 'button', text: 'Cancel' });
				cancel.onclick = () => modal.close();
				const submit = controls.createEl('button', { type: 'submit', text: 'Save', cls: 'mod-cta' });
				const status = form.createDiv({ attr: { role: 'status' } });
				form.onsubmit = event => {
					event.preventDefault();
					if (submit.disabled) return;
					const draft = input.value.trimEnd();
					submit.disabled = cancel.disabled = input.disabled = true;
					void save(title, text, draft).then(() => {
						text = draft;
						modal.close();
						if (body.isConnected) void render().catch(() => body.setText('Could not display the saved section.'));
					}, (error: unknown) => {
						submit.disabled = cancel.disabled = input.disabled = false;
						status.setText(error instanceof Error ? error.message : 'Could not save the section.');
					});
				};
				modal.open();
				input.focus();
			};
			await render();
		}
	} catch {
		if (overviewContainer.isConnected) overviewContainer.createEl('p', { text: 'Could not display the deck note sections.' });
	}
}
