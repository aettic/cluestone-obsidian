export const playerCounts = [2, 3, 4, 5, 6] as const;
export type PlayerCount = typeof playerCounts[number];
export const playerColors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
export type PlayerColor = typeof playerColors[number];

const defaultSeatColors: readonly PlayerColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];

export interface LifeSettings {
	startingLife: number;
	syncCommanderDamage: boolean;
}

export function restoreLifeSettings(value: unknown): LifeSettings {
	const settings = value && typeof value === 'object' ? value as Partial<LifeSettings> : {};
	const { startingLife } = settings;
	return {
		startingLife: typeof startingLife === 'number' && Number.isSafeInteger(startingLife) && startingLife > 0 ? startingLife : 40,
		syncCommanderDamage: settings.syncCommanderDamage === true,
	};
}

interface TurnSnapshot {
	round: number;
	player: number;
	life: number[];
	damage?: number[][];
}

export interface LifeGame extends TurnSnapshot {
	startingPlayer: number;
	turn: number;
	damage: number[][];
	colors: PlayerColor[];
	history: Partial<Record<number, TurnSnapshot>>;
}

function clockwiseSeats(count: number): number[] {
	const seats = Array.from({ length: count }, (_, index) => index);
	const far = Math.floor(count / 2);
	return [...seats.slice(0, far), ...seats.slice(far).reverse()];
}

function snapshot(game: LifeGame): TurnSnapshot {
	return { round: game.round, player: game.player, life: [...game.life], damage: game.damage.map(row => [...row]) };
}

export function newLifeGame(count: PlayerCount = 4, startingLife = 40): LifeGame {
	const player = Math.floor(Math.random() * count);
	const game: LifeGame = {
		startingPlayer: player, player, round: 1, turn: 1,
		life: Array<number>(count).fill(startingLife),
		damage: Array.from({ length: count }, () => Array<number>(count).fill(0)),
		colors: defaultSeatColors.slice(0, count),
		history: {},
	};
	game.history[1] = snapshot(game);
	return game;
}

export function changeSeatColor(game: LifeGame, seat: number, color: PlayerColor): void {
	const previous = game.colors[seat];
	if (!previous || previous === color) return;
	const other = game.colors.indexOf(color);
	if (other >= 0) game.colors[other] = previous;
	game.colors[seat] = color;
}

export function changeCommanderDamage(game: LifeGame, seat: number, opponent: number, delta: number, sync: boolean): boolean {
	const damage = game.damage[seat];
	const before = damage?.[opponent];
	const life = game.life[seat];
	if (!damage || before === undefined || life === undefined || seat === opponent) return false;
	const after = Math.max(0, before + delta);
	const nextLife = sync ? life - (after - before) : life;
	if (after === before || !Number.isSafeInteger(after) || !Number.isSafeInteger(nextLife)) return false;
	damage[opponent] = after;
	game.life[seat] = nextLife;
	return true;
}

export function advanceTurn(game: LifeGame, extra = false): void {
	if (!extra) {
		const seats = clockwiseSeats(game.life.length);
		game.player = seats[(seats.indexOf(game.player) + 1) % seats.length] ?? game.startingPlayer;
		if (game.player === game.startingPlayer) game.round++;
	}
	game.turn++;
	game.history[game.turn] = snapshot(game);
}

export function rewindTurn(game: LifeGame): boolean {
	const previous = game.history[game.turn - 1];
	if (!previous || game.turn <= 1) return false;
	delete game.history[game.turn];
	game.turn--;
	game.player = previous.player;
	game.round = previous.round;
	game.life = [...previous.life];
	if (previous.damage) game.damage = previous.damage.map(row => [...row]);
	return true;
}

function isTotals(value: unknown, count: number): value is number[] {
	return Array.isArray(value) && value.length === count && value.every(Number.isSafeInteger);
}

function isDamage(value: unknown, count: number): value is number[][] {
	return Array.isArray(value) && value.length === count && value.every(row => isTotals(row, count));
}

export function restoreLifeGame(value: unknown): LifeGame | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const game = value as Partial<LifeGame> & { rounds?: { round: number; turn: number; life: number[] }[] };
	const { life, damage, startingPlayer, turn } = game;
	const count = Array.isArray(life) ? life.length : 0;
	const isSeat = (seat: unknown): seat is number => typeof seat === 'number' && Number.isInteger(seat) && seat >= 0 && seat < count;
	if (count < 2 || count > 6 || !isTotals(life, count) || !isDamage(damage, count) || !isSeat(startingPlayer)
		|| typeof turn !== 'number' || !Number.isSafeInteger(turn) || turn < 1) return undefined;
	const savedColors = Array.isArray(game.colors) ? game.colors : [];
	const used = new Set<PlayerColor>();
	const uniqueColors = Array.from({ length: count }, (_, seat) => {
		const color = savedColors[seat];
		if (!color || !playerColors.includes(color) || used.has(color)) return undefined;
		used.add(color);
		return color;
	});
	const available = defaultSeatColors.filter(color => !used.has(color));
	const colors = uniqueColors.map(color => color ?? available.shift()!);
	if (game.history && typeof game.history === 'object' && isSeat(game.player)
		&& typeof game.round === 'number' && Number.isSafeInteger(game.round) && game.round >= 1
		&& Object.values(game.history).every(entry => entry && isSeat(entry.player) && Number.isSafeInteger(entry.round)
			&& entry.round >= 1 && isTotals(entry.life, count)
			&& (entry.damage === undefined || isDamage(entry.damage, count)))) {
		return structuredClone({ life, damage, colors, startingPlayer, turn, player: game.player, round: game.round, history: game.history });
	}
	if (count !== 4 || !Array.isArray(game.rounds)) return undefined;
	const seats = clockwiseSeats(count);
	const history: LifeGame['history'] = {};
	for (const entry of game.rounds) {
		if (entry && Number.isSafeInteger(entry.turn) && entry.turn > 0 && entry.turn <= turn
			&& Number.isSafeInteger(entry.round) && entry.round >= 1 && isTotals(entry.life, count)) {
			history[entry.turn] = { round: entry.round, player: startingPlayer, life: [...entry.life] };
		}
	}
	return structuredClone({
		life, damage, colors, startingPlayer, turn, history,
		player: seats[(seats.indexOf(startingPlayer) + turn - 1) % count] ?? startingPlayer,
		round: Math.floor((turn - 1) / count) + 1,
	});
}
