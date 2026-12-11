import { App, getFrontMatterInfo, Notice, setIcon, setTooltip, TFile } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { properties } from '../deck-note-format';
import { formatGameLogDate, gameOutcome, readGameLogs, type GameLog } from '../game-log';
import type { ImageCache } from '../image-cache';
import { lifeReplayViewType } from '../life-replay';
import { gameNotePrompts } from '../tracked-game-notes';
import { toolbarIcon } from './deck-toolbar';
import { showRecapNotes } from './recap-notes';

export function showGameResult(container: HTMLElement, value: string): void {
	const result = container.createSpan({ cls: 'edh-game-result' });
	const outcome = gameOutcome(value);
	if (outcome) {
		result.addClass(`edh-game-${outcome}`);
		const icon = result.createSpan({ cls: 'edh-game-result-icon', attr: { 'aria-hidden': 'true' } });
		setIcon(icon, outcome === 'win' ? 'trophy' : 'x');
	}
	result.createSpan({ text: value });
}

export function gameTile(container: HTMLElement, log: GameLog, deckName?: string): HTMLButtonElement {
	const row = container.createEl('button', { cls: 'edh-game-row', attr: { type: 'button' } });
	const body = deckName ? row.createSpan({ cls: 'edh-gallery-game-details' }) : row;
	if (deckName) body.createEl('strong', { cls: 'edh-gallery-game-deck', text: deckName });
	const header = body.createSpan({ cls: 'edh-game-row-header' });
	header.createSpan({ text: formatGameLogDate(log.date), cls: 'edh-game-date' });
	if (!deckName) showGameResult(header, log.result || 'Unrecorded');
	if (log.opponents.length) body.createSpan({ text: log.opponents.join(', '), cls: 'edh-game-opponents' });
	if (deckName) showGameResult(row, log.result || 'Unrecorded');
	return row;
}

export class GameLogModal extends CluestoneModal {
	private clearNotes?: () => void;

	constructor(app: App, private deckName: string, private logs: GameLog[], private index: number | undefined, private images: ImageCache, private startEditing = false, private onRemoveLinkedGame?: () => void) {
		super(app);
		this.modalEl.addClass('edh-game-modal');
	}

	onOpen(): void {
		this.render();
	}

	onClose(): void {
		this.clearNotes?.();
		this.clearNotes = undefined;
		this.contentEl.empty();
	}

	private render(): void {
		const index = this.index;
		if (index === undefined) {
			this.renderHistory();
			return;
		}
		const log = this.logs[index];
		if (!log) return;
		this.clearNotes?.();
		this.setTitle(this.deckName);
		this.contentEl.empty();
		const scroll = this.contentEl.createDiv({ cls: 'edh-game-modal-scroll' });
		const heading = scroll.createDiv({ cls: 'edh-game-recap-heading' });
		const date = heading.createSpan({ text: formatGameLogDate(log.date) });
		const actions = heading.createDiv({ cls: 'edh-game-recap-actions' });
		const history = actions.createEl('button', { text: 'All games', attr: { type: 'button' } });
		history.onclick = () => {
			this.index = undefined;
			this.renderHistory(index);
		};
		const fields = properties(log.markdown);
		const trackerPath = typeof fields.tracker_history === 'string'
			? /^\[\[(.+)\]\]$/.exec(fields.tracker_history)?.[1] : undefined;
		if (trackerPath) {
			const replay = toolbarIcon(actions, 'clock', 'Replay tracker history');
			replay.onclick = () => {
				replay.disabled = true;
				void this.openReplay(trackerPath, log.file.path).catch((error: unknown) => {
					replay.disabled = false;
					new Notice(error instanceof Error ? error.message : 'Could not open tracker history.');
				});
			};
		}
		const editButton = toolbarIcon(actions, 'pencil', 'Edit game notes');
		const trash = toolbarIcon(actions, 'trash-2', log.linkedDeckPath ? 'Remove game from this deck' : 'Delete game log');
		trash.addClass('edh-game-recap-trash');
		trash.onclick = () => this.confirmDelete(log);
		const summary = scroll.createDiv({ cls: 'edh-game-recap-summary' });
		const outcome = gameOutcome(log.result);
		const result = summary.createDiv({ cls: 'edh-game-recap-result',
			attr: { 'aria-label': 'Result', ...(outcome ? { 'data-outcome': outcome } : {}) } });
		showGameResult(result, outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : log.result || 'Unrecorded');
		const opponents = summary.createDiv({ cls: 'edh-game-recap-opponents', attr: { 'aria-label': 'Opponents' } });
		setIcon(opponents.createSpan({ attr: { 'aria-hidden': 'true' } }), 'users');
		opponents.createEl('strong', { text: log.opponents.join(', ') || 'Unrecorded' });
		const metadata = scroll.createEl('dl', { cls: 'edh-game-metadata' });
		const deckNames = Array.isArray(fields.opponent_decks) ? fields.opponent_decks : [fields.opponent_decks];
		const chips = scroll.createDiv({ cls: 'edh-game-recap-decks edh-deck-tags', attr: { 'aria-label': 'Opponent decks' } });
		for (const deck of log.linkedWinnerSeat === undefined ? deckNames : []) {
			if (typeof deck !== 'string' || !deck.trim()) continue;
			const link = /^\[\[(.+?)\]\]$/.exec(deck.trim())?.[1];
			const [path, alias] = link?.split('|', 2) ?? [];
			const name = alias || path?.split('/').at(-1)?.replace(/\.md$/i, '') || deck.trim();
			chips.createSpan({ cls: 'edh-deck-tag', text: name });
		}
		metadata.before(chips);
		if (trackerPath) void this.showTrackerSummary(summary, opponents, chips, date, log, trackerPath);
		for (const [key, value] of Object.entries(fields)) {
			if (['date', 'deck', 'opponents', 'result', 'tags', 'tracker_game_id', 'opponent_decks', 'winner_deck', 'hidden_linked_decks'].includes(key)) continue;
			if (key === 'tracker_history' && trackerPath) continue;
			const items: unknown[] = Array.isArray(value) ? value : [value];
			const text = items.filter((item): item is string | boolean | number =>
				typeof item === 'string' || typeof item === 'boolean' || typeof item === 'number').join(', ');
			if (!text.trim()) continue;
			const label = key.replace(/[_-]+/g, ' ').replace(/^./, initial => initial.toUpperCase());
			metadata.createEl('dt', { text: label });
			metadata.createEl('dd', { text });
		}

		const body = log.markdown.slice(getFrontMatterInfo(log.markdown).contentStart).trim();
		const deckPath = `${log.file.parent?.parent?.path ?? ''}/Decklist.md`;
		this.clearNotes = showRecapNotes(scroll, this, this.app, log.file, deckPath, this.images, body, async (previous, draft) => {
			log.markdown = await this.app.vault.process(log.file, current => {
				const start = getFrontMatterInfo(current).contentStart;
				if (current.slice(start).trim() !== previous) throw new Error('These notes changed elsewhere. Reopen the game to see the latest version.');
				const header = current.slice(0, start);
				return header + (header && draft ? '\n' : '') + (draft ? `${draft}\n` : '');
			});
		}, { heading: '', prompts: gameNotePrompts, startEditing: this.startEditing, editButton });
		this.startEditing = false;

		const footer = this.contentEl.createDiv({ cls: 'edh-game-modal-footer' });
		this.addNavigation(footer, 'Previous', index + 1);
		const open = footer.createEl('button', {
			cls: 'edh-game-modal-open edh-toolbar-icon',
			attr: { type: 'button', 'aria-label': 'Open note' },
		});
		setIcon(open, 'external-link');
		setTooltip(open, 'Open note');
		open.onclick = () => {
			this.close();
			void this.app.workspace.openLinkText(log.file.path, '', 'tab');
		};
		this.addNavigation(footer, 'Next', index - 1);
	}

	private confirmDelete(log: GameLog): void {
		const modal = new CluestoneModal(this.app);
		const linkedDeck = log.linkedDeckPath;
		const date = formatGameLogDate(log.date);
		modal.setTitle(linkedDeck ? 'Remove linked game?' : 'Delete game log?');
		modal.contentEl.createEl('p', { text: linkedDeck
			? `Remove the ${date} game from ${this.deckName}’s record? The original game log will still be available.`
			: `Move the ${this.deckName} game log from ${date} to the trash?` });
		const controls = modal.contentEl.createDiv({ cls: 'edh-toolbar' });
		const cancel = controls.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
		cancel.onclick = () => modal.close();
		const trash = controls.createEl('button', { cls: 'mod-warning', text: linkedDeck ? 'Remove from deck' : 'Move to trash', attr: { type: 'button' } });
		trash.onclick = () => {
			trash.disabled = cancel.disabled = true;
			const remove = linkedDeck ? this.app.fileManager.processFrontMatter(log.file, (fields: Record<string, unknown>) => {
				const hidden = fields.hidden_linked_decks;
				const entries: unknown[] = Array.isArray(hidden) ? hidden : typeof hidden === 'string' ? [hidden] : [];
				fields.hidden_linked_decks = [...new Set([...entries, `[[${linkedDeck}]]`])];
			}) : this.app.fileManager.trashFile(log.file);
			void remove.then(() => {
				modal.close();
				this.close();
				if (linkedDeck) this.onRemoveLinkedGame?.();
			}).catch((error: unknown) => {
				new Notice(error instanceof Error ? error.message : 'Could not delete the game log.');
				trash.disabled = cancel.disabled = false;
			});
		};
		modal.open();
	}

	private async openReplay(path: string, source: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path.replace(/\.md$/i, '') + '.md')
			?? this.app.metadataCache.getFirstLinkpathDest(path, source);
		if (!(file instanceof TFile)) throw new Error('The tracker history note is unavailable.');
		const workspace = this.app.workspace;
		const leaf = workspace.getLeaf('tab');
		await leaf.setViewState({ type: lifeReplayViewType, state: { historyPath: file.path }, active: true });
		await workspace.revealLeaf(leaf);
		this.close();
	}

	private async showTrackerSummary(summary: HTMLElement, opponents: HTMLElement, chips: HTMLElement,
		date: HTMLElement, log: GameLog, path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path.replace(/\.md$/i, '') + '.md')
			?? this.app.metadataCache.getFirstLinkpathDest(path, log.file.path);
		if (!(file instanceof TFile)) return;
		try {
			const markdown = await this.app.vault.cachedRead(file);
			const data = /```json\s*([\s\S]+?)\r?\n```/.exec(markdown)?.[1];
			if (!data || !summary.isConnected) return;
			const archive = JSON.parse(data) as {
				round?: number; turn?: number; ownSeat?: number; seats?: { player?: string; life?: number; deck?: string }[];
			} | null;
			if (!archive) return;
			const rounds = archive.round;
			const turns = archive.turn;
			const isCount = (value: number | undefined): value is number =>
				typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
			const length = isCount(rounds) ? `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`
				: isCount(turns) ? `${turns} ${turns === 1 ? 'turn' : 'turns'}` : undefined;
			if (length) date.setText(`${formatGameLogDate(log.date)} · ${length}`);
			if (!Array.isArray(archive.seats) || !archive.seats.length
				|| archive.seats.some(seat => !seat || typeof seat.player !== 'string' || !Number.isFinite(seat.life))) return;
			const ownSeat = log.linkedWinnerSeat ?? archive.ownSeat;
			const own = ownSeat === undefined ? undefined : archive.seats[ownSeat];
			if (own) {
				const player = summary.createDiv({ cls: 'edh-game-recap-self', attr: { 'data-edh-player-color': 'blue' } });
				opponents.before(player);
				const title = player.createDiv({ cls: 'edh-game-recap-self-title' });
				setIcon(title.createSpan({ attr: { 'aria-hidden': 'true' } }), 'user');
				title.createEl('strong', { text: log.linkedWinnerSeat === undefined ? 'You' : own.player });
				player.createSpan({ cls: 'edh-game-recap-life-total', text: String(own.life), attr: { 'aria-label': `Ending life ${own.life}` } });
				summary.addClass('has-ending-life');
			}
			const otherSeats = archive.seats.filter((_, index) => index !== ownSeat);
			if (otherSeats.length) {
				opponents.empty();
				const totals = opponents.createEl('dl', { cls: 'edh-game-recap-life', attr: { 'aria-label': 'Opponents’ ending life' } });
				for (const seat of otherSeats) {
					const indicator = totals.createDiv({ attr: { 'data-edh-player-color': 'red' } });
					const title = indicator.createEl('dt');
					setIcon(title.createSpan({ attr: { 'aria-hidden': 'true' } }), 'swords');
					title.createEl('strong', { text: seat.player });
					if (typeof seat.deck === 'string' && seat.deck.trim()) {
						title.createSpan({ cls: 'edh-deck-tag', text: seat.deck });
					}
					indicator.createEl('dd', { text: String(seat.life) });
				}
			}
			if (archive.seats.every((seat, index) => index === archive.ownSeat || (typeof seat.deck === 'string' && seat.deck.trim()))) chips.remove();
		} catch { /* Older or unavailable histories can still be opened from the recap. */ }
	}

	private renderHistory(focusIndex?: number): void {
		this.clearNotes?.();
		this.clearNotes = undefined;
		this.setTitle('All games');
		this.contentEl.empty();
		const scroll = this.contentEl.createDiv({ cls: 'edh-game-modal-scroll' });
		scroll.createEl('p', { cls: 'edh-game-modal-deck', text: this.deckName });
		const grid = scroll.createDiv({ cls: 'edh-game-history-grid' });
		for (const [index, log] of this.logs.entries()) {
			const tile = gameTile(grid, log);
			tile.onclick = () => {
				this.index = index;
				this.render();
				this.contentEl.querySelector<HTMLButtonElement>('.edh-game-modal-scroll button')?.focus();
			};
			if (focusIndex === index) tile.focus();
		}
	}

	private addNavigation(footer: HTMLElement, direction: 'Previous' | 'Next', index: number): void {
		const target = this.logs[index];
		if (!target) return;
		const previous = direction === 'Previous';
		const label = formatGameLogDate(target.date);
		const cls = previous ? 'edh-game-modal-previous' : 'edh-game-modal-next';
		const button = footer.createEl('button', {
			cls, attr: { type: 'button', 'aria-label': `${direction} game, ${label}`, title: `${direction} game` },
		});
		const addArrow = () => {
			const icon = button.createSpan({ attr: { 'aria-hidden': 'true' } });
			setIcon(icon, previous ? 'arrow-left' : 'arrow-right');
		};
		if (previous) addArrow();
		button.createSpan({ text: label });
		if (!previous) addArrow();
		button.onclick = event => {
			this.index = index;
			this.render();
			if (event.detail === 0) {
				(this.contentEl.querySelector<HTMLButtonElement>(`.${cls}`)
					?? this.contentEl.querySelector<HTMLButtonElement>('.edh-game-modal-open'))?.focus();
			}
		};
	}
}

export async function openTrackedGameRecap(app: App, file: TFile, images: ImageCache, startEditing = false): Promise<void> {
	const deck = file.parent?.parent;
	if (!deck) throw new Error('The deck for this game log is unavailable.');
	const logs = await readGameLogs(app.vault, `${deck.path}/Decklist.md`);
	const index = logs.findIndex(log => log.file.path === file.path);
	if (index < 0) throw new Error('The game log is unavailable.');
	new GameLogModal(app, deck.name, logs, index, images, startEditing).open();
}
