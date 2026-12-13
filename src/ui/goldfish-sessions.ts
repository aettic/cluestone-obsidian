import { setIcon, type App, type TFile } from 'obsidian';
import { goldfishNotes, readGoldfish } from '../goldfish-notes';
import { seatDeck, seatDeckFiles } from '../life-seat-decks';
import type { Deck } from '../decks';
import type { ImageCache } from '../image-cache';
import { showDeckCover } from './deck-cover';
import { toolbarIcon } from './deck-toolbar';
import { showMasonryStacks } from './masonry-stacks';

export function showGoldfishSessions(
	container: HTMLElement, app: App, images: ImageCache, loadDeck: (path: string) => Promise<Deck | undefined>,
	resume: (deckPath: string, file: TFile) => void,
	start: (deckPath: string) => void,
	remove: (file: TFile, deckName: string, date: string) => void,
): () => void {
	const { vault } = app;
	const groups = seatDeckFiles(vault).own.flatMap(deck => {
		const sessions = goldfishNotes(vault, deck.path);
		return sessions.length ? [{ deck, sessions }] : [];
	});
	const layout = container.createDiv({ cls: 'edh-goldfish-session-layout' });
	layout.toggleClass('has-two-groups', groups.length >= 2);
	layout.toggleClass('has-three-groups', groups.length >= 3);
	layout.createEl('h3', { cls: 'edh-collection-label', text: 'Playtest sessions' });
	if (!groups.length) {
		layout.createEl('p', { text: 'No playtest sessions yet.' });
		return () => {};
	}
	const mosaic = layout.createDiv({ cls: 'edh-goldfish-session-mosaic edh-deck-grid' });
	const tiles: HTMLElement[] = [];
	for (const { deck, sessions } of groups) {
		const tile = mosaic.createDiv({ cls: 'edh-opponent-card-slot' });
		tiles.push(tile);
		const group = tile.createEl('section', { cls: 'edh-opponent-card' });
		const deckName = seatDeck(deck.path)?.name ?? deck.basename;
		const header = group.createDiv({ cls: 'edh-opponent-card-header' });
		const artwork = header.createSpan({ cls: 'edh-goldfish-session-art', attr: { 'aria-hidden': 'true' } });
		header.createEl('h3', { text: deckName });
		toolbarIcon(header, 'plus', `New session for ${deckName}`).onclick = () => start(deck.path);
		void loadDeck(deck.path).then(details => {
			if (details && artwork.isConnected) showDeckCover(artwork, app, details, images);
		}).catch(() => {});
		const list = group.createDiv({ cls: 'edh-opponent-deck-list' });
		for (const file of sessions) {
			const entry = list.createDiv({ cls: 'edh-goldfish-session-entry' });
			const row = entry.createEl('button', { cls: 'edh-opponent-deck', attr: { type: 'button' } });
			const details = row.createSpan({ cls: 'edh-opponent-deck-details' });
			const turn = details.createEl('strong', { text: 'Loading session…' });
			const isoDate = /^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})/.exec(file.basename);
			const created = isoDate ? Date.parse(`${isoDate[1]}:${isoDate[2]}:${isoDate[3]}.${isoDate[4]}Z`) : NaN;
			const date = new Date(Number.isFinite(created) ? created : file.stat.ctime)
				.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
			details.createEl('small', { text: date });
			const trash = toolbarIcon(entry, 'trash-2', `Delete session from ${date}`);
			trash.addClass('edh-goldfish-session-trash');
			trash.onclick = () => remove(file, deckName, date);
			row.disabled = true;
			row.onclick = () => resume(deck.path, file);
			void readGoldfish(vault, file).then(({ position, endedAt }) => {
				if (!row.isConnected) return;
				const stage = position.phase === 'playing' ? `Turn ${position.life.turn}` : 'Opening hand';
				turn.setText(endedAt ? `Finished · ${stage}` : stage);
				if (endedAt) row.setAttribute('aria-label', `Open finished ${deckName} session from ${date}`);
				const totals = details.createSpan({ cls: 'edh-goldfish-session-totals' });
				for (const [index, { label, icon }] of [{ label: 'You', icon: 'user' }, { label: 'Opponent', icon: 'swords' }].entries()) {
					const life = position.life.life[index];
					const pill = totals.createSpan({ attr: { title: `${label} · ${life} life` } });
					setIcon(pill.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
					pill.createSpan({ cls: 'edh-goldfish-sr-only', text: `${label} life: ` });
					pill.createSpan({ text: String(life) });
				}
				row.disabled = false;
			}).catch(() => { if (row.isConnected) turn.setText('Session unavailable'); });
		}
	}
	return showMasonryStacks(mosaic, tiles, 3);
}
