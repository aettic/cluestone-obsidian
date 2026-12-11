import type { GameOutcome } from '../game-log';

export function showGameRecordChart(
	results: HTMLElement, wins: number, losses: number, onFilter?: (outcome?: GameOutcome) => void,
): void {
	const total = wins + losses;
	if (!total) {
		results.createEl('p', { text: 'No wins or losses logged yet.' });
		return;
	}
	const chart = results.createDiv({ cls: 'edh-record' });
	const circle = chart.createDiv({ cls: 'edh-record-circle', attr: { 'aria-hidden': 'true' } });
	const winAngle = wins / total * 360;
	circle.setCssProps({ '--edh-win-angle': `${winAngle}deg` });
	if (wins && losses) {
		circle.addClass('edh-record-circle-split');
		circle.setCssProps({ '--edh-ring-divider': `${Math.min(5, 175 * Math.min(wins, losses) / total)}px` });
	}
	circle.createDiv({ cls: 'edh-record-highlight edh-record-highlight-win' });
	circle.createDiv({ cls: 'edh-record-highlight edh-record-highlight-loss' });
	circle.createSpan({ text: `${Math.round(wins / total * 100)}%` });
	const legend = chart.createDiv({ cls: 'edh-record-legend' });
	const outcomes = [['win', wins], ['loss', losses]] as const;
	const label = (outcome: GameOutcome, count: number) =>
		`${count} ${count === 1 ? outcome : outcome === 'win' ? 'wins' : 'losses'}`;
	const style = (outcome: GameOutcome) => outcome === 'win' ? 'edh-record-wins' : 'edh-record-losses';
	if (!onFilter) {
		for (const [outcome, count] of outcomes) legend.createSpan({ cls: style(outcome), text: label(outcome, count) });
		return;
	}

	let filter: GameOutcome | undefined;
	const buttons: HTMLButtonElement[] = [];
	const setHighlight = (outcome?: GameOutcome) => { circle.dataset.highlight = outcome ?? ''; };
	const select = (outcome: GameOutcome) => {
		filter = filter === outcome ? undefined : outcome;
		chart.dataset.outcomeFilter = filter ?? '';
		for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.outcome === filter));
		onFilter(filter);
	};
	for (const [outcome, count] of outcomes) {
		const button = legend.createEl('button', {
			cls: style(outcome), text: label(outcome, count),
			attr: { type: 'button', 'data-outcome': outcome, 'aria-pressed': 'false' },
		});
		button.disabled = count === 0;
		button.onclick = () => select(outcome);
		button.onpointerenter = () => { if (count) setHighlight(outcome); };
		button.onpointerleave = () => setHighlight();
		buttons.push(button);
	}
	const outcomeAt = (event: MouseEvent): GameOutcome | undefined => {
		const rect = circle.getBoundingClientRect();
		const x = event.clientX - rect.left - rect.width / 2;
		const y = event.clientY - rect.top - rect.height / 2;
		const distance = Math.hypot(x, y);
		if (distance > rect.width / 2 || distance < rect.width * 0.3365) return undefined;
		const angle = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
		return angle < winAngle ? 'win' : 'loss';
	};
	circle.onpointermove = event => setHighlight(outcomeAt(event));
	circle.onpointerleave = () => setHighlight();
	circle.onclick = event => {
		const outcome = outcomeAt(event);
		if (outcome) select(outcome);
	};
}
