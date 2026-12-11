import { Menu, setIcon, setTooltip, type App } from 'obsidian';
import { goldfishChipColors, type GoldfishChip, type GoldfishChipColor } from '../goldfish';
import { CluestoneModal } from './cluestone-modal';
import { enableGoldfishTouchMenu } from './goldfish-touch-menu';

type ChipPoint = Pick<GoldfishChip, 'x' | 'y'>;

export function battlefieldChipPoint(mat: HTMLElement, clientX: number, clientY: number, inset = 0): ChipPoint {
	const bounds = mat.getBoundingClientRect();
	const fraction = (offset: number, size: number) => {
		if (size <= inset * 2) return .5;
		return Math.max(inset, Math.min(size - inset, offset)) / size;
	};
	return { x: fraction(clientX - bounds.left, bounds.width), y: fraction(clientY - bounds.top, bounds.height) };
}

export interface ChipActions {
	edit: (chip: GoldfishChip) => void;
	remove: (chip: GoldfishChip) => void;
	move: (chip: GoldfishChip, point: ChipPoint) => void;
	attach?: (chip: GoldfishChip) => void;
	detach: (chip: GoldfishChip, point: ChipPoint) => void;
}

export function editGoldfishChip(app: App, chip: GoldfishChip | undefined,
	save: (label: string, color: GoldfishChipColor) => void, remove?: () => void, attach?: () => void): void {
	const modal = new CluestoneModal(app);
	modal.setTitle(chip ? 'Edit chip' : 'Add chip');
	const form = modal.contentEl.createEl('form');
	const label = form.createEl('label', { text: 'Label (optional)' });
	const input = label.createEl('input', { type: 'text', value: chip?.label ?? '', attr: { maxlength: '24' } });
	const picker = form.createEl('fieldset', { cls: 'edh-goldfish-chip-color' });
	picker.createEl('legend', { text: 'Color' });
	let selected = chip?.color ?? 'blue';
	const swatches = goldfishChipColors.map(color => {
		const name = color.charAt(0).toUpperCase() + color.slice(1);
		const button = picker.createEl('button', { cls: 'edh-goldfish-chip-swatch',
			attr: { type: 'button', 'data-color': color, 'aria-label': name, 'aria-pressed': String(color === selected) } });
		setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), 'check');
		setTooltip(button, name);
		button.onclick = () => {
			selected = color;
			for (const swatch of swatches) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === selected));
		};
		return button;
	});
	const actions = form.createDiv({ cls: 'edh-goldfish-actions' });
	if (attach) actions.createEl('button', { text: 'Attach to…', attr: { type: 'button' } }).onclick = () => {
		modal.close();
		attach();
	};
	if (remove) actions.createEl('button', { text: 'Remove chip', attr: { type: 'button' } }).onclick = () => {
		modal.close();
		remove();
	};
	actions.createEl('button', { text: chip ? 'Save' : 'Add chip', cls: 'mod-cta', attr: { type: 'submit' } });
	form.onsubmit = event => {
		event.preventDefault();
		modal.close();
		save(input.value.trim(), selected);
	};
	modal.open();
	input.focus();
}

export function showGoldfishChips(mat: HTMLElement, chips: readonly GoldfishChip[],
	hosts: ReadonlyMap<string, ChipPoint>, actions: ChipActions): void {
	const layer = mat.querySelector<HTMLElement>(':scope > .edh-goldfish-chips')
		?? mat.createDiv({ cls: 'edh-goldfish-chips' });
	const focused = (mat.ownerDocument.activeElement as HTMLElement | null)?.dataset.goldfishChip;
	layer.empty();
	const counts = new Map<string, number>();
	for (const chip of chips) {
		const button = layer.createEl('button', { cls: 'edh-goldfish-chip',
			attr: { type: 'button', 'data-goldfish-chip': chip.id,
				'aria-label': chip.label ? `Edit chip: ${chip.label}` : 'Edit unlabeled chip' } });
		button.createSpan({ text: chip.label });
		if (chip.color) button.dataset.color = chip.color;
		setTooltip(button, chip.label || 'Edit chip');
		const host = chip.attachedTo ? hosts.get(chip.attachedTo) : undefined;
		const index = counts.get(chip.attachedTo ?? '') ?? 0;
		if (chip.attachedTo) counts.set(chip.attachedTo, index + 1);
		const place = ({ x, y }: ChipPoint) => {
			button.style.setProperty('--edh-chip-x', String(x));
			button.style.setProperty('--edh-chip-y', String(y));
		};
		const reset = () => {
			place(host ?? chip);
			button.toggleClass('is-attached', !!host);
			button.style.setProperty('--edh-chip-index', String(index));
		};
		reset();
		let drag: { id: number; x: number; y: number; offsetX: number; offsetY: number; point?: ChipPoint } | undefined;
		let moved = false;
		button.onpointerdown = event => {
			if (event.button !== 0 || !event.isPrimary) return;
			const bounds = button.getBoundingClientRect();
			drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
				offsetX: event.clientX - bounds.left - bounds.width / 2,
				offsetY: event.clientY - bounds.top - bounds.height / 2 };
			moved = false;
			button.setPointerCapture(event.pointerId);
		};
		button.onpointermove = event => {
			if (drag?.id !== event.pointerId) return;
			if (!moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
			moved = true;
			button.removeClass('is-attached');
			drag.point = battlefieldChipPoint(mat, event.clientX - drag.offsetX, event.clientY - drag.offsetY, button.offsetWidth / 2);
			place(drag.point);
		};
		button.onpointerup = event => {
			if (drag?.id !== event.pointerId) return;
			const point = drag.point;
			drag = undefined;
			if (point) {
				reset();
				actions.move(chip, point);
			}
		};
		button.onlostpointercapture = () => {
			drag = undefined;
			reset();
		};
		button.onclick = event => {
			if (!moved || event.detail === 0) actions.edit(chip);
		};
		button.oncontextmenu = event => {
			event.preventDefault();
			const menu = new Menu().setUseNativeMenu(false);
			menu.addItem(item => item.setTitle('Edit chip').setIcon('pencil').onClick(() => actions.edit(chip)));
			if (actions.attach) menu.addItem(item => item.setTitle('Attach to…').setIcon('link')
				.onClick(() => actions.attach?.(chip)));
			if (host) menu.addItem(item => item.setTitle('Detach').setIcon('unlink').onClick(() => {
				const bounds = button.getBoundingClientRect();
				actions.detach(chip, battlefieldChipPoint(mat, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2));
			}));
			menu.addItem(item => item.setTitle('Remove chip').setIcon('trash-2').onClick(() => actions.remove(chip)));
			menu.showAtPosition({ x: event.clientX, y: event.clientY }, mat.ownerDocument);
		};
		enableGoldfishTouchMenu(button);
		if (focused === chip.id) button.focus({ preventScroll: true });
	}
}
