import { App, Notice } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { resolveDeckList } from '../deck-import';
import type { DeckCard } from '../decks';
import type { Scryfall } from '../scryfall';

export class DeckImportModal extends CluestoneModal {
	private active = false;

	constructor(app: App, private api: Scryfall, deckName: string,
		private save: (cards: DeckCard[]) => Promise<void>) {
		super(app);
		this.setTitle(`Import into ${deckName}`);
	}

	onOpen(): void {
		this.active = true;
		const form = this.contentEl.createEl('form', { cls: 'edh-import' });
		const input = form.createEl('label', { text: 'Deck list' }).createEl('textarea', {
			attr: { rows: '10', placeholder: 'Paste one card per line', required: '' },
		});
		const controls = form.createDiv({ cls: 'edh-toolbar' });
		const check = controls.createEl('button', { text: 'Check printings', attr: { type: 'submit' } });
		const status = form.createDiv({ attr: { role: 'status' } });
		const issues = form.createDiv({ cls: 'edh-import-issues' });
		const setBusy = (busy: boolean) => {
			input.disabled = busy;
			check.disabled = busy;
		};
		let add: HTMLButtonElement | undefined;
		input.oninput = () => {
			add?.remove();
			issues.empty();
			status.empty();
		};
		form.onsubmit = event => {
			event.preventDefault();
			if (check.disabled) return;
			add?.remove();
			issues.empty();
			status.setText('Checking printings…');
			setBusy(true);
			void resolveDeckList(input.value, ids => this.api.collection(ids)).then(result => {
				if (!this.active) return;
				const count = result.cards.reduce((total, card) => total + card.quantity, 0);
				status.setText(count ? `${count} cards ready to add.` : 'No cards are ready to add.');
				const showIssues = (remainingOnly: boolean) => {
					issues.empty();
					if (!result.issues.length) return;
					const list = issues.createEl('ul');
					for (const [index, issue] of result.issues.entries()) {
						const line = remainingOnly ? index + 1 : issue.line;
						list.createEl('li', { text: `Line ${line} · ${issue.text} — ${issue.message}` });
					}
				};
				showIssues(false);
				if (!count) return;
				const button = controls.createEl('button', {
					text: result.issues.length ? 'Add valid rows' : 'Add to deck',
					cls: 'mod-cta', attr: { type: 'button' },
				});
				add = button;
				button.onclick = () => {
					setBusy(true);
					button.disabled = true;
					void this.save(result.cards).then(() => {
						new Notice(`Added ${count} cards to the deck.`);
						if (!this.active) return;
						if (!result.issues.length) {
							this.close();
							return;
						}
						input.value = result.issues.map(issue => issue.text).join('\n');
						status.setText('The remaining rows are ready to correct and check again.');
						showIssues(true);
						button.remove();
						setBusy(false);
						input.focus();
					}, (error: unknown) => {
						if (!this.active) return;
						status.setText(error instanceof Error ? error.message : 'Could not save the deck.');
						setBusy(false);
						button.disabled = false;
					});
				};
			}).catch((error: unknown) => {
				if (this.active) status.setText(error instanceof Error ? error.message : 'Could not check printings.');
			}).finally(() => { if (this.active) setBusy(false); });
		};
		input.focus();
	}

	onClose(): void {
		this.active = false;
		this.contentEl.empty();
	}
}
