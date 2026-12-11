import { setIcon, type App, type TFile } from 'obsidian';
import { goldfishZoneNames, goldfishZones, type GoldfishSession } from '../goldfish';
import type { ImageCache } from '../image-cache';
import { showRecapNotes } from './recap-notes';
import { saveGoldfishObservations } from '../goldfish-notes';
import { CluestoneModal } from './cluestone-modal';

export function showFinishedGoldfish(app: App, file: TFile, deckPath: string, images: ImageCache, session: GoldfishSession, observations: string): void {
	const modal = new CluestoneModal(app);
	modal.setTitle(session.deck);
	const { position } = session;
	const stage = position.phase === 'playing' ? `Turn ${position.life.turn}` : 'Opening hand';
	const endedAt = Date.parse(session.endedAt ?? '');
	const date = new Date(Number.isFinite(endedAt) ? endedAt : file.stat.mtime)
		.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	modal.contentEl.createEl('p', { text: `Finished · ${stage} · ${date}` });

	const lifeTotals = modal.contentEl.createEl('dl', { cls: 'edh-goldfish-finished-life', attr: { 'aria-label': 'Final life totals' } });
	const players = [
		{ label: 'You', icon: 'user', color: 'blue' },
		{ label: 'Opponent', icon: 'swords', color: 'red' },
	];
	for (const [index, { label, icon, color }] of players.entries()) {
		const indicator = lifeTotals.createDiv({ attr: { 'data-edh-player-color': color } });
		const title = indicator.createEl('dt');
		setIcon(title.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		title.createSpan({ text: label });
		indicator.createEl('dd', { text: String(position.life.life[index] ?? 0) });
	}

	const summary = modal.contentEl.createEl('dl', { cls: 'edh-goldfish-finished-summary', attr: { 'aria-label': 'Final zone counts' } });
	const zoneIcons = { library: 'layers', hand: 'hand', command: 'crown', battlefield: 'layout-grid', graveyard: 'skull', exile: 'ban' };
	for (const zone of goldfishZones) {
		const name = goldfishZoneNames[zone];
		const item = summary.createDiv();
		const label = item.createEl('dt');
		setIcon(label.createSpan({ attr: { 'aria-hidden': 'true' } }), zoneIcons[zone]);
		label.createSpan({ text: name });
		item.createEl('dd', { text: String(position.zones[zone].length) });
	}

	modal.onClose = showRecapNotes(modal.contentEl, modal, app, file, deckPath, images, observations,
		(previous, draft) => saveGoldfishObservations(app.vault, file, previous, draft));
	modal.open();
}
