import { stringifyYaml, TFile, type Vault } from 'obsidian';
import { localGameDate } from './game-dates';
import { properties } from './deck-note-format';
import type { LifeGame } from './life-game';
import { seatDeck } from './life-seat-decks';
import { notesIn } from './vault-card-notes';
import { ensureFolder } from './vault-folders';

export type GameResult = number | 'draw' | 'unfinished';
export const gameNotePrompts = ['How did it go?', 'What did you learn?', 'Any changes needed?'] as const;

export interface TrackedGame {
	id: string;
	deckPath: string;
	ownSeat: number;
	seatDecks: (string | null)[];
	game: LifeGame;
	result: GameResult;
}

function link(path: string): string {
	return `[[${path}]]`;
}

export async function saveTrackedGame(vault: Vault, tracked: TrackedGame): Promise<TFile> {
	const deck = vault.getAbstractFileByPath(tracked.deckPath);
	if (!(deck instanceof TFile) || !deck.parent) throw new Error('Your deck note is unavailable.');
	if (!/^[a-f0-9-]{36}$/i.test(tracked.id)) throw new Error('This game has an invalid tracker ID.');
	const folder = await ensureFolder(vault, `${deck.parent.path}/Games`);
	for (const file of notesIn(folder)) {
		const note = await vault.cachedRead(file);
		if (note.includes(tracked.id) && properties(note).tracker_game_id === tracked.id) return file;
	}
	const date = localGameDate();
	const seats = tracked.game.life.map((life, index) => {
		const path = tracked.seatDecks[index] ?? null;
		const deck = path ? seatDeck(path) : undefined;
		return { player: deck?.player ?? `Player ${index + 1}`, deck: deck?.name, path, life };
	});
	const result = typeof tracked.result === 'number' ? tracked.result === tracked.ownSeat ? 'Win' : 'Loss'
		: tracked.result === 'draw' ? 'Draw' : 'Unfinished';
	const opponents = seats.filter((_, index) => index !== tracked.ownSeat);
	const historyFolder = await ensureFolder(vault, `${folder.path}/History`);
	const historyPath = `${historyFolder.path}/${tracked.id}.md`;
	const archive = {
		version: 1, date, result, ownSeat: tracked.ownSeat, outcome: tracked.result, seats, ...tracked.game,
	};
	const history = [
		'# Game tracker history', '', `${date} · ${result}`, '', '```json',
		JSON.stringify(archive, null, 2).replaceAll('`', '\\u0060'), '```', '',
	].join('\n');
	const priorHistory = vault.getAbstractFileByPath(historyPath);
	if (priorHistory instanceof TFile) await vault.modify(priorHistory, history);
	else await vault.create(historyPath, history);

	const winnerPath = typeof tracked.result === 'number' && tracked.result !== tracked.ownSeat ? seats[tracked.result]?.path : undefined;
	const metadata = stringifyYaml({
		...(winnerPath ? { winner_deck: link(winnerPath) } : {}),
		date, deck: deck.parent.name, result, opponents: [...new Set(opponents.map(seat => seat.player))],
		opponent_decks: [...new Set(opponents.flatMap(seat => seat.path ? [link(seat.path)] : []))],
		tracker_history: link(historyPath), tracker_game_id: tracked.id,
	}).trimEnd();
	const note = `---\n${metadata}\n---\n\n${gameNotePrompts.map(prompt => `## ${prompt}\n\n`).join('\n')}`;
	for (let number = 1; ; number++) {
		const suffix = number === 1 ? '' : ` (${number})`;
		const path = `${folder.path}/${date}${suffix}.md`;
		if (vault.getAbstractFileByPath(path)) continue;
		try {
			return await vault.create(path, note);
		} catch (error) {
			const existing = vault.getAbstractFileByPath(path);
			if (!(existing instanceof TFile)) throw error;
			if (properties(await vault.read(existing)).tracker_game_id === tracked.id) return existing;
		}
	}
}
