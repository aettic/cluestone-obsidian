import { App } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import type { Deck } from '../decks';
import { prepareDeck } from '../new-deck';
import type { Scryfall } from '../scryfall';
import { deckTagInput } from './deck-tag-input';
import { deckStatusInput } from './deck-status-input';

export class NewDeckModal extends CluestoneModal {
	private active = false;

	constructor(app: App, private api: Scryfall, private online: boolean,
		private enableScryfall: () => Promise<void>, private save: (deck: Deck) => Promise<void>) {
		super(app);
		this.setTitle('New deck');
		this.modalEl.addClass('edh-new-deck-modal');
	}

	onOpen(): void {
		this.active = true;
		const form = this.contentEl.createEl('form', { cls: 'edh-new-deck-form' });
		const headingFields = form.createDiv({ cls: 'edh-new-deck-heading-fields' });
		const name = headingFields.createEl('label', { text: 'Deck name' }).createEl('input', {
			type: 'text', attr: { required: '', maxlength: '100' },
		});
		const bracket = headingFields.createEl('label', { text: 'Bracket' }).createEl('select');
		bracket.createEl('option', { value: '', text: '—', attr: { 'aria-label': 'Unspecified' } });
		for (const value of ['1', '2', '3', '4', '5']) {
			bracket.createEl('option', { value, text: value });
		}
		const theoryLabel = form.createEl('label', { cls: 'edh-new-deck-theorycrafting' });
		const theorycrafting = theoryLabel.createEl('input', { type: 'checkbox' });
		theoryLabel.createSpan({ text: 'Theorycrafted' });
		const readStatus = deckStatusInput(form);
		const commander = form.createEl('label', { text: 'Commander' }).createEl('input', {
			type: 'text', placeholder: 'Exact card name',
		});
		const collectTags = deckTagInput(form);
		const overview = form.createEl('label', { text: 'Overview' }).createEl('textarea', {
			attr: { rows: '4' },
		});
		const list = form.createEl('label', { text: 'Import' }).createEl('textarea', {
			attr: { rows: '9', placeholder: 'Paste one card per line' },
		});
		const consent = !this.online ? form.createEl('label', { cls: 'edh-scryfall-consent' }) : undefined;
		const enable = consent?.createEl('input', { type: 'checkbox' });
		consent?.createSpan({ text: 'Enable Scryfall to look up the commander and import cards' });
		const status = form.createDiv({ cls: 'edh-new-deck-status', attr: { role: 'status' } });
		const submit = form.createEl('button', { text: 'Create deck', cls: 'mod-cta', attr: { type: 'submit' } });
		form.onsubmit = event => {
			event.preventDefault();
			const deckName = name.value.trim();
			if (submit.disabled || !deckName) return;
			const commanderName = commander.value.trim();
			const deckList = list.value;
			const overviewText = overview.value;
			const bracketValue = bracket.value;
			const isTheorycrafted = theorycrafting.checked;
			const deckStatus = readStatus();
			const requiresScryfall = !!(commanderName || deckList.trim());
			if (requiresScryfall && !this.online && !enable?.checked) {
				status.setText('Enable Scryfall to look up the commander and import cards.');
				return;
			}
			const deckTags = collectTags();
			const controls = Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement | HTMLSelectElement>(
				'input, textarea, button, select',
			));
			for (const control of controls) control.disabled = true;
			status.setText(requiresScryfall ? 'Checking cards…' : 'Creating deck…');
			void (async () => {
				if (requiresScryfall && !this.online) {
					await this.enableScryfall();
					this.online = true;
				}
				const deck = await prepareDeck(this.api, deckName, commanderName, deckTags, deckList);
				deck.theorycrafting = isTheorycrafted;
				deck.status = deckStatus;
				if (overviewText.trim()) deck.overview = overviewText;
				if (bracketValue) deck.bracket = bracketValue;
				if (!this.active) return;
				await this.save(deck);
				if (this.active) this.close();
			})().catch((error: unknown) => {
				if (this.active) status.setText(error instanceof Error ? error.message : 'Could not create the deck.');
			}).finally(() => {
				if (this.active) for (const control of controls) control.disabled = false;
			});
		};
		name.focus();
	}

	onClose(): void {
		this.active = false;
		this.contentEl.empty();
	}
}
