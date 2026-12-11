import type { Component } from 'obsidian';

export function installCardContextMenu(
	component: Component,
	container: HTMLElement,
	show: (target: Element, x: number, y: number) => boolean,
): void {
	const view = container.ownerDocument.defaultView;
	if (!view) return;
	let hold: { id: number; x: number; y: number; timer: number } | undefined;
	let heldTarget: Element | undefined;
	const cancelHold = () => {
		if (hold) view.clearTimeout(hold.timer);
		hold = undefined;
	};
	component.register(cancelHold);

	component.registerDomEvent(container, 'pointerdown', event => {
		cancelHold();
		heldTarget = undefined;
		const target = event.target as Element | null;
		if (event.pointerType !== 'touch' || !event.isPrimary || !target?.closest('[data-edh-card-context]')) return;
		const { clientX: x, clientY: y, pointerId: id } = event;
		const timer = view.setTimeout(() => {
			hold = undefined;
			if (target.isConnected && show(target, x, y)) heldTarget = target;
		}, 500);
		hold = { id, x, y, timer };
	});
	component.registerDomEvent(container, 'pointermove', event => {
		if (hold?.id === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) cancelHold();
	});
	component.registerDomEvent(container, 'pointerup', cancelHold);
	component.registerDomEvent(container, 'pointercancel', cancelHold);
	component.registerDomEvent(container, 'scroll', cancelHold, true);
	component.registerDomEvent(container, 'contextmenu', event => {
		const target = event.target as Element | null;
		const card = target?.closest('[data-edh-card-context]');
		if (!target || !card) return;
		const touch = !!hold || ('pointerType' in event && event.pointerType === 'touch');
		cancelHold();
		const rect = card.getBoundingClientRect();
		const x = event.clientX || rect.left + rect.width / 2;
		const y = event.clientY || rect.top + rect.height / 2;
		if (heldTarget || show(target, x, y)) {
			if (touch) heldTarget = target;
			event.preventDefault();
			event.stopPropagation();
		}
	});
	component.registerDomEvent(container, 'click', event => {
		if (!heldTarget || event.detail === 0) return;
		heldTarget = undefined;
		event.preventDefault();
		event.stopPropagation();
	}, true);
}
