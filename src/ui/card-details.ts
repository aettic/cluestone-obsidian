import { renderCardStatusPicker } from './card-status-picker';
import { bindCardNoteLinks, type CardNoteLinks } from './card-note-links';
import { showCardArtist } from './card-artist';
import { parseCardRules, showCardRules } from './card-rules-preview';
import { App, Component, getFrontMatterInfo, MarkdownRenderer, Notice, setIcon, setTooltip, TFile } from 'obsidian';
import { isRoomCard } from '../card-rules';
import { CluestoneModal } from './cluestone-modal';
import { readNotes, sectionRange, updateNotes } from '../note-sections';
import { properties } from '../deck-note-format';
import { cardStatusProperty, cardStatusValues } from '../card-status';
import { customRoleProperty, customRoleValues, editCardRoles, excludedRoleProperty, roleDefinitions, rolesForCard, type CardRoleCache, type CardRoleEdits, type CardRoleIndex } from '../card-roles';
import { finishLabels, type DeckCard } from '../decks';
import type { ImageCache } from '../image-cache';
import { findCardNote, setCardStatus } from '../vault-card-notes';
import { printingLabel, showCardImage } from './card-image';

interface CardActions {
	edit: () => void;
	remove: () => void;
	move?: { label: string; apply: () => Promise<void> };
	statusChanged: (path: string, statuses: string[]) => void;
	rolesChanged: (path: string, roles: Required<CardRoleEdits>) => void;
}

function cardAction(parent: HTMLElement, icon: string, label: string, before: Element | null = null): HTMLButtonElement {
	const button = parent.createEl('button', { cls: 'edh-toolbar-icon', attr: { type: 'button', 'aria-label': label } });
	if (before) parent.insertBefore(button, before);
	setIcon(button, icon);
	setTooltip(button, label);
	return button;
}

export class CardDetails extends CluestoneModal {
	private markdown?: Component;

	constructor(app: App, private card: DeckCard, private deckPath: string | undefined,
		private images: ImageCache, private actions?: CardActions, private noteLinks?: CardNoteLinks,
		private navigation?: { previous?: () => void; next?: () => void },
		private decorateType?: (line: HTMLElement) => void, private roles?: CardRoleCache) {
		super(app);
		this.setTitle(card.printing.name);
		this.titleEl.addClass('edh-card-dialog-label');
		this.modalEl.addClass('edh-card-details-modal');
	}

	onOpen(): void {
		const layout = this.contentEl.createDiv({ cls: 'edh-card-details' });
		const printing = this.card.printing;
		const media = layout.createDiv({ cls: 'edh-card-detail-media' });
		const frame = showCardImage(media, printing, this.images, { finish: this.card.finish });
		if (printing.images[0] && isRoomCard(printing.type)) {
			layout.addClass('edh-card-details-room');
			frame.addClass('edh-card-room-image');
			const rotate = cardAction(frame, 'rotate-cw', 'Turn Room sideways');
			rotate.removeClass('edh-toolbar-icon');
			rotate.addClass('edh-card-flip');
			rotate.setAttribute('aria-pressed', 'false');
			rotate.onclick = () => {
				const sideways = !layout.hasClass('is-room-sideways');
				layout.toggleClass('is-room-sideways', sideways);
				rotate.setAttribute('aria-pressed', String(sideways));
			};
		}
		if (this.navigation) {
			const controls = media.createDiv({ cls: 'edh-entry-controls edh-card-detail-navigation',
				attr: { role: 'group', 'aria-label': 'Card navigation' } });
			for (const [icon, label, open] of [
				['chevron-left', 'Previous card', this.navigation.previous],
				['chevron-right', 'Next card', this.navigation.next],
			] as const) {
				const button = cardAction(controls, icon, label);
				button.disabled = !open;
				button.onclick = () => open?.();
			}
		}
		const details = layout.createDiv({ cls: 'edh-card-detail-content' });
		const { card, actions } = this;
		details.createEl('h2', { text: card.printing.name, cls: 'edh-card-detail-title' });
		details.createEl('p', { cls: 'edh-card-detail-printing',
			text: `${card.quantity}x · ${printingLabel(card.printing)} · ${finishLabels[card.finish]}${card.commander ? ' · Commander' : ''}`,
		});
		const controls = details.createDiv({ cls: 'edh-entry-controls' });
		if (actions) {
			cardAction(controls, 'sliders-horizontal', 'Edit card').onclick = () => {
				this.close();
				actions.edit();
			};
			const move = actions.move;
			if (move) {
				const moveButton = cardAction(controls, 'arrow-right-left', move.label);
				moveButton.onclick = () => {
					moveButton.disabled = true;
					void move.apply().then(() => this.close(), (error: unknown) => {
						moveButton.disabled = false;
						new Notice(error instanceof Error ? error.message : 'Could not move the card.');
					});
				};
			}
			const remove = cardAction(controls, 'trash-2', 'Remove card');
			remove.addClass('edh-card-detail-remove');
			remove.onclick = () => {
				this.close();
				actions.remove();
			};
		}
		const note = details.createDiv();
		const markdown = new Component();
		markdown.load();
		this.markdown = markdown;
		void this.renderNote(note, controls, markdown);
	}

	onClose(): void {
		this.markdown?.unload();
		this.markdown = undefined;
		this.contentEl.empty();
	}

	private async renderNote(container: HTMLElement, controls: HTMLElement, markdown: Component): Promise<void> {
		const status = container.createEl('p', { text: 'Loading card note…', attr: { role: 'status' } });
		const decorateFallbackType = (body: HTMLElement) => {
			const type = this.card.printing.type;
			if (!type || !this.decorateType) return;
			const existing = Array.from(body.querySelectorAll('p')).find(line => line.textContent?.trim() === type);
			const line = existing ?? body.createDiv({ text: type });
			line.addClass('edh-card-rules-type');
			this.decorateType(line);
		};
		try {
			const linked = this.card.notePath ? this.app.vault.getAbstractFileByPath(this.card.notePath) : undefined;
			const file = linked instanceof TFile ? linked
				: this.deckPath ? await findCardNote(this.app, this.deckPath, this.card.printing.id) : undefined;
			if (this.markdown !== markdown) return;
			if (!file) {
				status.setText('Card note unavailable.');
				decorateFallbackType(container);
				return;
			}
			let note = await this.app.vault.read(file);
			if (this.markdown !== markdown) return;
			const firstCardAction = controls.firstElementChild;
			cardAction(controls, 'external-link', 'Open card note', firstCardAction).onclick = () => {
				this.close();
				void this.app.workspace.openLinkText(file.path, '', 'tab');
			};

			const metadata = properties(note);
			if (this.actions) this.renderStatusPicker(container, file, cardStatusValues(metadata[cardStatusProperty]));
			const artist = typeof metadata.artist === 'string' ? metadata.artist.trim() : this.card.printing.artist;
			const body = container.createDiv({ cls: 'markdown-rendered edh-selectable-text' });
			const notesHeader = body.createDiv({ cls: 'edh-card-notes-header' });
			const editNotes = cardAction(notesHeader, 'pencil', 'Edit notes');
			const editor = body.createDiv();
			const notesPreview = body.createDiv();
			let preview: Component | undefined;
			const renderBody = async () => {
				if (preview) markdown.removeChild(preview);
				const currentPreview = markdown.addChild(new Component());
				preview = currentPreview;
				body.empty();
				notesPreview.empty();
				const isCurrent = () => currentPreview === preview && this.markdown === markdown;
				const start = getFrontMatterInfo(note).contentStart;
				const section = sectionRange(note, 'Card text');
				const notes = sectionRange(note, 'Notes');
				const heading = notes && /(^|\n) {0,3}(#{1,6})[ \t]+[^\r\n]*(?:\r?\n)?$/.exec(note.slice(start, notes.start));
				const headingStart = heading ? start + heading.index + (heading[1]?.length ?? 0) : undefined;
				const faces = section && parseCardRules(note.slice(section.start, section.end), this.card.printing.name);
				const render = (source: string, target: HTMLElement) =>
					MarkdownRenderer.render(this.app, source.trim(), target, file.path, currentPreview);
				const mountNotes = (target: HTMLElement, level = 1) => {
					notesHeader.replaceChildren(editNotes);
					notesHeader.createEl(`h${level}` as 'h1', { text: 'Notes', cls: 'edh-card-section-heading', prepend: true });
					target.append(notesHeader, editor, notesPreview);
				};
				const renderRange = async (from: number, to: number, target: HTMLElement) => {
					if (!notes || headingStart === undefined || headingStart < from || notes.end > to) {
						await render(note.slice(from, to), target);
						return;
					}
					if (headingStart > from) await render(note.slice(from, headingStart), target.createDiv());
					if (!isCurrent()) return;
					mountNotes(target, heading?.[2]?.length);
					await render(note.slice(notes.start, notes.end), notesPreview);
					if (isCurrent() && notes.end < to) await render(note.slice(notes.end, to), target.createDiv());
				};
				if (section && (faces || artist)) {
					const rules = body.createDiv();
					await renderRange(start, faces ? section.start : section.end, rules);
					if (!isCurrent()) return;
					if (faces) showCardRules(rules, faces, undefined, this.decorateType);
					showCardArtist(rules, artist);
					if (note.slice(section.end).trim()) await renderRange(section.end, note.length, body.createDiv());
				} else if (note.slice(start).trim()) {
					await renderRange(start, note.length, body);
					if (isCurrent()) showCardArtist(body, artist);
				} else {
					showCardArtist(body, artist);
				}
				if (!isCurrent()) return;
				if (section) {
					const cardTextHeading = Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6'))
						.find(heading => heading.textContent?.trim().toLowerCase() === 'card text');
					cardTextHeading?.addClass('edh-card-section-heading');
				}
				if (!faces) decorateFallbackType(body);
				if (!notesHeader.isConnected) mountNotes(body);
				if (this.noteLinks) {
					bindCardNoteLinks(body, this.app, currentPreview, file, this.images, { ...this.noteLinks, section: 'notes' });
				}
			};
			editNotes.onclick = () => {
				const original = readNotes(note);
				editNotes.disabled = true;
				notesPreview.hidden = true;
				const form = editor.createEl('form', { cls: 'edh-notes-form' });
				const input = form.createEl('textarea', {
					attr: { rows: '7', 'aria-label': 'Notes' },
				});
				input.value = original ?? '';
				const buttons = form.createDiv({ cls: 'edh-toolbar' });
				const save = buttons.createEl('button', { text: 'Save notes', cls: 'mod-cta', attr: { type: 'submit' } });
				const cancel = buttons.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
				const feedback = form.createDiv({ attr: { role: 'status' } });
				const finish = () => {
					form.remove();
					notesPreview.hidden = false;
					editNotes.disabled = false;
					editNotes.focus();
				};
				cancel.onclick = finish;
				form.onsubmit = event => {
					event.preventDefault();
					if (save.disabled) return;
					const draft = input.value;
					input.disabled = save.disabled = cancel.disabled = true;
					feedback.setText('Saving notes…');
					void this.app.vault.process(file, current => updateNotes(current, original, draft)).then(saved => {
						if (this.markdown !== markdown) return;
						note = saved;
						finish();
						void renderBody().then(() => {
							if (this.markdown === markdown) editNotes.focus();
						}).catch(() => {
							if (this.markdown === markdown) body.setText('Notes saved. Reopen the popup to reload the preview.');
						});
					}).catch((error: unknown) => {
						if (this.markdown !== markdown) return;
						input.disabled = save.disabled = cancel.disabled = false;
						feedback.setText(error instanceof Error ? error.message : 'Could not save the notes.');
					});
				};
				input.focus();
			};
			await renderBody();
			if (this.markdown !== markdown) return;
			this.renderRoles(container.createDiv(), file, {
				customRoles: customRoleValues(metadata[customRoleProperty]),
				excludedRoles: customRoleValues(metadata[excludedRoleProperty]),
			}, markdown);
			status.remove();
		} catch {
			if (this.markdown === markdown) status.setText('Could not display the card note.');
		}
	}

	private renderRoles(container: HTMLElement, file: TFile, initial: Required<CardRoleEdits>, markdown: Component): void {
		container.createEl('h3', { text: 'Card roles', cls: 'edh-card-section-heading' });
		const tags = container.createDiv({ cls: 'edh-deck-tags' });
		const form = this.actions ? container.createEl('form', { cls: 'edh-card-role-input' }) : undefined;
		const input = form?.createEl('input', {
			type: 'text', placeholder: 'Add a role, then press Enter', attr: { 'aria-label': 'Add a card role' },
		});
		const status = form?.createDiv({ attr: { role: 'status' } });
		let edits = initial;
		let index: CardRoleIndex | undefined;
		let saving = false;
		const currentLabels = () => {
			const card = { printing: this.card.printing, ...edits };
			const labels = roleDefinitions([card]);
			return [...rolesForCard(card, index)].map(id => labels.get(id) ?? id);
		};
		const saveRoles = async (labels: string[]): Promise<boolean> => {
			if (saving || !this.actions) return false;
			const defaults = index?.rolesFor(this.card.printing.name) ?? [];
			const roles = editCardRoles(labels, defaults, edits);
			if (JSON.stringify(roles) === JSON.stringify(edits)) return true;
			saving = true;
			status?.empty();
			for (const button of tags.querySelectorAll('button')) button.disabled = true;
			try {
				await this.app.fileManager.processFrontMatter(file, (fields: Record<string, unknown>) => {
					for (const [key, property] of [['customRoles', customRoleProperty], ['excludedRoles', excludedRoleProperty]] as const) {
						if (JSON.stringify(customRoleValues(fields[property])) !== JSON.stringify(edits[key])) {
							throw new Error('These roles changed in the vault. Reopen the card and try again.');
						}
						if (roles[key].length) fields[property] = roles[key];
						else delete fields[property];
					}
				});
				edits = roles;
				this.actions.rolesChanged(file.path, roles);
				return true;
			} catch (error) {
				status?.setText(error instanceof Error ? error.message : 'Could not save card roles.');
				return false;
			} finally {
				saving = false;
				if (this.markdown === markdown) renderTags();
			}
		};
		const renderTags = () => {
			tags.empty();
			const labels = currentLabels();
			for (const label of labels) {
				if (!form) {
					tags.createSpan({ cls: 'edh-deck-tag', text: label });
					continue;
				}
				const pill = tags.createSpan({ cls: 'edh-deck-tag edh-card-role-pill', text: label });
				const remove = pill.createEl('button', {
					cls: 'edh-card-role-remove',
					attr: { type: 'button', 'aria-label': `Remove ${label}` },
				});
				setIcon(remove, 'x');
				remove.disabled = saving;
				remove.onclick = async event => {
					const keyboard = event.detail === 0;
					await saveRoles(labels.filter(value => value !== label));
					if (keyboard && this.markdown === markdown) input?.focus();
				};
			}
			container.hidden = labels.length === 0 && !form;
		};
		if (form && input) form.onsubmit = event => {
			event.preventDefault();
			const value = input.value.trim();
			if (!value || saving) return;
			void saveRoles([...currentLabels(), value]).then(saved => {
				if (saved && input.value.trim() === value) input.value = '';
			});
		};
		renderTags();
		void this.roles?.read().then(cached => cached ?? this.roles?.refreshIfStale()).then(cached => {
			if (this.markdown !== markdown) return;
			index = cached;
			renderTags();
		}).catch(() => {});
	}

	private renderStatusPicker(container: HTMLElement, file: TFile, initial: string[]): void {
		let selected = initial;
		const sync = () => picker.update(id => selected.includes(id) ? 'true' : 'false');
		const picker = renderCardStatusPicker(container, async id => {
			picker.group.disabled = true;
			feedback.empty();
			try {
				selected = await setCardStatus(this.app, file, id, !selected.includes(id));
				sync();
				this.actions?.statusChanged(file.path, selected);
			} catch (error) {
				feedback.setText(error instanceof Error ? error.message : 'Could not save card status.');
			} finally {
				picker.group.disabled = false;
			}
		});
		const feedback = picker.group.createDiv({ attr: { role: 'status' } });
		sync();
	}
}
