export function addDeckCategoryHeading(details: HTMLDetailsElement, label: string, count: number): void {
	const summary = details.createEl('summary', { cls: 'edh-deck-category-heading' });
	summary.createSpan({ text: label });
	summary.createSpan({ cls: 'edh-deck-category-count', text: String(count) });
}
