import { cardStatuses, setCardStatusIcon, styleCardStatus, type CardStatus } from '../card-status';

export function renderCardStatusPicker(container: HTMLElement, change: (id: CardStatus) => void | Promise<void>) {
	const group = container.createEl('fieldset', { cls: 'edh-card-status-picker' });
	group.createEl('legend', { text: 'Card status', cls: 'edh-card-section-heading' });
	const options = group.createDiv({ cls: 'edh-card-status-counts' });
	options.style.setProperty('--edh-status-picker-rows', String(Math.ceil(cardStatuses.length / 2)));
	const buttons = cardStatuses.map(({ id, label, icon, color }) => {
		const button = options.createEl('button', {
			cls: 'edh-card-status-count',
			attr: { type: 'button', 'aria-pressed': 'false', 'data-color': color },
		});
		styleCardStatus(button, color);
		const term = button.createSpan({ cls: 'edh-card-status-count-label' });
		setCardStatusIcon(term.createSpan({ cls: 'edh-card-status-count-icon', attr: { 'aria-hidden': 'true' } }), icon);
		term.createSpan({ text: label });
		button.onclick = () => { void change(id); };
		return { id, button };
	});
	return {
		group,
		update(state: (id: CardStatus) => 'true' | 'false' | 'mixed') {
			for (const { id, button } of buttons) button.setAttribute('aria-pressed', state(id));
		},
	};
}
