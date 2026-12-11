import { setIcon, type App } from 'obsidian';
import type { Deck } from '../decks';
import { deckStatusInput } from './deck-status-input';
import { deckTagInput } from './deck-tag-input';
import { linkedOpponentDeck, opponentDeckFiles } from '../opponent-decks';
import { CluestoneModal } from './cluestone-modal';

import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import { showDeckArtworkPicker } from './deck-artwork';
import { showDeckCover } from './deck-cover';
import { colorIdentitySymbols } from './mana-symbols';

type DeckSettings = Pick<Deck, 'name' | 'status' | 'owner' | 'opponentDeck' | 'theorycrafting' | 'artwork' | 'overview' | 'tags'>;

export class DeckSettingsModal extends CluestoneModal {
	constructor(app: App, private deck: Deck, private api: Scryfall, private images: ImageCache,
		private online: boolean, private save: (settings: DeckSettings) => Promise<void>) {
		super(app);
		this.modalEl.addClass('edh-deck-settings-modal');
		this.setTitle('Deck settings');
	}

	onOpen(): void {
		const { app, deck } = this;
		this.modalEl.addClass('is-deck-settings-form-visible');
		const form = this.contentEl.createEl('form', { cls: 'edh-deck-settings-form' });
		const header = form.createDiv({ cls: 'edh-deck-settings-header' });
		const artworkPreview = header.createDiv({ cls: 'edh-deck-settings-cover' });
		const titleRow = header.createDiv({ cls: 'edh-deck-title-row edh-deck-settings-title' });
		const title = titleRow.createEl('h3', { text: deck.name });
		const colors = colorIdentitySymbols(deck.colorIdentity);
		if (colors.length) {
			const pips = titleRow.createDiv({ cls: 'edh-deck-color-pips' });
			for (const color of colors) pips.createEl('img', { attr: { src: color.src, alt: color.name } });
		}
		let artwork = deck.artwork;
		const refreshArtwork = () => {
			artworkPreview.empty();
			const cover = artworkPreview.createDiv({ cls: 'edh-deck-cover' });
			setIcon(cover.createSpan({ attr: { 'aria-hidden': 'true' } }), 'layers');
			showDeckCover(cover, app, { ...deck, artwork }, this.images);
		};
		refreshArtwork();
		const fields = form.createDiv({ cls: 'edh-deck-settings-fields' });
		const deckName = fields.createEl('label', { text: 'Deck name' }).createEl('input', {
			type: 'text', value: deck.name, attr: { required: '', maxlength: '100' },
		});
		deckName.oninput = () => title.setText(deckName.value.trim() || deck.name);
		const overview = fields.createEl('label', { text: 'Overview', cls: 'edh-deck-settings-overview' }).createEl('textarea', {
			attr: { rows: '4' },
		});
		overview.value = deck.overview ?? '';
		const initialOverview = overview.value;
		const collectTags = deckTagInput(fields.createDiv({ cls: 'edh-deck-settings-tags' }), deck.tags);
		const artworkRow = fields.createDiv({ cls: 'edh-deck-settings-field' });
		artworkRow.createSpan({ text: 'Deck artwork' });
		const artworkButton = artworkRow.createEl('button', {
			cls: 'edh-deck-settings-artwork',
			attr: { type: 'button', 'aria-label': 'Choose a card for deck artwork' },
		});
		setIcon(artworkButton.createSpan({ attr: { 'aria-hidden': 'true' } }), 'image');
		artworkButton.createSpan({ text: 'Choose a card' });
		artworkButton.onclick = event => {
			event.preventDefault();
			if (submit.disabled) return;
			form.hidden = true;
			this.modalEl.removeClass('is-deck-settings-form-visible');
			this.setTitle('Deck artwork');
			const picker = this.contentEl.createDiv({ cls: 'edh-editor' });
			const back = () => {
				picker.remove();
				form.hidden = false;
				this.modalEl.addClass('is-deck-settings-form-visible');
				this.setTitle('Deck settings');
				artworkButton.focus();
			};
			showDeckArtworkPicker(picker, app, { ...deck, artwork }, this.api, this.images, this.online, selected => {
				artwork = selected;
				refreshArtwork();
				back();
			});
			const navigation = picker.createDiv({ cls: 'edh-toolbar', prepend: true });
			const backButton = navigation.createEl('button', { text: 'Back to deck settings', attr: { type: 'button' } });
			backButton.onclick = back;
			if (!this.online) backButton.focus();
		};
		const readStatus = deckStatusInput(fields, deck.status);
		const owner = fields.createEl('label', { text: 'Owner' }).createEl('input', {
			type: 'text', value: deck.owner ?? '', placeholder: 'My deck',
		});
		const link = fields.createEl('label', { text: 'Opponent deck' }).createEl('select');
		link.createEl('option', { text: 'No link', value: '' });
		const files = opponentDeckFiles(app.vault);
		for (const file of files) {
			link.createEl('option', { value: file.path, text: `${file.parent?.name} · ${file.basename}` });
		}
		const linkedPath = linkedOpponentDeck(app, deck.opponentDeck, deck.notePath ?? '')?.path;
		const unavailableLink = deck.opponentDeck && !files.some(file => file.path === linkedPath) ? deck.opponentDeck : undefined;
		if (unavailableLink) link.createEl('option', { value: unavailableLink, text: 'Current link (unavailable)' });
		link.value = unavailableLink ?? linkedPath ?? '';
		link.onchange = () => {
			const selected = files.find(file => file.path === link.value);
			if (selected?.parent) owner.value = selected.parent.name;
		};
		owner.oninput = () => {
			const selected = files.find(file => file.path === link.value);
			if ((selected && selected.parent?.name !== owner.value.trim())
				|| (unavailableLink && link.value === unavailableLink && deck.owner !== owner.value.trim())) link.value = '';
		};
		const theoryLabel = fields.createEl('label', { text: 'Theorycrafted' });
		const theorycrafting = theoryLabel.createEl('input', { type: 'checkbox' });
		theorycrafting.checked = deck.theorycrafting === true;
		const actions = form.createDiv({ cls: 'edh-toolbar edh-deck-settings-actions' });
		actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } }).onclick = () => this.close();
		const submit = actions.createEl('button', { text: 'Save', attr: { type: 'submit' }, cls: 'mod-cta' });
		const status = form.createDiv({ attr: { role: 'status' } });
		form.onsubmit = event => {
			event.preventDefault();
			if (event.submitter !== submit || submit.disabled) return;
			const name = deckName.value.trim();
			if (!name) {
				status.setText('Enter a deck name.');
				deckName.focus();
				return;
			}
			submit.disabled = true;
			const ownerName = owner.value.trim() || undefined;
			const opponentDeck = link.value === unavailableLink ? unavailableLink
				: ownerName && link.value ? `[[${link.value}]]` : undefined;
			void this.save({
				name, status: readStatus(), owner: ownerName, opponentDeck, theorycrafting: theorycrafting.checked, artwork,
				overview: overview.value === initialOverview ? deck.overview : overview.value || undefined,
				tags: collectTags(),
			}).then(() => this.close(), (error: unknown) => {
				submit.disabled = false;
				status.setText(error instanceof Error ? error.message : 'Could not save deck settings.');
			});
		};
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
