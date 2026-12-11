import { setIcon, type App, type TFile } from 'obsidian';
import { localGameDate, parseLocalGameDate } from '../game-dates';
import type { Deck } from '../decks';
import { formatGameLogDate, readGameLogs } from '../game-log';
import { goldfishNotes, readGoldfishRecord } from '../goldfish-notes';
import type { ImageCache } from '../image-cache';
import { seatDeck, seatDeckFiles } from '../life-seat-decks';
import { showDeckCover } from './deck-cover';
import { GameLogModal } from './game-log-modal';

export async function showCluestoneActivity(
	container: HTMLElement, app: App, images: ImageCache,
	loadDeck: (path: string) => Promise<Deck | undefined>,
	openPlaytest: (deckPath: string, file: TFile) => Promise<void>,
): Promise<void> {
	const { vault } = app;
	const decks = seatDeckFiles(vault).own;
	const [sessions, games] = await Promise.all([
		Promise.all(decks.flatMap(deck => goldfishNotes(vault, deck.path).map(async file => {
			try {
				return { deck, file, ...await readGoldfishRecord(vault, file) };
			} catch {
				return undefined;
			}
		}))),
		Promise.all(decks.map(async deck => ({ deck, logs: await readGameLogs(vault, deck.path).catch(() => []) }))),
	]);
	if (!container.isConnected) return;

	let active: NonNullable<typeof sessions[number]> | undefined;
	let finished: NonNullable<typeof sessions[number]> | undefined;
	for (const entry of sessions) {
		if (!entry) continue;
		const ended = entry.session.endedAt;
		if (ended) {
			if (ended > (finished?.session.endedAt ?? '')) finished = entry;
		} else if (!active || entry.file.stat.mtime > active.file.stat.mtime) {
			active = entry;
		}
	}
	const recentGame = games.filter(group => group.logs.length).sort((first, second) =>
		second.logs[0]!.date.localeCompare(first.logs[0]!.date) || second.logs[0]!.file.stat.mtime - first.logs[0]!.file.stat.mtime)[0];
	if (!active && !finished && !recentGame) return;

	container.createEl('h2', { text: 'Recent activity' });
	const mosaic = container.createDiv({ cls: 'edh-cluestone-activity-mosaic' });
	const items: { timestamp: number; render: () => void }[] = [];
	const tile = (deck: TFile, name: string, label: string, icon: string, details: string, open: () => void) => {
		const button = mosaic.createEl('button', { cls: 'edh-cluestone-activity-tile', attr: { type: 'button' } });
		const artwork = button.createSpan({ cls: 'edh-cluestone-activity-art', attr: { 'aria-hidden': 'true' } });
		void loadDeck(deck.path).then(data => {
			if (data && artwork.isConnected) showDeckCover(artwork, app, data, images);
		}).catch(() => {});
		const content = button.createSpan({ cls: 'edh-cluestone-activity-details' });
		const heading = content.createSpan({ cls: 'edh-cluestone-activity-label' });
		setIcon(heading.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		heading.createSpan({ text: label });
		content.createEl('strong', { text: name });
		content.createSpan({ text: details });
		button.onclick = open;
		return content;
	};

	if (active) {
		const { deck, file, session } = active;
		const { position } = session;
		const stage = position.phase === 'playing' ? `Turn ${position.life.turn}` : 'Opening hand';
		items.push({ timestamp: file.stat.mtime, render: () => tile(deck, session.deck, 'Resume goldfishing', 'fish',
			`${stage} · You ${position.life.life[0]} · Opponent ${position.life.life[1]}`,
			() => { void openPlaytest(deck.path, file); }) });
	}
	if (finished) {
		const { deck, file, session, observations } = finished;
		const endedAt = Date.parse(session.endedAt ?? '');
		const timestamp = Number.isFinite(endedAt) ? endedAt : file.stat.mtime;
		const date = new Date(timestamp).toLocaleDateString(undefined, { dateStyle: 'medium' });
		items.push({ timestamp, render: () => {
			const content = tile(deck, session.deck, 'Last finished playtest', 'check', date,
				() => { void openPlaytest(deck.path, file); });
			const excerpt = observations.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
				(_match: string, path: string, alias?: string) => alias ?? path.split('/').pop() ?? path).replace(/\s+/g, ' ').trim();
			if (excerpt) content.createSpan({ cls: 'edh-cluestone-activity-excerpt', text: excerpt });
		} });
	}
	if (recentGame) {
		const { deck, logs } = recentGame;
		const game = logs[0]!;
		const name = seatDeck(deck.path)?.name ?? deck.basename;
		const created = new Date(game.file.stat.ctime);
		const date = parseLocalGameDate(game.date);
		const timestamp = date && game.date !== localGameDate(created) ? date.getTime() : created.getTime();
		items.push({ timestamp, render: () => tile(deck, name, 'Recent game', 'swords',
			[formatGameLogDate(game.date), game.opponents.join(', '), game.result].filter(Boolean).join(' · '),
			() => new GameLogModal(app, name, logs, 0, images).open()) });
	}
	items.sort((a, b) => b.timestamp - a.timestamp);
	for (const item of items) item.render();
}
