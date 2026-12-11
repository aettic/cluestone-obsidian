import { getIcon, setIcon, type App } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { bindCounterHold } from './life-counter-zones';

const stackable = {
	'+1/+1': 'plus', '-1/-1': 'minus', Blood: 'droplet', Book: 'book-open', Charge: 'loader',
	Finality: 'landmark', Level: 'chevrons-up', Lore: 'scroll', Loyalty: 'pentagon', Oil: 'flask-conical',
	Quest: 'flag', Soul: 'ghost', Time: 'hourglass',
};
const keywords = {
	Deathtouch: 'skull', 'Double Strike': 'swords', Exalted: 'crown', 'First Strike': 'sword',
	Flying: 'feather', Haste: 'zap', Hexproof: 'shield', Indestructible: 'shield-check', Lifelink: 'heart-pulse',
	Menace: 'face-angry', Reach: 'bow-arrow', Shadow: 'moon', Trample: 'footprints', Vigilance: 'eye',
};

const presets = new Map(Object.entries({ ...stackable, ...keywords }).map(([name, icon]) => [name.toLowerCase(), { name, icon }]));
const iconFallbacks: Partial<Record<string, string[]>> = {
	'face-angry': ['angry', 'triangle-alert'],
	'bow-arrow': ['move-up'],
};

function showCounterIcon(icon: HTMLElement, name: string): void {
	const id = presets.get(name.toLowerCase())?.icon ?? 'hash';
	const fallbacks = iconFallbacks[id];
	const available = fallbacks ? [id, ...fallbacks].find(candidate => getIcon(candidate)) : id;
	setIcon(icon, available ?? 'hash');
}

function showCounterQuantity(name: string, count: number): boolean {
	return count > 1 || name.toLowerCase() === 'level';
}

function counterLabel(parent: HTMLElement, name: string, count: number): void {
	const label = parent.createSpan({ cls: 'edh-goldfish-counter-label' });
	const icon = label.createSpan({ cls: 'edh-goldfish-counter-icon', attr: { 'aria-hidden': 'true' } });
	showCounterIcon(icon, name);
	label.createSpan({ text: presets.get(name.toLowerCase())?.name ?? name });
	if (showCounterQuantity(name, count)) label.createSpan({ cls: 'edh-goldfish-counter-quantity', text: `×${count}` });
}

export function showBattlefieldCounters(button: HTMLButtonElement, counts: Record<string, number> | undefined, edit: () => void): void {
	const entries = Object.entries(counts ?? {}).filter(([, count]) => count > 0)
		.sort(([left], [right]) => left.localeCompare(right));
	const first = entries[0];
	if (!first) return;
	const badge = button.createSpan({ cls: 'edh-goldfish-counter-badge', attr: { 'aria-hidden': 'true' } });
	showCounterIcon(badge.createSpan({ cls: 'edh-goldfish-counter-icon' }), first[0]);
	badge.onpointerdown = event => event.stopPropagation();
	badge.onclick = event => {
		event.stopPropagation();
		edit();
	};
	badge.ondblclick = event => event.stopPropagation();
	const panel = button.createSpan({ cls: 'edh-goldfish-counter-summary', attr: { 'aria-hidden': 'true' } });
	for (const [name, count] of entries) counterLabel(panel, name, count);
	const name = button.getAttribute('aria-label');
	button.setAttribute('aria-label', [name, ...entries.map(([label, count]) => showCounterQuantity(label, count) ? `${count} ${label}` : label)].join(', '));
}

export function editBattlefieldCounters(
	app: App, existing: Record<string, number> | undefined, save: (counts: Record<string, number>) => void,
): void {
	const modal = new CluestoneModal(app);
	modal.setTitle('Edit counters');
	const draft = new Map(Object.entries(existing ?? {}).filter(([, count]) => count > 0));
	modal.contentEl.createEl('p', { text: 'Click to add 1. Right-click or shift-click to subtract 1. Hold to change by 10.' });
	const grid = modal.contentEl.createDiv({ cls: 'edh-goldfish-counter-editor' });
	const controls = modal.contentEl.createEl('form', { cls: 'edh-goldfish-actions' });
	const custom = controls.createEl('input', { type: 'text', placeholder: 'Custom counter name',
		attr: { 'aria-label': 'Custom counter name', maxlength: '50', required: '' } });
	const buttons = new Map<string, (delta: number) => void>();
	const addButton = (name: string) => {
		const key = name.toLowerCase();
		const storedName = [...draft.keys()].find(value => value.toLowerCase() === key) ?? name;
		const tile = grid.createDiv({ cls: 'edh-goldfish-counter-choice' });
		const button = tile.createEl('button', { attr: { type: 'button' } });
		showCounterIcon(button.createSpan({ cls: 'edh-goldfish-counter-icon', attr: { 'aria-hidden': 'true' } }), name);
		const quantity = button.createSpan({ cls: 'edh-goldfish-counter-choice-count', attr: { 'aria-hidden': 'true' } });
		tile.createSpan({ text: name });
		const render = (count: number) => {
			button.toggleClass('mod-cta', count > 0);
			button.setAttribute('aria-label', `${name}, ${count} counters`);
			quantity.setText(count > 0 ? String(count) : '');
		};
		const adjust = (delta: number) => {
			const count = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, (draft.get(storedName) ?? 0) + delta));
			if (count) draft.set(storedName, count);
			else draft.delete(storedName);
			render(count);
		};
		render(draft.get(storedName) ?? 0);
		bindCounterHold(button, adjust, 1, true);
		buttons.set(key, adjust);
		return adjust;
	};
	for (const { name } of presets.values()) addButton(name);
	for (const name of draft.keys()) {
		if (!buttons.has(name.toLowerCase())) addButton(name);
	}
	controls.createEl('button', { text: 'Add custom counter', attr: { type: 'submit' } });
	controls.onsubmit = event => {
		event.preventDefault();
		const value = custom.value.trim();
		if (!value) return;
		(buttons.get(value.toLowerCase()) ?? addButton(value))(1);
		custom.value = '';
	};
	const footer = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
	footer.createEl('button', { text: 'Cancel' }).onclick = () => modal.close();
	footer.createEl('button', { text: 'Save', cls: 'mod-cta' }).onclick = () => {
		save(Object.fromEntries(draft));
		modal.close();
	};
	modal.open();
}
