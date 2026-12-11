import type { App, Component } from 'obsidian';
import { gameOutcome, type GameLog, type GameOutcome } from '../game-log';
import { gameTile, GameLogModal } from './game-log-modal';

import type { ImageCache } from '../image-cache';

export function showRecentGames(container: HTMLElement, app: App, deckName: string, logs: GameLog[], component: Component, images: ImageCache, outcome?: GameOutcome, onRemoveLinkedGame?: () => void): void {
	container.createEl('h4', { text: outcome === 'win' ? 'Recent wins' : outcome === 'loss' ? 'Recent losses' : 'Recent games' });
	const visible = outcome ? logs.filter(log => gameOutcome(log.result) === outcome) : logs;
	if (!visible.length) {
		container.createEl('p', { text: 'No games logged yet.' });
		return;
	}
	let popup: GameLogModal | undefined;
	component.register(() => popup?.close());
	const open = (index?: number) => {
		popup = new GameLogModal(app, deckName, logs, index, images, false, onRemoveLinkedGame);
		popup.open();
	};
	for (const log of visible.slice(0, 3)) {
		const row = gameTile(container, log);
		row.setAttribute('aria-haspopup', 'dialog');
		row.onclick = () => open(logs.indexOf(log));
	}
	const history = container.createEl('button', { text: 'View all games',
		attr: { type: 'button', 'aria-haspopup': 'dialog' } });
	history.onclick = () => open();
}
