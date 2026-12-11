import { Component, setIcon, type App } from 'obsidian';
import { cardStatuses, gameChangerStatus, setCardStatusIcon, styleCardStatus, type CardStatusFilter } from '../card-status';
import { manaStats, pipCodes, type Pip } from '../deck-stats';
import { gameRecord, readDeckGameLogs } from '../game-log';
import type { Deck, DeckCard } from '../decks';
import { showGameRecordChart } from './game-record-chart';
import { showRecentGames } from './game-log';
import { colorIdentitySymbols, manaGlyphs } from './mana-symbols';

import type { ImageCache } from '../image-cache';

export function showDeckStats(container: HTMLElement, app: App, component: Component, images: ImageCache, deck: Deck, activeBucket: number | undefined, select: (bucket: number) => void,
	activeColor: Pip | undefined, selectColor: (color: Pip, source: string) => void,
	activeStatus: CardStatusFilter | undefined, selectStatus: (status: CardStatusFilter) => void, isGameChanger: (card: DeckCard) => boolean, onRemoveLinkedGame?: () => void): () => void {
	container.addClass('edh-stats');
	container.createEl('h3', { text: 'Deck stats' });
	const gameOverview = container.createDiv({ cls: 'edh-game-overview' });
	const games = gameOverview.createDiv();
	games.createEl('h4', { text: 'Wins and losses' });
	const results = games.createDiv();
	const recent = gameOverview.createDiv({ cls: 'edh-recent-games' });
	const path = deck.notePath;
	if (path) {
		void readDeckGameLogs(app, deck).then(logs => {
			if (!results.isConnected) return;
			const { wins, losses, other } = gameRecord(logs);
			let recentList = component.addChild(new Component());
			showRecentGames(recent, app, deck.name, logs, recentList, images, undefined, onRemoveLinkedGame);
			showGameRecordChart(results, wins, losses, filter => {
				component.removeChild(recentList);
				recentList = component.addChild(new Component());
				recent.empty();
				showRecentGames(recent, app, deck.name, logs, recentList, images, filter, onRemoveLinkedGame);
			});
			if (other) results.createEl('small', { text: `${other} ${other === 1 ? 'game' : 'games'} without a win or loss.` });
		}).catch(() => { if (results.isConnected) results.setText('Could not read game results.'); });
	}

	const mana = container.createDiv();
	mana.createEl('h4', { text: 'Mana curve' });
	const curve = mana.createDiv();
	const costs = container.createDiv();
	costs.createEl('h4', { text: 'Cost' });
	const costChart = costs.createDiv();
	const statuses = container.createDiv();
	statuses.createEl('h4', { text: 'Card status' });
	const statusRows = statuses.createDiv();
	const refreshStatusCounts = () => {
		statusRows.empty();
		const counts = new Map<string, number>();
		let untagged = 0;
		for (const card of deck.cards) {
			const { quantity, statuses } = card;
			if (isGameChanger(card)) counts.set(gameChangerStatus.id, (counts.get(gameChangerStatus.id) ?? 0) + quantity);
			const tags = cardStatuses.filter(tag => statuses?.includes(tag.id));
			if (!tags.length) untagged += quantity;
			for (const { id } of tags) counts.set(id, (counts.get(id) ?? 0) + quantity);
		}
		if (!counts.size) {
			statusRows.createEl('p', { text: 'No information about card status' });
		} else {
			const breakdown = statusRows.createDiv({ cls: 'edh-card-status-counts', attr: { role: 'group', 'aria-label': 'Filter by card status' } });
			for (const { id, label, color, icon } of [...cardStatuses, gameChangerStatus,
				{ id: 'untagged', label: 'Untagged', color: 'neutral', icon: 'circle-dashed' } as const]) {
				const count = id === 'untagged' ? untagged : counts.get(id) ?? 0;
				if (!count) continue;
				const row = breakdown.createEl('button', { cls: 'edh-card-status-count', attr: {
					type: 'button', 'data-color': color, 'data-card-status-filter': id,
					'aria-pressed': String(activeStatus === id),
				} });
				styleCardStatus(row, color);
				row.onclick = () => selectStatus(id);
				const term = row.createSpan({ cls: 'edh-card-status-count-label' });
				setCardStatusIcon(term.createSpan({ cls: 'edh-card-status-count-icon', attr: { 'aria-hidden': 'true' } }), icon);
				term.createSpan({ text: label });
				row.createSpan({ cls: 'edh-card-status-count-value', text: String(count) });
			}
		}
	};
	refreshStatusCounts();
	const { curve: values, pips, manaTotal, counted, missing } = manaStats(deck.cards);
	if (counted) {
		const bars = curve.createDiv({ cls: 'edh-curve', attr: { role: 'group', 'aria-label': 'Filter cards by mana value' } });
		const max = Math.max(...values);
		for (const [index, value] of values.entries()) {
			const label = index === 8 ? '8+' : String(index);
			const column = bars.createDiv({ cls: 'edh-curve-column' });
			const track = column.createDiv({ cls: 'edh-curve-track', attr: { 'aria-hidden': 'true' } });
			track.createSpan({ cls: 'edh-curve-count', text: String(value) });
			const fill = track.createDiv({ cls: 'edh-curve-fill' });
			fill.setCssProps({ height: `${value === 0 ? 0 : Math.max(1, Math.round(value / max * 88))}px` });
			column.createSpan({ text: label, attr: { 'aria-hidden': 'true' } });
			const button = column.createEl('button', { cls: 'edh-curve-hit',
				attr: { type: 'button', 'aria-pressed': String(activeBucket === index), 'data-mana-bucket': String(index),
					'aria-label': `Mana value ${label}, ${value} cards` } });
			button.disabled = !value;
			button.onclick = () => select(index);
		}
		curve.createEl('small', { text: `Average mana value ${(manaTotal / counted).toFixed(2)}` });
	} else {
		curve.createEl('p', { text: 'No mana values to chart yet.' });
	}
	if (missing) curve.createEl('small', { cls: 'edh-stats-missing', text: `${missing} ${missing === 1 ? 'card is' : 'cards are'} missing mana data.` });
	const totalPips = pipCodes.reduce((total, code) => total + pips[code], 0);
	if (!totalPips) {
		costChart.createEl('p', { text: 'No colored or colorless mana pips.' });
		return refreshStatusCounts;
	}
	const bar = costChart.createDiv({ cls: 'edh-pip-bar', attr: { role: 'group', 'aria-label': 'Filter by mana cost color' } });
	const legend = costChart.createDiv({ cls: 'edh-pip-legend' });
	for (const code of pipCodes) {
		if (!pips[code]) continue;
		const symbol = colorIdentitySymbols([code])[0];
		if (!symbol) continue;
		const label = `${symbol.name} · ${pips[code]} pips`;
		const colorButton = (parent: HTMLElement, source: string, cls?: string) => {
			const button = parent.createEl('button', { cls,
				attr: { type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(activeColor === code),
					'data-cost-color': `${source}-${code}` } });
			button.onclick = () => selectColor(code, source);
			return button;
		};
		const segment = colorButton(bar, 'bar', `edh-pip-${code.toLowerCase()}`);
		segment.setCssProps({ '--edh-pip-width': `${pips[code] / totalPips * 100}%` });
		segment.createEl('img', { attr: { src: manaGlyphs[code], alt: '', width: '20', height: '20' } });
		const item = colorButton(legend, 'legend');
		item.createEl('img', { attr: { src: symbol.src, alt: '' } });
		item.createSpan({ text: String(pips[code]) });
	}
	return refreshStatusCounts;
}
