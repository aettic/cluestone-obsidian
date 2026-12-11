import { App, getIconIds, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';
import { cardStatuses, setCardStatusIcon, styleCardStatus, type CustomCardStatus } from './card-status';
import { DeckStore } from './decks';
import { CluestoneModal } from './ui/cluestone-modal';
import { lucideTagIconIds } from './ui/card-tag-icons';

export class CluestoneSettings extends PluginSettingTab {
	constructor(app: App, plugin: Plugin, private store: DeckStore, private onTagsChanged: () => void) {
		super(app, plugin);
	}

	display(): void {
		this.containerEl.addClass('edh-cluestone-settings');
		this.containerEl.empty();
		for (const { name, desc, render } of this.getSettingDefinitions()) {
			const setting = new Setting(this.containerEl).setName(name);
			if (desc) setting.setDesc(desc);
			render(setting);
		}
	}

	getSettingDefinitions(): { name: string; desc?: string; render: (setting: Setting) => void }[] {
		return [{
			name: 'Scryfall search and images',
			desc: 'Send card search queries and image requests to Scryfall when you use the deck manager.',
			render: setting => {
				setting.addToggle(toggle => toggle.setValue(this.store.data.scryfallEnabled).onChange(async enabled => {
					toggle.setDisabled(true);
					try {
						await this.store.update(data => { data.scryfallEnabled = enabled; });
					} catch {
						toggle.setValue(this.store.data.scryfallEnabled);
						new Notice('Could not save Scryfall settings.');
					} finally {
						toggle.setDisabled(false);
					}
				}));
			},
		}, {
			name: 'Custom card tags',
			render: setting => this.renderCardTags(setting),
		}];
	}

	private renderCardTags(heading: Setting): void {
		heading.setHeading();
		for (const tag of this.store.data.customCardStatuses) {
			const row = new Setting(this.containerEl).setName(tag.label)
				.addButton(button => button.setButtonText('Edit').onClick(() => this.editTag(tag)));
			const preview = row.nameEl.createSpan({ cls: 'edh-card-status-count-icon edh-custom-card-tag-preview',
				attr: { 'aria-hidden': 'true' } });
			styleCardStatus(preview, tag.color);
			setCardStatusIcon(preview, tag.icon);
		}
		new Setting(this.containerEl).addButton(button =>
			button.setButtonText('Add card tag').setCta().onClick(() => this.editTag()));
	}

	private editTag(tag?: CustomCardStatus): void {
		const modal = new CluestoneModal(this.app);
		modal.modalEl.addClass('edh-card-tag-modal');
		modal.setTitle(tag ? 'Edit card tag' : 'Add card tag');
		const form = modal.contentEl.createEl('form', { cls: 'edh-card-tag-form' });
		const fields = form.createDiv({ cls: 'edh-deck-settings-fields' });
		const label = fields.createEl('label', { text: 'Name' }).createEl('input', {
			type: 'text', value: tag?.label ?? '', attr: { required: '', maxlength: '40' },
		});
		const color = fields.createEl('label', { text: 'Color' }).createEl('input', { type: 'color', value: tag?.color ?? '#8058b0' });
		const search = form.createEl('input', {
			type: 'search', placeholder: 'Search icons by name', attr: { 'aria-label': 'Search icons by name' },
		});
		let selectedIcon = tag?.icon ?? 'tag';
		const list = form.createDiv({ cls: 'edh-custom-card-tag-icons', attr: { 'aria-label': 'Matching icons' } });
		const more = form.createEl('button', { text: 'Show more icons', attr: { type: 'button' } });
		const icons = [...new Set([...lucideTagIconIds, ...getIconIds().map(id => String(id).replace(/^lucide-/, ''))])].sort();
		const preview = form.createDiv({ cls: 'edh-card-status-count-label edh-custom-card-tag-preview' });
		const previewIcon = preview.createSpan({ cls: 'edh-card-status-count-icon', attr: { 'aria-hidden': 'true' } });
		const previewLabel = preview.createSpan();
		const update = () => {
			styleCardStatus(previewIcon, color.value);
			setCardStatusIcon(previewIcon, selectedIcon);
			previewLabel.setText(label.value.trim() || 'Card tag');
		};
		let matches: string[] = [];
		let visibleCount = 0;
		const showMore = () => {
			const nextCount = Math.min(visibleCount + 96, matches.length);
			for (const id of matches.slice(visibleCount, nextCount)) {
				const button = list.createEl('button', { attr: { type: 'button', title: id, 'aria-label': id,
					'aria-pressed': String(id === selectedIcon) } });
				setCardStatusIcon(button, id);
				button.onclick = () => {
					list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
					button.setAttribute('aria-pressed', 'true');
					selectedIcon = id;
					update();
				};
			}
			visibleCount = nextCount;
			more.hidden = visibleCount >= matches.length;
		};
		const showIcons = (query: string) => {
			list.empty();
			list.scrollTop = 0;
			visibleCount = 0;
			const terms = query.split(/\s+/).filter(Boolean);
			matches = icons.filter(id => terms.every(term => id.includes(term)));
			showMore();
			if (!matches.length) list.createSpan({ text: 'No matching icons.' });
		};
		more.onclick = showMore;
		search.oninput = () => showIcons(search.value.trim().toLowerCase());
		search.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); };
		label.oninput = () => {
			label.setCustomValidity('');
			update();
		};
		color.oninput = update;
		const actions = form.createDiv({ cls: 'edh-deck-settings-actions' });
		const save = actions.createEl('button', { text: 'Save', cls: 'mod-cta', attr: { type: 'submit' } });
		form.onsubmit = async event => {
			event.preventDefault();
			if (save.disabled) return;
			const name = label.value.trim();
			if (!name || /[,^]/.test(name) || ['untagged', 'game changer'].includes(name.toLowerCase())
				|| cardStatuses.some(other => other.id !== tag?.id && other.label.toLowerCase() === name.toLowerCase())) {
				label.setCustomValidity('Enter a unique name without commas or carets.');
				label.reportValidity();
				return;
			}
			const next: CustomCardStatus = { id: tag?.id ?? `custom-${crypto.randomUUID()}`, label: name, color: color.value, icon: selectedIcon };
			save.disabled = true;
			try {
				await this.store.update(data => {
					const index = data.customCardStatuses.findIndex(other => other.id === next.id);
					if (index < 0) data.customCardStatuses.push(next);
					else data.customCardStatuses[index] = next;
				});
				modal.close();
				if (this.containerEl.isConnected) {
					const update = (this as PluginSettingTab & { update?: () => void }).update;
					if (typeof update === 'function') update.call(this);
					else this.display();
				}
				this.onTagsChanged();
			} catch {
				new Notice('Could not save the card tag.');
				save.disabled = false;
			}
		};
		showIcons('');
		update();
		modal.open();
		label.focus();
	}
}
