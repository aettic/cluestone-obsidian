import { maybeboardCardKey, maybeboardCategory, showMaybeboardCategories } from './maybeboard-categories';
import { addDeckCategoryHeading } from './deck-category';
import { showDeckStatusIcon } from './deck-status-icon';
import { deckManagerViewType } from './deck-navigation';
import { addIdentifiedTokens, identifyDeckTokens } from '../deck-tokens';
import { renderCardStatusPicker } from './card-status-picker';
import { enableCardHoverPreview } from './card-hover-preview';
import { commanderWarnings } from '../commander-legality';
import { roleDefinitions, rolesForCard, type CardRoleCache, type CardRoleIndex } from '../card-roles';
import { showDeckRoleStats } from './deck-role-stats';
import { deckCardGroups, deckCardSorts, type DeckCardSort } from '../deck-card-sort';
import { DeckSettingsModal } from './deck-settings';
import { stackCommanders } from './commander-stack';
import { cardStatuses, gameChangerStatus, type CardStatusFilter } from '../card-status';
import { Component, ItemView, Menu, Notice, Platform, setIcon, TFile, type Modal, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { cardTagMenuIcon } from './card-tag-icons';
import { costSymbols, manaBucket, matchesCostColor, type Pip } from '../deck-stats';
import { DeckStore, deckStatusLabels, finishLabels, putCard, sideCardSections, sideCardSectionNames, type Deck, type DeckCard, type DeckCardSection, type SideCardSection } from '../decks';
import { isDeckGameLogPath, linkedGameOpponent, readDeckGameLogs, readLinkedOpponentWins, type GameLog } from '../game-log';
import { showGalleryWidgets } from './gallery-widgets';
import { goldfishViewType } from './goldfish-view';
import { createGameNote } from '../game-notes';
import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import { addToolbarOverflow, addToolbarOverflowItems, deckToolbar, toolbarIcon } from './deck-toolbar';
import { deckTagKey, addFilterOptions, createFilterMenu } from './deck-filters';
import { installCardMarquee } from './card-marquee';
import { installCardContextMenu } from './card-context-menu';
import { setCardStatus } from '../vault-card-notes';
import { CardEditor } from './card-editor';
import { CardDetails } from './card-details';
import { setSymbolDecorator } from './card-set-symbol';
import { showDeckGallery, showDeckTags } from './deck-gallery';
import { NewDeckModal } from './new-deck-modal';
import { DeckExportModal } from './deck-export-modal';
import { DeckImportModal } from './deck-import-modal';
import { colorIdentitySymbols, showManaCost } from './mana-symbols';
import { showDeckStats } from './deck-stats';
import { renderDeckSummary } from './deck-summary';
import { addDeckSidebarDivider } from './deck-sidebar-divider';
import { printingLabel, showCardImage } from './card-image';


// Native history and workspace restoration share the same view state.
const deckNavigationSession = crypto.randomUUID();
const galleryBrackets = ['1', '2', '3', '4', '5', 'Unbracketed'];
const filterColors = colorIdentitySymbols(['W', 'U', 'B', 'R', 'G']);
function defaultGalleryStatisticsOpen(container: HTMLElement): boolean {
	if (Platform.isPhone) return false;
	if (!Platform.isMobile) return true;
	const window = container.ownerDocument.defaultView;
	if (!window) return true;
	const screen = window.screen;
	return Math.min(screen.width, screen.height) > 720
		&& !window.matchMedia('(horizontal-viewport-segments: 2), (vertical-viewport-segments: 2)').matches;
}

export class DeckManager extends ItemView {
	navigation = true;
	private deckPath?: string;
	private get selected(): number {
		return this.deckPath ? this.store.data.decks.findIndex(deck => deck.notePath === this.deckPath) : -1;
	}
	private gallery = true;
	private gallerySectionOpen = new Map<string, boolean>();
	private collapsedSideSections = new Set<SideCardSection>();
	private collapsedCardCategories = new Set<string>();
	private hideTheorycrafted = false;
	private showArchived = false;
	private includedBrackets = new Set(galleryBrackets);
	private includedColors = new Set<string>();
	private galleryTag?: string;
	private includedCardColors = new Set(filterColors.map(color => color.code));
	private sortBy: DeckCardSort = 'type';
	private manaFilter?: number;
	private costFilter?: Pip;
	private statusFilter?: CardStatusFilter;
	private gameChangerFlags = new Map<string, boolean>();
	private roleFilter?: string;
	private roleStatsOpen = false;
	private roleIndex?: CardRoleIndex;
	private roleReadStarted = false;
	private roleRefreshStarted = false;
	private roleRefreshFailed = false;
	private active = false;
	private busy = false;
	private editor?: Modal;
	private deckMenu?: Menu;
	private summary?: Component;
	private sidebarWidth?: number;
	private visibleCardOrder = new Map<DeckCardSection, DeckCard[]>();
	private cardLocations = new Map<string, { element: HTMLElement; bringForward?: () => void }>();

	constructor(leaf: WorkspaceLeaf, private store: DeckStore, private api: Scryfall, private images: ImageCache, private roles: CardRoleCache,
		private loadDecks: () => Promise<void>, private openOpponents: () => Promise<void>, private openLifeTracker: () => Promise<void>,
		private openPlaytestSessions: () => Promise<void>, private openCluestoneHome: () => Promise<void>) {
		super(leaf);
	}

	getViewType(): string { return deckManagerViewType; }
	getDisplayText(): string { return 'Decks'; }
	getIcon(): string { return 'layers'; }

	async onOpen(): Promise<void> {
		this.active = true;
		this.contentEl.addClass('edh-manager');
		this.registerDomEvent(this.contentEl.ownerDocument, 'pointerdown', event => {
			const filters = this.contentEl.querySelector<HTMLDetailsElement>('.edh-gallery-filter-menu[open]');
			if (filters && !event.composedPath().includes(filters)) filters.open = false;
		});
		this.registerEvent(this.app.vault.on('create', file => {
			if (this.active && isDeckGameLogPath(file.path)) this.renderKeepingScroll();
		}));
		this.registerEvent(this.app.vault.on('delete', file => {
			if (this.active && isDeckGameLogPath(file.path)) this.render();
		}));
		this.contentEl.createEl('p', { text: 'Loading decks…', attr: { role: 'status' } });
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.active = false;
		this.editor?.close();
		this.deckMenu?.close();
		this.clearSummary();
		this.contentEl.empty();
		this.contentEl.removeClass('edh-manager');
	}

	getState(): Record<string, unknown> {
		return this.deckPath ? { deckPath: this.deckPath, deckNavigationSession } : {};
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const saved = state && typeof state === 'object' ? state as Record<string, unknown> : undefined;
		const deckPath = saved?.deckNavigationSession === deckNavigationSession && typeof saved.deckPath === 'string'
			? saved.deckPath : undefined;
		await super.setState(state, result);
		if (deckPath === this.deckPath) return;
		this.deckPath = deckPath;
		result.history = true;
		this.collapsedSideSections.clear();
		this.collapsedCardCategories.clear();
		this.sortBy = 'type';
		this.manaFilter = undefined;
		this.costFilter = undefined;
		this.statusFilter = undefined;
		this.roleFilter = undefined;
		this.roleStatsOpen = false;
		this.includedCardColors = new Set(filterColors.map(color => color.code));
		if (!this.active) return;
		this.editor?.close();
		this.editor = undefined;
		this.render();
		this.contentEl.scrollTop = 0;
	}

	getEphemeralState(): Record<string, unknown> {
		return {
			scrollTop: this.contentEl.scrollTop,
			cards: this.contentEl.querySelector('.edh-deck-main')?.scrollTop ?? 0,
			sidebar: this.contentEl.querySelector('.edh-deck-sidebar')?.scrollTop ?? 0,
		};
	}

	setEphemeralState(state: unknown): void {
		if (!state || typeof state !== 'object') return;
		const position = state as Partial<Record<'scrollTop' | 'cards' | 'sidebar', unknown>>;
		if (typeof position.scrollTop === 'number') this.contentEl.scrollTop = position.scrollTop;
		const cards = this.contentEl.querySelector('.edh-deck-main');
		const sidebar = this.contentEl.querySelector('.edh-deck-sidebar');
		if (cards && typeof position.cards === 'number') cards.scrollTop = position.cards;
		if (sidebar && typeof position.sidebar === 'number') sidebar.scrollTop = position.sidebar;
	}

	async showLanding(): Promise<void> {
		if (this.busy || !this.active) return;
		await this.navigate();
	}

	async showDeck(deckPath: string): Promise<void> {
		if (!this.store.data.decks.some(deck => deck.notePath === deckPath)) await this.refresh();
		if (this.active) await this.navigate(deckPath, true);
	}

	revealCard(deckPath: string, card: Pick<DeckCard, 'notePath' | 'printing' | 'finish' | 'commander'> | string): void {
		if (this.deckPath !== deckPath || !this.active) return;
		const deck = this.store.data.decks[this.selected];
		const sections = ['cards', ...sideCardSections] as const;
		const notePath = typeof card === 'string' ? card : card.notePath;
		const section = notePath ? sections.find(section => deck?.[section]?.some(entry => entry.notePath === notePath)) ?? 'cards' : 'cards';
		const entries = deck?.[section];
		const exact = typeof card === 'string' ? -1 : entries?.findIndex(entry =>
			(notePath ? entry.notePath === notePath : entry.printing.id === card.printing.id)
			&& entry.finish === card.finish && entry.commander === card.commander) ?? -1;
		const index = exact >= 0 ? exact : entries?.findIndex(entry => !!notePath && entry.notePath === notePath
			|| (typeof card !== 'string' && entry.printing.id === card.printing.id)) ?? -1;
		if (index < 0) {
			new Notice('This card is no longer in the deck.');
			return;
		}
		const key = `${section}:${index}`;
		if (!this.cardLocations.has(key) || (section !== 'cards' && this.collapsedSideSections.has(section))) {
			this.manaFilter = undefined;
			this.costFilter = undefined;
			this.statusFilter = undefined;
			this.roleFilter = undefined;
			this.includedCardColors = new Set(filterColors.map(color => color.code));
			if (section !== 'cards') this.collapsedSideSections.delete(section);
			this.render();
		}
		const location = this.cardLocations.get(key);
		if (!location) return;
		const { element } = location;
		for (let category = element.closest('details'); category && this.contentEl.contains(category);
			category = category.parentElement?.closest('details') ?? null) category.open = true;
		location.bringForward?.();
		const reduceMotion = element.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
		element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduceMotion ? 'instant' : 'smooth' });
		element.animate([
			{ outline: '3px solid var(--interactive-accent)', outlineOffset: '2px' },
			{ outline: '3px solid var(--interactive-accent)', outlineOffset: '2px', offset: 0.72 },
			{ outline: reduceMotion ? '3px solid var(--interactive-accent)' : '3px solid transparent', outlineOffset: '2px' },
		], { duration: 2200 });
	}

	private async navigate(deckPath?: string, background = false): Promise<void> {
		if (deckPath === this.deckPath) return;
		await this.leaf.setViewState({
			...this.leaf.getViewState(),
			...(background ? { active: false } : {}),
			state: deckPath ? { deckPath, deckNavigationSession } : {},
		});
	}

	private openDestination(deckPath?: string): void {
		void this.navigate(deckPath).catch((error: unknown) => {
			new Notice(error instanceof Error ? error.message : 'Could not open the deck.');
		});
	}

	private async refresh(): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			await this.loadDecks();
			if (this.active) this.render();
		} catch (error) {
			if (!this.active) return;
			this.contentEl.empty();
			this.contentEl.createEl('p', {
				text: error instanceof Error ? error.message : 'Could not load decks.', attr: { role: 'status' },
			});
			this.contentEl.createEl('button', { text: 'Retry' }).onclick = () => { void this.refresh(); };
		} finally {
			this.busy = false;
		}
	}

	private renderKeepingScroll(openCardFilters = false, selection?: Set<string>): void {
		const position = this.getEphemeralState();
		this.render(openCardFilters, selection);
		this.setEphemeralState(position);
	}

	refreshCardTags(): void {
		if (this.active) this.renderKeepingScroll();
	}

	private async save(change: Parameters<DeckStore['update']>[0]): Promise<void> {
		await this.store.update(change);
		if (this.active) this.renderKeepingScroll();
	}

	private run(action: () => Promise<void>): void {
		if (this.busy) return;
		this.busy = true;
		void action().catch((error: unknown) => {
			new Notice(error instanceof Error ? error.message : 'Could not save the deck.');
		}).finally(() => { this.busy = false; });
	}

	private identifyTokens(deck: Deck, button: HTMLButtonElement): void {
		const notePath = deck.notePath;
		this.run(async () => {
			button.disabled = true;
			button.setText('Identifying tokens…');
			try {
				const { printings, unresolved, unavailable } = await identifyDeckTokens(this.api, deck.cards);
				let added = 0;
				if (printings.length) {
					await this.save(data => {
						const target = data.decks.find(candidate => candidate.notePath === notePath);
						if (!target || target.tokensIssue) throw new Error('The Tokens list is unavailable.');
						added = addIdentifiedTokens(target.tokens ??= [], printings);
					});
				}
				const messages = [added ? `Added ${added} to Tokens.` : 'No new tokens or game aids found.'];
				if (unresolved.length) messages.push(`No matching printing for ${unresolved.join(', ')}.`);
				if (unavailable) messages.push(`Scryfall could not verify ${unavailable} deck printing${unavailable === 1 ? '' : 's'}.`);
				new Notice(messages.join(' '));
			} finally {
				button.disabled = false;
				button.setText('Identify tokens');
			}
		});
	}

	private editCard(entry?: DeckCard, index?: number, section: DeckCardSection = 'cards'): void {
		if (this.busy) return;
		const selected = this.selected;
		this.editor = new CardEditor(this.app, this.api, this.images, this.store.data.scryfallEnabled, async (card, makePrimary) => {
			let saved: DeckCard | undefined;
			await this.save(data => {
				const deck = data.decks[selected];
				if (!deck) throw new Error('This deck is unavailable.');
				const cards = deck[section] ??= [];
				const previousPrimary = cards.find(entry => entry.commander);
				const savedCard = putCard({ cards }, card, index);
				saved = savedCard;
				if (section !== 'cards' || !savedCard.commander) return;
				const current = cards.indexOf(savedCard);
				const first = cards.findIndex(entry => entry.commander);
				const previous = previousPrimary ? cards.indexOf(previousPrimary) : -1;
				// The first commander in the saved deck list is the primary.
				if (makePrimary && current > first) {
					cards.splice(current, 1);
					cards.splice(first, 0, savedCard);
				} else if (!makePrimary && previous > current) {
					cards.splice(current, 1);
					cards.splice(previous, 0, savedCard);
				}
			});
			return saved;
		}, entry, section, entry ? saved => {
			if (this.active && this.selected === selected) this.openCardDetails(saved, section);
		} : undefined, !!entry?.commander && entry === this.store.data.decks[selected]?.cards.find(card => card.commander), this.roles);
		this.editor.open();
	}

	private openCardDetails(card: DeckCard, section: DeckCardSection): void {
		if (this.busy) return;
		const deck = this.store.data.decks[this.selected];
		if (!deck) return;
		const cards = deck[section];
		const index = cards?.indexOf(card) ?? -1;
		if (index < 0) return;
		const issue = section === 'cards' ? deck.noteIssue : deck[`${section}Issue`];
		const move = section === 'cards' && !card.commander && !deck.maybeboardIssue
			? { label: 'Move to Maybeboard', apply: () => this.moveCard(card, index, 'cards') }
			: section === 'maybeboard' && !deck.noteIssue
				? { label: 'Move to deck', apply: () => this.moveCard(card, index, 'maybeboard') }
				: undefined;
		const order = this.visibleCardOrder.get(section) ?? [];
		const current = order.indexOf(card);
		const adjacent = (offset: number) => {
			const target = current >= 0 ? order[current + offset] : undefined;
			return target ? () => {
				this.editor?.close();
				this.openCardDetails(target, section);
			} : undefined;
		};
		this.editor = new CardDetails(this.app, card, deck.notePath, this.images, issue ? undefined : {
			edit: () => this.editCard(card, index, section),
			remove: () => this.removeCard(index, section),
			move,
			rolesChanged: (path, roles) => {
				for (const current of this.store.data.decks) {
					for (const section of ['cards', ...sideCardSections] as const) {
						for (const entry of current[section] ?? []) {
							if (entry.notePath === path) Object.assign(entry, roles);
						}
					}
				}
				if (this.active) this.renderKeepingScroll();
			},
			statusChanged: (path, statuses) => {
				this.updateCardStatuses(path, statuses);
				if (this.active) this.renderKeepingScroll();
			},
		}, {
			cards: deck.cards,
			open: linked => {
				this.editor?.close();
				if (deck.notePath) this.revealCard(deck.notePath, linked);
			},
		}, { previous: adjacent(-1), next: adjacent(1) },
		setSymbolDecorator(this.images, this.api, card.printing), section === 'tokens' ? undefined : this.roles);
		this.editor.open();
	}

	private updateCardStatuses(path: string, statuses: string[]): void {
		for (const current of this.store.data.decks) {
			for (const entry of [...current.cards, ...sideCardSections.flatMap(section => current[section] ?? [])]) {
				if (entry.notePath === path) entry.statuses = statuses;
			}
		}
	}

	private showCardStatusMenu(card: DeckCard, x: number, y: number): boolean {
		const file = card.notePath ? this.app.vault.getAbstractFileByPath(card.notePath) : undefined;
		if (this.busy || !(file instanceof TFile)) return false;
		this.deckMenu?.close();
		const menu = new Menu().setUseNativeMenu(false);
		this.deckMenu = menu;
		for (const { id, label, icon } of cardStatuses) {
			const checked = card.statuses?.includes(id) ?? false;
			menu.addItem(item => item.setTitle(label).setIcon(cardTagMenuIcon(this.contentEl.ownerDocument, icon)).setChecked(checked).onClick(() => {
				this.run(async () => {
					const statuses = await setCardStatus(this.app, file, id, !checked);
					this.updateCardStatuses(file.path, statuses);
					if (this.active) this.renderKeepingScroll();
				});
			}));
		}
		menu.onHide(() => { if (this.deckMenu === menu) this.deckMenu = undefined; });
		menu.showAtPosition({ x, y }, this.contentEl.ownerDocument);
		return true;
	}

	private async moveCard(card: DeckCard, index: number, source: 'cards' | 'maybeboard'): Promise<void> {
		if (this.busy) throw new Error('Another deck update is in progress.');
		this.busy = true;
		try {
			await this.updateCardEntries([{ card, index, section: source }], source === 'cards' ? 'maybeboard' : 'cards');
		} finally {
			this.busy = false;
		}
	}

	private updateCardEntries(entries: { card: DeckCard; index: number; section: DeckCardSection }[],
		action: 'increase' | 'decrease' | 'cards' | 'maybeboard'): Promise<void> {
		const path = this.deckPath;
		const destination = action === 'cards' || action === 'maybeboard' ? action : undefined;
		return this.save(data => {
			const deck = data.decks.find(item => item.notePath === path);
			if (!deck || (destination === 'cards' && deck.noteIssue) || (destination === 'maybeboard' && deck.maybeboardIssue)) {
				throw new Error('The card list is unavailable. Refresh the deck and try again.');
			}
			for (const { card, index, section } of [...entries].sort((a, b) => b.index - a.index)) {
				const cards = deck[section];
				const current = cards?.[index];
				if (!cards || !current?.notePath || current.notePath !== card.notePath || current.finish !== card.finish
					|| current.commander !== card.commander || (destination && (current.commander || section === destination))) {
					throw new Error('The card has changed. Refresh the deck and try again.');
				}
				if (destination) {
					(deck[destination] ??= []).push({ ...current, notePath: undefined, copyNoteFrom: current.notePath });
				} else if (action === 'increase') {
					if (!Number.isSafeInteger(current.quantity + 1)) throw new Error('Card quantity is too large.');
					current.quantity++;
					continue;
				} else if (current.quantity > 1) {
					current.quantity--;
					continue;
				}
				cards.splice(index, 1);
			}
		});
	}

	private removeCard(index: number, section: DeckCardSection): void {
		const path = this.deckPath;
		this.run(() => this.save(data => {
			const deck = data.decks.find(item => item.notePath === path);
			deck?.[section]?.splice(index, 1);
		}));
	}

	private clearSummary(): void {
		if (!this.summary) return;
		this.removeChild(this.summary);
		this.summary = undefined;
	}

	private loadCardRoles(online: boolean): void {
		if (!this.roleReadStarted) {
			this.roleReadStarted = true;
			void this.roles.read().then(index => {
				if (!index || this.roleIndex) return;
				this.roleIndex = index;
				if (this.active && this.deckPath) this.renderKeepingScroll();
			});
		}
		if (!online || this.roleRefreshStarted) return;
		this.roleRefreshStarted = true;
		this.roleRefreshFailed = false;
		void this.roles.refreshIfStale().then(index => {
			if (!index || index === this.roleIndex) return;
			this.roleIndex = index;
			if (this.active && this.deckPath) this.renderKeepingScroll();
		}, () => {
			this.roleRefreshFailed = true;
			if (this.active && this.deckPath) this.renderKeepingScroll();
		});
	}

	private rememberGallerySections(container: HTMLElement): void {
		for (const section of container.querySelectorAll<HTMLDetailsElement>('details[data-edh-gallery-section]')) {
			const key = section.dataset.edhGallerySection;
			if (key) this.gallerySectionOpen.set(key, section.open);
		}
	}

	private render(openCardFilters = false, selection?: Set<string>): void {
		this.cardLocations.clear();
		this.visibleCardOrder.clear();
		this.deckMenu?.close();
		this.clearSummary();
		const { contentEl } = this;
		const { decks, scryfallEnabled } = this.store.data;
		this.rememberGallerySections(contentEl);
		contentEl.empty();
		contentEl.removeClass('has-deck-columns');
		const deck = decks[this.selected];
		const create = () => {
			if (this.busy) return;
			this.editor = new NewDeckModal(this.app, this.api, scryfallEnabled,
				() => this.store.update(data => { data.scryfallEnabled = true; }), async newDeck => {
					await this.store.update(data => { data.decks.push(newDeck); });
					const { decks } = this.store.data;
					const created = decks[decks.length - 1];
					if (this.active && created?.notePath) await this.navigate(created.notePath);
				});
			this.editor.open();
		};
		const { toolbar, trailing, create: createDeck } = deckToolbar(contentEl, {
			cluestoneHome: () => { void this.openCluestoneHome(); },
			home: () => { if (!this.busy) this.openDestination(); },
			create,
			refresh: deck ? undefined : () => { void this.refresh(); },
			lifeTracker: () => { void this.openLifeTracker(); },
			opponents: () => { void this.openOpponents(); },
			playtest: () => { void this.openPlaytestSessions(); },
			current: deck ? undefined : 'home',
			hideOverflowMenu: !!deck,
		});
		if (!deck) {
			this.includedCardColors = new Set(filterColors.map(color => color.code));
			const { menu, trigger, filters } = createFilterMenu(trailing, 'Deck filters');
			createDeck.after(menu);
			const theory = filters.createEl('label', { cls: 'edh-gallery-theorycrafting' });
			const hide = theory.createEl('input', { type: 'checkbox' });
			hide.checked = this.hideTheorycrafted;
			theory.createSpan({ text: 'Hide theorycrafted decks' });
			const archiveFilter = filters.createEl('label', { cls: 'edh-gallery-theorycrafting' });
			const archived = archiveFilter.createEl('input', { type: 'checkbox' });
			archived.checked = this.showArchived;
			archiveFilter.createSpan({ text: 'Show archived decks' });
			const records = new Map<string, Promise<GameLog[] | undefined>>();
			const opponents = new Set(decks.flatMap(deck => {
				const opponent = linkedGameOpponent(this.app, deck);
				return opponent ? [opponent.path] : [];
			}));
			const linkedWins = readLinkedOpponentWins(this.app, opponents);
			for (const deck of decks) {
				const path = deck.notePath;
				if (path && !records.has(path)) records.set(path, readDeckGameLogs(this.app, deck, linkedWins).catch(() => undefined));
			}
			const galleryView = this.addChild(new Component());
			this.summary = galleryView;
			const refreshWidgets = showGalleryWidgets(contentEl, this.app, galleryView, decks.filter(deck => !deck.owner && deck.status !== 'archived'), this.images, records,
				this.includedColors, color => {
					if (!this.includedColors.delete(color)) this.includedColors.add(color);
					refreshColorOptions();
					renderFiltered();
				}, tag => toggleGalleryTag(tag),
				this.gallerySectionOpen.get('statistics') ?? defaultGalleryStatisticsOpen(contentEl));
			const tagControl = contentEl.createDiv({ cls: 'edh-gallery-active-tag' });
			const clearTag = tagControl.createEl('button', { cls: 'edh-deck-tag edh-deck-tag-filter', attr: { type: 'button' } });
			clearTag.onclick = () => {
				this.galleryTag = undefined;
				renderFiltered();
				trigger.focus();
			};
			const toggleGalleryTag = (tag: string, fromTile = false) => {
				const key = deckTagKey(tag);
				this.galleryTag = this.galleryTag === key ? undefined : key;
				renderFiltered();
				if (fromTile) (this.galleryTag ? clearTag : trigger).focus();
			};
			let galleryContent: Component | undefined;
			const gallery = contentEl.createDiv({ cls: 'edh-deck-collections' });
			const renderFiltered = () => {
				const allColors = this.includedColors.size === 0;
				refreshWidgets(this.galleryTag);
				tagControl.hidden = !this.galleryTag;
				clearTag.setText(this.galleryTag ? `Clear tag · ${this.galleryTag}` : '');
				const activeFilters = this.showArchived || this.hideTheorycrafted || this.includedBrackets.size !== galleryBrackets.length || !allColors || !!this.galleryTag;
				trigger.toggleClass('is-active', activeFilters);
				trigger.setAttribute('aria-label', activeFilters ? 'Deck filters, active' : 'Deck filters');
				if (galleryContent) {
					galleryView.removeChild(galleryContent);
					galleryContent = undefined;
				}
				this.rememberGallerySections(gallery);
				gallery.empty();
				const visible = decks.filter(deck =>
					(this.showArchived || deck.status !== 'archived')
					&& (!this.hideTheorycrafted || !deck.theorycrafting)
					&& this.includedBrackets.has(deck.bracket ?? 'Unbracketed')
					&& (!this.galleryTag || deck.tags?.some(tag => deckTagKey(tag) === this.galleryTag))
					&& (allColors || colorIdentitySymbols(deck.colorIdentity).some(color => this.includedColors.has(color.code))));
				if (decks.length && !visible.length) {
					gallery.createEl('p', { text: 'No decks match the selected filters.', cls: 'edh-gallery-empty', attr: { role: 'status' } });
					return;
				}
				const currentGallery = galleryView.addChild(new Component());
				galleryContent = currentGallery;
				const inProgress = visible.filter(deck => deck.status === 'wip');
				const archivedDecks = visible.filter(deck => deck.status === 'archived');
				const regular = visible.filter(deck => deck.status !== 'wip' && deck.status !== 'archived');
				const mine = regular.filter(deck => !deck.owner);
				const others = regular.filter(deck => deck.owner);
				const show = (parent: HTMLElement, group: typeof visible) => {
					showDeckGallery(parent, this.app, currentGallery, group, this.images, records, index => {
						const path = group[index]?.notePath;
						if (!this.busy && path) this.openDestination(path);
					}, { active: this.galleryTag, toggle: tag => toggleGalleryTag(tag, true) });
				};
				const showSection = (key: string, title: string, group: typeof visible) => {
					if (!group.length) return;
					const section = gallery.createEl('details', { cls: 'edh-deck-gallery-section',
						attr: { 'data-edh-gallery-section': key } });
					section.open = this.gallerySectionOpen.get(key) ?? true;
					section.createEl('summary').createEl('h2', { text: title });
					show(section, group);
				};
				if (mine.length || !decks.length) show(gallery, mine);
				showSection('wip', deckStatusLabels.wip, inProgress);
				showSection('other', 'Other decks', others);
				showSection('archived', deckStatusLabels.archived, archivedDecks);
			};
			hide.onchange = () => {
				this.hideTheorycrafted = hide.checked;
				renderFiltered();
			};
			archived.onchange = () => {
				this.showArchived = archived.checked;
				renderFiltered();
			};
			addFilterOptions(filters, 'Brackets', galleryBrackets.map(bracket => ({
				key: bracket, text: bracket, label: bracket === 'Unbracketed' ? 'Include unbracketed decks' : `Include bracket ${bracket}`,
			})), this.includedBrackets, renderFiltered);
			const refreshColorOptions = addFilterOptions(filters, 'Colors', filterColors.map(color => ({
				key: color.code, src: color.src, label: `Include ${color.name.toLowerCase()} decks`,
			})), this.includedColors, renderFiltered);
			renderFiltered();
			return;
		}
		this.loadCardRoles(scryfallEnabled);
		contentEl.addClass('has-deck-columns');
		const columns = contentEl.createDiv({ cls: 'edh-deck-columns' });
		const summary = this.addChild(new Component());
		const cardTargets = new WeakMap<Element, { card: DeckCard; index: number; section: DeckCardSection }>();
		installCardContextMenu(summary, columns, (target, x, y) => {
			const tile = target.closest('[data-edh-card-context]');
			const card = tile && cardTargets.get(tile)?.card;
			return !!card && this.showCardStatusMenu(card, x, y);
		});
		this.summary = summary;
		const main = columns.createDiv({
			cls: 'edh-deck-main', attr: { role: 'region', 'aria-label': 'Deck cards', tabindex: '0' },
		});
		addDeckSidebarDivider(columns, this.sidebarWidth, width => { this.sidebarWidth = width; });
		const sidebar = columns.createEl('aside', { cls: 'edh-deck-sidebar', attr: { 'aria-label': 'Deck summary', tabindex: '0' } });
		const heading = main.createDiv({ cls: 'edh-deck-heading' });
		heading.createEl('h2', { text: deck.name });
		if (deck.owner) heading.createSpan({ text: deck.owner, cls: 'edh-deck-owner' });
		showDeckStatusIcon(heading, deck.status);
		const count = deck.cards.reduce((sum, card) => sum + card.quantity, 0);
		heading.createSpan({ text: `${count} / 100 cards` });
		const nameArea = main.createDiv();
		const notePath = deck.notePath;
		const deleteDeck = () => {
			if (this.busy) return;
			nameArea.empty();
			const confirm = nameArea.createDiv({ cls: 'edh-toolbar' });
			confirm.createSpan({ text: `Move “${deck.name}” and all its card notes to the trash?` });
			confirm.createEl('button', { text: 'Delete', cls: 'mod-warning' }).onclick = () => this.run(async () => {
				await this.store.update(data => {
					const index = data.decks.findIndex(item => item.notePath === notePath);
					if (index >= 0) data.decks.splice(index, 1);
				});
				if (this.active && this.deckPath === notePath) await this.navigate();
				else if (this.active) this.render();
			});
			const cancel = confirm.createEl('button', { text: 'Cancel' });
			cancel.onclick = () => nameArea.empty();
			cancel.focus();
		};

		const refreshFilter = (selector: string, openCardFilters = false) => {
			const restoreFocus = contentEl.querySelector(selector) === contentEl.ownerDocument.activeElement;
			this.renderKeepingScroll(openCardFilters);
			if (restoreFocus) contentEl.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
		};
		const manaFilter = this.manaFilter;
		const costFilter = this.costFilter;
		const statusFilter = this.statusFilter;
		const filterGameChangers = statusFilter === gameChangerStatus.id;
		const isGameChanger = ({ printing }: DeckCard) => this.gameChangerFlags.get(printing.id) ?? printing.gameChanger ?? false;
		const roleFilter = this.roleFilter;
		const roleLabels = roleDefinitions([...deck.cards, ...(deck.maybeboard ?? [])]);
		const filters = manaFilter !== undefined || costFilter || statusFilter || roleFilter ? main.createDiv({ cls: 'edh-toolbar' }) : undefined;
		if (filters && manaFilter !== undefined) {
			const label = manaFilter === 8 ? '8+' : String(manaFilter);
			filters.createEl('button', { text: `Clear mana value ${label} filter` }).onclick = () => {
				this.manaFilter = undefined;
				this.render();
			};
		}
		if (filters && costFilter) {
			const color = colorIdentitySymbols([costFilter])[0]?.name.toLowerCase();
			filters.createEl('button', { text: `Clear ${color} cost filter` }).onclick = () => {
				this.costFilter = undefined;
				this.render();
			};
		}
		if (filters && statusFilter) {
			const label = [...cardStatuses, gameChangerStatus].find(status => status.id === statusFilter)?.label ?? 'Untagged';
			filters.createEl('button', { text: `Clear ${label.toLowerCase()} filter` }).onclick = () => {
				this.statusFilter = undefined;
				this.render();
			};
		}
		if (filters && roleFilter) {
			const label = roleLabels.get(roleFilter) ?? 'card role';
			filters.createEl('button', { text: `Clear ${label.toLowerCase()} filter` }).onclick = () => {
				this.roleFilter = undefined;
				this.renderKeepingScroll();
			};
		}
		const excludedColors = new Set(filterColors.filter(color => !this.includedCardColors.has(color.code))
			.map(color => color.code.toUpperCase()));
		const matchesColorFilter = (card: DeckCard) => !excludedColors.size
			|| !costSymbols(card.printing.manaCost ?? '').some(parts => parts.some(part => excludedColors.has(part)));
		const matchesRole = (card: DeckCard) => !roleFilter || rolesForCard(card, this.roleIndex).has(roleFilter);
		const matchesStatus = (card: DeckCard) => {
			if (statusFilter === undefined) return true;
			if (statusFilter === gameChangerStatus.id) return isGameChanger(card);
			if (statusFilter === 'untagged') return !cardStatuses.some(status => card.statuses?.includes(status.id));
			return card.statuses?.includes(statusFilter) ?? false;
		};
		const matchesFilter = (card: DeckCard) => matchesRole(card) && (manaFilter === undefined || manaBucket(card.printing) === manaFilter)
			&& (costFilter === undefined || matchesCostColor(card.printing, costFilter)) && matchesStatus(card);
		addToolbarOverflow(createDeck, 'plus');
		const actions = trailing;
		actions.addClass('edh-entry-controls', 'edh-deck-actions');
		if (deck.noteIssue) {
			main.createEl('p', { text: deck.noteIssue, attr: { role: 'status' } });
		} else if (scryfallEnabled) {
			const add = actions.createEl('button', { cls: 'mod-cta edh-deck-add-card', attr: { type: 'button', 'aria-label': 'Add card' } });
			setIcon(add.createSpan({ attr: { 'aria-hidden': 'true' } }), 'plus');
			add.createSpan({ text: 'Add card' });
			add.onclick = () => this.editCard();
		} else {
			actions.createEl('button', { text: 'Enable Scryfall search and images' }).onclick = () => {
				this.run(() => this.save(data => { data.scryfallEnabled = true; }));
			};
			main.createEl('p', { text: 'Scryfall receives your searches and card image requests.' });
		}

		const cardFilters = createFilterMenu(actions, 'Filter and sort cards');
		cardFilters.menu.open = openCardFilters;
		cardFilters.trigger.toggleClass('is-active', excludedColors.size > 0);
		addFilterOptions(cardFilters.filters, 'Colors', filterColors.map(color => ({
			key: color.code, src: color.src, label: `Show cards with ${color.name.toLowerCase()} in their mana cost`,
		})), this.includedCardColors, key => {
			refreshFilter(`.edh-deck-actions [data-filter-option="${key}"]`, true);
		});

		const sorts = cardFilters.filters.createDiv({ cls: 'edh-gallery-filter-group edh-deck-sort-options',
			attr: { role: 'group', 'aria-label': 'Sort by' } });
		sorts.createSpan({ text: 'Sort by' });
		for (const { key, label } of deckCardSorts) {
			const button = sorts.createEl('button', { text: label, attr: {
				type: 'button', 'data-deck-sort': key, 'aria-pressed': String(this.sortBy === key),
			} });
			button.onclick = () => {
				if (this.sortBy === key) return;
				this.sortBy = key;
				refreshFilter(`[data-deck-sort="${key}"]`, true);
			};
		}

		const viewModes = actions.createDiv({ cls: 'edh-view-modes', attr: { role: 'group', 'aria-label': 'Deck view' } });
		for (const { icon, label, gallery } of [
			{ icon: 'layout-grid', label: 'Gallery view', gallery: true },
			{ icon: 'list', label: 'List view', gallery: false },
		]) {
			const button = toolbarIcon(viewModes, icon, label);
			addToolbarOverflow(button, icon);
			button.setAttribute('aria-pressed', String(this.gallery === gallery));
			button.onclick = event => {
				if (this.gallery === gallery) return;
				this.gallery = gallery;
				this.render();
				if (event.detail === 0) contentEl.querySelector<HTMLButtonElement>('.edh-view-modes [aria-pressed="true"]')?.focus();
			};
		}

		const canSelectCards = Platform.isDesktopApp && this.gallery && !deck.noteIssue;
		let selectedPaths = new Set<string>();
		let restoreSelection: (() => void) | undefined;
		if (canSelectCards) {
			main.addClass('edh-card-selection');
			const controls = actions.createDiv({ cls: 'edh-entry-controls edh-bulk-card-controls' });
			controls.hidden = true;
			const count = controls.createSpan({ attr: { role: 'status' } });
			const trigger = toolbarIcon(controls, 'tag', 'Card status');
			trigger.addClass('edh-bulk-status-trigger');
			const popoverID = `edh-bulk-status-${crypto.randomUUID()}`;
			trigger.setAttribute('popovertarget', popoverID);
			const popover = controls.createDiv({
				cls: 'edh-bulk-status-popover',
				attr: { id: popoverID, popover: 'auto' },
			});
			const cardsByPath = new Map([...deck.cards, ...sideCardSections.flatMap(section => deck[section] ?? [])]
				.map(card => [card.notePath, card] as const));
			const picker = renderCardStatusPicker(popover, chosen => this.run(async () => {
				const enabled = ![...selectedPaths].every(path => cardsByPath.get(path)?.statuses?.includes(chosen));
				const targets = new Set(selectedPaths);
				picker.group.disabled = true;
				let failed = 0;
				for (const path of targets) {
					try {
						const file = this.app.vault.getAbstractFileByPath(path);
						if (!(file instanceof TFile)) throw new Error('Card note unavailable.');
						const saved = await setCardStatus(this.app, file, chosen, enabled);
						this.updateCardStatuses(path, saved);
					} catch {
						failed++;
					}
				}
				if (main.isConnected && this.active) {
					this.renderKeepingScroll(false, targets);
					(contentEl.querySelector<HTMLElement>('.edh-bulk-card-controls:not([hidden]) .edh-bulk-status-trigger') ??
						contentEl.querySelector<HTMLElement>('.edh-deck-main'))?.focus({ preventScroll: true });
				}
				if (failed) new Notice(`Updated ${targets.size - failed} of ${targets.size} card notes.`);
			}));
			trigger.onclick = () => {
				const { left, bottom } = trigger.getBoundingClientRect();
				const width = contentEl.ownerDocument.documentElement.clientWidth;
				popover.setCssProps({
					left: `${Math.max(8, Math.min(left, width - 308))}px`,
					top: `${bottom + 6}px`,
				});
				picker.update(id => {
					const tagged = [...selectedPaths].filter(path => cardsByPath.get(path)?.statuses?.includes(id)).length;
					return tagged === 0 ? 'false' : tagged === selectedPaths.size ? 'true' : 'mixed';
				});
			};
			const { clear, select, selectAll } = installCardMarquee(main, () => !this.busy, next => {
				selectedPaths = next;
				controls.hidden = !selectedPaths.size;
				count.setText(`${selectedPaths.size} selected`);
				if (!selectedPaths.size && popover.matches(':popover-open')) popover.hidePopover();
			});
			if (selection) restoreSelection = () => {
				const visible = new Set(Array.from(main.querySelectorAll<HTMLElement>('[data-edh-select-card]'))
					.map(card => card.dataset.edhSelectCard));
				select(new Set([...selection].filter(path => visible.has(path))));
			};
			summary.registerDomEvent(contentEl, 'keydown', event => {
				if (this.busy || (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return;
				const mod = Platform.isMacOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
				const all = mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a';
				const escape = event.key === 'Escape' && selectedPaths.size > 0;
				if ((!all && !escape) || popover.matches(':popover-open')) return;
				event.preventDefault();
				event.stopPropagation();
				if (all) selectAll();
				else {
					clear();
					main.focus({ preventScroll: true });
				}
			}, true);
		}

		const document = contentEl.ownerDocument;
		summary.registerDomEvent(document, 'keydown', event => {
			if (this.busy || event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
				|| (document.activeElement?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
				|| document.querySelector('.modal-container .modal')) return;
			const key = event.key.toLowerCase();
			if (key !== 'a' && key !== 'm' && key !== '+' && key !== '-') return;
			const action = key === '+' ? 'increase' : key === '-' ? 'decrease' : key === 'a' ? 'cards' : 'maybeboard';
			const tile = columns.querySelector('[data-edh-card-context]:hover');
			const hovered = tile && cardTargets.get(tile);
			const useSelection = selectedPaths.size > 0 && (hovered || contentEl.contains(document.activeElement)
				|| this.app.workspace.getMostRecentLeaf() === this.leaf);
			const sections = ['cards', ...sideCardSections] as const;
			const entries = useSelection
				? sections.flatMap(section => (deck[section] ?? []).flatMap((card, index) =>
					card.notePath && selectedPaths.has(card.notePath) ? [{ card, index, section }] : []))
				: hovered ? [hovered] : [];
			const targets = action === 'cards' || action === 'maybeboard'
				? entries.filter(({ card, section }) => !card.commander && section !== action) : entries;
			if (!targets.length) return;
			event.preventDefault();
			event.stopPropagation();
			this.run(() => this.updateCardEntries(targets, action));
		}, true);

		const importDeck = () => {
			if (this.busy) return;
			const selected = this.selected;
			this.editor = new DeckImportModal(this.app, this.api, deck.name, async cards => {
				await this.save(data => {
					const target = data.decks[selected];
					if (!target) throw new Error('This deck is unavailable.');
					for (const card of cards) putCard(target, card);
				});
			});
			this.editor.open();
		};

		const more = toolbarIcon(actions, 'ellipsis-vertical', 'Deck actions');
		more.setAttribute('aria-haspopup', 'menu');
		more.setAttribute('aria-expanded', 'false');
		more.onclick = () => {
			if (this.busy) return;
			this.deckMenu?.close();
			const menu = new Menu().setUseNativeMenu(false);
			this.deckMenu = menu;
			if (addToolbarOverflowItems(menu, toolbar)) menu.addSeparator();
			menu.addItem(item => item.setTitle('Refresh').setIcon('refresh-cw').onClick(() => { void this.refresh(); }));
			menu.addSeparator();
			menu.addItem(item => item.setTitle('Deck settings').setIcon('settings').onClick(() => {
				this.editor = new DeckSettingsModal(this.app, deck, this.api, this.images, scryfallEnabled, async settings => {
					if (this.busy) throw new Error('Another deck update is in progress.');
					this.busy = true;
					try {
						let index = -1;
						await this.store.update(data => {
							index = data.decks.findIndex(entry => entry.notePath === notePath);
							const target = data.decks[index];
							if (!target) throw new Error('This deck is unavailable.');
							Object.assign(target, settings);
						});
						const updatedPath = this.store.data.decks[index]?.notePath;
						if (this.deckPath === notePath && updatedPath !== notePath) {
							this.deckPath = updatedPath;
							this.app.workspace.requestSaveLayout();
						}
						if (this.active) this.renderKeepingScroll();
					} finally {
						this.busy = false;
					}
				});
				this.editor.open();
			}));
			if (notePath) {
				menu.addItem(item => item.setTitle('Log game').setIcon('notebook-pen').onClick(() => this.run(async () => {
					const note = await createGameNote(this.app.vault, notePath);
					await this.app.workspace.getLeaf('tab').openFile(note, { active: true });
				})));
				menu.addItem(item => item.setTitle('Playtest').setIcon('play').onClick(() => {
					void this.run(async () => {
						const leaf = this.app.workspace.getLeaf('tab');
						await leaf.setViewState({ type: goldfishViewType, active: true, state: { deckPath: notePath } });
						await this.app.workspace.revealLeaf(leaf);
					});
				}));
			}
			menu.addSeparator();
			menu.addItem(item => item.setTitle('Import').setIcon('download')
				.setDisabled(!!deck.noteIssue || !scryfallEnabled).onClick(importDeck));
			menu.addItem(item => item.setTitle('Export').setIcon('upload')
				.setDisabled(!!deck.noteIssue).onClick(() => {
					this.editor = new DeckExportModal(this.app, deck, this.roleIndex);
					this.editor.open();
				}));
			menu.addSeparator();
			menu.addItem(item => item.setTitle('Delete deck').setIcon('trash-2').setWarning(true).onClick(deleteDeck));
			more.setAttribute('aria-expanded', 'true');
			menu.onHide(() => {
				more.setAttribute('aria-expanded', 'false');
				if (this.deckMenu === menu) this.deckMenu = undefined;
			});
			const bounds = more.getBoundingClientRect();
			menu.showAtPosition({ x: bounds.right, y: bounds.bottom, left: true }, more.ownerDocument);
		};
		actions.append(createDeck);
		const updateToolbarHeight = () => {
			columns.setCssProps({ '--edh-toolbar-height': `${toolbar.getBoundingClientRect().height}px` });
		};
		updateToolbarHeight();
		const toolbarResize = new ResizeObserver(updateToolbarHeight);
		toolbarResize.observe(toolbar);
		summary.register(() => toolbarResize.disconnect());

		if ((manaFilter !== undefined || costFilter !== undefined || statusFilter !== undefined || roleFilter !== undefined || excludedColors.size > 0)
			&& !deck.cards.some(card => (!card.commander || roleFilter || filterGameChangers) && matchesColorFilter(card) && matchesFilter(card))) {
			main.createEl('p', { text: 'No cards match the active filters.' });
		}
		if (!deck.cards.length) main.createEl('p', { text: 'This deck has no cards yet.' });
		let legality = commanderWarnings(deck.cards);
		let refreshStatusCounts: (() => void) | undefined;
		const commanderTiles: { card: DeckCard; tile: HTMLElement; badgeHost: HTMLElement }[] = [];
		const refreshCommanderTile = (card: DeckCard, tile: HTMLElement, badgeHost: HTMLElement) => {
			const reason = legality.get(card);
			const openButton = tile.querySelector<HTMLButtonElement>('.edh-card-open, .edh-list-card-open');
			const gameChanger = isGameChanger(card);
			const gallery = badgeHost === tile;
			const ribbons = gallery ? tile.querySelector<HTMLElement>(':scope > .edh-card-status-tabs') : undefined;
			const host = gallery ? ribbons : badgeHost;
			const badge = host?.querySelector(':scope > .edh-game-changer-badge');
			if (gameChanger && !badge) {
				const parent = host ?? tile.createDiv({ cls: 'edh-card-status-tabs' });
				const mark = parent.createSpan({
					cls: gallery ? 'edh-card-status-tab edh-game-changer-badge' : 'edh-game-changer-badge',
					attr: { 'aria-hidden': 'true' },
				});
				setIcon(mark, gameChangerStatus.icon);
				if (gallery) mark.onclick = () => openButton?.click();
				else mark.createSpan({ text: gameChangerStatus.label });
			} else if (!gameChanger && badge) {
				badge.remove();
				if (ribbons && !ribbons.childElementCount) ribbons.remove();
			}
			tile.toggleAttribute('data-edh-illegal', !!reason);
			const description = [reason, gameChanger ? gameChangerStatus.label : undefined].filter(Boolean).join(' · ');
			if (description) {
				tile.title = description;
				openButton?.setAttribute('aria-description', description);
			} else {
				tile.removeAttribute('title');
				openButton?.removeAttribute('aria-description');
			}
		};
		const trackCommanderTile = (card: DeckCard, tile: HTMLElement, badgeHost = tile) => {
			commanderTiles.push({ card, tile, badgeHost });
			refreshCommanderTile(card, tile, badgeHost);
		};
		if (scryfallEnabled && !deck.noteIssue) {
			void this.api.commanderPrintings([...deck.cards, ...(deck.maybeboard ?? [])].map(({ printing }) => printing.id)).then(fetched => {
				if (!main.isConnected || !fetched.size) return;
				legality = commanderWarnings(deck.cards, fetched);
				const gameChangerChanged = deck.cards.some(card => {
					const flag = fetched.get(card.printing.id)?.gameChanger;
					return flag !== undefined && flag !== isGameChanger(card);
				});
				for (const [id, { gameChanger }] of fetched) {
					if (gameChanger !== undefined) this.gameChangerFlags.set(id, gameChanger);
				}
				if (gameChangerChanged && filterGameChangers) {
					this.renderKeepingScroll();
					return;
				}
				if (gameChangerChanged) refreshStatusCounts?.();
				for (const { card, tile, badgeHost } of commanderTiles) refreshCommanderTile(card, tile, badgeHost);
			});
		}
		const rememberCategory = (details: HTMLDetailsElement, key: string) => {
			details.open = !this.collapsedCardCategories.has(key);
			details.ontoggle = () => {
				if (!details.isConnected) return;
				if (details.open) this.collapsedCardCategories.delete(key);
				else this.collapsedCardCategories.add(key);
			};
		};
		const renderCards = (parent: HTMLElement, commander: boolean, section: DeckCardSection = 'cards', category?: string) => {
			const cards = deck[section] ?? [];
			const issue = section === 'cards' ? deck.noteIssue : deck[`${section}Issue`];
			const sort = commander || section !== 'cards' ? 'name' : this.sortBy;
			const includeCommanders = !commander && section === 'cards' && (sort === 'role' || !!roleFilter || filterGameChangers);
			const entries = cards.map((card, index) => ({ card, index }))
				.filter(({ card }) => (section !== 'maybeboard' || maybeboardCategory(deck, card) === category)
					&& (card.commander === commander || includeCommanders)
					&& (commander || section === 'tokens'
						|| (matchesColorFilter(card) && (section === 'maybeboard' || matchesFilter(card)))))
				.flatMap(entry => deckCardGroups(entry.card, sort, this.roleIndex, roleLabels).map(group => ({ ...entry, group })));
			const grouped = sort !== 'name';
			if (!commander) entries.sort((a, b) => ((a.group?.order ?? 0) - (b.group?.order ?? 0))
				|| (a.group?.label ?? '').localeCompare(b.group?.label ?? '')
				|| a.card.printing.name.localeCompare(b.card.printing.name));
			if (!entries.length) return;
			const order = this.visibleCardOrder.get(section) ?? [];
			this.visibleCardOrder.set(section, [...new Set([...order, ...entries.map(entry => entry.card)])]);
			const gallery = commander || this.gallery;
			const quantities = new Map<string, number>();
			for (const { card, group } of entries) {
				const label = group?.label ?? '';
				quantities.set(label, (quantities.get(label) ?? 0) + card.quantity);
			}
			const createCategory = (label: string, count: number, key: string) => {
				const details = parent.createEl('details');
				addDeckCategoryHeading(details, label, count);
				rememberCategory(details, key);
				return details;
			};
			const listParent = commander ? createCategory('Commanders', quantities.get('') ?? 0, 'commanders') : parent;
			const listClass = commander ? 'edh-commander-gallery' : gallery ? 'edh-gallery' : 'edh-list';
			let list = grouped ? undefined : listParent.createDiv({ cls: listClass });
			let currentGroup: string | undefined;
			const stack = commander && entries.length === 2 && list ? stackCommanders(list) : undefined;
			for (const { card, index, group } of entries) {
				if (!list || currentGroup !== group?.label) {
					const categoryParent = group
						? createCategory(group.label, quantities.get(group.label) ?? 0, `${sort}:${group.label}`) : listParent;
					list = categoryParent.createDiv({ cls: listClass });
					currentGroup = group?.label;
				}
				const edit = () => this.editCard(card, index, section);
				const remove = () => this.removeCard(index, section);
				const enableStatusMenu = (tile: HTMLElement) => {
					if (issue || !card.notePath) return;
					tile.setAttribute('data-edh-card-context', '');
					const key = section === 'maybeboard' ? maybeboardCardKey(card) : undefined;
					if (key) tile.dataset.maybeboardCard = key;
					cardTargets.set(tile, { card, index, section });
				};
				if (gallery) {
					const frame = showCardImage(list, card.printing, this.images, {
						finish: card.finish,
						openDetails: () => {
							if (!stack?.bringForward(frame)) this.openCardDetails(card, section);
						},
						statuses: card.statuses,
					});
					if (card.quantity > 1) frame.createSpan({
						cls: 'edh-card-quantity',
						text: `×${card.quantity}`,
						attr: { role: 'img', 'aria-label': `${card.quantity} copies` },
					});
					enableCardHoverPreview(frame, '.edh-manager', () => {
						const face = frame.querySelector<HTMLImageElement>(':scope > img:not([hidden])');
						return face?.currentSrc || this.images.get(card.printing, 0);
					}, { centered: true, boundTo: '.edh-manager' });
					if (section !== 'tokens') trackCommanderTile(card, frame);
					stack?.add(frame, card.printing.name);
					if (commander || !this.cardLocations.has(`${section}:${index}`)) this.cardLocations.set(`${section}:${index}`, {
						element: frame, bringForward: stack ? () => { stack.bringForward(frame); } : undefined,
					});
					enableStatusMenu(frame);
					if (canSelectCards && !issue && !card.commander && card.notePath) {
						frame.dataset.edhSelectCard = card.notePath;
					}
					continue;
				}
				const tile = list.createDiv({ cls: 'edh-entry' });
				if (commander || !this.cardLocations.has(`${section}:${index}`)) this.cardLocations.set(`${section}:${index}`, { element: tile });
				enableStatusMenu(tile);
				const details = tile.createDiv();
				details.createEl('strong', { text: card.printing.name });
				details.createEl('small', { text: `${card.quantity}x · ${printingLabel(card.printing)} · ${finishLabels[card.finish]}` });
				const statuses = cardStatuses.filter(status => card.statuses?.includes(status.id));
				if (statuses.length) details.createEl('small', { text: statuses.map(status => status.label).join(' · ') });
				tile.createEl('button', {
					cls: 'edh-list-card-open', attr: { type: 'button', 'aria-label': `View ${card.printing.name}` },
				}).onclick = () => this.openCardDetails(card, section);
				enableCardHoverPreview(tile, '.edh-manager', () => this.images.get(card.printing, 0),
					{ boundTo: '.edh-manager' });
				if (section !== 'tokens') trackCommanderTile(card, tile, details);
				const controls = tile.createDiv({ cls: 'edh-entry-controls edh-list-card-controls' });
				showManaCost(controls, card.printing.manaCost);
				if (issue) continue;
				toolbarIcon(controls, 'sliders-horizontal', `Edit ${card.printing.name}`).onclick = edit;
				const removeButton = toolbarIcon(controls, 'trash-2', `Remove ${card.printing.name}`);
				removeButton.addClass('edh-card-detail-remove');
				removeButton.onclick = remove;
			}
		};
		renderCards(main, false);
		for (const section of ['maybeboard', 'tokens'] as const satisfies readonly SideCardSection[]) {
			const name = sideCardSectionNames[section];
			const panel = main.createEl('details', { cls: 'edh-deck-side-list' });
			const count = deck[section]?.reduce((total, card) => total + card.quantity, 0) ?? 0;
			const issue = deck[`${section}Issue`];
			addDeckCategoryHeading(panel, name, count);
			panel.open = !this.collapsedSideSections.has(section);
			if (issue) {
				panel.createEl('p', { text: issue, attr: { role: 'status' } });
				continue;
			}
			if (scryfallEnabled) {
				const controls = panel.createDiv({ cls: 'edh-toolbar' });
				controls.createEl('button', { text: section === 'tokens' ? 'Add token or game aid' : 'Add to Maybeboard' })
					.onclick = () => this.editCard(undefined, undefined, section);
				if (section === 'tokens') {
					const identify = controls.createEl('button', { text: 'Identify tokens', type: 'button' });
					identify.disabled = !notePath || !!deck.noteIssue || !deck.cards.length;
					identify.onclick = () => this.identifyTokens(deck, identify);
				}
			}
			if (!count) panel.createEl('p', { text: section === 'tokens' ? 'No tokens or game aids yet.' : 'No cards in the Maybeboard yet.' });
			let rendered = false;
			const renderOpenList = () => {
				if (panel.open && !rendered) {
					rendered = true;
					if (section !== 'maybeboard') {
						renderCards(panel, false, section);
						return;
					}
					const update = (change: (current: Deck) => void) => this.run(() => this.save(data => {
						const target = data.decks.find(item => item.notePath === notePath);
						if (!target || target.noteIssue || target.maybeboardIssue) throw new Error('The Maybeboard is unavailable.');
						change(target);
					}));
					showMaybeboardCategories(panel, deck, name => update(target => {
						const categories = target.maybeboardCategories ??= [];
						if (['Uncategorized', ...categories].some(category => category.toLowerCase() === name.toLowerCase())) {
							throw new Error('A category with that name already exists.');
						}
						categories.push(name);
					}), (keys, category) => update(target => {
						if (category && !target.maybeboardCategories?.includes(category)) return;
						const available = new Set(target.maybeboard?.map(maybeboardCardKey));
						const assignments = target.maybeboardAssignments ??= {};
						for (const key of keys) {
							if (!available.has(key)) continue;
							if (category) assignments[key] = category;
							else delete assignments[key];
						}
					}), key => {
						const selected = new Set((deck.maybeboard ?? []).flatMap(card => {
							const key = maybeboardCardKey(card);
							return key && card.notePath && selectedPaths.has(card.notePath) ? [key] : [];
						}));
						return selected.has(key) ? [...selected] : [key];
					}, (group, category) => renderCards(group, false, 'maybeboard', category),
					(group, category) => rememberCategory(group, `maybeboard:${category ?? ''}`));
				}
			};
			panel.ontoggle = () => {
				if (!panel.isConnected) return;
				if (panel.open) this.collapsedSideSections.delete(section);
				else this.collapsedSideSections.add(section);
				renderOpenList();
			};
			renderOpenList();
		}
		renderCards(sidebar, true);
		showDeckTags(sidebar, deck.tags);
		columns.toggleClass('has-deck-sidebar', !!notePath ||
			Array.from(sidebar.children).some(child => child.hasChildNodes()));
		if (notePath) {
			const overview = sidebar.createDiv();

			const stats = sidebar.createDiv();
			refreshStatusCounts = showDeckStats(stats, this.app, summary, this.images, deck, manaFilter, bucket => {
				this.manaFilter = manaFilter === bucket ? undefined : bucket;
				refreshFilter(`[data-mana-bucket="${bucket}"]`);
			}, costFilter, (color, source) => {
				this.costFilter = costFilter === color ? undefined : color;
				refreshFilter(`[data-cost-color="${source}-${color}"]`);
			}, statusFilter, status => {
				this.statusFilter = statusFilter === status ? undefined : status;
				refreshFilter(`[data-card-status-filter="${status}"]`);
			}, isGameChanger, () => { if (this.active) this.renderKeepingScroll(); });
			const sections = sidebar.createDiv();
			showDeckRoleStats(sections, deck.cards, this.roleIndex, roleFilter, role => {
				this.roleStatsOpen = true;
				this.roleFilter = roleFilter === role ? undefined : role;
				refreshFilter(`[data-card-role="${CSS.escape(role)}"]`);
			}, !scryfallEnabled ? 'Enable Scryfall to load card roles.' : this.roleRefreshFailed
				? 'Could not load card roles from Scryfall.' : 'Loading card roles…',
			{
				open: this.roleStatsOpen,
				onToggle: open => { this.roleStatsOpen = open; },
				retry: scryfallEnabled && this.roleRefreshFailed ? () => {
					this.roleStatsOpen = true;
					this.roleRefreshStarted = false;
					this.loadCardRoles(true);
					this.renderKeepingScroll();
				} : undefined,
			});
			void renderDeckSummary(this.app, notePath, overview, sections, summary, deck.cards, this.images,
				card => this.revealCard(notePath, card),
				async (section, expected, draft) => {
					await this.store.update(data => {
						const target = data.decks.find(entry => entry.notePath === notePath);
						if (!target) throw new Error('This deck is unavailable.');
						const key = section === 'Primer' ? 'primer' : 'notes';
						if (target[key]?.replace(/\r\n/g, '\n') !== expected?.replace(/\r\n/g, '\n')) {
							throw new Error('This section changed. Refresh the deck and try again.');
						}
						target[key] = draft;
					});
				});
		}
		restoreSelection?.();
	}
}
