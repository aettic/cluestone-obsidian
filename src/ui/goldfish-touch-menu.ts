export function enableGoldfishTouchMenu(element: HTMLElement, acceptsTarget: (target: Element) => boolean = () => true): void {
	const window = element.ownerDocument.defaultView;
	if (!window) return;
	element.addClass('edh-goldfish-touch-menu');
	let press: { id: number; x: number; y: number; timer: number } | undefined;
	let suppressClickUntil = 0;
	let ignoreNativeMenuUntil = 0;

	const clear = () => {
		if (press) window.clearTimeout(press.timer);
		press = undefined;
	};
	element.addEventListener('pointerdown', event => {
		if (!event.isPrimary) {
			clear();
			return;
		}
		suppressClickUntil = ignoreNativeMenuUntil = 0;
		const target = event.target as Element;
		if (event.pointerType !== 'touch' || !acceptsTarget(target)) return;
		clear();
		const { clientX: x, clientY: y, pointerId: id } = event;
		const timer = window.setTimeout(() => {
			if (!element.isConnected || !press) return;
			suppressClickUntil = ignoreNativeMenuUntil = window.performance.now() + 1200;
			target.dispatchEvent(new MouseEvent('contextmenu', {
				bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y,
			}));
		}, 500);
		press = { id, x, y, timer };
	});
	element.addEventListener('pointermove', event => {
		if (press?.id !== event.pointerId) return;
		if (suppressClickUntil) {
			event.stopImmediatePropagation();
		} else if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 6) {
			ignoreNativeMenuUntil = window.performance.now() + 1200;
			clear();
		}
	}, true);
	const end = (event: PointerEvent) => {
		if (press?.id !== event.pointerId) return;
		if (suppressClickUntil) suppressClickUntil = window.performance.now() + 750;
		clear();
	};
	for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
		element.addEventListener(type, end);
	}
	element.addEventListener('contextmenu', event => {
		if (!event.isTrusted || !acceptsTarget(event.target as Element)) return;
		if (window.performance.now() < ignoreNativeMenuUntil) {
			event.preventDefault();
			event.stopImmediatePropagation();
		} else if (press) {
			window.clearTimeout(press.timer);
			suppressClickUntil = ignoreNativeMenuUntil = window.performance.now() + 1200;
		}
	}, true);
	element.addEventListener('click', event => {
		if (event.detail === 0 || window.performance.now() >= suppressClickUntil) return;
		suppressClickUntil = 0;
		event.preventDefault();
		event.stopImmediatePropagation();
	}, true);
}
