import { registerCardFlipShortcut } from './card-flip';
import { compactBattlefieldCards, organizeBattlefield } from './goldfish-organize';
import { aggressionLevel } from '../goldfish-aggression';
import { ItemView, Menu, Notice, setIcon, setTooltip, type TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type { Deck, Printing } from '../decks';
import {
	addDeckTokenTemplates, bottomCount, bottomGoldfishCard, canMoveGoldfishCard, createGoldfishToken, goldfishZoneNames, goldfishZones, keepGoldfishHand, moveGoldfishCard, mulligan, newGoldfish, nextGoldfishTurn, shuffle,
	type GoldfishCard, type GoldfishChip, type GoldfishPosition, type GoldfishSession, type GoldfishZone,
} from '../goldfish';
import { combatCardStats, growGoldfishCombatBoard } from '../goldfish-combat';
import { attackerLabel, blockerLabel, showGoldfishCombat } from './goldfish-combat-modal';
import { rollGoldfishCounterspell, rollGoldfishRemoval } from '../goldfish-removal';
import { createGoldfishNote, readGoldfishRecord, saveGoldfish } from '../goldfish-notes';
import { seatDeck, seatDeckFiles } from '../life-seat-decks';
import { lookAtLibraryTop } from './goldfish-library-top';
import { showGoldfishPileSearch } from './goldfish-pile-search';
import { showFinishedGoldfish } from './goldfish-finished-session';
import { showGoldfishSessions } from './goldfish-sessions';
import type { ImageCache } from '../image-cache';
import { showDeckCover } from './deck-cover';
import { colorIdentitySymbols } from './mana-symbols';
import { addToolbarOverflow, deckToolbar, toolbarIcon, type DeckNavigation } from './deck-toolbar';
import { LifeTracker, lifeTrackerViewType } from './life-tracker';
import type { PlaytestLifeLink } from './playtest-life';
import { CluestoneModal } from './cluestone-modal';
import { editBattlefieldCounters, showBattlefieldCounters } from './goldfish-counters';
import { goldfishRoomDoors } from './goldfish-rooms';
import { battlefieldChipPoint, editGoldfishChip, showGoldfishChips, type ChipActions } from './goldfish-chips';
import { enableGoldfishTouchMenu } from './goldfish-touch-menu';
import { battlefieldAttachmentLayout, canAttachTo } from './goldfish-attachments';
import { installCardMarquee } from './card-marquee';
import { battlefieldCardPoint, addGoldfishFlipControl, animateGoldfishFlip, animateLibraryShuffle, goldfishCardButton, positionBattlefieldCard, enableGoldfishDrag, syncGoldfishCards } from './goldfish-board';

function action(parent: HTMLElement, text: string, run: () => void, disabled = false): HTMLButtonElement {
	const button = parent.createEl('button', { text, attr: { type: 'button' } });
	button.disabled = disabled;
	button.onclick = run;
	return button;
}

export const goldfishViewType = 'cluestone-goldfish';

export class GoldfishView extends ItemView {
	private file?: TFile;
	private session?: GoldfishSession;
	private busy = false;
	private active = false;
	private pile?: GoldfishZone | 'tokens';
	private pileQueries: Partial<Record<GoldfishZone | 'tokens', string>> = {};
	private pileSearch?: ReturnType<typeof showGoldfishPileSearch>;
	private menu?: Menu;
	private cancelAttachmentTarget?: () => void;
	private deckPath = '';
	private selectedBattlefield = new Set<string>();
	private selectingAttackers = false;
	private combatModal?: CluestoneModal;
	private sessionDeck?: Deck;
	private linkedTracker?: LifeTracker;
	private stopSessionMasonry?: () => void;
	private linkingTracker = false;
	private readonly lifeLink: PlaytestLifeLink = {
		session: () => this.session,
		changeLife: (seat, delta) => this.changeLife(seat, delta),
		nextTurn: () => this.nextTurn(),
	};

	constructor(leaf: WorkspaceLeaf, private loadDeck: (path: string) => Promise<Deck | undefined>, private images: ImageCache,
		private destinations: Pick<DeckNavigation, 'home' | 'opponents' | 'lifeTracker' | 'cluestoneHome'>,
		private showDeck: (deckPath: string, reveal?: boolean) => Promise<void>,
		private readDeckTokens: (deckPath: string) => Promise<Deck['tokens']>) {
		super(leaf);
	}

	getViewType(): string { return goldfishViewType; }
	getDisplayText(): string { return 'Playtest'; }
	getIcon(): string { return 'fish'; }

	getState(): Record<string, unknown> {
		return { deckPath: this.deckPath };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const saved = state as { deckPath?: string } | null;
		this.deckPath = typeof saved?.deckPath === 'string' ? saved.deckPath : '';
		await super.setState(state, result);
		this.renderSessions();
	}

	async onOpen(): Promise<void> {
		this.active = true;
		this.contentEl.addClass('edh-goldfish-view');
		this.registerDomEvent(this.contentEl, 'keydown', event => {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing
				|| !this.pile || this.cancelAttachmentTarget) return;
			event.preventDefault();
			event.stopPropagation();
			this.closePileDrawer();
		}, { capture: true });
	}

	private closePileDrawer(): void {
		const pile = this.pile;
		if (!pile) return;
		this.pile = undefined;
		this.render();
		const opener = pile === 'tokens' ? '.edh-goldfish-mat' : `.edh-goldfish-pile[data-goldfish-zone="${pile}"] > button`;
		this.contentEl.querySelector<HTMLElement>(opener)?.focus({ preventScroll: true });
	}

	async onClose(): Promise<void> {
		this.cancelAttachmentTarget?.();
		this.active = false;
		this.combatModal?.close();
		this.stopSessionMasonry?.();
		this.stopSessionMasonry = undefined;
		this.selectingAttackers = false;
		this.linkedTracker?.unlinkPlaytest(this.lifeLink);
		this.linkedTracker = undefined;
		this.menu?.close();
		this.contentEl.empty();
	}

	private async perform(work: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.contentEl.setAttribute('aria-busy', 'true');
		try {
			await work();
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not save the goldfish session.');
		} finally {
			this.busy = false;
			this.contentEl.removeAttribute('aria-busy');
		}
	}

	showSessions(): void {
		if (this.active && !this.busy && this.session) this.renderSessions();
	}

	private renderSessions(): void {
		this.file = undefined;
		this.session = undefined;
		this.sessionDeck = undefined;
		this.pileSearch = undefined;
		this.linkedTracker?.refreshPlaytest(this.lifeLink);
		this.pile = undefined;
		this.pileQueries = {};
		this.selectedBattlefield.clear();
		this.selectingAttackers = false;
		this.combatModal?.close();
		this.stopSessionMasonry?.();
		this.stopSessionMasonry = undefined;
		this.contentEl.empty();
		this.createToolbar();
		this.stopSessionMasonry = showGoldfishSessions(this.contentEl, this.app, this.images, this.loadDeck, (deckPath, file) => {
			void this.openSavedSession(deckPath, file);
		}, deckPath => this.confirmNewGame(deckPath), (file, deckName, date) => this.confirmDeleteSession(file, deckName, date));
	}

	async openSavedSession(deckPath: string, file: TFile): Promise<void> {
		await this.perform(async () => {
			const { session, observations } = await readGoldfishRecord(this.app.vault, file);
			if (!this.active) return;
			if (session.endedAt) showFinishedGoldfish(this.app, file, deckPath, this.images, session, observations);
			else {
				const deck = await this.loadDeck(deckPath).catch(() => undefined);
				await this.openSession(deckPath, file, session, deck);
			}
		});
	}

	private confirmEndSession(): void {
		const { file, session } = this;
		if (!file || !session || session.endedAt || this.busy) return;
		const modal = new CluestoneModal(this.app);
		modal.setTitle('End playtest session?');
		modal.contentEl.createEl('p', { text: 'This saves a finished record. You can edit its notes afterward, but the game can no longer be resumed.' });
		const label = modal.contentEl.createEl('label', { cls: 'edh-goldfish-end-notes', text: 'Notes and observations' });
		const notes = label.createEl('textarea', { attr: { rows: '6', placeholder: 'What did you learn about this deck?' } });
		const footer = modal.contentEl.createDiv({ cls: 'edh-goldfish-end-footer' });
		const discard = toolbarIcon(footer, 'trash-2', 'Discard session');
		discard.addClass('edh-goldfish-end-discard');
		discard.onclick = () => {
			if (!this.active || this.file !== file || this.busy) return;
			this.confirmDeleteSession(file, session.deck, undefined, () => modal.close());
		};
		const controls = footer.createDiv({ cls: 'edh-goldfish-actions' });
		action(controls, 'Cancel', () => modal.close()).addClass('edh-goldfish-end-action');
		const confirm = action(controls, '', () => {
			if (!this.active || this.file !== file || this.busy || !this.session) return;
			const current = this.session;
			confirm.disabled = true;
			void this.perform(async () => {
				const ended = {
					...current, endedAt: new Date().toISOString(), revision: crypto.randomUUID(),
					undo: undefined, undoHistoryLength: undefined,
				};
				await saveGoldfish(this.app.vault, file, ended, current.revision, notes.value);
				modal.close();
				if (this.active) this.renderSessions();
			}).then(() => { confirm.disabled = false; });
		});
		confirm.addClass('edh-goldfish-end-action', 'mod-cta');
		setIcon(confirm.createSpan({ attr: { 'aria-hidden': 'true' } }), 'save');
		confirm.createSpan({ text: 'Save and End Session' });
		modal.open();
		notes.focus();
	}

	private confirmDeleteSession(file: TFile, deckName: string, date?: string, onDiscard?: () => void): void {
		if (this.busy) return;
		const modal = new CluestoneModal(this.app);
		modal.setTitle('Delete playtest session?');
		modal.contentEl.createEl('p', { text: `Move the ${deckName} session ${date ? `from ${date} ` : ''}to the trash?` });
		const controls = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
		action(controls, 'Cancel', () => modal.close());
		const confirm = action(controls, 'Move to trash', () => {
			confirm.disabled = true;
			void this.perform(async () => {
				await this.app.fileManager.trashFile(file);
				modal.close();
				onDiscard?.();
				if (this.active) this.renderSessions();
			}).then(() => { confirm.disabled = false; });
		});
		confirm.addClass('mod-warning');
		modal.open();
	}

	private refresh(): void {
		if (!this.active || this.busy) return;
		const { file, session } = this;
		if (!file || !session) {
			const scroll = this.contentEl.scrollTop;
			this.renderSessions();
			this.contentEl.scrollTop = scroll;
			this.contentEl.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]')?.focus({ preventScroll: true });
			return;
		}
		void this.perform(async () => {
			const { session: saved } = await readGoldfishRecord(this.app.vault, file);
			if (!this.active || this.file !== file || saved.revision === session.revision) return;
			if (saved.endedAt) {
				this.renderSessions();
				return;
			}
			this.session = saved;
			this.linkedTracker?.refreshPlaytest(this.lifeLink);
			this.render();
			this.contentEl.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]')?.focus({ preventScroll: true });
		});
	}

	private createToolbar(deckName?: string): HTMLElement {
		const { trailing, create } = deckToolbar(this.contentEl, {
			...this.destinations,
			playtest: () => this.showSessions(),
			refresh: () => this.refresh(),
			current: deckName ? undefined : 'playtest',
			lifeTracker: deckName ? () => { void this.openLinkedTracker(); } : this.destinations.lifeTracker,
			lifeTrackerLabel: deckName ? 'Link Life tracker to playtest' : undefined,
			create: deckName ? undefined : () => this.confirmNewGame(), createLabel: 'New game',
		});
		if (create) create.disabled = !seatDeckFiles(this.app.vault).own.length;
		if (!deckName) return trailing;
		trailing.before(createEl('strong', { cls: 'edh-goldfish-deck-name', text: deckName }));
		const controls = createDiv({ cls: 'edh-goldfish-actions edh-goldfish-toolbar-actions' });
		trailing.before(controls);
		return controls;
	}

	private async openLinkedTracker(reveal = true): Promise<void> {
		if (!this.session || this.linkingTracker) return;
		this.linkingTracker = true;
		try {
			const workspace = this.app.workspace;
			let leaf = workspace.getLeavesOfType(lifeTrackerViewType)[0];
			if (!leaf) {
				leaf = workspace.getLeaf('tab');
				await leaf.setViewState({ type: lifeTrackerViewType, active: reveal });
			}
			await leaf.loadIfDeferred();
			if (reveal) await workspace.revealLeaf(leaf);
			const tracker = leaf.view;
			if (!this.active || !this.session || !(tracker instanceof LifeTracker)) return;
			this.linkedTracker = tracker;
			tracker.linkPlaytest(this.lifeLink);
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not link the Life tracker.');
		} finally {
			this.linkingTracker = false;
		}
	}

	private changeLife(seat: number, delta: number): void {
		const position = this.session?.position;
		const before = position?.life.life[seat];
		if (position?.phase !== 'playing' || before === undefined || !Number.isSafeInteger(before + delta)) return;
		const label = seat === 0 ? 'You' : 'Opponent';
		this.commit(`${label} life: ${before} → ${before + delta}.`, next => { next.life.life[seat] = before + delta; });
	}

	private nextTurn(): void {
		const session = this.session;
		if (!session || session.position.phase !== 'playing' || this.busy) return;
		const { position } = session;
		if (this.selectingAttackers) {
			new Notice('Finish or cancel combat before starting the next turn.');
			return;
		}
		if (position.opponent?.pending) {
			new Notice('Finish the opponent removal before starting the next turn.');
			return;
		}
		const removal = rollGoldfishRemoval(session);
		if (removal) {
			this.commit(`Opponent targeted ${removal.targetName}. ${removal.effect}`, next => {
				if (!next.opponent) return;
				next.opponent.used++;
				next.opponent.lastCastTurn = next.life.turn;
				next.opponent.pending = removal;
			});
			return;
		}
		const top = position.zones.library[0];
		const text = top ? `Started the turn and drew ${this.cardName(top)}.` : 'Started the turn. The library was empty.';
		const simulated = structuredClone(position);
		if (simulated.opponent?.enabled) simulated.combatBoard ??= { nextId: 1, creatures: [] };
		const arrivals = growGoldfishCombatBoard(simulated);
		const joined = arrivals.length ? ` Opponent added ${arrivals.map(blockerLabel).join(', ')}.` : '';
		this.commit(text + joined, next => {
			next.combatBoard = simulated.combatBoard;
			nextGoldfishTurn(next);
		});
	}

	private confirmNewGame(preferredDeck = this.deckPath): void {
		if (this.busy) return;
		const decks = seatDeckFiles(this.app.vault).own;
		if (!decks.length) return;
		const modal = new CluestoneModal(this.app);
		modal.setTitle('Start a new playtest?');
		modal.contentEl.createEl('p', { text: 'New games start with a freshly shuffled deck. You can resume previous games from Sessions.' });
		const grid = modal.contentEl.createDiv({ cls: 'edh-playtest-deck-grid', attr: { role: 'radiogroup', 'aria-label': 'Deck' } });
		let deckPath = decks.find(deck => deck.path === preferredDeck)?.path ?? decks[0]!.path;
		for (const file of decks) {
			const tile = grid.createEl('label', { cls: 'edh-playtest-deck-tile' });
			const radio = tile.createEl('input', {
				cls: 'edh-goldfish-sr-only', type: 'radio', attr: { name: 'playtest-deck', value: file.path },
			});
			radio.checked = file.path === deckPath;
			radio.onchange = () => { if (radio.checked) deckPath = file.path; };
			const cover = tile.createSpan({ cls: 'edh-deck-cover', attr: { 'aria-hidden': 'true' } });
			setIcon(cover.createSpan(), 'layers');
			const details = tile.createSpan({ cls: 'edh-playtest-deck-details' });
			details.createEl('strong', { text: seatDeck(file.path)?.name ?? file.basename });
			void this.loadDeck(file.path).then(deck => {
				if (!deck || !tile.isConnected) return;
				showDeckCover(cover, this.app, deck, this.images);
				const colors = colorIdentitySymbols(deck.colorIdentity);
				if (!colors.length) return;
				const pips = details.createSpan({ cls: 'edh-deck-color-pips' });
				for (const color of colors) pips.createEl('img', { attr: { src: color.src, alt: color.name } });
			}).catch(() => {});
		}
		const controls = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
		action(controls, 'Cancel', () => modal.close());
		action(controls, 'New game', () => {
			modal.close();
			void this.perform(async () => {
				const deck = await this.loadDeck(deckPath);
				if (!deck?.cards.some(card => !card.commander && card.quantity > 0)) throw new Error('This deck has no cards to playtest.');
				const session = newGoldfish(deck);
				const file = await createGoldfishNote(this.app.vault, deckPath, session);
				await this.openSession(deckPath, file, session, deck);
			});
		}).addClass('mod-cta');
		modal.open();
	}

	private async openSession(deckPath: string, file: TFile, session: GoldfishSession, deck?: Deck): Promise<void> {
		if (!this.active) return;
		this.deckPath = deckPath;
		this.pile = undefined;
		this.pileQueries = {};
		this.selectedBattlefield.clear();
		this.selectingAttackers = false;
		this.combatModal?.close();
		this.file = file;
		this.session = session;
		this.sessionDeck = deck;
		this.linkedTracker?.refreshPlaytest(this.lifeLink);
		this.contentEl.scrollTop = 0;
		this.render();
		await Promise.all([this.openLinkedTracker(false), this.showDeck(deckPath)]);
	}

	private commit(text: string | undefined, change: (position: GoldfishPosition) => void, afterSave?: () => void): void {
		this.saveChange(session => {
			const position = structuredClone(session.position);
			change(position);
			if (position.revealedLibraryCard !== position.zones.library[0]?.id) delete position.revealedLibraryCard;
			const turn = session.position.phase === 'playing' ? position.life.turn : 0;
			return {
				...session, position, undo: session.position, undoHistoryLength: session.history.length,
				history: text ? [...session.history, { turn, text }] : session.history,
			};
		}, afterSave);
	}

	private saveChange(change: (session: GoldfishSession) => GoldfishSession, afterSave?: () => void): void {
		const { file, session } = this;
		if (!file || !session || this.busy) return;
		void this.perform(async () => {
			const next = { ...change(session), revision: crypto.randomUUID() };
			await saveGoldfish(this.app.vault, file, next, session.revision);
			this.session = next;
			this.linkedTracker?.refreshPlaytest(this.lifeLink);
		}).then(() => {
			if (!this.active || this.session === session) return;
			if (!this.updatePlayingBoard(session.position) && !this.updateOpeningFaces(session.position)) this.render();
			afterSave?.();
		});
	}

	private updateOpeningFaces(previous: GoldfishPosition): boolean {
		const position = this.session?.position;
		if (!position || position.phase === 'playing' || position.phase !== previous.phase
			|| position.mulligans !== previous.mulligans || position.toBottom !== previous.toBottom) return false;
		const row = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-opening .edh-goldfish-card-row');
		if (row) this.updateOpeningCards(row, 'hand', position);
		const undo = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-undo');
		if (undo) undo.disabled = !this.session?.undo;
		return true;
	}

	private updatePlayingBoard(previous: GoldfishPosition): boolean {
		const session = this.session;
		const table = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-table');
		const position = session?.position;
		if (!table || !session || position?.phase !== 'playing' || previous.phase !== 'playing') return false;

		const undo = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-undo');
		const turn = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-turn');
		if (undo) undo.disabled = !session.undo;
		turn?.setText(`Turn ${position.life.turn}`);

		const mat = table.querySelector<HTMLElement>('.edh-goldfish-mat');
		if (mat) this.updateBattlefield(mat, position);
		this.updateOpponentRemoval(position);
		this.updateCombat(position);
		const hand = table.querySelector<HTMLElement>('.edh-goldfish-hand');
		if (hand) this.updateZone(hand, 'hand', position);
		const piles = table.querySelector<HTMLElement>('.edh-goldfish-piles');
		if (piles) this.updatePiles(piles, position, previous);
		if (this.pile === 'tokens') {
			this.pileSearch?.update(this.tokenTemplates(session), session.printings);
		} else if (this.pile && this.pileSearch) {
			this.pileSearch.update(position.zones[this.pile], session.printings);
		} else if (this.pile) {
			const section = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-pile-browser > .edh-goldfish-zone');
			if (section) this.updateZone(section, this.pile, position);
		}
		return true;
	}

	private move(zone: GoldfishZone, card: GoldfishCard, target: GoldfishZone, bottom = false, point?: { x: number; y: number },
		unlockedRoomDoors?: number, castToGraveyard = false): void {
		if (this.busy) return;
		const group = zone !== 'battlefield' ? [card] : target === 'battlefield'
			? this.battlefieldMovementGroup(card) : this.battlefieldGroup(card);
		if (group.some(item => !canMoveGoldfishCard(item, target))) {
			new Notice(`Tokens can’t move to the ${goldfishZoneNames[target].toLowerCase()}.`);
			return;
		}
		if (group.length > 1) {
			this.moveBattlefieldGroup(group, card, target, bottom, point);
			return;
		}
		if (zone === target) {
			if (target === 'battlefield' && point) this.editCard(card, current => {
				Object.assign(current, point);
				delete current.attachedTo;
			});
			return;
		}
		const doors = target === 'battlefield' ? goldfishRoomDoors(this.session?.printings[card.print]) : undefined;
		if (doors && unlockedRoomDoors === undefined) {
			const file = this.file;
			const modal = new CluestoneModal(this.app);
			modal.setTitle('Choose which doors enter unlocked');
			const controls = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
			const choose = (unlocked: number) => {
				modal.close();
				if (this.active && this.file === file && this.session?.position.zones[zone].some(item => item.id === card.id)) {
					this.move(zone, card, target, bottom, point, unlocked);
				}
			};
			action(controls, doors[0], () => choose(1));
			action(controls, doors[1], () => choose(2));
			const bothLocked = action(controls, 'Both locked', () => choose(0));
			action(controls, 'Cancel', () => modal.close());
			bothLocked.addClass('mod-cta');
			modal.open();
			bothLocked.focus();
			return;
		}
		const name = this.cardName(card);
		const session = this.session;
		const casting = castToGraveyard || (target === 'battlefield' && (zone === 'hand' || zone === 'command'));
		const destination = target === 'library' ? `${bottom ? 'bottom' : 'top'} of the library` : goldfishZoneNames[target].toLowerCase();
		const text = castToGraveyard ? `Cast ${name}.` : target === 'battlefield' ? `Played ${name}.`
			: target === 'exile' ? `${name} exiled.`
			: zone === 'library' && target === 'hand' && this.session?.position.zones.library[0]?.id === card.id ? `Drew ${name}.`
			: `${name} sent to the ${destination}.`;
		const applyMove = (position: GoldfishPosition, result: GoldfishZone) => {
			const current = position.zones[zone].find(item => item.id === card.id);
			if (!current) return;
			if (zone === 'battlefield') this.preserveAttachmentPositions(position.zones.battlefield);
			moveGoldfishCard(position, zone, current, result, bottom);
			if (result === 'battlefield') {
				const { battlefield } = position.zones;
				const moved = battlefield[battlefield.length - 1];
				if (!moved) return;
				if (point) Object.assign(moved, point);
				if (unlockedRoomDoors !== undefined) moved.unlockedRoomDoors = unlockedRoomDoors;
			}
		};
		if (!casting || session?.position.phase !== 'playing' || !rollGoldfishCounterspell(session, card, zone === 'command')) {
			this.commit(text, position => applyMove(position, target));
			return;
		}
		const modal = new CluestoneModal(this.app);
		modal.setTitle('Opponent casts a counterspell');
		modal.contentEl.createEl('p', { text: `The opponent tries to counter ${name}. Choose whether the counterspell succeeds.` });
		const controls = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
		const finish = (countered: boolean, counteredDestination: GoldfishZone = 'graveyard') => {
			modal.close();
			if (!this.active || this.busy || this.session !== session) return;
			this.commit(countered ? `Opponent countered ${name}.` : `${text} The opponent’s counterspell failed.`, position => {
				const current = position.zones[zone].find(item => item.id === card.id);
				if (!current || !position.opponent) return;
				position.opponent.used++;
				position.opponent.countersUsed = (position.opponent.countersUsed ?? 0) + 1;
				position.opponent.lastCastTurn = position.life.turn;
				applyMove(position, countered ? counteredDestination : target);
			});
		};
		action(controls, 'Send to graveyard', () => finish(true));
		if (zone === 'command') action(controls, 'Return to command zone', () => finish(true, 'command'));
		action(controls, 'Resolve my spell', () => finish(false));
		modal.open();
	}

	private battlefieldGroup(card: GoldfishCard): GoldfishCard[] {
		if (this.selectingAttackers || !this.selectedBattlefield.has(card.id)) return [card];
		return this.session?.position.zones.battlefield.filter(item => this.selectedBattlefield.has(item.id)) ?? [card];
	}

	private battlefieldMovementGroup(card: GoldfishCard): GoldfishCard[] {
		const selected = this.battlefieldGroup(card);
		const groupIds = new Set(selected.flatMap(item => item.groupId ? [item.groupId] : []));
		if (!groupIds.size) return selected;
		const ids = new Set(selected.map(item => item.id));
		return this.session?.position.zones.battlefield.filter(item => ids.has(item.id)
			|| (item.groupId && groupIds.has(item.groupId))) ?? selected;
	}

	private moveBattlefieldGroup(group: GoldfishCard[], anchor: GoldfishCard, target: GoldfishZone,
		bottom: boolean, point?: { x: number; y: number }): void {
		if (target === 'battlefield' && !point) return;
		const ids = new Set(group.map(card => card.id));
		const destination = target === 'library' ? `${bottom ? 'bottom' : 'top'} of the library` : goldfishZoneNames[target].toLowerCase();
		this.commit(target === 'battlefield' ? undefined : `${group.map(card => this.cardName(card)).join(', ')} sent to the ${destination}.`, position => {
			const battlefield = position.zones.battlefield;
			this.preserveAttachmentPositions(battlefield);
			const moving = battlefield.flatMap((card, index) => ids.has(card.id) ? [{ card, ...battlefieldCardPoint(card, index) }] : []);
			if (target === 'battlefield' && point) {
				const origin = moving.find(({ card }) => card.id === anchor.id);
				if (!origin) return;
				const dx = Math.max(-Math.min(...moving.map(card => card.x)), Math.min(1 - Math.max(...moving.map(card => card.x)), point.x - origin.x));
				const dy = Math.max(-Math.min(...moving.map(card => card.y)), Math.min(1 - Math.max(...moving.map(card => card.y)), point.y - origin.y));
				for (const { card, x, y } of moving) {
					if (card.attachedTo && ids.has(card.attachedTo)) continue;
					delete card.attachedTo;
					Object.assign(card, { x: x + dx, y: y + dy });
				}
				return;
			}
			// Keep the positions of cards that will stay on the battlefield when indices shift.
			battlefield.forEach((card, index) => {
				if (!ids.has(card.id)) Object.assign(card, battlefieldCardPoint(card, index));
			});
			if (target === 'library' && !bottom) moving.reverse();
			for (const { card } of moving) moveGoldfishCard(position, 'battlefield', card, target, bottom);
		});
	}

	private cardName(card: GoldfishCard): string {
		return card.faceDown ? 'a face-down card' : this.session?.printings[card.print]?.name ?? 'card';
	}

	private render(): void {
		this.cancelAttachmentTarget?.();
		const session = this.session;
		if (!session) return;
		const { position } = session;
		const scroll = this.contentEl.scrollTop;
		const pileSearchScroll = this.contentEl.querySelector('.edh-goldfish-pile-search-grid')?.scrollTop;
		const active = this.contentEl.ownerDocument.activeElement;
		const focusedCard = active && this.contentEl.contains(active) ? active.getAttribute('data-goldfish-card') : null;
		this.pileSearch = undefined;
		this.contentEl.empty();
		const toolbar = this.createToolbar(session.deck);
		if (position.phase === 'playing') {
			toolbar.createEl('strong', { cls: 'edh-goldfish-turn', text: `Turn ${position.life.turn}` });
			const opponent = toolbarIcon(toolbar, 'swords', 'Simulate opponent');
			opponent.addClass('edh-goldfish-opponent-toggle');
			addToolbarOverflow(opponent, 'swords');
			opponent.onclick = () => this.commit(undefined, next => {
				next.opponent = { ...next.opponent, used: next.opponent?.used ?? 0, enabled: !next.opponent?.enabled };
			});
		}
		if (this.file) {
			const stop = toolbarIcon(toolbar, 'square', 'End session');
			stop.addClass('edh-goldfish-stop');
			addToolbarOverflow(stop, 'square');
			stop.onclick = () => this.confirmEndSession();
		}
		const refresh = this.contentEl.querySelector<HTMLButtonElement>('.edh-toolbar-utilities > button[aria-label="Refresh"]');
		if (refresh) toolbar.append(refresh);
		const undo = toolbarIcon(toolbar, 'undo-2', 'Undo');
		undo.addClass('edh-goldfish-undo');
		addToolbarOverflow(undo, 'undo-2');
		undo.disabled = !session.undo;
		undo.onclick = () => this.saveChange(current => current.undo
			? { ...current, position: current.undo, history: current.history.slice(0, current.undoHistoryLength ?? -1), undo: undefined, undoHistoryLength: undefined } : current);
		if (position.phase === 'playing') {
			const nextTurn = toolbarIcon(toolbar, 'arrow-right', 'Next turn · Untap and draw');
			nextTurn.addClass('mod-cta', 'edh-goldfish-next-turn');
			nextTurn.onclick = () => this.nextTurn();
		} else this.showOpening(toolbar, position);

		if (position.phase === 'playing') {
			this.contentEl.createDiv({ cls: 'edh-goldfish-removal', attr: { role: 'region', 'aria-label': 'Opponent removal' } });
			this.updateOpponentRemoval(position);
			this.contentEl.createDiv({ cls: 'edh-goldfish-combat', attr: { 'aria-label': 'Opponent battlefield' } });
			const table = this.contentEl.createDiv({ cls: 'edh-goldfish-table' });
			this.showBattlefield(table, position);
			this.updateCombat(position);
			const lower = table.createDiv({ cls: 'edh-goldfish-lower' });
			this.showZone(lower, 'hand', position);
			this.showPiles(lower, position);
			const pile = this.pile;
			table.toggleClass('is-pile-drawer-open', !!pile);
			if (pile && pile !== 'command') {
				const cards = pile === 'tokens' ? this.tokenTemplates(session) : position.zones[pile];
				this.pileSearch = showGoldfishPileSearch(table, pile, cards, session.printings, this.pileQueries[pile] ?? '',
					value => { this.pileQueries[pile] = value; }, () => this.closePileDrawer(),
					(grid, card) => pile === 'tokens' ? this.showTokenTemplate(grid, card) : this.showCard(grid, pile, card),
					pile === 'tokens' ? name => this.createToken(name) : undefined);
				if (active?.matches('.edh-goldfish-pile-search-header input')) this.pileSearch.input.focus({ preventScroll: true });
				const grid = table.querySelector('.edh-goldfish-pile-search-grid');
				if (grid && pileSearchScroll !== undefined) grid.scrollTop = pileSearchScroll;
			} else if (pile === 'command') {
				const browser = this.contentEl.createDiv({ cls: 'edh-goldfish-pile-browser' });
				this.showZone(browser, pile, position);
			}
		} else {
			this.showOpeningHand(session);
		}
		if (focusedCard) {
			Array.from(this.contentEl.querySelectorAll<HTMLButtonElement>('[data-goldfish-card]'))
				.find(button => button.dataset.goldfishCard === focusedCard)?.focus({ preventScroll: true });
		}
		this.contentEl.scrollTop = scroll;
	}

	private showOpeningHand(session: GoldfishSession): void {
		const stage = this.contentEl.createDiv({ cls: 'edh-goldfish-opening' });
		const info = stage.createDiv({ cls: 'edh-goldfish-opening-deck' });
		const deck = this.sessionDeck;
		if (deck) {
			const cover = info.createDiv({ cls: 'edh-deck-cover edh-goldfish-opening-cover', attr: { 'aria-hidden': 'true' } });
			setIcon(cover.createSpan(), 'layers');
			showDeckCover(cover, this.app, deck, this.images);
		}
		const title = info.createDiv({ cls: 'edh-goldfish-opening-title' });
		title.createEl('h2', { text: session.deck });
		const colors = colorIdentitySymbols(deck?.colorIdentity);
		if (colors.length) {
			const pips = title.createDiv({ cls: 'edh-deck-color-pips' });
			for (const color of colors) pips.createEl('img', { attr: { src: color.src, alt: color.name } });
		}
		this.showZone(stage, 'hand', session.position);
	}

	private showOpening(toolbar: HTMLElement, position: GoldfishPosition): void {
		if (position.phase === 'bottom') {
			toolbar.createSpan({ text: `Select ${position.toBottom} from your hand to put on the bottom` });
			return;
		}
		const count = bottomCount(position);
		action(toolbar, count ? `Keep and bottom ${count}` : 'Keep hand', () => {
			this.commit(count ? `Kept the draw and will bottom ${count}.` : 'Kept the opening hand.', keepGoldfishHand);
		}).addClass('mod-cta');
		action(toolbar, position.mulligans ? 'Mulligan' : 'Free mulligan',
			() => this.commit(`Mulligan ${position.mulligans + 1}${position.mulligans === 0 ? ' (free)' : ''}. Shuffled and drew a new hand.`, mulligan));
	}

	private tokenTemplates(session: GoldfishSession): GoldfishCard[] {
		return session.tokens.map(print => ({ id: `token-template-${print}`, print, token: true }));
	}

	private showTokenTemplate(grid: HTMLElement, card: GoldfishCard): HTMLButtonElement | undefined {
		const printing = this.session?.printings[card.print];
		if (!printing) return;
		const button = goldfishCardButton(grid, card, printing, this.images, false,
			() => this.createToken(card.print));
		enableGoldfishDrag(this.contentEl, button, (target, point) => {
			if (target === 'battlefield') this.createToken(card.print, point);
			else new Notice('Drop tokens on the battlefield to create them.');
		});
		return button;
	}

	private createToken(token: number | string, point?: { x: number; y: number }): void {
		if (this.session?.position.phase === 'playing') this.saveChange(session => createGoldfishToken(session, token, point));
	}

	private openTokenPicker(): void {
		const { file, session, deckPath } = this;
		if (this.busy || session?.position.phase !== 'playing') return;
		void this.perform(async () => {
			let tokens: Deck['tokens'];
			try {
				tokens = await this.readDeckTokens(deckPath);
			} catch {
				if (this.active && this.file === file) new Notice('Could not read the deck’s Tokens list. Showing saved tokens.');
			}
			if (!this.active || this.file !== file || this.session !== session) return;
			this.session = addDeckTokenTemplates(session, { tokens });
			this.pile = 'tokens';
			this.render();
			this.pileSearch?.input.focus();
		});
	}

	private updateOpponentRemoval(position: GoldfishPosition): void {
		const opponent = position.opponent;
		const pending = opponent?.pending;
		const toggle = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-opponent-toggle');
		toggle?.setAttribute('aria-pressed', String(!!opponent?.enabled));
		const nextTurn = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-next-turn');
		if (nextTurn) nextTurn.disabled = !!pending;
		const panel = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-removal');
		if (!panel) return;
		panel.hidden = !pending;
		if (!pending) {
			panel.empty();
			delete panel.dataset.target;
			return;
		}
		if (panel.dataset.target === pending.targetId) return;
		panel.dataset.target = pending.targetId;
		const announcement = panel.createDiv({ attr: { role: 'status' } });
		announcement.createEl('strong', { text: `Opponent targets ${pending.targetName}` });
		announcement.createDiv({ text: pending.effect });
		announcement.createDiv({ text: 'Play any response and make any resulting moves on the board.' });
		const controls = panel.createDiv({ cls: 'edh-goldfish-actions' });
		const finish = (outcome: string) => this.commit(outcome, next => {
			if (next.opponent) delete next.opponent.pending;
		});
		action(controls, 'Countered', () => finish('Opponent removal was countered.'));
		action(controls, 'Mark resolved', () => finish('Finished resolving opponent removal.'));
	}

	private updateCombat(position: GoldfishPosition): void {
		const panel = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-combat');
		if (!panel) return;
		const enabled = !!position.opponent?.enabled;
		if (!enabled) this.selectingAttackers = false;
		const selecting = this.selectingAttackers;
		panel.hidden = !enabled;
		const next = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-next-turn');
		if (next) next.disabled = selecting || !!position.opponent?.pending;
		this.contentEl.querySelector('.edh-goldfish-mat')?.toggleClass('is-selecting-attackers', selecting);

		const restoreSliderFocus = panel.querySelector('.edh-goldfish-aggression input') === panel.ownerDocument.activeElement;
		panel.empty();
		if (!enabled) return;
		const header = panel.createDiv({ cls: 'edh-goldfish-combat-header' });
		header.createEl('strong', { text: `Opponent battlefield · ${position.life.life[1]} life` });
		const combat = header.createEl('button', { text: 'Combat', cls: 'edh-goldfish-combat-toggle',
			attr: { type: 'button', 'aria-pressed': String(selecting) } });
		combat.disabled = !!position.opponent?.pending;
		combat.onclick = () => {
			const current = this.session?.position;
			if (this.busy || !current?.opponent?.enabled || current.opponent.pending) return;
			this.selectingAttackers = !this.selectingAttackers;
			this.updateCombat(current);
			panel.querySelector<HTMLButtonElement>('.edh-goldfish-combat-toggle')?.focus({ preventScroll: true });
		};
		const label = header.createEl('label', { cls: 'edh-goldfish-aggression' });
		label.createSpan({ text: 'Aggression' });
		const level = aggressionLevel(position.opponent?.aggression);
		const slider = label.createEl('input', { type: 'range', value: String(level), attr: { min: '1', max: '5', step: '1', 'aria-label': 'Opponent aggression' } });
		const value = label.createEl('output', { text: String(level) });
		slider.oninput = () => value.setText(slider.value);
		slider.onchange = () => {
			const nextLevel = aggressionLevel(slider.valueAsNumber);
			if (this.busy || nextLevel === level) return;
			this.commit(undefined, next => {
				if (next.opponent) next.opponent.aggression = nextLevel;
			});
		};
		if (restoreSliderFocus) slider.focus({ preventScroll: true });
		if (selecting) {
			header.createSpan({ text: 'Select attackers on the battlefield and tap them manually.' });
			const actions = header.createDiv({ cls: 'edh-goldfish-actions' });
			action(actions, 'Cancel', () => {
				this.selectingAttackers = false;
				this.updateCombat(position);
			}).addClass('edh-goldfish-combat-cancel');
			action(actions, 'Declare attackers', () => this.declareCombat(), !this.selectedBattlefield.size)
				.addClass('mod-cta', 'edh-goldfish-declare-attackers');
		}
		const creatures = position.combatBoard?.creatures ?? [];
		if (!creatures.length) {
			panel.createDiv({ text: 'No opposing creatures' });
			return;
		}
		const row = panel.createDiv({ cls: 'edh-goldfish-opponent-creatures' });
		for (const creature of creatures) {
			const tile = row.createDiv({ cls: 'edh-goldfish-opponent-creature' });
			tile.createSpan({ cls: 'edh-goldfish-creature-number', text: `#${creature.id}` });
			tile.createEl('strong', { text: creature.type });
			tile.createSpan({ text: `${creature.power}/${creature.toughness}` });
			const remove = toolbarIcon(tile, 'x', `Remove ${blockerLabel(creature)}`);
			remove.onclick = () => this.commit(`Removed opposing ${blockerLabel(creature)}.`, next => {
				if (next.combatBoard) next.combatBoard.creatures = next.combatBoard.creatures.filter(card => card.id !== creature.id);
			});
		}
	}

	private updateDeclareAttackers(): void {
		const declare = this.contentEl.querySelector<HTMLButtonElement>('.edh-goldfish-declare-attackers');
		if (declare) declare.disabled = !this.selectedBattlefield.size;
	}

	private toggleAttackerSelection(button: HTMLButtonElement, id: string): void {
		if (!this.selectedBattlefield.delete(id)) this.selectedBattlefield.add(id);
		const selected = this.selectedBattlefield.has(id);
		button.toggleClass('is-selected', selected);
		button.setAttribute('aria-pressed', String(selected));
		this.updateDeclareAttackers();
	}

	private battlefieldCardStats(card: GoldfishCard, printing?: Printing): ReturnType<typeof combatCardStats> {
		const deckPrinting = this.sessionDeck?.cards.find(entry => entry.printing.id === printing?.id)?.printing;
		const tokenPrinting = this.sessionDeck?.tokens?.find(entry => entry.printing.id === printing?.id)?.printing;
		return combatCardStats(card, deckPrinting?.powerToughness ? deckPrinting : tokenPrinting?.powerToughness ? tokenPrinting : printing);
	}

	private declareCombat(): void {
		const session = this.session;
		if (!session || this.busy || !this.selectingAttackers || !this.selectedBattlefield.size || session.position.opponent?.pending) return;
		const selected = session.position.zones.battlefield.filter(card => this.selectedBattlefield.has(card.id)).map(card => {
			const printing = session.printings[card.print];
			return {
				id: card.id, name: this.cardName(card),
				token: !!card.token, quantity: card.token ? card.tokenQuantity ?? 1 : 1,
				stats: this.battlefieldCardStats(card, printing),
			};
		});
		this.combatModal = showGoldfishCombat(this.app, selected, session.position.combatBoard?.creatures ?? [], outcome => {
			if (this.session !== session || this.busy) {
				new Notice('The battlefield changed. Close combat and declare attackers again.');
				return false;
			}
			const losses = outcome.deadBlockers.size;
			const lethal = outcome.lethalAttackers.map(card => attackerLabel(card.name, card.losses));
			const damageText = `Combat dealt ${outcome.damage} damage to the opponent.`;
			const lossText = losses ? ` Opponent lost ${losses} ${losses === 1 ? 'creature' : 'creatures'}.` : '';
			const lethalText = lethal.length ? ` Lethal damage to ${lethal.join(', ')}.` : '';
			this.commit(damageText + lossText + lethalText, next => {
				next.life.life[1] = (next.life.life[1] ?? 0) - outcome.damage;
				if (next.combatBoard) next.combatBoard.creatures = next.combatBoard.creatures.filter(card => !outcome.deadBlockers.has(card.id));
				const battlefield = next.zones.battlefield;
				const tokenLosses = new Map(outcome.lethalAttackers.map(attacker => [attacker.id, attacker.losses]));
				const defeatedTokens = battlefield.filter(card => card.token && tokenLosses.has(card.id));
				if (defeatedTokens.length) this.preserveAttachmentPositions(battlefield);
				for (const card of defeatedTokens) {
					const remaining = (card.tokenQuantity ?? 1) - (tokenLosses.get(card.id) ?? 0);
					if (remaining <= 0) moveGoldfishCard(next, 'battlefield', card, 'graveyard');
					else if (remaining === 1) delete card.tokenQuantity;
					else card.tokenQuantity = remaining;
				}
			});
			this.selectingAttackers = false;
			this.updateCombat(session.position);
			return true;
		});
	}

	private showZone(parent: HTMLElement, zone: GoldfishZone, position: GoldfishPosition): void {
		const cards = position.zones[zone];
		const section = parent.createDiv({ cls: 'edh-goldfish-zone' });
		if (zone === 'hand') {
			section.addClass('edh-goldfish-hand');
			const count = section.createEl('h3', {
				cls: 'edh-goldfish-hand-count', attr: { 'aria-label': `Hand · ${cards.length}` },
			});
			count.createSpan({ text: String(cards.length), attr: { 'aria-hidden': 'true' } });
			setIcon(count.createSpan({ attr: { 'aria-hidden': 'true' } }), 'hand');
		} else {
			section.createEl('h3', { text: `${goldfishZoneNames[zone]} · ${cards.length}` });
		}
		if (position.phase === 'playing') section.dataset.goldfishZone = zone;
		const row = section.createDiv({ cls: 'edh-goldfish-card-row' });
		if (position.phase === 'playing') this.updateZone(section, zone, position);
		else this.updateOpeningCards(row, zone, position);
	}

	private updateOpeningCards(row: HTMLElement, zone: GoldfishZone, position: GoldfishPosition): void {
		const canBottom = position.phase === 'bottom' && zone === 'hand';
		syncGoldfishCards(row, position.zones[zone], card => {
			const printing = this.session?.printings[card.print];
			if (!printing) return;
			const button = goldfishCardButton(row, card, printing, this.images, false, canBottom ? () => {
				this.commit(`Put ${printing.name} on the bottom of the library.`, next => bottomGoldfishCard(next, card.id));
			} : undefined);
			if (printing.images[1]) addGoldfishFlipControl(button, () => this.flipCard(zone, card));
			else button.disabled = !canBottom;
			return button;
		});
	}

	private updateZone(section: HTMLElement, zone: GoldfishZone, position: GoldfishPosition): void {
		const cards = position.zones[zone];
		const label = `${goldfishZoneNames[zone]} · ${cards.length}`;
		const heading = section.querySelector('h3');
		if (zone === 'hand') {
			heading?.setAttribute('aria-label', label);
			heading?.firstElementChild?.setText(String(cards.length));
		} else heading?.setText(label);
		const row = section.querySelector<HTMLElement>('.edh-goldfish-card-row');
		if (row) syncGoldfishCards(row, cards, card => this.showCard(row, zone, card));
	}

	private showPiles(parent: HTMLElement, position: GoldfishPosition): void {
		const piles = parent.createDiv({ cls: 'edh-goldfish-piles' });
		this.updatePiles(piles, position);
	}

	private updatePiles(piles: HTMLElement, position: GoldfishPosition, previous?: GoldfishPosition): void {
		for (const zone of ['graveyard', 'exile', 'library', 'command'] as const) {
			const cards = position.zones[zone];
			const top = zone === 'library' ? cards[0] : cards[cards.length - 1];
			const before = previous?.zones[zone];
			const old = piles.querySelector<HTMLElement>(`[data-goldfish-zone="${zone}"]`);
			const revealed = zone === 'library' && !!top
				&& (position.revealLibraryTop === true || position.revealedLibraryCard === top.id);
			if (old && old.classList.contains('is-library-revealed') === revealed && before?.length === cards.length
				&& JSON.stringify(zone === 'library' ? before[0] : before[before.length - 1]) === JSON.stringify(top)) continue;
			const previousButton = old?.querySelector<HTMLButtonElement>('button.edh-goldfish-card');
			const pile = piles.createDiv({ cls: 'edh-goldfish-pile', attr: { 'data-goldfish-zone': zone } });
			if (old) old.replaceWith(pile);
			pile.toggleClass('is-library-revealed', revealed);
			const tile = top ? this.showCard(pile, zone, top, zone === 'library' && !revealed, zone === 'library') : undefined;
			const browse = tile ?? pile.createEl('button', {
				cls: 'edh-goldfish-card edh-goldfish-empty-pile', attr: { type: 'button' },
			});
			const oldTop = before?.[before.length - 1];
			if (zone !== 'library' && tile && previousButton && oldTop && top?.id === oldTop.id && top.back !== oldTop.back) {
				animateGoldfishFlip(previousButton, tile);
			}
			const showLibraryCount = zone === 'library' && !!tile;
			const label = browse.createSpan({
				cls: showLibraryCount ? 'edh-goldfish-library-count' : 'edh-goldfish-pile-label',
				attr: { 'aria-hidden': 'true' },
			});
			const icon = { graveyard: 'skull', exile: 'ban', library: undefined, command: 'crown' }[zone];
			if (icon) {
				setIcon(label, icon);
				setTooltip(pile, `${goldfishZoneNames[zone]} · ${cards.length}`);
			} else {
				label.setText(showLibraryCount ? String(cards.length) : goldfishZoneNames[zone]);
			}
			browse.setAttrs({
				'aria-label': `${goldfishZoneNames[zone]} · ${cards.length}${revealed && top ? ` · Revealed: ${this.cardName(top)}` : ''}`,
				'aria-expanded': String(this.pile === zone),
			});
			browse.disabled = !cards.length && this.pile !== zone;
			browse.onclick = () => {
				if (this.busy) return;
				this.pile = this.pile === zone ? undefined : zone;
				this.render();
				if (this.pileSearch) this.pileSearch.input.focus();
				else if (this.pile) this.contentEl.querySelector('.edh-goldfish-pile-browser')?.scrollIntoView({ block: 'nearest' });
			};
		}
	}

	private showBattlefield(parent: HTMLElement, position: GoldfishPosition): void {
		const session = this.session;
		if (!session) return;
		const mat = parent.createDiv({ cls: 'edh-goldfish-mat' });
		mat.setAttrs({ 'aria-label': 'Battlefield', 'data-goldfish-zone': 'battlefield', tabindex: '-1' });
		const cardSize = mat.createDiv({ cls: 'edh-goldfish-mat-size', attr: { 'aria-hidden': 'true' } });
		mat.oncontextmenu = event => {
			const current = this.session?.position;
			if (this.busy || current?.phase !== 'playing' || (event.target !== mat && event.target !== cardSize)) return;
			event.preventDefault();
			this.menu?.close();
			const menu = new Menu().setUseNativeMenu(false);
			this.menu = menu;
			menu.addItem(item => item.setTitle('Create token').setIcon('copy-plus').onClick(() => this.openTokenPicker()));
			const point = battlefieldChipPoint(mat, event.clientX, event.clientY);
			const file = this.file;
			menu.addItem(item => item.setTitle('Add chip').setIcon('circle').onClick(() => {
				if (!this.active || this.file !== file || this.busy) return;
				editGoldfishChip(this.app, undefined, (label, color) => {
					if (!this.active || this.file !== file || this.session?.position.phase !== 'playing') return;
					this.commit(undefined, next => (next.chips ??= []).push({ id: crypto.randomUUID(), label, color, ...point }));
				});
			}));
			menu.addItem(item => item.setTitle('Organize battlefield').setIcon('layout-grid')
				.setDisabled(!current.zones.battlefield.length).onClick(() => {
					const active = this.session;
					if (this.busy || active?.position.phase !== 'playing' || !mat.isConnected) return;
					this.commit(undefined, current => organizeBattlefield(current.zones.battlefield, active.printings, {
						width: mat.clientWidth, height: mat.clientHeight,
						cardWidth: cardSize.offsetWidth, cardHeight: cardSize.offsetHeight,
					}));
				}));
			menu.showAtPosition({ x: event.clientX, y: event.clientY }, mat.ownerDocument);
		};
		enableGoldfishTouchMenu(mat, target => target === mat || target === cardSize);
		const selection = installCardMarquee(mat, () => !this.busy, selected => {
			this.selectedBattlefield = selected;
			this.updateDeclareAttackers();
		}, () => this.selectedBattlefield);
		mat.addEventListener('keydown', event => {
			if (this.busy || this.selectingAttackers || event.defaultPrevented || event.isComposing
				|| event.altKey || event.ctrlKey || event.metaKey || ![' ', 'Enter', 'Escape'].includes(event.key)) return;
			if (event.key === 'Escape') {
				if (!this.selectedBattlefield.size) return;
				event.preventDefault();
				selection.clear();
				return;
			}
			const id = (event.target as HTMLElement).dataset.goldfishCard;
			if (!id) return;
			event.preventDefault();
			if (event.repeat) return;
			const next = new Set(this.selectedBattlefield);
			if (!next.delete(id)) next.add(id);
			selection.select(next);
		});
		this.updateBattlefield(mat, position);
	}

	private updateBattlefield(mat: HTMLElement, position: GoldfishPosition): void {
		this.cancelAttachmentTarget?.();
		const file = this.file;
		const { ordered, points } = battlefieldAttachmentLayout(position.zones.battlefield, mat);
		const attach = position.zones.battlefield.length ? (chip: GoldfishChip) => {
			const source = Array.from(mat.querySelectorAll<HTMLElement>('[data-goldfish-chip]'))
				.find(button => button.dataset.goldfishChip === chip.id);
			this.pickAttachmentTarget('Choose a permanent to attach this chip to.', source, position.zones.battlefield, target => {
				this.commit(undefined, next => {
					const current = next.chips?.find(item => item.id === chip.id);
					if (current && next.zones.battlefield.some(card => card.id === target.id)) current.attachedTo = target.id;
				});
			});
		} : undefined;
		const remove: ChipActions['remove'] = chip => {
			if (!this.active || this.file !== file || !this.session?.position.chips?.some(item => item.id === chip.id)) return;
			this.commit(undefined, next => {
				next.chips = next.chips?.filter(item => item.id !== chip.id);
			});
		};
		const edit: ChipActions['edit'] = chip => {
			if (!this.active || this.busy) return;
			editGoldfishChip(this.app, chip, (label, color) => {
				if (!this.active || this.file !== file) return;
				this.commit(undefined, next => {
					const current = next.chips?.find(item => item.id === chip.id);
					if (current) Object.assign(current, { label, color });
				});
			}, () => remove(chip), attach ? () => attach(chip) : undefined);
		};
		const move: ChipActions['move'] = (chip, point) => {
			this.commit(undefined, next => {
				const current = next.chips?.find(item => item.id === chip.id);
				if (!current) return;
				Object.assign(current, point);
				delete current.attachedTo;
			});
		};
		showGoldfishChips(mat, position.chips ?? [], points, { edit, remove, move, attach, detach: move });
		const ids = new Set(position.zones.battlefield.map(card => card.id));
		for (const id of this.selectedBattlefield) if (!ids.has(id)) this.selectedBattlefield.delete(id);
		syncGoldfishCards(mat, ordered, card => this.showCard(mat, 'battlefield', card), (button, card, index) => {
			const selected = this.selectedBattlefield.has(card.id);
			button.toggleClass('is-selected', selected);
			button.toggleClass('is-removal-target', position.opponent?.pending?.targetId === card.id);
			button.setAttribute('aria-pressed', String(selected));
			positionBattlefieldCard(button, { ...card, ...points.get(card.id) }, index, (x, y) => {
				this.move('battlefield', card, 'battlefield', false, { x, y });
			});
		});
	}

	private preserveAttachmentPositions(cards: GoldfishCard[]): void {
		const mat = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-mat');
		if (!mat) return;
		const { points } = battlefieldAttachmentLayout(cards, mat);
		for (const card of cards) Object.assign(card, points.get(card.id));
	}

	private chooseAttachmentTarget(card: GoldfishCard): void {
		const mat = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-mat');
		const battlefield = this.session?.position.zones.battlefield;
		if (!mat || !battlefield) return;
		const sourceButton = Array.from(mat.querySelectorAll<HTMLElement>('[data-goldfish-card]'))
			.find(button => button.dataset.goldfishCard === card.id);
		this.pickAttachmentTarget(`Choose a permanent to attach ${this.cardName(card)} to.`, sourceButton,
			battlefield.filter(target => canAttachTo(battlefield, card, target)), target => {
				this.commit(`${this.cardName(card)} attached to ${this.cardName(target)}.`, position => {
					const cards = position.zones.battlefield;
					const source = cards.find(item => item.id === card.id);
					const host = cards.find(item => item.id === target.id);
					if (source && host && canAttachTo(cards, source, host)) {
						source.attachedTo = host.id;
						delete source.groupId;
					}
				});
			});
	}

	private pickAttachmentTarget(message: string, sourceButton: HTMLElement | undefined,
		candidates: GoldfishCard[], choose: (target: GoldfishCard) => void): void {
		const session = this.session;
		const mat = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-mat');
		if (!session || !mat || this.busy) return;
		this.cancelAttachmentTarget?.();

		const targets = new Map(candidates.map(target => [target.id, target]));
		if (!targets.size) return;

		const controls = mat.createDiv({ cls: 'edh-goldfish-attach-prompt' });
		controls.createSpan({ text: message, attr: { role: 'status' } });
		const buttons = Array.from(mat.querySelectorAll<HTMLButtonElement>('button[data-goldfish-card]'));
		const listeners = new AbortController();
		const { signal } = listeners;
		const stop = () => {
			listeners.abort();
			controls.remove();
			mat.removeClass('is-choosing-attachment');
			buttons.forEach(button => button.removeClass('is-attachment-source', 'is-attachment-target'));
			sourceButton?.removeClass('is-attachment-source');
			this.cancelAttachmentTarget = undefined;
		};
		const cancel = () => {
			stop();
			sourceButton?.focus({ preventScroll: true });
		};
		this.cancelAttachmentTarget = stop;
		const cancelButton = action(controls, 'Cancel', cancel);
		mat.addClass('is-choosing-attachment');
		sourceButton?.addClass('is-attachment-source');
		for (const button of buttons) {
			if (targets.has(button.dataset.goldfishCard ?? '')) button.addClass('is-attachment-target');
		}
		const intercept = (event: Event) => {
			if (controls.contains(event.target as Node)) return false;
			event.stopImmediatePropagation();
			return true;
		};
		mat.addEventListener('pointerdown', intercept, { capture: true, signal });
		mat.addEventListener('contextmenu', event => {
			if (intercept(event)) event.preventDefault();
		}, { capture: true, signal });
		mat.addEventListener('keydown', event => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopImmediatePropagation();
				cancel();
			} else if ((event.target as Element).closest('[data-goldfish-card]')
				&& !['Tab', 'Enter', ' '].includes(event.key)) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		}, { capture: true, signal });
		mat.addEventListener('click', event => {
			if (!intercept(event)) return;
			const button = (event.target as Element).closest<HTMLElement>('[data-goldfish-card]');
			const target = targets.get(button?.dataset.goldfishCard ?? '');
			if (!target || this.busy || this.session !== session) return;
			stop();
			choose(target);
		}, { capture: true, signal });
		(buttons.find(button => button.hasClass('is-attachment-target')) ?? cancelButton).focus({ preventScroll: true });
	}

	private editCard(card: GoldfishCard, edit: (current: GoldfishCard) => void): void {
		this.commit(undefined, position => {
			const current = position.zones.battlefield.find(item => item.id === card.id);
			if (current) edit(current);
		});
	}

	private bringToFront(cards: GoldfishCard[]): void {
		const ids = new Set(cards.map(card => card.id));
		this.commit(undefined, position => {
			const battlefield = position.zones.battlefield;
			// Older placements can depend on array order. Resolve their positions before changing the stack.
			battlefield.forEach((card, index) => Object.assign(card, battlefieldCardPoint(card, index)));
			position.zones.battlefield = [
				...battlefield.filter(card => !ids.has(card.id)),
				...battlefield.filter(card => ids.has(card.id)),
			];
		});
	}

	private toggleTap(card: GoldfishCard): void {
		const ids = new Set(this.battlefieldGroup(card).map(item => item.id));
		this.commit(undefined, position => {
			const tapped = !position.zones.battlefield.find(item => item.id === card.id)?.tapped;
			for (const item of position.zones.battlefield) if (ids.has(item.id)) item.tapped = tapped;
		});
	}

	private turnCardOver(card: GoldfishCard): void {
		this.editCard(card, current => { current.faceDown = !current.faceDown; });
	}

	private flipCard(zone: GoldfishZone, card: GoldfishCard): void {
		this.commit(undefined, position => {
			const current = position.zones[zone].find(item => item.id === card.id);
			if (current) current.back = !current.back;
		});
	}

	private showCard(parent: HTMLElement, zone: GoldfishZone, card: GoldfishCard, hidden = false, libraryPile = false): HTMLButtonElement | undefined {
		const printing = this.session?.printings[card.print];
		if (!printing) return;
		const button = goldfishCardButton(parent, card, printing, this.images, false, undefined, hidden);
		if (!hidden && printing.images[1]) addGoldfishFlipControl(button, () => this.flipCard(zone, card));
		else if (zone === 'battlefield') {
			button.setAttribute('aria-keyshortcuts', 'F');
			registerCardFlipShortcut(button, () => this.turnCardOver(card));
		}
		const context = (event: MouseEvent) => {
			event.preventDefault();
			if (this.busy) return;
			const current = this.session?.position.zones[zone].find(item => item.id === card.id);
			if (current) this.showCardMenu(button, event, zone, current, libraryPile);
		};
		button.oncontextmenu = context;
		enableGoldfishTouchMenu(button, target => !target.closest('.edh-goldfish-flip-control, .edh-goldfish-counter-badge'));
		if (zone === 'battlefield') {
			if (card.token && (card.tokenQuantity ?? 1) > 1) {
				const amount = String(card.tokenQuantity);
				button.createSpan({ cls: 'edh-goldfish-token-quantity', text: `×${amount}`, attr: { 'aria-hidden': 'true' } });
				button.setAttribute('aria-label', `${button.getAttribute('aria-label')}, ${amount} tokens`);
			}
			button.setAttribute('aria-keyshortcuts', 'F T C Space Enter');
			button.addEventListener('keydown', event => {
				if (event.target !== button || this.busy || event.defaultPrevented || event.isComposing
					|| event.altKey || event.ctrlKey || event.metaKey) return;
				if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
					event.preventDefault();
					if (!event.repeat) context(new MouseEvent('contextmenu'));
					return;
				}
				if (event.shiftKey) return;
				const key = event.key.toLowerCase();
				if (!['t', 'f', 'c'].includes(key)) return;
				event.preventDefault();
				if (event.repeat) return;
				if (key === 't') this.toggleTap(card);
				else if (this.battlefieldGroup(card).length === 1) {
					if (key === 'c') this.editCounters(card);
					else if (printing.images[1]) this.flipCard(zone, card);
					else this.turnCardOver(card);
				}
			});
			showBattlefieldCounters(button, card.counters, () => this.editCounters(card));
			if ((card.counters?.['+1/+1'] ?? 0) > 0 || (card.counters?.['-1/-1'] ?? 0) > 0) {
				const { power, toughness } = this.battlefieldCardStats(card, printing);
				if (power !== undefined || toughness !== undefined) {
					const stats = `${power ?? '?'}/${toughness ?? '?'}`;
					button.createSpan({ cls: 'edh-goldfish-power-toughness', text: stats, attr: { 'aria-hidden': 'true' } });
					button.setAttribute('aria-label', `${button.getAttribute('aria-label')}, adjusted power and toughness ${stats}`);
				}
			}
			button.onclick = event => {
				if (this.selectingAttackers && !this.busy && !event.shiftKey && event.detail <= 1) {
					this.toggleAttackerSelection(button, card.id);
				}
			};
			button.ondblclick = event => {
				if (event.button !== 0 || event.shiftKey || this.busy) return;
				// The first click of a double-click also toggles the attacker.
				if (this.selectingAttackers) this.toggleAttackerSelection(button, card.id);
				this.toggleTap(card);
			};
		}
		enableGoldfishDrag(this.contentEl, button, (target, point) => this.move(zone, card, target, false, point),
			zone === 'battlefield' ? () => {
				const battlefield = this.session?.position.zones.battlefield ?? [];
				const moving = new Set(this.battlefieldMovementGroup(card).map(item => item.id));
				for (const item of battlefield) {
					let host = item;
					const visited = new Set<string>();
					while (host.attachedTo && !visited.has(host.id)) {
						visited.add(host.id);
						if (moving.has(host.attachedTo)) {
							moving.add(item.id);
							break;
						}
						const next = battlefield.find(candidate => candidate.id === host.attachedTo);
						if (!next) break;
						host = next;
					}
				}
				return Array.from(parent.querySelectorAll<HTMLButtonElement>('[data-goldfish-card]'))
					.filter(item => moving.has(item.dataset.goldfishCard ?? ''));
			} : undefined);
		return button;
	}

	private showCardMenu(button: HTMLButtonElement, event: MouseEvent, zone: GoldfishZone, card: GoldfishCard, libraryPile: boolean): void {
		this.menu?.close();
		const menu = new Menu().setUseNativeMenu(false);
		this.menu = menu;
		if (zone === 'library' && libraryPile) {
			menu.addItem(item => item.setTitle('Draw X').setIcon('hand').onClick(() => this.drawFromLibrary()));
			menu.addItem(item => item.setTitle('Look at the top X').setIcon('eye').onClick(() => this.lookAtLibraryTop()));
			const position = this.session?.position;
			menu.addItem(item => item.setTitle('Shuffle library').setIcon('shuffle')
				.setDisabled((position?.zones.library.length ?? 0) < 2).onClick(() => {
					if (!this.busy && (this.session?.position.zones.library.length ?? 0) >= 2) {
						this.commit('Shuffled the library.', next => shuffle(next.zones.library), () => {
							const pile = this.contentEl.querySelector<HTMLElement>('.edh-goldfish-pile[data-goldfish-zone="library"]');
							if (pile) animateLibraryShuffle(pile);
						});
					}
				}));
			const always = position?.revealLibraryTop === true;
			const once = position?.revealedLibraryCard === card.id;
			menu.addItem(item => item.setTitle(once ? 'Hide top card' : 'Reveal top card').setIcon(once ? 'eye-off' : 'eye')
				.setDisabled(always).onClick(() => this.commit(once ? undefined : `Revealed ${this.cardName(card)} from the top of the library.`, next => {
					if (once) delete next.revealedLibraryCard;
					else next.revealedLibraryCard = card.id;
				})));
			menu.addItem(item => item.setTitle('Keep top card revealed').setIcon('eye').setChecked(always)
				.onClick(() => this.commit(undefined, next => {
					next.revealLibraryTop = !always;
					delete next.revealedLibraryCard;
				})));
			menu.addSeparator();
		}
		const cards = zone === 'battlefield' ? this.battlefieldGroup(card) : [card];
		const group = cards.length > 1;
		if (zone !== 'battlefield' && !libraryPile && this.session?.printings[card.print]?.images[1]) {
			menu.addItem(item => item.setTitle('Flip card').setIcon('flip-horizontal-2').onClick(() => this.flipCard(zone, card)));
		}
		if (zone === 'battlefield') {
			if (card.groupId) {
				menu.addItem(item => item.setTitle('Ungroup').setIcon('ungroup').onClick(() => {
					this.commit(undefined, next => {
						for (const member of next.zones.battlefield) {
							if (member.groupId === card.groupId) delete member.groupId;
						}
					});
				}));
			}
			if (group) {
				menu.addItem(item => item.setTitle('Group').setIcon('layers')
					.setDisabled(cards.filter(card => !card.attachedTo).length < 2)
					.onClick(() => {
						const mat = button.closest<HTMLElement>('.edh-goldfish-mat');
						const size = mat?.querySelector<HTMLElement>('.edh-goldfish-mat-size');
						if (!mat?.isConnected || !size) return;
						const selected = new Set(cards.map(card => card.id));
						this.commit(undefined, next => compactBattlefieldCards(next.zones.battlefield, selected, card.id, {
							width: mat.clientWidth, height: mat.clientHeight,
							cardWidth: size.offsetWidth, cardHeight: size.offsetHeight,
						}));
					}));
			}
			menu.addItem(item => item.setTitle(`${card.tapped ? 'Untap' : 'Tap'}${group ? ' selected cards' : ''} [T]`).setIcon('rotate-cw')
				.onClick(() => this.toggleTap(card)));
			if (!group) {
				const doubleFaced = !!this.session?.printings[card.print]?.images[1];
				menu.addItem(item => item.setTitle('Flip [F]').setIcon('flip-horizontal-2')
					.onClick(() => doubleFaced ? this.flipCard(zone, card) : this.turnCardOver(card)));
				const doors = card.faceDown ? undefined : goldfishRoomDoors(this.session?.printings[card.print]);
				if (doors) {
					for (const [index, name] of doors.entries()) {
						const mask = 1 << index;
						// Rooms saved before door tracking displayed both halves.
						const unlocked = ((card.unlockedRoomDoors ?? 3) & mask) !== 0;
						menu.addItem(item => item.setTitle(`${unlocked ? 'Lock' : 'Unlock'} ${name}`)
							.setIcon(unlocked ? 'door-closed' : 'door-open').onClick(() => {
								this.editCard(card, current => {
									const previous = current.unlockedRoomDoors ?? 3;
									current.unlockedRoomDoors = unlocked ? previous & ~mask : previous | mask;
								});
							}));
					}
				}
				menu.addItem(item => item.setTitle('Counters [C]').setIcon('hash').onClick(() => this.editCounters(card)));
				if ((this.session?.position.zones.battlefield.length ?? 0) > 1) {
					menu.addItem(item => item.setTitle('Attach to…').setIcon('link').onClick(() => this.chooseAttachmentTarget(card)));
				}
				if (card.attachedTo) {
					menu.addItem(item => item.setTitle('Detach').setIcon('unlink').onClick(() => {
						this.commit(`${this.cardName(card)} detached.`, position => {
							const battlefield = position.zones.battlefield;
							this.preserveAttachmentPositions(battlefield);
							const current = battlefield.find(item => item.id === card.id);
							if (current) delete current.attachedTo;
						});
					}));
				}
			}
			const front = this.session?.position.zones.battlefield.slice(-cards.length);
			const alreadyInFront = front?.every((entry, index) => entry.id === cards[index]?.id);
			menu.addItem(item => item.setTitle(group ? 'Bring selected cards to front' : 'Bring to front')
				.setIcon('layers').setDisabled(!!alreadyInFront).onClick(() => this.bringToFront(cards)));
			menu.addSeparator();
		}
		if (card.token && zone === 'battlefield') {
			menu.addItem(item => item.setTitle('Edit token quantity').setIcon('hash')
				.onClick(() => this.editTokenQuantity(card)));
			menu.addItem(item => item.setTitle('Create additional token').setIcon('copy-plus')
				.onClick(() => this.createToken(card.print)));
			menu.addSeparator();
		}
		const destinations = goldfishZones.filter(target => target !== zone && cards.every(item => canMoveGoldfishCard(item, target)));
		const type = this.session?.printings[card.print]?.type?.split(' // ')[0] ?? '';
		if (zone === 'hand' && !group && /\b(?:Instant|Sorcery)\b/.test(type)) {
			menu.addItem(item => item.setTitle('Cast spell').onClick(() => this.move(zone, card, 'graveyard', false, undefined, undefined, true)));
		}
		const selection = group ? ' selected cards' : '';
		const populateMoves = (moves: Menu) => {
			for (const target of destinations) {
				const label = target === 'battlefield' ? 'Play to battlefield'
					: target === 'library' ? `Put${selection} on top of library` : `Move${selection} to ${goldfishZoneNames[target].toLowerCase()}`;
				moves.addItem(item => item.setTitle(label).onClick(() => this.move(zone, card, target)));
			}
			if (destinations.includes('library')) {
				moves.addItem(item => item.setTitle(`Put${selection} on bottom of library`)
					.onClick(() => this.move(zone, card, 'library', true)));
			}
		};
		const bounds = button.getBoundingClientRect();
		const location = event.detail || event.button === 2 ? { x: event.clientX, y: event.clientY }
			: { x: bounds.left, y: bounds.bottom };
		if (destinations.length) {
			menu.addItem(item => {
				item.setTitle('Move').setIcon('arrow-right');
				// Some Obsidian versions expose nested menus outside the public typings.
				const entry = item as typeof item & { setSubmenu?: () => Menu };
				if (entry.setSubmenu) populateMoves(entry.setSubmenu());
				else item.onClick(() => {
					const moves = new Menu().setUseNativeMenu(false);
					this.menu = moves;
					populateMoves(moves);
					moves.onHide(() => { if (this.menu === moves) this.menu = undefined; });
					moves.showAtPosition(location, button.ownerDocument);
				});
			});
		}
		menu.onHide(() => { if (this.menu === menu) this.menu = undefined; });
		menu.showAtPosition(location, button.ownerDocument);
	}

	private drawFromLibrary(): void {
		const { file, session } = this;
		const available = session?.position.zones.library.length ?? 0;
		if (!file || !available || this.busy) return;
		const modal = new CluestoneModal(this.app);
		modal.setTitle('Draw cards');
		const form = modal.contentEl.createEl('form', { cls: 'edh-goldfish-actions' });
		const label = form.createEl('label', { text: 'Number of cards' });
		const count = label.createEl('input', { type: 'number', value: '1',
			attr: { required: '', min: '1', max: String(available), step: '1' } });
		form.createEl('button', { cls: 'mod-cta', text: 'Draw', attr: { type: 'submit' } });
		form.onsubmit = event => {
			event.preventDefault();
			if (!this.active || this.file !== file || this.busy || !this.session) return;
			count.max = String(this.session.position.zones.library.length);
			if (!form.reportValidity()) return;
			const amount = count.valueAsNumber;
			modal.close();
			this.commit(`Drew ${amount} ${amount === 1 ? 'card' : 'cards'}.`, position => {
				for (const card of position.zones.library.slice(0, amount)) {
					moveGoldfishCard(position, 'library', card, 'hand');
				}
			});
		};
		modal.open();
		count.select();
	}

	private lookAtLibraryTop(): void {
		const { file, session } = this;
		if (!file || !session?.position.zones.library.length || this.busy) return;
		lookAtLibraryTop(this.app, session, this.images, (original, ordered) => {
			const library = this.session?.position.zones.library;
			if (!this.active || this.file !== file || !library || this.busy
				|| !original.every((card, index) => card.id === library[index]?.id)) {
				new Notice('The top of the library changed. Close and reopen the popup to look again.');
				return false;
			}
			const top = new Map(library.slice(0, original.length).map(card => [card.id, card]));
			this.commit(`Reordered the top ${ordered.length} cards of the library.`, position => {
				position.zones.library.splice(0, original.length, ...ordered.map(card => top.get(card.id)!));
			});
			return true;
		});
	}

	private editTokenQuantity(card: GoldfishCard): void {
		const { file, session } = this;
		const current = session?.position.zones.battlefield.find(item => item.id === card.id && item.token);
		if (!file || this.busy || !current) return;
		const modal = new CluestoneModal(this.app);
		modal.setTitle('Edit token quantity');
		const form = modal.contentEl.createEl('form', { cls: 'edh-goldfish-actions' });
		const label = form.createEl('label', { text: 'Number of tokens' });
		const count = label.createEl('input', { type: 'number', value: String(current.tokenQuantity ?? 1),
			attr: { required: '', min: '1', max: String(Number.MAX_SAFE_INTEGER), step: '1', inputmode: 'numeric' } });
		form.createEl('button', { text: 'Save', cls: 'mod-cta', attr: { type: 'submit' } });
		form.onsubmit = event => {
			event.preventDefault();
			if (!this.active || this.file !== file || this.busy || !form.reportValidity()) return;
			const amount = count.valueAsNumber;
			if (!Number.isSafeInteger(amount) || amount < 1) return;
			modal.close();
			if (amount === (current.tokenQuantity ?? 1)) return;
			this.editCard(current, token => {
				if (amount === 1) delete token.tokenQuantity;
				else token.tokenQuantity = amount;
			});
		};
		modal.open();
		count.select();
	}

	private editCounters(card: GoldfishCard): void {
		const current = this.session?.position.zones.battlefield.find(item => item.id === card.id);
		if (this.busy || !current) return;
		editBattlefieldCounters(this.app, current.counters, counters => {
			this.editCard(card, edited => {
				if (Object.keys(counters).length) edited.counters = counters;
				else delete edited.counters;
			});
		});
	}
}
