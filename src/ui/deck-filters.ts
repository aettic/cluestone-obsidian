import { setIcon, setTooltip } from 'obsidian';

export function createFilterMenu(toolbar: HTMLElement, label: string) {
	const menu = toolbar.createEl('details', { cls: 'edh-gallery-filter-menu' });
	const trigger = menu.createEl('summary', { cls: 'edh-toolbar-icon edh-gallery-filter-trigger',
		attr: { 'aria-label': label } });
	setIcon(trigger, 'list-filter');
	setTooltip(trigger, label);
	menu.onkeydown = event => {
		if (event.key !== 'Escape' || !menu.open) return;
		event.stopPropagation();
		menu.open = false;
		trigger.focus();
	};
	const filters = menu.createDiv({ cls: 'edh-gallery-filters' });
	return { menu, trigger, filters };
}

export function addFilterOptions(
	filters: HTMLElement,
	label: string,
	choices: { key: string; label: string; text?: string; src?: string }[],
	included: Set<string>,
	onChange: (key: string) => void,
): () => void {
	const group = filters.createDiv({ cls: 'edh-gallery-filter-group', attr: { role: 'group', 'aria-label': label } });
	const header = group.createDiv({ cls: 'edh-gallery-filter-header' });
	header.createSpan({ text: label });
	const toggleAll = header.createEl('button', { attr: { type: 'button', 'data-filter-option': 'all' } });
	const options = group.createDiv({ cls: 'edh-gallery-filter-options' });
	const buttons = choices.map(choice => {
		const button = options.createEl('button', {
			text: choice.text, attr: { type: 'button', 'aria-label': choice.label, title: choice.label, 'data-filter-option': choice.key },
		});
		if (choice.src) {
			button.addClass('edh-filter-pip-button');
			const pip = button.createEl('img', { attr: { alt: '', width: '20', height: '20' } });
			pip.onerror = () => button.setText(choice.key.toUpperCase());
			pip.src = choice.src;
		}
		button.onclick = () => {
			if (!included.delete(choice.key)) included.add(choice.key);
			updateOptions();
			onChange(choice.key);
		};
		return { key: choice.key, button };
	});
	const updateOptions = () => {
		const action = included.size ? 'Deselect all' : 'Select all';
		toggleAll.setText(action);
		toggleAll.setAttribute('aria-label', `${action} ${label.toLowerCase()}`);
		for (const { key, button } of buttons) button.setAttribute('aria-pressed', String(included.has(key)));
	};
	toggleAll.onclick = () => {
		if (included.size) included.clear();
		else for (const choice of choices) included.add(choice.key);
		updateOptions();
		onChange('all');
	};
	updateOptions();
	return updateOptions;
}

export function deckTagKey(tag: string): string {
	return tag.replace(/[_\s]+/g, ' ').trim().toLowerCase();
}
