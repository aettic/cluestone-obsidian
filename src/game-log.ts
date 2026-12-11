import { TFolder, TFile, type App, type Vault } from 'obsidian';
import { parseLocalGameDate } from './game-dates';
import type { Deck } from './decks';
import { linkedOpponentDeck } from './opponent-decks';
import { properties } from './deck-note-format';
import { decksFolder } from './vault-folders';
import { notesIn } from './vault-card-notes';

export interface GameLog {
	file: TFile;
	date: string;
	opponents: string[];
	result: string;
	markdown: string;
	linkedWinnerSeat?: number;
	linkedDeckPath?: string;
}

export function formatGameLogDate(date: string): string {
	const parsed = parseLocalGameDate(date);
	return parsed?.toLocaleDateString(undefined, { dateStyle: 'medium' }) ?? date;
}

export function isDeckGameLogPath(path: string): boolean {
	const parts = path.split('/');
	return path.startsWith(`${decksFolder}/`) && parts.length === decksFolder.split('/').length + 3
		&& parts[parts.length - 2] === 'Games' && /\.md$/i.test(path);
}

export async function readGameLogs(vault: Vault, deckPath: string): Promise<GameLog[]> {
	const folder = vault.getAbstractFileByPath(`${deckPath.slice(0, deckPath.lastIndexOf('/'))}/Games`);
	if (!(folder instanceof TFolder)) return [];
	return sortGameLogs(await Promise.all(notesIn(folder).map(async file => parseGameLog(file, await vault.read(file)))));
}

function parseGameLog(file: TFile, markdown: string): GameLog {
	const { date, opponents, result } = properties(markdown);
	const players: unknown[] = Array.isArray(opponents) ? opponents : [opponents];
	const dateLabel = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10)
		: date instanceof Date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : file.basename;
	return {
		file, date: dateLabel, markdown,
		opponents: players.filter((name): name is string => typeof name === 'string').map(name => name.trim()).filter(Boolean),
		result: typeof result === 'string' ? result.trim() : '',
	};
}

function sortGameLogs(logs: GameLog[]): GameLog[] {
	return logs.sort((a, b) => b.date.localeCompare(a.date) || b.file.basename.localeCompare(a.file.basename, undefined, { numeric: true }));
}

export function linkedGameOpponent(app: App, deck: Deck): TFile | undefined {
	if (!deck.notePath || !deck.owner || /^(me|taylor)$/i.test(deck.owner.trim())) return;
	return linkedOpponentDeck(app, deck.opponentDeck, deck.notePath);
}

export async function readLinkedOpponentWins(app: App, opponents: ReadonlySet<string>): Promise<Map<string, GameLog[]>> {
	const wins = new Map<string, GameLog[]>();
	if (!opponents.size) return wins;
	const files = app.vault.getMarkdownFiles().filter(file => isDeckGameLogPath(file.path));
	const results = await Promise.all(files.map(async file => {
		try {
			const markdown = await app.vault.cachedRead(file);
			const fields = properties(markdown);
			const entries: unknown[] = Array.isArray(fields.opponent_decks) ? fields.opponent_decks : [fields.opponent_decks];
			if (typeof fields.tracker_history !== 'string' || gameOutcome(typeof fields.result === 'string' ? fields.result : '') !== 'loss'
				|| !entries.some(entry => typeof entry === 'string' && opponents.has(linkedOpponentDeck(app, entry, file.path)?.path ?? ''))) return;
			const historyPath = /^\[\[(.+)\]\]$/.exec(fields.tracker_history)?.[1];
			if (!historyPath) return;
			const historyFile = app.vault.getAbstractFileByPath(historyPath)
				?? app.metadataCache.getFirstLinkpathDest(historyPath, file.path);
			if (!(historyFile instanceof TFile)) return;
			const history = /```json\s*([\s\S]+?)\n```/.exec(await app.vault.cachedRead(historyFile))?.[1];
			if (!history) return;
			const { outcome, ownSeat, seats } = JSON.parse(history) as {
				outcome?: number; ownSeat?: number; seats?: { player?: string; path?: string }[];
			};
			if (typeof outcome !== 'number' || !Number.isInteger(outcome) || outcome === ownSeat || !Array.isArray(seats)) return;
			const winner = typeof fields.winner_deck === 'string' ? fields.winner_deck : seats[outcome]?.path;
			const path = linkedOpponentDeck(app, winner, file.path)?.path;
			if (!path || !opponents.has(path)) return;
			const log = parseGameLog(file, markdown);
			const players = seats.filter((_, seat) => seat !== outcome).flatMap(seat => typeof seat?.player === 'string' ? [seat.player] : []);
			return { path, log: { ...log, result: 'Win', opponents: [...new Set(players)], linkedWinnerSeat: outcome } };
		} catch {
			return undefined;
		}
	}));
	for (const match of results) {
		if (!match) continue;
		const logs = wins.get(match.path);
		if (logs) logs.push(match.log);
		else wins.set(match.path, [match.log]);
	}
	return wins;
}

export async function readDeckGameLogs(app: App, deck: Deck, linkedWins?: Promise<Map<string, GameLog[]>>): Promise<GameLog[]> {
	if (!deck.notePath) return [];
	const opponent = linkedGameOpponent(app, deck);
	const ownLogs = readGameLogs(app.vault, deck.notePath);
	if (!opponent) return ownLogs;
	const [logs, wins] = await Promise.all([ownLogs, linkedWins ?? readLinkedOpponentWins(app, new Set([opponent.path]))]);
	const paths = new Set(logs.map(log => log.file.path));
	const deckPath = deck.notePath;
	const linked = (wins.get(opponent.path) ?? []).filter(log => !paths.has(log.file.path)).flatMap(log => {
		const { hidden_linked_decks: hidden } = properties(log.markdown);
		const entries: unknown[] = Array.isArray(hidden) ? hidden : [hidden];
		const excluded = entries.some(entry => typeof entry === 'string' && (
			entry === `[[${deckPath}]]` ||
			app.metadataCache.getFirstLinkpathDest(entry.replace(/^\[\[|\]\]$/g, ''), log.file.path)?.path === deckPath
		));
		return excluded ? [] : [{ ...log, linkedDeckPath: deckPath }];
	});
	return sortGameLogs([...logs, ...linked]);
}

export function gameRecord(logs: GameLog[]) {
	let wins = 0;
	let losses = 0;
	for (const { result } of logs) {
		const outcome = gameOutcome(result);
		if (outcome === 'win') wins++;
		if (outcome === 'loss') losses++;
	}
	return { wins, losses, other: logs.length - wins - losses };
}

export type GameOutcome = 'win' | 'loss';

export function gameOutcome(result: string): GameOutcome | undefined {
	const label = result.trim().toLowerCase();
	if (label === 'win' || label === 'won') return 'win';
	if (label === 'loss' || label === 'lost') return 'loss';
	return undefined;
}
