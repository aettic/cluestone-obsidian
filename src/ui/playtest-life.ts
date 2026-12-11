import type { GoldfishSession } from '../goldfish';
import { toolbarIcon } from './deck-toolbar';
import { counterZones } from './life-counter-zones';
import { showLifeTotal } from './life-total';

export interface PlaytestLifeLink {
	session: () => GoldfishSession | undefined;
	changeLife: (seat: number, delta: number) => void;
	nextTurn: () => void;
}

export function showPlaytestLife(container: HTMLElement, link: PlaytestLifeLink, unlink: () => void) {
	const toolbar = container.createDiv({ cls: 'edh-toolbar edh-deck-toolbar edh-playtest-life-toolbar' });
	toolbarIcon(toolbar, 'unlink', 'Unlink playtest').onclick = unlink;
	const session = link.session();
	if (!session) {
		toolbar.createEl('strong', { text: 'Playtest' });
		container.createEl('p', { text: 'Open a session in Playtest to show its life totals here.' });
		return [];
	}
	const { phase, life } = session.position;
	const playing = phase === 'playing';
	toolbar.createEl('strong', { text: session.deck });
	toolbar.createSpan({ text: playing ? `Turn ${life.turn}` : 'Opening hand' });
	const next = toolbarIcon(toolbar, 'arrow-right', 'Next turn · Untap and draw');
	next.addClass('mod-cta');
	next.disabled = !playing;
	next.onclick = link.nextTurn;
	const board = container.createDiv({ cls: 'edh-life-board edh-playtest-life-board' });
	const players = [{ label: 'You', color: 'blue' }, { label: 'Opponent', color: 'red' }];
	return players.map(({ label: player, color }, seat) => {
		const panel = board.createDiv({
			cls: 'edh-life-seat',
			attr: { role: 'group', 'aria-label': player, 'data-edh-player-color': color },
		});
		const face = panel.createDiv({ cls: 'edh-life-face' });
		face.createSpan({ cls: 'edh-life-player edh-playtest-life-player', text: player });
		const total = showLifeTotal(face, life.life[seat] ?? 40, player, playing);
		if (playing) counterZones(face, `${player} life`, delta => link.changeLife(seat, delta), true);
		return total;
	});
}
