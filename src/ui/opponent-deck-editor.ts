import { type App, type TFile } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import type { ImageCache } from '../image-cache';
import { readOpponentDeck, saveOpponentDeck } from '../opponent-decks';
import type { Scryfall } from '../scryfall';
import { colorIdentitySymbols } from './mana-symbols';
import { showUniversesBeyondBadge } from './card-search';

function csv(value: string): string[] {
	return [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
}

export class OpponentDeckEditor extends CluestoneModal {
	private active = false;

	constructor(app: App, private api: Scryfall, private images: ImageCache, private online: boolean,
		private saved: () => void, private original?: { file: TFile; note: string }, private defaultOwner = '') {
		super(app);
		this.setTitle(original ? 'Edit opponent deck' : 'New opponent deck');
		this.modalEl.addClass('edh-new-deck-modal');
	}

	onOpen(): void {
		this.active = true;
		const initial = this.original && readOpponentDeck(this.original.file, this.original.note);
		const form = this.contentEl.createEl('form', { cls: 'edh-new-deck-form' });
		const field = (label: string, value = '', required = false, placeholder?: string) =>
			form.createEl('label', { text: label }).createEl('input', {
				type: 'text', value, placeholder, attr: required ? { required: '' } : undefined,
			});
		const owner = field('Opponent', initial?.owner ?? this.defaultOwner, true);
		const name = field('Deck name', initial?.name, true);
		const commander = field('Commander', initial?.commander, false, 'Exact card name');
		const lookup = form.createEl('button', { text: 'Look up commander', attr: { type: 'button' } });
		let promoTypes = initial?.commanderPromoTypes;
		const commanderBadge = form.createDiv({ cls: 'edh-commander-printing-badge' });
		showUniversesBeyondBadge(commanderBadge, promoTypes);
		commander.oninput = () => {
			promoTypes = undefined;
			commanderBadge.empty();
		};
		lookup.disabled = !this.online;
		if (!this.online) form.createEl('small', { text: 'Enable Scryfall in Cluestone to look up commander details.' });
		const bracket = form.createEl('label', { text: 'Bracket' }).createEl('select');
		bracket.createEl('option', { value: '', text: '—', attr: { 'aria-label': 'Unspecified' } });
		for (const value of ['1', '2', '3', '4', '5']) bracket.createEl('option', { value, text: value });
		bracket.value = initial?.bracket ?? '';
		const colors = field('Color identity', initial?.colorIdentity.join(', '), false, 'White, blue, …');
		const artwork = field('Commander artwork', initial?.artwork, false, 'Link to an image in the vault');
		const manaCost = field('Commander mana cost', initial?.manaCost, false, 'For example, 3GG');
		const mana = form.createEl('label', { text: 'Commander mana value' }).createEl('input', {
			type: 'number', value: initial?.manaValue === undefined ? '' : String(initial.manaValue),
			attr: { min: '0', step: 'any' },
		});
		const cardText = form.createEl('label', { text: 'Commander card text' }).createEl('textarea', { attr: { rows: '4' } });
		cardText.value = initial?.cardText ?? '';
		const status = form.createDiv({ attr: { role: 'status' } });
		const submit = form.createEl('button', { text: 'Save deck', cls: 'mod-cta', attr: { type: 'submit' } });
		const run = async (message: string, action: () => Promise<void>) => {
			if (submit.disabled) return;
			const enabled = Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement | HTMLSelectElement>(
				'input, textarea, button, select',
			)).filter(control => !control.disabled);
			for (const control of enabled) control.disabled = true;
			status.setText(message);
			try {
				await action();
			} catch (error) {
				if (this.active) status.setText(error instanceof Error ? error.message : 'Could not update this opponent deck.');
			} finally {
				for (const control of enabled) control.disabled = false;
			}
		};
		lookup.onclick = () => {
			const query = commander.value.trim();
			if (!query) {
				commander.focus();
				return;
			}
			void run('Looking up commander…', async () => {
				const printing = await this.api.named(query);
				if (!this.active) return;
				if (!printing) throw new Error('No commander found with that name.');
				commander.value = printing.name;
				promoTypes = printing.promoTypes;
				commanderBadge.empty();
				showUniversesBeyondBadge(commanderBadge, promoTypes);
				colors.value = printing.colorIdentity?.length
					? colorIdentitySymbols(printing.colorIdentity).map(symbol => symbol.name.toLowerCase()).join(', ') : '';
				mana.value = printing.manaValue === undefined ? '' : String(printing.manaValue);
				manaCost.value = printing.manaCost?.replace(/\{(\d+|[WUBRGCXYZS])\}/g, '$1') ?? '';
				cardText.value = printing.cardText ?? '';
				const image = await this.images.getArtFile(printing);
				if (!this.active) return;
				artwork.value = image ? `[[${image.path}]]` : '';
				status.setText(image ? '' : 'Commander details loaded. Artwork was unavailable.');
			});
		};
		form.onsubmit = event => {
			event.preventDefault();
			if (submit.disabled) return;
			void run('Saving deck…', async () => {
				await saveOpponentDeck(this.app, {
					owner: owner.value, name: name.value, commander: commander.value.trim(), bracket: bracket.value,
					commanderPromoTypes: promoTypes,
					colorIdentity: csv(colors.value), artwork: artwork.value.trim(),
					manaValue: mana.value === '' ? undefined : mana.valueAsNumber,
					manaCost: manaCost.value.trim(),
					cardText: cardText.value,
				}, this.original);
				this.saved();
				if (this.active) this.close();
			});
		};
		(this.defaultOwner ? name : owner).focus();
	}

	onClose(): void {
		this.active = false;
		this.contentEl.empty();
	}
}
