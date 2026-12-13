import { findLinkedDecks, linkedDeckArtwork } from '../life-seat-decks';
import { ItemView, Menu, Notice, type Modal, type TFile, type WorkspaceLeaf } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { opponentDeckFiles, readOpponentDeck } from '../opponent-decks';
import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import { showOpponentDeckDetails, showOpponentLink } from './opponent-deck-row';
import { OpponentDeckEditor } from './opponent-deck-editor';
import { deckToolbar, toolbarIcon } from './deck-toolbar';
import { properties } from '../deck-note-format';
import { showMasonryStacks } from './masonry-stacks';

export const opponentDecksViewType = 'edh-opponent-decks';

export class OpponentDecksView extends ItemView {
	private active = false;
	private request = 0;
	private dialog?: Modal;
	private deckActions?: { tile: HTMLElement; close: (restoreFocus?: boolean) => void };
	private stopMasonry?: () => void;

	constructor(leaf: WorkspaceLeaf, private api: Scryfall, private images: ImageCache, private online: () => boolean,
		private openHome: () => Promise<void>, private openLifeTracker: () => Promise<void>,
		private openPlaytestSessions: () => Promise<void>, private openCluestoneHome: () => Promise<void>,
		private openLinkedDeck: (path: string) => Promise<void>) {
		super(leaf);
	}

	getViewType(): string { return opponentDecksViewType; }
	getDisplayText(): string { return 'Opponent decks'; }
	getIcon(): string { return 'users'; }

	async onOpen(): Promise<void> {
		this.active = true;
		this.contentEl.addClass('edh-opponents-view');
		this.registerDomEvent(this.contentEl.ownerDocument, 'pointerdown', event => {
			const actions = this.deckActions;
			if (actions && !event.composedPath().includes(actions.tile)) actions.close();
		});
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.active = false;
		this.dialog?.close();
		this.deckActions?.close();
		this.stopMasonry?.();
		this.stopMasonry = undefined;
		this.contentEl.empty();
		this.contentEl.removeClass('edh-opponents-view');
	}

	async refresh(): Promise<void> {
		if (!this.active) return;
		const request = ++this.request;
		const { contentEl } = this;
		this.deckActions?.close();
		this.stopMasonry?.();
		this.stopMasonry = undefined;
		contentEl.empty();
		const edit = (original?: { file: TFile; note: string }, defaultOwner?: string) => {
			this.dialog = new OpponentDeckEditor(this.app, this.api, this.images, this.online(),
				() => { void this.refresh(); }, original, defaultOwner);
			this.dialog.open();
		};
		deckToolbar(contentEl, {
			cluestoneHome: () => { void this.openCluestoneHome(); },
			home: () => { void this.openHome(); },
			create: () => edit(),
			createLabel: 'New opponent deck',
			refresh: () => { void this.refresh(); },
			lifeTracker: () => { void this.openLifeTracker(); },
			playtest: () => { void this.openPlaytestSessions(); },
			current: 'opponents',
		});
		const layout = contentEl.createDiv({ cls: 'edh-opponent-layout' });
		layout.createEl('h3', { cls: 'edh-collection-label', text: 'Opponent decks' });
		const status = layout.createDiv({ text: 'Loading opponent decks…', attr: { role: 'status' } });
		const files = opponentDeckFiles(this.app.vault);
		const [linkedDecks, notes] = await Promise.all([findLinkedDecks(this.app), Promise.all(files.map(async file => {
			try {
				const note = await this.app.vault.read(file);
				return { file, deck: readOpponentDeck(file, note), hasTags: 'tags' in properties(note) };
			} catch {
				return { file };
			}
		}))]);
		if (!this.active || request !== this.request) return;
		if (!notes.length) {
			status.setText('No opponent decks yet.');
			return;
		}
		status.empty();
		const mosaic = layout.createDiv({ cls: 'edh-opponent-mosaic edh-deck-grid' });
		const ownerCount = new Set(notes.map(({ file }) => file.parent?.path)).size;
		layout.setCssProps({ '--edh-opponent-columns': String(Math.min(3, ownerCount)) });
		let owner = '';
		let list: HTMLElement | undefined;
		for (const { file, deck } of notes) {
			const name = file.parent?.name ?? '';
			if (!list || owner !== name) {
				owner = name;
				const slot = mosaic.createDiv({ cls: 'edh-opponent-card-slot' });
				const card = slot.createEl('section', { cls: 'edh-opponent-card', attr: { 'aria-label': owner } });
				const header = card.createDiv({ cls: 'edh-opponent-card-header' });
				header.createEl('h3', { text: name });
				this.action(header, 'plus', `New deck for ${name}`, () => edit(undefined, name));
				list = card.createDiv({ cls: 'edh-opponent-deck-list' });
			}
			const tile = list.createDiv({ cls: 'edh-opponent-deck-tile' });
			const row = tile.createEl('button', {
				cls: 'edh-opponent-deck',
				attr: { type: 'button', 'aria-expanded': 'false' },
			});
			const details = row.createSpan({ cls: 'edh-opponent-deck-details' });
			const title = details.createSpan({ cls: 'edh-opponent-deck-title' });
			title.createEl('strong', { text: file.basename });
			const linked = linkedDecks.get(file.path) ?? [];
			if (linked.length) showOpponentLink(row);
			row.onclick = () => this.showDeckActions(tile, row, file, linked, !!deck, () => {
				void this.app.vault.read(file).then(latest => {
					if (this.active) edit({ file, note: latest });
				}).catch(() => status.setText('Could not open the opponent deck.'));
			}, () => status.setText('Could not open the opponent deck note.'));
			showOpponentDeckDetails(this.app, row, details, file, deck, linked.length
				? () => linkedDeckArtwork(this.app, linked, this.images, this.api, this.online) : undefined, title);
		}
		this.stopMasonry = showMasonryStacks(mosaic, Array.from(mosaic.children) as HTMLElement[], Math.min(3, ownerCount));
		const legacyNotes = notes.filter(note => note.hasTags);
		void Promise.allSettled(legacyNotes.map(({ file }) =>
			this.app.fileManager.processFrontMatter(file, (fields: Record<string, unknown>) => { delete fields.tags; }))).then(results => {
			if (this.active && request === this.request && results.some(result => result.status === 'rejected')) {
				new Notice('Could not remove tags from some opponent deck notes.');
			}
		});
	}

	private showDeckActions(
		tile: HTMLElement, row: HTMLButtonElement, file: TFile, linked: TFile[], canEdit: boolean, edit: () => void, reportError: () => void,
	): void {
		this.deckActions?.close();
		const overlay = tile.createDiv({
			cls: 'edh-entry-controls edh-opponent-deck-overlay',
			attr: { role: 'group', 'aria-label': `${file.basename} actions` },
		});
		const close = (restoreFocus = false) => {
			if (overlay.inert) return;
			this.deckActions = undefined;
			overlay.inert = true;
			row.tabIndex = 0;
			row.setAttribute('aria-expanded', 'false');
			if (restoreFocus) row.focus({ preventScroll: true });
			const view = overlay.ownerDocument.defaultView;
			if (!view || view.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				overlay.remove();
				return;
			}
			const opacity = view.getComputedStyle(overlay).opacity;
			overlay.addClass('is-closing');
			const fadeOut = overlay.animate([{ opacity }, { opacity: 0 }], {
				duration: 180, easing: 'ease-out', fill: 'forwards',
			});
			fadeOut.onfinish = fadeOut.oncancel = () => overlay.remove();
		};
		this.deckActions = { tile, close };
		row.tabIndex = -1;
		row.setAttribute('aria-expanded', 'true');
		const action = (icon: string, label: string, run: () => void) => this.action(overlay, icon, label, () => {
			close(true);
			run();
		});
		if (linked.length) {
			const link = this.action(overlay, 'link', 'Open linked deck list', () => {
				void this.showLinkedDecks(link, linked).catch(() => new Notice('Could not open the linked deck list.'));
			});
		}
		const open = action('external-link', 'Open note', () => {
			void this.app.workspace.getLeaf('tab').openFile(file).catch(reportError);
		});
		if (canEdit) {
			action('pencil', 'Edit', edit);
			action('trash-2', 'Remove', () => this.confirmRemove(file)).addClass('edh-card-detail-remove');
		}
		overlay.onclick = event => { if (event.target === overlay) close(true); };
		overlay.onkeydown = event => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			close(true);
		};
		overlay.addEventListener('focusout', event => {
			if (event.relatedTarget && !overlay.contains(event.relatedTarget as Node)) close();
		});
		open.focus({ preventScroll: true });
	}


	private async showLinkedDecks(button: HTMLButtonElement, linked: TFile[]): Promise<void> {
		if (linked.length === 1) {
			await this.openLinkedDeck(linked[0]!.path);
			return;
		}
		const menu = new Menu().setUseNativeMenu(false);
		for (const file of linked) {
			menu.addItem(item => item.setTitle(file.parent?.name ?? file.basename).setIcon('layers')
				.onClick(() => { void this.openLinkedDeck(file.path).catch(() => new Notice('Could not open the linked deck list.')); }));
		}
		const bounds = button.getBoundingClientRect();
		menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, button.ownerDocument);
	}

	private action(container: HTMLElement, icon: string, label: string, run: () => void): HTMLButtonElement {
		const button = toolbarIcon(container, icon, label);
		button.onclick = run;
		return button;
	}

	private confirmRemove(file: TFile): void {
		const dialog = new CluestoneModal(this.app);
		this.dialog = dialog;
		dialog.setTitle('Remove opponent deck?');
		dialog.contentEl.createEl('p', { text: `Move “${file.basename}” to the trash?` });
		const footer = dialog.contentEl.createDiv({ cls: 'edh-toolbar' });
		footer.createEl('button', { text: 'Cancel' }).onclick = () => dialog.close();
		const confirm = footer.createEl('button', { text: 'Move to trash', cls: 'mod-warning' });
		const status = dialog.contentEl.createDiv({ attr: { role: 'status' } });
		confirm.onclick = () => {
			confirm.disabled = true;
			void this.app.fileManager.trashFile(file).then(() => {
				dialog.close();
				return this.refresh();
			}).catch(() => {
				status.setText('Could not move the opponent deck to the trash.');
				confirm.disabled = false;
			});
		};
		dialog.open();
	}
}
