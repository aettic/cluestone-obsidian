import { MarkdownRenderer, setIcon, TFile, type App, type Component } from 'obsidian';
import type { Deck } from '../decks';
import { gameRecord } from '../game-log';
import { readNoteSection } from '../note-sections';
import type { ImageCache } from '../image-cache';
import { colorIdentitySymbols } from './mana-symbols';
import type { GalleryGameLogs } from './gallery-widgets';
import { deckTagKey } from './deck-filters';
import { showDeckCover } from './deck-cover';
import { showDeckStatusIcon } from './deck-status-icon';

export function showDeckGallery(container: HTMLElement, app: App, component: Component, decks: Deck[], images: ImageCache, records: GalleryGameLogs, select: (index: number) => void, tagFilter: { active?: string; toggle: (tag: string) => void }): void {
	if (!decks.length) {
		container.createEl('p', { text: 'Create a deck to start adding cards.' });
		return;
	}
	const grid = container.createDiv({ cls: 'edh-deck-grid' });
	const tiles: HTMLElement[] = [];
	const orderedDecks = decks.map((deck, index) => ({ deck, index }))
		.sort((a, b) => a.deck.name.localeCompare(b.deck.name));
	for (const { deck, index } of orderedDecks) {
		const colors = colorIdentitySymbols(deck.colorIdentity);
		const label = [deck.name, ...colors.map(color => color.name)].join(', ');
		const tile = grid.createEl('article', { cls: 'edh-deck-tile' });
		tiles.push(tile);
		tile.onclick = event => {
			const selection = tile.ownerDocument.getSelection();
			if (selection && !selection.isCollapsed && selection.containsNode(tile, true)) return;
			if (!(event.target as Element | null)?.closest?.('a, button, input, summary')) select(index);
		};
		const cover = tile.createSpan({ cls: 'edh-deck-cover', attr: { 'aria-hidden': 'true' } });
		const fallback = cover.createSpan();
		setIcon(fallback, 'layers');
		const details = tile.createDiv({ cls: 'edh-deck-tile-details' });
		const title = details.createSpan({ cls: 'edh-deck-title-row' });
		const button = title.createEl('button', {
			cls: 'edh-deck-name', text: deck.name, attr: { type: 'button', 'aria-label': label },
		});
		button.onclick = () => select(index);
		const commanders = deck.cards.filter(card => card.commander).map(card => card.printing.name);
		const names = [...new Set((commanders.length ? commanders : deck.commanderNames ?? [])
			.map(name => name.split(' // ')[0]?.trim()).filter(Boolean))];
		const metadata = details.createEl('small', { cls: 'edh-deck-owner edh-deck-gallery-metadata' });
		if (deck.owner) metadata.createSpan({ text: deck.owner });
		showDeckStatusIcon(metadata, deck.status);
		if (names.length) metadata.createSpan({ text: names.join(' / ') });
		if (colors.length) {
			const pips = title.createSpan({ cls: 'edh-deck-color-pips', attr: { 'aria-hidden': 'true' } });
			for (const color of colors) pips.createEl('img', { attr: { src: color.src, alt: '', title: color.name } });
		}
		const notePath = deck.notePath;
		const note = notePath ? app.vault.getAbstractFileByPath(notePath) : undefined;
		if (note instanceof TFile) {
			const overview = details.createDiv({ cls: 'edh-gallery-overview markdown-rendered edh-selectable-text' });
			void app.vault.read(note).then(async markdown => {
				const body = readNoteSection(markdown, 'Overview')?.trim();
				if (body && overview.isConnected) await MarkdownRenderer.render(app, body, overview, note.path, component);
			}).catch(() => { if (overview.isConnected) overview.empty(); });
		}
		showDeckTags(details, deck.tags, 3, tagFilter);
		const footer = tile.createSpan({ cls: 'edh-deck-tile-record' });
		if (notePath) {
			void records.get(notePath)?.then(logs => {
				if (!footer.isConnected) return;
				if (!logs) {
					footer.setText('Game record unavailable');
					return;
				}
				const { wins, losses } = gameRecord(logs);
				const total = `${logs.length} ${logs.length === 1 ? 'game' : 'games'}`;
				for (const [icon, outcome, count] of [['trophy', 'win', wins], ['x', 'loss', losses]] as const) {
					const name = count === 1 ? outcome : outcome === 'win' ? 'wins' : 'losses';
					const tally = footer.createSpan({ cls: `edh-deck-tally edh-deck-tally-${outcome}`, attr: { title: `${count} ${name}` } });
					setIcon(tally.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
					tally.createSpan({ text: String(count) });
				}
				footer.createSpan({ cls: 'edh-deck-total-games', text: total });
				button.setAttribute('aria-label', `${label}, ${wins} wins, ${losses} losses, ${total}`);
			});
		}
		showDeckCover(cover, app, deck, images);
	}
	let previousColumns = 0;
	const layout = () => {
		const width = grid.clientWidth;
		const minimumColumns = width >= 408 ? 2 : 1;
		const count = Math.min(4, Math.max(minimumColumns, Math.floor((width + 16) / 336)));
		if (count === previousColumns) return;
		previousColumns = count;
		grid.dataset.columns = String(count);
		grid.empty();
		let offset = 0;
		for (let column = 0; column < count; column++) {
			const stack = grid.createDiv({ cls: 'edh-deck-stack' });
			const end = offset + Math.ceil((tiles.length - offset) / (count - column));
			stack.append(...tiles.slice(offset, end));
			offset = end;
		}
	};
	layout();
	const observer = new ResizeObserver(layout);
	observer.observe(grid);
	component.register(() => observer.disconnect());
}

export function showDeckTags(container: HTMLElement, values?: string[], limit?: number, filter?: { active?: string; toggle: (tag: string) => void }): void {
	if (!values?.length) return;
	const tags = container.createSpan({ cls: 'edh-deck-tags' });
	const extras: HTMLElement[] = [];
	for (const [index, tag] of values.entries()) {
		const label = tag.replace(/_+/g, ' ').trim().replace(/(^|\s)\p{L}/gu, letter => letter.toUpperCase());
		const active = filter && deckTagKey(tag) === filter.active;
		const chip = filter ? tags.createEl('button', { cls: 'edh-deck-tag edh-deck-tag-filter', text: label,
			attr: { type: 'button', 'aria-pressed': String(active), title: `Filter decks by ${label}` } })
			: tags.createSpan({ cls: 'edh-deck-tag', text: label });
		if (filter) chip.onclick = () => filter.toggle(tag);
		if (limit !== undefined && index >= limit && !active) {
			chip.hidden = true;
			extras.push(chip);
		}
	}
	if (!extras.length) return;
	const expand = tags.createEl('button', {
		cls: 'edh-deck-tag-toggle edh-deck-tag',
		attr: { type: 'button', 'aria-label': 'Show all tags', 'aria-expanded': 'false', title: 'Show all tags' },
	});
	setIcon(expand, 'ellipsis');
	expand.onclick = () => {
		const expanded = expand.getAttribute('aria-expanded') === 'true';
		for (const extra of extras) extra.hidden = expanded;
		const action = expanded ? 'Show all tags' : 'Show fewer tags';
		expand.setAttribute('aria-expanded', String(!expanded));
		expand.setAttribute('aria-label', action);
		expand.title = action;
		setIcon(expand, expanded ? 'ellipsis' : 'minus');
		expand.focus();
	};
}
