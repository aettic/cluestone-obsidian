export function deckTagInput(form: HTMLElement, initial: string[] = [], { label = 'Tags', placeholder = 'Add a tag, then press Enter or comma' } = {}): () => string[] {
	const input = form.createEl('label', { text: label }).createEl('input', {
		type: 'text', placeholder,
	});
	const chips = form.createDiv({ cls: 'edh-deck-tags' });
	const tags = new Set<string>();
	const add = (tag: string) => {
		if (!tag || tags.has(tag)) return;
		tags.add(tag);
		const chip = chips.createEl('button', {
			text: `${tag} ×`, cls: 'edh-deck-tag', attr: { type: 'button', 'aria-label': `Remove ${tag}` },
		});
		chip.onclick = () => {
			tags.delete(tag);
			chip.remove();
			input.focus();
		};
	};
	for (const tag of initial) add(tag);
	const collect = () => {
		for (const value of input.value.split(',')) add(value.trim().replace(/^#/, '').trim());
		input.value = '';
		return [...tags];
	};
	input.onkeydown = event => {
		if (event.isComposing || (event.key !== 'Enter' && event.key !== ',')) return;
		event.preventDefault();
		collect();
	};
	input.oninput = () => {
		const split = input.value.lastIndexOf(',');
		if (split === -1) return;
		const suffix = input.value.slice(split + 1);
		input.value = input.value.slice(0, split);
		collect();
		input.value = suffix;
	};
	return collect;
}
