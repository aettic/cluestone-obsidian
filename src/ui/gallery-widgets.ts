import type { App, Component } from 'obsidian';
import type { Deck } from '../decks';
import { gameOutcome, gameRecord, type GameLog, type GameOutcome } from '../game-log';
import type { ImageCache } from '../image-cache';
import { setIcon } from 'obsidian';
import { deckTagKey } from './deck-filters';
import { showDeckCover } from './deck-cover';
import { showGameRecordChart } from './game-record-chart';
import { gameTile, GameLogModal } from './game-log-modal';
import { colorIdentitySymbols } from './mana-symbols';

export type GalleryGameLogs = ReadonlyMap<string, Promise<GameLog[] | undefined>>;

export function showGalleryWidgets(
	container: HTMLElement, app: App, component: Component, decks: Deck[], images: ImageCache, records: GalleryGameLogs,
	selectedColors: ReadonlySet<string>, toggleColor: (color: string) => void, toggleTag: (tag: string) => void, statisticsOpen: boolean,
): (activeTag?: string) => void {
	if (!decks.length) return () => {};
	const section = container.createEl('details', { cls: 'edh-gallery-statistics' });
	section.dataset.edhGallerySection = 'statistics';
	section.open = statisticsOpen;
	section.createEl('summary', { cls: 'edh-collection-label', text: 'Statistics' });
	const widgets = section.createDiv({ cls: 'edh-gallery-widgets' });
	const games = widgets.createEl('section', { cls: 'edh-gallery-widget edh-gallery-games' });
	const overview = games.createDiv({ cls: 'edh-game-overview' });
	const results = overview.createDiv();
	results.createEl('h3', { text: 'Wins and losses' });
	const record = results.createDiv();
	const history = overview.createDiv();
	const historyHeading = history.createEl('h3', { text: 'Recent games' });
	const recent = history.createDiv({ cls: 'edh-recent-games', attr: { 'aria-busy': 'true' } });

	const tags = widgets.createEl('section', { cls: 'edh-gallery-widget edh-gallery-tags-widget' });
	tags.createEl('h3', { text: 'Top deck tags' });
	const refreshTags = showTopTags(tags, decks, toggleTag);

	const colors = widgets.createEl('section', { cls: 'edh-gallery-widget edh-gallery-colors-widget' });
	colors.createEl('h3', { text: 'Colors across decks' });
	const refreshColorChart = showColorChart(colors, decks, selectedColors, toggleColor);

	let popup: GameLogModal | undefined;
	let active = true;
	component.register(() => {
		active = false;
		popup?.close();
	});
	void Promise.all(decks.map(async deck => ({
		deck,
		logs: deck.notePath ? await records.get(deck.notePath) : [],
	}))).then(entries => {
		if (!active) return;
		const games = entries.flatMap(({ deck, logs }) => logs?.map((log, index) => ({ deck, log, logs, index })) ?? []);
		const { wins, losses } = gameRecord(games.map(({ log }) => log));
		const recordsUnavailable = entries.some(({ logs }) => !logs);
		games.sort((a, b) => b.log.date.localeCompare(a.log.date) || b.log.file.stat.ctime - a.log.file.stat.ctime);
		const renderRecent = (outcome?: GameOutcome) => {
			historyHeading.setText(outcome === 'win' ? 'Recent wins' : outcome === 'loss' ? 'Recent losses' : 'Recent games');
			recent.empty();
			if (recordsUnavailable) recent.createEl('small', { text: 'Some game records are unavailable.' });
			if (!games.length && !recordsUnavailable) recent.createEl('p', { text: 'No games logged yet.' });
			const visible = outcome ? games.filter(({ log }) => gameOutcome(log.result) === outcome) : games;
			for (const { deck, log, logs, index } of visible.slice(0, 3)) {
				const row = gameTile(recent, log, deck.name);
				const cover = row.createSpan({ cls: 'edh-gallery-game-cover', attr: { 'aria-hidden': 'true' } });
				setIcon(cover.createSpan(), 'layers');
				row.prepend(cover);
				showDeckCover(cover, app, deck, images);
				row.setAttribute('aria-haspopup', 'dialog');
				row.onclick = () => {
					popup = new GameLogModal(app, deck.name, logs, index, images);
					popup.open();
				};
			}
		};
		showGameRecordChart(record, wins, losses, renderRecent);
		renderRecent();
		recent.removeAttribute('aria-busy');
	});
	return activeTag => {
		refreshColorChart();
		refreshTags(activeTag);
	};
}

function showTopTags(container: HTMLElement, decks: Deck[], toggleTag: (tag: string) => void): (active?: string) => void {
	const counts = new Map<string, { label: string; count: number }>();
	for (const deck of decks) {
		const seen = new Set<string>();
		for (const tag of deck.tags ?? []) {
			const label = tag.replace(/[_\s]+/g, ' ').trim();
			const key = deckTagKey(tag);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			const entry = counts.get(key);
			if (entry) entry.count++;
			else counts.set(key, { label, count: 1 });
		}
	}
	if (!counts.size) {
		container.createEl('p', { text: 'No deck tags yet.' });
		return () => {};
	}
	const chips = container.createDiv({
		cls: 'edh-deck-tags edh-gallery-top-tags', attr: { role: 'group', 'aria-label': 'Filter by top deck tags' },
	});
	const ranked = [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
	const buttons = new Map<string, HTMLButtonElement>();
	for (const { label, count } of ranked.slice(0, 12)) {
		const text = label.replace(/(^|\s)\p{L}/gu, letter => letter.toUpperCase());
		const chip = chips.createEl('button', { cls: 'edh-deck-tag edh-deck-tag-filter', attr: {
			type: 'button', 'aria-label': `${text}, ${count} ${count === 1 ? 'deck' : 'decks'}`,
			'aria-pressed': 'false',
		} });
		chip.createSpan({ cls: 'edh-gallery-tag-label', text });
		chip.onclick = () => toggleTag(label);
		buttons.set(deckTagKey(label), chip);
		chip.createSpan({ cls: 'edh-gallery-tag-count', text: String(count) });
	}
	return active => {
		for (const [tag, chip] of buttons) chip.setAttribute('aria-pressed', String(active === tag));
	};
}

function showColorChart(
	container: HTMLElement, decks: Deck[], selectedColors: ReadonlySet<string>, toggleColor: (color: string) => void,
): () => void {
	const colors = colorIdentitySymbols(['W', 'U', 'B', 'R', 'G']);
	const identities = decks.map(deck => colorIdentitySymbols(deck.colorIdentity));
	const counts = colors.map(color => identities.filter(identity => identity.some(pip => pip.code === color.code)).length);
	const max = Math.max(1, ...counts);
	const chart = container.createDiv({ cls: 'edh-curve edh-gallery-color-chart', attr: { role: 'group', 'aria-label': 'Filter by deck color' } });
	const buttons = new Map<string, HTMLButtonElement>();
	for (const [index, color] of colors.entries()) {
		const count = counts[index] ?? 0;
		const column = chart.createDiv({ cls: 'edh-curve-column' });
		const track = column.createDiv({ cls: 'edh-curve-track' });
		track.createSpan({ cls: 'edh-curve-count', text: String(count) });
		const bar = track.createDiv({ cls: `edh-curve-fill edh-gallery-color-${color.code}` });
		bar.setCssProps({ '--edh-gallery-bar-ratio': String(count / max) });
		column.createEl('img', { attr: { src: color.src, alt: '' } });
		const hit = column.createEl('button', { cls: 'edh-curve-hit', attr: {
			type: 'button', 'aria-label': `${color.name} · ${count} decks`, title: `Filter by ${color.name.toLowerCase()}`,
		} });
		hit.onclick = () => toggleColor(color.code);
		buttons.set(color.code, hit);
	}
	return () => {
		chart.toggleClass('is-filtered', selectedColors.size > 0);
		for (const [color, button] of buttons) button.setAttribute('aria-pressed', String(selectedColors.has(color)));
	};
}
