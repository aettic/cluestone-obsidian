interface Point { x: number; y: number }

function bounds(start: Point, end: Point) {
	return {
		left: Math.min(start.x, end.x), right: Math.max(start.x, end.x),
		top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y),
	};
}

export function installCardMarquee(
	pane: HTMLElement, enabled: () => boolean,
	onSelection: (paths: Set<string>) => void, battlefieldSelection?: () => Set<string>,
) {
	const marquee = pane.createDiv({ cls: 'edh-card-marquee', attr: { 'aria-hidden': 'true' } });
	marquee.hidden = true;
	let selected = new Set<string>();
	let suppressClick = false;
	let gesture: { pointer: number; start: Point; base: Set<string>; dragged: boolean } | undefined;
	const selector = battlefieldSelection ? '[data-goldfish-card]' : '[data-edh-select-card]';
	const cards = () => Array.from(pane.querySelectorAll<HTMLElement>(selector));
	const id = (card: HTMLElement) => battlefieldSelection ? card.dataset.goldfishCard : card.dataset.edhSelectCard;
	const showSelection = (next: Set<string>) => {
		selected = next;
		for (const card of cards()) {
			const pressed = next.has(id(card) ?? '');
			card.toggleClass('is-selected', pressed);
			if (battlefieldSelection) {
				if (enabled()) card.setAttribute('aria-pressed', String(pressed));
				else card.removeAttribute('aria-pressed');
			}
		}
		onSelection(selected);
	};
	pane.ondragstart = event => { if (enabled()) event.preventDefault(); };
	pane.onpointerdown = event => {
		if (!enabled() || event.pointerType !== 'mouse' || event.button !== 0 || gesture) return;
		suppressClick = false;
		const target = event.target as HTMLElement;
		if (target.closest('button:not(.edh-card-open), summary, input, select, a')) return;
		gesture = {
			pointer: event.pointerId, start: { x: event.clientX, y: event.clientY },
			base: event.shiftKey ? new Set(battlefieldSelection?.() ?? selected) : new Set(), dragged: false,
		};
	};
	pane.onpointermove = event => {
		if (!gesture || gesture.pointer !== event.pointerId) return;
		if (!gesture.dragged) {
			if (Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y) < 5) return;
			gesture.dragged = true;
			pane.setPointerCapture(event.pointerId);
		}
		const area = pane.getBoundingClientRect();
		const selection = bounds(gesture.start, {
			x: Math.max(area.left, Math.min(area.right, event.clientX)),
			y: Math.max(area.top, Math.min(area.bottom, event.clientY)),
		});
		marquee.hidden = false;
		marquee.setCssProps({
			left: `${selection.left - area.left + pane.scrollLeft}px`,
			top: `${selection.top - area.top + pane.scrollTop}px`,
			width: `${selection.right - selection.left}px`,
			height: `${selection.bottom - selection.top}px`,
		});
		const next = new Set(gesture.base);
		for (const card of cards()) {
			const path = id(card);
			const rect = card.getBoundingClientRect();
			if (path && rect.width && rect.height && rect.right > selection.left && rect.left < selection.right
				&& rect.bottom > selection.top && rect.top < selection.bottom) next.add(path);
		}
		showSelection(next);
	};
	const endGesture = (event: PointerEvent) => {
		if (gesture?.pointer !== event.pointerId) return;
		if (battlefieldSelection && event.type === 'pointerup' && !gesture.dragged && !event.shiftKey) showSelection(new Set());
		suppressClick = !battlefieldSelection && gesture.dragged && event.type === 'pointerup';
		gesture = undefined;
		marquee.hidden = true;
	};
	pane.onpointerup = pane.onpointercancel = pane.onpointerleave = pane.onlostpointercapture = endGesture;
	pane.addEventListener('click', event => {
		if (!enabled()) return;
		const target = (event.target as HTMLElement).closest<HTMLElement>(selector);
		if (battlefieldSelection) {
			if (target && event.shiftKey) {
				const next = new Set(battlefieldSelection());
				const path = id(target);
				if (!path) return;
				if (!next.delete(path)) next.add(path);
				showSelection(next);
			}
			return;
		}
		if (suppressClick && event.detail > 0) {
			suppressClick = false;
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if ((event.target as HTMLElement).closest('button:not(.edh-card-open), summary, input, select, a')) return;
		const path = target && id(target);
		if (!path) {
			if (selected.size && !event.shiftKey) showSelection(new Set());
			return;
		}
		if (!selected.size && !event.shiftKey && !event.metaKey && !event.ctrlKey) return;
		event.preventDefault();
		event.stopPropagation();
		const next = new Set(selected);
		if (!next.delete(path)) next.add(path);
		showSelection(next);
	}, true);
	return {
		select: showSelection,
		clear: () => showSelection(new Set()),
		selectAll: () => {
			const paths = cards().filter(card => card.getClientRects().length > 0)
				.map(id).filter((path): path is string => !!path);
			showSelection(new Set(paths));
		},
	};
}
