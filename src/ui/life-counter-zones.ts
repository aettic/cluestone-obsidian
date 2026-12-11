export function counterZones(face: HTMLElement, label: string, change: (delta: number) => void, holdForTen = false): void {
	for (const { direction, symbol, action, delta } of [
		{ direction: 'down', symbol: '−', action: 'Subtract', delta: -1 },
		{ direction: 'up', symbol: '+', action: 'Add', delta: 1 },
	]) {
		const button = face.createEl('button', {
			cls: `edh-life-zone edh-life-zone-${direction}`, text: symbol,
			attr: { type: 'button', 'aria-label': `${action} 1 · ${label}` },
		});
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
