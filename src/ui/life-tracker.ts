import { ItemView, Notice, setIcon, setTooltip, TFile, type Modal, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { openTrackedGameRecap } from './game-log-modal';
import { advanceTurn, changeCommanderDamage, changeSeatColor, newLifeGame, playerCounts, restoreLifeGame, restoreLifeSettings, rewindTurn } from '../life-game';
import { seatArtwork, seatDeck, type SeatArtworkLookup } from '../life-seat-decks';
import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import { choosePlayerCount, chooseSeatSettings, confirmEndGame, confirmLifeReset, DieRoll, showLifeSettings } from './life-dialogs';
import { installLifeMenu } from './life-menu';
import { deckToolbar, toolbarIcon } from './deck-toolbar';
import { saveTrackedGame, type GameResult } from '../tracked-game-notes';
import { counterZones } from './life-counter-zones';
import { showLifeTotal, type LifeTotal } from './life-total';
import { showPlaytestLife, type PlaytestLifeLink } from './playtest-life';
import { lifeReplayViewType, parseLifeReplay, type LifeReplay } from '../life-replay';
import { formatGameLogDate } from '../game-log';
import { decksFolder } from '../vault-folders';

export const lifeTrackerViewType = 'edh-life-tracker';

interface GameSession {
	id: string;
	deckPath: string;
	ownSeat?: number;
	started: boolean;
	logPath?: string;
}

function ownDeck(path: string | null): path is string {
	return !!path && path.startsWith(`${decksFolder}/`) && !!seatDeck(path);
}


export class LifeTracker extends ItemView {
	private settings = restoreLifeSettings(undefined);
	private game = newLifeGame();
	private session?: GameSession;
	private saving = false;
	private seatDecks: (string | null)[] = [];
	private seatArt = new Map<string, Promise<string | undefined>>();
	private clearHold?: () => void;
	private dialog?: Modal;
	private playtest?: PlaytestLifeLink;
	private playtestDisplay?: string;
	private lifeTotals: LifeTotal[] = [];
	private replay?: LifeReplay;
	private replayPath?: string;
	private replayError?: string;
	private replayIndex = 0;
	private replayLoad = 0;

	constructor(leaf: WorkspaceLeaf, private openHome: () => Promise<void>, private openOpponents: () => Promise<void>,
		private images: ImageCache, private api: Scryfall, private online: () => boolean,
		private openPlaytestSessions: () => Promise<void>, private openCluestoneHome: () => Promise<void>,
		private replayMode = false, private openLiveTracker?: () => Promise<void>) {
		super(leaf);
	}
	getViewType(): string { return this.replayMode ? lifeReplayViewType : lifeTrackerViewType; }
	getDisplayText(): string { return this.replayMode ? 'Life tracker replay' : 'Life tracker'; }
	getIcon(): string { return 'heart-pulse'; }

	getState(): Record<string, unknown> {
		if (this.replayMode) return { historyPath: this.replayPath, frame: this.replayIndex };
		const seatDecks = Array.from({ length: this.game.life.length }, (_, index) => this.seatDecks[index] ?? null);
		return { game: structuredClone(this.game), settings: { ...this.settings }, seatDecks, session: this.session && { ...this.session } };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		if (this.replayMode) {
			await this.loadReplay(state);
			await super.setState(state, result);
			return;
		}
		const savedState = state && typeof state === 'object'
			? state as { settings?: unknown; game?: unknown; seatDecks?: unknown; session?: Partial<GameSession> } : undefined;
		if (savedState?.settings !== undefined) this.settings = restoreLifeSettings(savedState.settings);
		const saved = restoreLifeGame(savedState?.game);
		if (saved) {
			this.game = saved;
			const assignments: unknown[] = Array.isArray(savedState?.seatDecks) ? savedState.seatDecks : [];
			this.seatDecks = Array.from({ length: saved.life.length }, (_, seat) => {
				const path = assignments[seat];
				return typeof path === 'string' && seatDeck(path) ? path : null;
			});
			const session = savedState?.session;
			if (typeof session?.id === 'string' && /^[a-f0-9-]{36}$/i.test(session.id)
				&& ownDeck(session.deckPath ?? null) && typeof session.started === 'boolean') {
				const ownSeat = session.ownSeat;
				this.session = {
					id: session.id, deckPath: session.deckPath!, started: session.started,
					ownSeat: typeof ownSeat === 'number' && Number.isInteger(ownSeat) && ownSeat >= 0 && ownSeat < saved.life.length
						? ownSeat : undefined,
					logPath: typeof session.logPath === 'string' ? session.logPath : undefined,
				};
			} else {
				this.session = undefined;
			}
			if (this.contentEl.hasClass('edh-life-view')) this.render();
		}
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass('edh-life-view');
		if (this.replayMode) {
			this.render();
			return;
		}
		this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
			if (leaf && leaf !== this.leaf) this.setFullscreen(false);
		}));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
			let changed = false;
			const move = (path: string | null) => {
				if (!path || (path !== oldPath && !path.startsWith(`${oldPath}/`))) return path;
				changed = true;
				this.seatArt.delete(path);
				return file.path + path.slice(oldPath.length);
			};
			this.seatDecks = this.seatDecks.map(move);
			if (this.session) {
				this.session.deckPath = move(this.session.deckPath) ?? this.session.deckPath;
				this.session.logPath = move(this.session.logPath ?? null) ?? undefined;
			}
			if (changed && this.contentEl.hasClass('edh-life-view')) {
				this.dialog?.close();
				this.render();
				this.saveGame();
			}
		}));
		this.render();
	}

	async onClose(): Promise<void> {
		this.replayLoad++;
		this.clearHold?.();
		this.clearLifeAdjustments();
		this.dialog?.close();
		this.contentEl.empty();
		this.playtest = undefined;
		this.contentEl.removeClass('edh-life-view', 'edh-life-fullscreen');
	}

	linkPlaytest(link: PlaytestLifeLink): void {
		this.dialog?.close();
		this.setFullscreen(false);
		this.playtest = link;
		this.playtestDisplay = undefined;
		this.refreshPlaytest(link);
	}

	refreshPlaytest(link: PlaytestLifeLink): void {
		if (this.playtest !== link) return;
		const session = link.session();
		const position = session?.position;
		const display = JSON.stringify([session?.deck, position?.phase, position?.life.turn]);
		if (display === this.playtestDisplay) {
			this.lifeTotals.forEach((total, seat) => total.update(position?.life.life[seat] ?? 40));
			return;
		}
		this.playtestDisplay = display;
		const active = this.contentEl.ownerDocument.activeElement;
		const label = active && this.contentEl.contains(active) ? active.getAttribute('aria-label') : null;
		this.render();
		if (label) Array.from(this.contentEl.querySelectorAll<HTMLButtonElement>('button[aria-label]'))
			.find(button => button.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
	}

	unlinkPlaytest(link: PlaytestLifeLink): void {
		if (this.playtest !== link) return;
		this.playtest = undefined;
		this.render();
	}

	private setFullscreen(enabled: boolean): void {
		this.contentEl.toggleClass('edh-life-fullscreen', enabled);
		const button = this.contentEl.querySelector<HTMLButtonElement>('.edh-life-fullscreen-toggle');
		if (!button) return;
		const label = enabled ? 'Exit fullscreen' : 'Enter fullscreen';
		button.setAttribute('aria-label', label);
		setTooltip(button, label);
		setIcon(button, enabled ? 'minimize' : 'maximize');
	}

	private clearLifeAdjustments(): void {
		for (const total of this.lifeTotals) total.clear();
		this.lifeTotals = [];
	}

	private render(): void {
		this.clearHold?.();
		this.clearLifeAdjustments();
		this.contentEl.empty();
		if (this.replayMode) {
			this.renderReplay();
			return;
		}
		const playtest = this.playtest;
		if (playtest) {
			this.lifeTotals = showPlaytestLife(this.contentEl, playtest, () => this.unlinkPlaytest(playtest));
			return;
		}
		const toolbarStatus = this.contentEl.createDiv({ cls: 'edh-life-status' });
		const status = toolbarStatus.createSpan({ attr: { role: 'status' } });
		const board = this.contentEl.createDiv({ cls: 'edh-life-board' });
		const seats = board.createDiv({ cls: 'edh-life-seats' });
		const count = this.game.life.length;
		const setup = this.session?.started === false;
		const ended = !!this.session?.logPath;
		board.toggleClass('edh-life-setup', setup);
		const playerCount = playerCounts.find(value => value === count) ?? 4;
		const getDeckArtwork: SeatArtworkLookup = (path, linked) =>
			seatArtwork(this.app, path, this.images, this.api, () => false, linked).catch(() => undefined);
		const farCount = Math.floor(count / 2);
		const far = seats.createDiv({ cls: 'edh-life-row' });
		const near = seats.createDiv({ cls: 'edh-life-row' });
		for (let seat = 0; seat < count; seat++) {
			const opposite = seat < farCount;
			this.renderSeat(opposite ? far : near, seat, opposite, setup, ended, path => {
				if (this.saving || ended) return;
				if (setup && this.session?.ownSeat === undefined && this.session) {
					this.session.ownSeat = seat;
					this.seatDecks[seat] = this.session.deckPath;
					this.render();
					this.saveGame();
					return;
				}
				const color = this.game.colors[seat];
				if (!color) return;
				this.dialog = chooseSeatSettings(this.app, board, {
					number: seat + 1, path, color, own: this.session?.ownSeat === seat, opponentsOnly: !!this.session,
				}, getDeckArtwork, (selected, selectedColor) => {
					changeSeatColor(this.game, seat, selectedColor);
					this.seatDecks[seat] = selected;
					if (selected) this.seatArt.delete(selected);
					this.render();
					this.contentEl.querySelectorAll<HTMLButtonElement>('.edh-life-seat-assignment')[seat]?.focus();
					this.saveGame();
				});
			});
		}
		const panels = Array.from(seats.querySelectorAll('.edh-life-seat'));
		const updateTurn = () => {
			const active = this.game.player;
			status.setText(`Round ${this.game.round}, Turn ${this.game.turn} · ${this.playerName(active)}`);
			for (const [seat, panel] of panels.entries()) {
				if (seat === active) panel.setAttribute('aria-current', 'true');
				else panel.removeAttribute('aria-current');
				panel.querySelector('.edh-life-player')?.setText(`${this.playerName(seat)}${seat === active ? ' · Active' : ''}`);
			}
		};
		const advance = (extra = false) => {
			for (const total of this.lifeTotals) total.clear();
			advanceTurn(this.game, extra);
			updateTurn();
			this.saveGame();
		};
		const redraw = () => {
			this.render();
			this.contentEl.querySelector<HTMLButtonElement>('.edh-life-next')?.focus();
			this.saveGame();
		};
		const choosePlayers = () => {
			if (this.saving) return;
			this.dialog = choosePlayerCount(this.app, board, playerCount, this.session?.deckPath ?? this.seatDecks.find(ownDeck), getDeckArtwork, (selected, deckPath) => {
				this.game = newLifeGame(selected, this.settings.startingLife);
				this.seatDecks = [];
				this.session = { id: crypto.randomUUID(), deckPath, started: false };
				redraw();
			}, this.openOpponents);
		};
		const clearLabel = 'Clear life tracker';
		const { toolbar, trailing } = deckToolbar(this.contentEl, {
			cluestoneHome: () => { void this.openCluestoneHome(); },
			home: () => { void this.openHome(); },
			create: choosePlayers,
			createLabel: 'New game',
			refreshLabel: clearLabel,
			refresh: () => {
				if (this.saving) return;
				this.dialog = confirmLifeReset(this.app, board, this.settings.startingLife, () => {
					this.game = newLifeGame(4, this.settings.startingLife);
					this.session = undefined;
					this.seatDecks = [];
					this.seatArt.clear();
					this.render();
					this.saveGame();
					const reset = this.contentEl.querySelector<HTMLButtonElement>(`.edh-toolbar-utilities button[aria-label="${clearLabel}"]`);
					const more = this.contentEl.querySelector<HTMLButtonElement>('.edh-compact-toolbar-more');
					(reset?.getClientRects().length ? reset : more)?.focus();
				}, true);
			},
			opponents: () => { void this.openOpponents(); },
			playtest: () => { void this.openPlaytestSessions(); },
			current: 'lifeTracker',
		});
		toolbar.append(toolbarStatus);
		const fullscreen = toolbarIcon(toolbar, 'maximize', 'Enter fullscreen');
		fullscreen.addClass('edh-life-fullscreen-toggle');
		const isFullscreen = () => this.contentEl.hasClass('edh-life-fullscreen');
		fullscreen.onclick = () => this.setFullscreen(!isFullscreen());
		fullscreen.after(trailing);
		this.setFullscreen(isFullscreen());
		this.contentEl.prepend(toolbar);
		if (setup) {
			status.setText(this.session?.ownSeat === undefined ? 'Tap a seat to claim it for Taylor.' : 'Assign opponent decks or start the game.');
			const start = toolbarStatus.createEl('button', { cls: 'mod-cta', text: 'Start game' });
			start.disabled = this.session?.ownSeat === undefined;
			start.onclick = () => {
				if (!this.session || this.session.ownSeat === undefined) return;
				const colors = this.game.colors;
				this.game = newLifeGame(playerCount, this.settings.startingLife);
				this.game.colors = colors;
				this.session.started = true;
				redraw();
			};
			return;
		}
		if (ended) {
			status.setText('Game saved');
			toolbarStatus.createEl('button', { text: 'Open game log' }).onclick = () => {
				const file = this.app.vault.getAbstractFileByPath(this.session?.logPath ?? '');
				if (file instanceof TFile) void openTrackedGameRecap(this.app, file, this.images).catch(error => this.reportSave(error));
				else new Notice('The game log is unavailable.');
			};
			return;
		}
		updateTurn();
		this.clearHold = installLifeMenu(board, seats, toolbar, () => advance(), {
			random: () => {
				this.dialog = new DieRoll(this.app, board);
				this.dialog.open();
			},
			settings: () => {
				this.dialog = showLifeSettings(this.app, board, this.settings, settings => {
					this.settings = settings;
					this.saveGame();
				});
			},
			players: choosePlayers,
			reset: () => {
				const { startingLife } = this.settings;
				this.dialog = confirmLifeReset(this.app, board, startingLife, () => {
					this.game = newLifeGame(playerCount, startingLife);
					if (this.session) this.session.id = crypto.randomUUID();
					redraw();
				});
			},
			end: () => this.endGame(board),
			extra: () => advance(true),
			rewind: () => { if (rewindTurn(this.game)) redraw(); },
		}, () => this.game.history[this.game.turn - 1] !== undefined);
	}

	private async loadReplay(state: unknown): Promise<void> {
		const load = ++this.replayLoad;
		const saved = state && typeof state === 'object' ? state as { historyPath?: unknown; frame?: unknown } : {};
		this.replayPath = typeof saved.historyPath === 'string' ? saved.historyPath : undefined;
		this.replayError = undefined;
		this.replay = undefined;
		this.seatArt.clear();
		try {
			const file = this.app.vault.getAbstractFileByPath(this.replayPath ?? '');
			if (!(file instanceof TFile)) throw new Error('The tracker history note is unavailable.');
			const replay = parseLifeReplay(await this.app.vault.cachedRead(file));
			if (load !== this.replayLoad) return;
			this.replay = replay;
			this.replayIndex = typeof saved.frame === 'number' && Number.isSafeInteger(saved.frame)
				? Math.max(0, Math.min(saved.frame, replay.frames.length - 1)) : 0;
			this.seatDecks = replay.seats.map(seat => seat.path);
		} catch (error) {
			if (load !== this.replayLoad) return;
			this.replayError = error instanceof Error ? error.message : 'Could not load tracker history.';
		}
		if (this.contentEl.hasClass('edh-life-view')) this.render();
	}

	private renderReplay(): void {
		const replay = this.replay;
		const frame = replay?.frames[this.replayIndex];
		const { toolbar, trailing } = deckToolbar(this.contentEl, {
			cluestoneHome: () => { void this.openCluestoneHome(); },
			home: () => { void this.openHome(); },
			opponents: () => { void this.openOpponents(); },
			playtest: () => { void this.openPlaytestSessions(); },
			lifeTracker: () => { void this.openLiveTracker?.(); },
		});
		trailing.remove();
		toolbar.addClass('edh-life-replay-toolbar');
		if (!replay || !frame) {
			this.contentEl.createEl('p', { text: this.replayError ?? 'Loading tracker history…', attr: { role: 'status' } });
			return;
		}
		toolbar.createEl('strong', { text: replay.date ? `Replay · ${formatGameLogDate(replay.date)}` : 'Life tracker replay' });
		toolbar.createSpan({ text: 'Read only' });
		const turn = `Round ${frame.round}, Turn ${frame.turn}`;
		const status = toolbar.createDiv({ cls: 'edh-life-status', attr: { role: 'status' } });
		if (frame.winner !== undefined) {
			setIcon(status.createSpan({ attr: { 'aria-hidden': 'true' } }), 'trophy');
			status.createSpan({ text: `End of game · ${this.playerName(frame.winner)} wins` });
		} else {
			status.setText(frame.final ? `End of game · ${turn}` : `${turn} · ${this.playerName(frame.player)}`);
		}

		this.game = {
			turn: frame.turn, round: frame.round, player: frame.player, colors: replay.colors,
			startingPlayer: frame.player, life: frame.life, damage: frame.damage ?? [], history: {},
		};
		const board = this.contentEl.createDiv({ cls: 'edh-life-board edh-life-replay-board' });
		const seats = board.createDiv({ cls: 'edh-life-seats' });
		const far = seats.createDiv({ cls: 'edh-life-row' });
		const near = seats.createDiv({ cls: 'edh-life-row' });
		for (const [seat] of frame.life.entries()) {
			const opposite = seat < Math.floor(frame.life.length / 2);
			this.renderSeat(opposite ? far : near, seat, opposite, false, true);
			const panel = (opposite ? far : near).lastElementChild;
			if (frame.winner !== undefined) {
				panel?.setAttribute('data-replay-outcome', seat === frame.winner ? 'winner' : 'other');
				if (seat === frame.winner) panel?.setAttribute('aria-label', `${this.playerName(seat)}, winner`);
			} else if (!frame.final && seat === frame.player) {
				panel?.setAttribute('aria-current', 'true');
			}
		}

		const navigation = board.createDiv({ cls: 'edh-life-replay-nav', attr: { role: 'group', 'aria-label': 'Turn navigation' } });
		for (const { step, label, icon } of [
			{ step: -1, label: 'Previous turn', icon: 'chevron-left' },
			{ step: 1, label: 'Next turn', icon: 'chevron-right' },
		]) {
			const button = toolbarIcon(navigation, icon, label);
			const index = this.replayIndex + step;
			button.disabled = !replay.frames[index];
			button.onclick = () => {
				if (!replay.frames[index]) return;
				this.replayIndex = index;
				this.render();
				const group = this.contentEl.querySelector('.edh-life-replay-nav');
				const target = group?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]:enabled`)
					?? group?.querySelector<HTMLButtonElement>('button:enabled');
				target?.focus({ preventScroll: true });
				this.saveGame();
			};
		}
	}

	private endGame(board: HTMLElement): void {
		if (this.saving) return;
		const ownSeat = this.session?.ownSeat ?? this.seatDecks.findIndex(ownDeck);
		const deckPath = this.session?.deckPath ?? this.seatDecks[ownSeat];
		if (ownSeat < 0 || !deckPath || !ownDeck(deckPath)) {
			new Notice('Assign one of your decks to a seat before ending the game.');
			return;
		}
		const session = this.session ?? { id: crypto.randomUUID(), deckPath, ownSeat, started: true };
		const seats = this.game.life.map((life, seat) => ({
			player: this.playerName(seat), deck: seatDeck(this.seatDecks[seat] ?? '')?.name, life,
		}));
		this.dialog = confirmEndGame(this.app, board, seats, async (result: GameResult) => {
			if (this.saving) throw new Error('This game is already being saved.');
			this.session = session;
			this.saveGame();
			this.saving = true;
			board.inert = true;
			try {
				const file = await saveTrackedGame(this.app.vault, {
					id: session.id, deckPath, ownSeat, seatDecks: [...this.seatDecks],
					game: structuredClone(this.game), result,
				});
				session.logPath = file.path;
				this.saveGame();
				return file;
			} finally {
				this.saving = false;
				board.inert = false;
			}
		}, file => {
			if (this.contentEl.hasClass('edh-life-view')) this.render();
			void openTrackedGameRecap(this.app, file, this.images, true).catch(error => this.reportSave(error));
		});
	}

	private reportSave(error: unknown): void {
		new Notice(error instanceof Error ? error.message : 'Could not open the saved game log.');
	}

	private saveGame(): void {
		void this.app.workspace.requestSaveLayout();
	}

	private playerName(seat: number): string {
		return this.replay?.seats[seat]?.player ?? seatDeck(this.seatDecks[seat] ?? '')?.player ?? `Player ${seat + 1}`;
	}

	private renderSeat(
		board: HTMLElement, seat: number, opposite: boolean, setup: boolean, ended: boolean, chooseDeck?: (path: string | null) => void,
	): void {
		const path = this.seatDecks[seat] ?? null;
		const deck = path ? seatDeck(path) : undefined;
		const player = this.playerName(seat);
		const deckName = this.replay?.seats[seat]?.deck ?? deck?.name;
		const panel = board.createDiv({
			cls: 'edh-life-seat',
			attr: { role: 'group', 'aria-label': player, 'data-edh-player-color': this.game.colors[seat] ?? '' },
		});
		const face = panel.createDiv({ cls: opposite ? 'edh-life-face edh-life-face-opposite' : 'edh-life-face' });
		const assignment = face.createEl('button', {
			cls: 'edh-life-seat-assignment', attr: { type: 'button', 'aria-haspopup': 'dialog',
				'aria-label': `Seat ${seat + 1} settings${deck ? `, ${player} · ${deck.name}` : ''}` },
		});
		assignment.createSpan({ text: player, cls: 'edh-life-player' });
		if (deckName) {
			assignment.createSpan({ text: deckName, cls: 'edh-life-seat-deck', attr: { title: deckName } });
		}
		assignment.disabled = ended;
		assignment.onclick = event => { event.stopPropagation(); chooseDeck?.(path); };
		if (setup && !assignment.disabled) face.onclick = () => chooseDeck?.(path);
		if (path) {
			let artwork = this.seatArt.get(path);
			if (!artwork) {
				artwork = seatArtwork(this.app, path, this.images, this.api, this.online).catch(() => undefined);
				this.seatArt.set(path, artwork);
			}
			void artwork.then(src => {
				if (!src || !face.isConnected) return;
				const art = face.createEl('img', { cls: 'edh-life-seat-art', attr: { alt: '' } });
				art.onerror = () => art.remove();
				art.src = src;
				face.prepend(art);
			});
		}
		if (setup) return;
		const total = showLifeTotal(face, this.game.life[seat] ?? this.settings.startingLife, player, !ended);
		this.lifeTotals[seat] = total;
		if (!ended) counterZones(face, `${player} life`, amount => {
			const value = (this.game.life[seat] ?? this.settings.startingLife) + amount;
			if (!Number.isSafeInteger(value)) return;
			this.game.life[seat] = value;
			total.update(value);
			this.saveGame();
		}, true);

		const damage = face.createDiv({ cls: 'edh-life-damage-area' })
			.createDiv({ cls: 'edh-life-damage', attr: { role: 'group', 'aria-label': `${player} commander damage` } });
		const received = this.game.damage[seat];
		if (!received) return;
		damage.setCssProps({ '--edh-life-damage-count': String(received.length - 1) });
		for (const [opponent, amount] of received.entries()) {
			if (opponent === seat) continue;
			const source = this.playerName(opponent);
			const label = `Commander damage from ${source}`;
			const color = this.game.colors[opponent] ?? '';
			const button = damage.createEl('button', {
				attr: { type: 'button', 'aria-expanded': 'false', 'data-edh-player-color': color },
			});
			button.disabled = ended;
			const showValue = (value: number) => {
				button.setText(String(value));
				button.setAttribute('aria-label', `${label}, ${value}`);
			};
			showValue(amount);
			button.onclick = () => {
				const editor = panel.createDiv({
					cls: `${face.className} edh-life-damage-editor`,
					attr: { role: 'group', 'aria-label': label, 'data-edh-player-color': color },
				});
				editor.createSpan({ cls: 'edh-life-player', text: `${source} commander damage` });
				const score = editor.createEl('output', { cls: 'edh-life-score', text: String(received[opponent] ?? 0),
					attr: { 'aria-label': label } });
				counterZones(editor, label, delta => {
					if (!changeCommanderDamage(this.game, seat, opponent, delta, this.settings.syncCommanderDamage)) return;
					const value = received[opponent] ?? 0;
					score.setText(String(value));
					showValue(value);
					total.update(this.game.life[seat] ?? this.settings.startingLife);
					this.saveGame();
				}, true);
				const done = editor.createEl('button', {
					cls: 'edh-life-damage-done', attr: { type: 'button', 'aria-label': 'Close commander damage' },
				});
				setIcon(done, 'x');
				setTooltip(done, 'Close commander damage');
				const close = () => {
					editor.remove();
					face.inert = false;
					button.setAttribute('aria-expanded', 'false');
					button.focus();
				};
				done.onclick = close;
				editor.onkeydown = event => {
					if (event.key !== 'Escape') return;
					event.preventDefault();
					event.stopPropagation();
					close();
				};
				button.setAttribute('aria-expanded', 'true');
				face.inert = true;
				done.focus();
			};
		}
	}
}
