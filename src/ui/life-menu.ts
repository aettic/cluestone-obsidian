import { setIcon, setTooltip } from 'obsidian';

const options = [
	{ action: 'random', label: 'Random', icon: 'dice-5' },
	{ action: 'settings', label: 'Settings', icon: 'settings' },
	{ action: 'players', label: 'Players', icon: 'users' },
	{ action: 'extra', label: 'Extra turn', icon: 'plus' },
	{ action: 'rewind', label: 'Rewind', icon: 'undo-2' },
	{ action: 'reset', label: 'Reset', icon: 'rotate-ccw' },
	{ action: 'end', label: 'End game', icon: 'flag' },
] as const;

type Command = typeof options[number]['action'];

const sectorAngle = 360 / options.length;

function sectorPoints(degrees: number): string {
	const edge = (degrees: number) => {
		const angle = degrees * Math.PI / 180;
		return `${50 + 100 * Math.sin(angle)},${50 - 100 * Math.cos(angle)}`;
	};
	return `50,50 ${edge(degrees - sectorAngle / 2 + 0.3)} ${edge(degrees + sectorAngle / 2 - 0.3)}`;
}

export function installLifeMenu(board: HTMLElement, seats: HTMLElement, toolbar: HTMLElement, advance: () => void,
	actions: Partial<Record<Command, () => void>>, canRewind: () => boolean): () => void {
	board.addClass('edh-life-board-with-next');
	const next = board.createEl('button', { cls: 'edh-life-next',
		attr: { type: 'button', 'aria-label': 'Next turn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
	setIcon(next, 'arrow-right');
	setTooltip(next, 'Next turn · Hold for game options');
	const overlay = board.createDiv({ cls: 'edh-life-menu-overlay' });
	overlay.hidden = true;
	const menu = overlay.createDiv({ cls: 'edh-life-menu',
		attr: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Game options', tabindex: '-1' } });
	menu.setCssProps({ '--edh-menu-sector-angle': `${sectorAngle}deg` });
	const optionButtons = new Map<Command, HTMLButtonElement>();
	for (const [index, { action, label, icon }] of options.entries()) {
		const option = menu.createEl('button', { cls: 'edh-life-menu-option',
			attr: { type: 'button', 'aria-disabled': String(!actions[action]) } });
		optionButtons.set(action, option);
		option.onclick = () => {
			const perform = actions[action];
			if (!perform || (action === 'rewind' && !canRewind())) return;
			closeMenu();
			perform();
		};
		const degrees = index * sectorAngle;
		const radians = degrees * Math.PI / 180;
		const x = 50 + 35 * Math.sin(radians);
		const y = 50 - 35 * Math.cos(radians);
		const sector = option.createSvg('svg', { cls: 'edh-life-menu-sector', attr: {
			viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true',
		} });
		sector.createSvg('polygon', { attr: { points: sectorPoints(degrees) } });
		const caption = option.createSpan({ cls: 'edh-life-menu-caption' });
		caption.setCssProps({ '--edh-menu-x': `${x}%`, '--edh-menu-y': `${y}%` });
		setIcon(caption.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		caption.createSpan({ text: label });
	}
	const closeButton = menu.createEl('button', { cls: 'edh-life-menu-close',
		attr: { type: 'button', 'aria-label': 'Close game options' } });
	setIcon(closeButton, 'x');

	const view = next.ownerDocument.defaultView ?? window;
	let timer: number | undefined;
	let held = false;
	const clearTimer = () => {
		if (timer !== undefined) view.clearTimeout(timer);
		timer = undefined;
	};
	const openMenu = () => {
		overlay.hidden = false;
		optionButtons.get('rewind')?.setAttribute('aria-disabled', String(!canRewind()));
		next.setAttribute('aria-expanded', 'true');
		seats.inert = true;
		toolbar.inert = true;
		menu.focus();
		next.tabIndex = -1;
	};
	const closeMenu = () => {
		overlay.hidden = true;
		seats.inert = false;
		toolbar.inert = false;
		next.tabIndex = 0;
		next.setAttribute('aria-expanded', 'false');
		next.focus();
	};
	const startHold = () => {
		clearTimer();
		held = false;
		timer = view.setTimeout(() => {
			timer = undefined;
			held = true;
			openMenu();
		}, 480);
	};
	next.onpointerdown = event => {
		if (!event.isPrimary || event.button !== 0) return;
		next.setPointerCapture(event.pointerId);
		startHold();
	};
	next.onpointerup = clearTimer;
	next.onpointercancel = clearTimer;
	next.onlostpointercapture = clearTimer;
	next.onblur = clearTimer;
	next.onkeydown = event => {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			openMenu();
		}
		if (event.key !== ' ' && event.key !== 'Enter') return;
		event.preventDefault();
		if (!event.repeat) startHold();
	};
	next.onkeyup = event => {
		if (event.key !== ' ' && event.key !== 'Enter') return;
		event.preventDefault();
		if (timer !== undefined) {
			clearTimer();
			advance();
		}
	};
	next.onclick = () => { if (!held && overlay.hidden) advance(); };
	next.oncontextmenu = event => event.preventDefault();
	closeButton.onclick = closeMenu;
	overlay.onclick = event => { if (event.target === overlay) closeMenu(); };
	menu.onkeydown = event => {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeMenu();
		}
		if (event.key !== 'Tab') return;
		const buttons = Array.from(menu.querySelectorAll('button'));
		const current = buttons.indexOf(next.ownerDocument.activeElement as HTMLButtonElement);
		const index = current < 0 ? (event.shiftKey ? buttons.length - 1 : 0)
			: (current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
		event.preventDefault();
		buttons[index]?.focus();
	};
	return clearTimer;
}
