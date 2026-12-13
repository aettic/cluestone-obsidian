export function counterZones(face: HTMLElement, label: string, change: (delta: number) => void, holdForTen = false): void {
	for (const { direction, symbol, action, delta } of [
		{ direction: 'down', symbol: '−', action: 'Subtract', delta: -1 },
		{ direction: 'up', symbol: '+', action: 'Add', delta: 1 },
	]) {
		// The whole half of the seat is the button; the symbol is only a hint.
		const button = face.createEl('button', {
			cls: `edh-life-zone edh-life-zone-${direction}`,
			attr: { type: 'button', 'aria-label': `${action} 1 · ${label}` },
		});
		button.createSpan({ cls: 'edh-life-zone-icon', text: symbol, attr: { 'aria-hidden': 'true' } });
		showPress(button);
		button.onclick = () => change(delta);
		if (!holdForTen) continue;

		bindCounterHold(button, change, delta);
	}
}

export function bindCounterHold(button: HTMLButtonElement, change: (delta: number) => void, primaryDelta: number, secondary = false): void {
	const view = button.ownerDocument.defaultView;
	if (!view) return;
	let press: { id: number; button: number; delta: number } | undefined;
	let timer: number | undefined;
	let repeated = false;
	const stop = () => {
		view.clearTimeout(timer);
		timer = undefined;
		press = undefined;
	};
	const repeat = () => {
		if (!press || !button.isConnected || button.disabled || !button.ownerDocument.hasFocus()) {
			stop();
			return;
		}
		repeated = true;
		change(press.delta * 10);
		timer = view.setTimeout(repeat, 700);
	};
	button.onpointerdown = event => {
		if (!event.isPrimary || press || (event.button !== 0 && !(secondary && event.button === 2))) return;
		repeated = false;
		press = { id: event.pointerId, button: event.button, delta: event.button === 2 ? -primaryDelta : primaryDelta };
		button.setPointerCapture(event.pointerId);
		timer = view.setTimeout(repeat, 1000);
	};
	button.onpointerup = event => {
		if (event.pointerId !== press?.id) return;
		if (press.button === 2 && !repeated) change(press.delta);
		stop();
	};
	const cancel = (event: PointerEvent) => {
		if (event.pointerId === press?.id) stop();
	};
	button.onpointercancel = button.onlostpointercapture = cancel;
	button.oncontextmenu = event => event.preventDefault();
	button.onclick = event => {
		const keyboardClick = event.detail === 0 && !('pointerType' in event && event.pointerType);
		if (!repeated || keyboardClick) change(secondary && event.shiftKey ? -primaryDelta : primaryDelta);
	};
}

/** Brightens a zone while it is held, and flashes it for quick taps and keyboard presses. */
function showPress(button: HTMLButtonElement): void {
	const view = button.ownerDocument.defaultView;
	if (!view) return;
	let release: number | undefined;
	let pressedAt = 0;
	const press = () => {
		view.clearTimeout(release);
		pressedAt = view.performance.now();
		button.addClass('is-pressed');
	};
	const unpress = () => {
		view.clearTimeout(release);
		// Keep the highlight long enough to be seen on a quick tap.
		const left = Math.max(0, 140 - (view.performance.now() - pressedAt));
		release = view.setTimeout(() => button.removeClass('is-pressed'), left);
	};
	button.addEventListener('pointerdown', event => {
		if (event.isPrimary && (event.button === 0 || event.button === 2)) press();
	});
	for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave'] as const) {
		button.addEventListener(type, unpress);
	}
	button.addEventListener('click', event => {
		if (event.detail !== 0) return;
		press();
		unpress();
	});
}
