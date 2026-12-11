import { Notice, setIcon, type App } from 'obsidian';
import type { CardRoleIndex } from '../card-roles';
import { exportDeckText, exportExample, exportFields, exportSorts, type ExportField, type ExportSort } from '../deck-export';
import type { Deck } from '../decks';
import { CluestoneModal } from './cluestone-modal';

export class DeckExportModal extends CluestoneModal {
	constructor(app: App, private deck: Deck, private roleIndex?: CardRoleIndex) {
		super(app);
		this.setTitle(`Export ${deck.name}`);
	}

	onOpen(): void {
		const content = this.contentEl;
		const fields = new Set<ExportField>(exportFields.filter(field => field.enabled).map(field => field.key));
		const sorting = content.createDiv({ cls: 'edh-deck-settings-fields' });
		const sort = sorting.createEl('label', { text: 'Sort by' }).createEl('select');
		for (const { key, label } of exportSorts) sort.createEl('option', { value: key, text: label });
		const headers = sorting.createEl('label', { text: 'Section headers' }).createEl('input', { type: 'checkbox' });
		sort.onchange = () => {
			if (sort.value === 'status') headers.checked = true;
		};
		const options = content.createEl('fieldset', { cls: 'edh-export-fields' });
		options.createEl('legend', { text: 'Include in each line' });
		for (const { key, label, enabled } of exportFields) {
			const row = options.createEl('label');
			const checkbox = row.createEl('input', { type: 'checkbox' });
			checkbox.checked = enabled;
			row.createSpan({ text: label });
			checkbox.onchange = () => {
				if (checkbox.checked) fields.add(key);
				else fields.delete(key);
				example.setText(exportExample(fields));
			};
		}
		content.createEl('h4', { text: 'Export example' });
		const example = content.createEl('code', { cls: 'edh-export-example', text: exportExample(fields) });
		const actions = content.createDiv({ cls: 'edh-toolbar edh-deck-settings-actions edh-export-actions' });
		const copy = actions.createEl('button', { cls: 'mod-cta', type: 'button' });
		setIcon(copy.createSpan({ attr: { 'aria-hidden': 'true' } }), 'copy');
		copy.createSpan({ text: 'Copy' });
		const download = actions.createEl('button', { type: 'button' });
		setIcon(download.createSpan({ attr: { 'aria-hidden': 'true' } }), 'download');
		download.createSpan({ text: 'Download' });
		copy.disabled = download.disabled = !this.deck.cards.length;
		if (!this.deck.cards.length) content.createEl('p', { text: 'No cards to export.' });
		const text = () => exportDeckText(this.deck.cards, fields, sort.value as ExportSort, headers.checked, this.roleIndex);
		copy.onclick = () => {
			void navigator.clipboard.writeText(text()).then(
				() => new Notice('Deck list copied.'),
				() => new Notice('Could not copy the deck list.'),
			);
		};
		download.onclick = () => {
			const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }));
			const link = content.createEl('a', { attr: { href: url, download: `${this.deck.name}.txt`, hidden: '' } });
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		};
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
