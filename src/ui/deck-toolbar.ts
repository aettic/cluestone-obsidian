import { Menu, setIcon, setTooltip } from 'obsidian';

export interface DeckNavigation {
	home: () => void;
	cluestoneHome?: () => void;
	create?: () => void;
	refresh?: () => void;
	refreshLabel?: string;
	lifeTracker?: () => void;
	lifeTrackerLabel?: string;
	opponents?: () => void;
	playtest?: () => void;
	createLabel?: string;
	hideOverflowMenu?: boolean;
	current?: 'home' | 'opponents' | 'lifeTracker' | 'playtest';
}

export function toolbarIcon(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
	const button = parent.createEl('button', {
		cls: 'edh-toolbar-icon', attr: { type: 'button', 'aria-label': label },
	});
	setIcon(button, icon);
	setTooltip(button, label);
	return button;
}

interface DeckToolbar {
	toolbar: HTMLDivElement;
	trailing: HTMLDivElement;
	create?: HTMLButtonElement;
}

export function deckToolbar(parent: HTMLElement, actions: DeckNavigation & { create: () => void }): DeckToolbar & { create: HTMLButtonElement };
export function deckToolbar(parent: HTMLElement, actions: DeckNavigation): DeckToolbar;
export function deckToolbar(parent: HTMLElement, actions: DeckNavigation): DeckToolbar {
	const toolbar = parent.createDiv({ cls: 'edh-toolbar edh-deck-toolbar' });
	const navigation = toolbar.createDiv({ cls: 'edh-toolbar-navigation', attr: { role: 'group', 'aria-label': 'Cluestone navigation' } });
	if (actions.cluestoneHome) {
		toolbarIcon(navigation, 'house', 'Cluestone home').onclick = actions.cluestoneHome;
	}
	const home = toolbarIcon(navigation, 'layers', 'Decks Gallery');
	home.onclick = actions.home;
	if (actions.current === 'home') home.setAttribute('aria-current', 'page');
	if (actions.opponents || actions.current === 'opponents') {
		const opponents = toolbarIcon(navigation, 'users', 'Opponent decks');
		if (actions.opponents) opponents.onclick = actions.opponents;
		if (actions.current === 'opponents') opponents.setAttribute('aria-current', 'page');
	}
	if (actions.playtest) {
		const sessions = toolbarIcon(navigation, 'fish', 'Playtest sessions');
		sessions.onclick = actions.playtest;
		if (actions.current === 'playtest') sessions.setAttribute('aria-current', 'page');
	}
	const lifeTracker = toolbarIcon(navigation, 'heart-pulse', actions.lifeTrackerLabel ?? 'Life tracker');
	if (actions.lifeTracker) lifeTracker.onclick = actions.lifeTracker;
	if (actions.current === 'lifeTracker') lifeTracker.setAttribute('aria-current', 'page');
	const switchView = toolbarIcon(navigation, 'layout-grid', 'Switch view');
	switchView.addClass('edh-compact-toolbar-control');
	const destinations = [
		{ label: 'Cluestone home', icon: 'house', run: actions.cluestoneHome },
		{ label: 'Decks gallery', icon: 'layers', run: actions.home, current: actions.current === 'home' },
		{ label: 'Opponent decks', icon: 'users', run: actions.opponents, current: actions.current === 'opponents' },
		{ label: 'Playtest sessions', icon: 'fish', run: actions.playtest, current: actions.current === 'playtest' },
		{ label: actions.lifeTrackerLabel ?? 'Life tracker', icon: 'heart-pulse', run: actions.lifeTracker, current: actions.current === 'lifeTracker' },
	];
	toolbarMenu(switchView, menu => {
		for (const destination of destinations) {
			if (!destination.run && !destination.current) continue;
			menu.addItem(item => item.setTitle(destination.label).setIcon(destination.icon)
				.setChecked(!!destination.current).onClick(() => destination.run?.()));
		}
	});
	for (const button of Array.from(navigation.querySelectorAll('button:not(.edh-compact-toolbar-control)'))) {
		button.addClass('edh-wide-toolbar-navigation');
	}
	const trailing = toolbar.createDiv({ cls: 'edh-toolbar-utilities', attr: { role: 'group', 'aria-label': 'Page actions' } });
	const create = actions.create ? toolbarIcon(trailing, 'plus', actions.createLabel ?? 'New deck') : undefined;
	if (create && actions.create) create.onclick = actions.create;
	if (actions.refresh) {
		const refresh = toolbarIcon(trailing, 'refresh-cw', actions.refreshLabel ?? 'Refresh');
		refresh.onclick = actions.refresh;
	}

	if (!actions.hideOverflowMenu) {
		const more = toolbarIcon(trailing, 'ellipsis', 'More actions');
		more.addClass('edh-compact-toolbar-control', 'edh-compact-toolbar-more');
		toolbarMenu(more, menu => { addToolbarOverflowItems(menu, toolbar); });
	}
	return { toolbar, trailing, create };
}

export function addToolbarOverflowItems(menu: Menu, toolbar: HTMLElement): boolean {
	const controls = Array.from(toolbar.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-edh-toolbar-overflow]'))
		.filter(control => !control.getClientRects().length && control.hasAttribute('aria-label'));
	for (const control of controls) {
		const label = control.getAttribute('aria-label');
		if (!label) continue;
		if (control.tagName === 'SELECT') {
			const select = control as HTMLSelectElement;
			for (const option of Array.from(select.options)) menu.addItem(item => item
				.setTitle(`${label}: ${option.text}`).setChecked(option.selected).onClick(() => {
					select.value = option.value;
					select.onchange?.(new Event('change'));
				}));
		} else {
			menu.addItem(item => {
				item.setTitle(label).setDisabled(control.disabled).onClick(() => control.click());
				const icon = control.dataset.edhToolbarOverflow;
				if (icon) item.setIcon(icon);
				if (control.hasAttribute('aria-pressed')) item.setChecked(control.getAttribute('aria-pressed') === 'true');
			});
		}
	}
	return controls.length > 0;
}

export function addToolbarOverflow(control: HTMLElement, icon = ''): void {
	control.dataset.edhToolbarOverflow = icon;
}

export function toolbarMenu(button: HTMLButtonElement, populate: (menu: Menu) => void): void {
	button.setAttribute('aria-haspopup', 'menu');
	button.setAttribute('aria-expanded', 'false');
	let current: Menu | undefined;
	button.onclick = () => {
		current?.close();
		const menu = new Menu().setUseNativeMenu(false);
		current = menu;
		populate(menu);
		button.setAttribute('aria-expanded', 'true');
		menu.onHide(() => {
			current = undefined;
			button.setAttribute('aria-expanded', 'false');
		});
		const bounds = button.getBoundingClientRect();
		menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, button.ownerDocument);
	};
}
