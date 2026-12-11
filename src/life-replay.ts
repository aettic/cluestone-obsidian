import { restoreLifeGame, type LifeGame } from './life-game';

export const lifeReplayViewType = 'edh-life-replay';

export interface LifeReplayFrame {
	turn: number;
	round: number;
	player: number;
	life: number[];
	damage?: number[][];
	final?: boolean;
	winner?: number;
}

export interface LifeReplay {
	date?: string;
	colors: LifeGame['colors'];
	seats: { player: string; deck?: string; path: string | null }[];
	frames: LifeReplayFrame[];
}

export function parseLifeReplay(markdown: string): LifeReplay {
	const json = /```json\s*([\s\S]+?)\r?\n```/.exec(markdown)?.[1];
	if (!json) throw new Error('The tracker history has no saved game.');
	const archive = JSON.parse(json) as { date?: unknown; seats?: unknown; outcome?: unknown } | null;
	const game = restoreLifeGame(archive);
	if (!archive || !game) throw new Error('The saved tracker history is invalid.');
	const savedSeats: unknown[] = Array.isArray(archive.seats) ? archive.seats : [];
	const seats = game.life.map((_, index) => {
		const value = savedSeats[index];
		const seat = value && typeof value === 'object' ? value as { player?: unknown; deck?: unknown; path?: unknown } : {};
		return {
			player: typeof seat.player === 'string' && seat.player.trim() ? seat.player : `Player ${index + 1}`,
			deck: typeof seat.deck === 'string' ? seat.deck : undefined,
			path: typeof seat.path === 'string' ? seat.path : null,
		};
	});
	const frames: LifeReplayFrame[] = [];
	const turns = Object.keys(game.history).map(Number)
		.filter(turn => Number.isSafeInteger(turn) && turn > 0 && turn <= game.turn)
		.sort((a, b) => a - b);
	for (const turn of new Set(turns)) {
		const snapshot = game.history[turn];
		if (snapshot) frames.push({ ...snapshot, turn });
	}
	const final: LifeReplayFrame = {
		turn: game.turn, round: game.round, player: game.player, life: game.life, damage: game.damage, final: true,
	};
	const winner = archive.outcome;
	if (typeof winner === 'number' && Number.isInteger(winner) && winner >= 0 && winner < seats.length) {
		final.winner = winner;
	}
	frames.push(final);
	return { date: typeof archive.date === 'string' ? archive.date : undefined, colors: game.colors, seats, frames };
}
