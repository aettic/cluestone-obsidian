const adjustmentWindowMs = 3000;

export function showLifeTotal(face: HTMLElement, initial: number, player: string, trackChanges: boolean) {
	const wrapper = face.createDiv({ cls: 'edh-life-total' });
	const score = wrapper.createEl('output', { cls: 'edh-life-score', text: String(initial),
		attr: { 'aria-label': `${player} life` } });
	const badge = wrapper.createSpan({ cls: 'edh-life-adjustment', attr: { 'aria-hidden': 'true' } });
	badge.hidden = true;
	const window = face.ownerDocument.defaultView;
	let value = initial;
	let startingValue = initial;
	let timer: number | undefined;

	const clear = () => {
		window?.clearTimeout(timer);
		timer = undefined;
		startingValue = value;
		badge.hidden = true;
	};

	return {
		clear,
		update(next: number) {
			if (next === value) return;
			value = next;
			score.setText(String(next));
			if (!trackChanges || !window) return;
			const net = value - startingValue;
			badge.setText(net < 0 ? `−${Math.abs(net)}` : `+${net}`);
			badge.dataset.direction = net < 0 ? 'loss' : 'gain';
			badge.hidden = net === 0;
			window.clearTimeout(timer);
			timer = window.setTimeout(clear, adjustmentWindowMs);
		},
	};
}

export type LifeTotal = ReturnType<typeof showLifeTotal>;
