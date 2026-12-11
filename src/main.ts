import { flipHoveredCard } from './ui/card-flip';
import type { DeckCard } from './decks';
import { CardRoleCache } from './card-roles';
import { setCustomCardStatuses } from './card-status';
import { clearCardTagMenuIcons } from './ui/card-tag-icons';
import { showCluestoneSpotlight } from './ui/cluestone-spotlight';
import { addIcon, Notice, Plugin, removeIcon, type TFile } from 'obsidian';
import { DeckStore, type DeckData } from './decks';
import { ImageCache } from './image-cache';
import { Scryfall } from './scryfall';
import { CluestoneSettings } from './settings';
import { GoldfishView, goldfishViewType } from './ui/goldfish-view';
import { DeckManager } from './ui/deck-manager';
import { deckManagerViewType, openDeckView } from './ui/deck-navigation';
import { showCluestoneActivity } from './ui/cluestone-activity';
import { CluestoneHome, cluestoneHomeViewType, cluestoneLogoIcon } from './ui/cluestone-home';
import { cluestoneRibbonIcon } from './ui/cluestone-ribbon-icon';
import { lifeReplayViewType } from './life-replay';
import { LifeTracker, lifeTrackerViewType } from './ui/life-tracker';
import { OpponentDecksView, opponentDecksViewType } from './ui/opponent-decks-view';
import { VaultDecks } from './vault-decks';

interface PluginData extends Partial<DeckData> {
	vaultMigrationDone?: boolean;
}

export default class Cluestone extends Plugin {
	private images?: ImageCache;
	private unloaded = false;

	async onload(): Promise<void> {
		const raw = (await this.loadData() as PluginData | null) ?? {};
		const api = new Scryfall(this.manifest.version);
		const notes = new VaultDecks(this.app);
		const store = new DeckStore(raw, async (next, previous) => {
			await initialize();
			await notes.write(next, previous);
			if (next.scryfallEnabled !== previous.scryfallEnabled
				|| JSON.stringify(next.customCardStatuses) !== JSON.stringify(previous.customCardStatuses)) {
				const settings = { scryfallEnabled: next.scryfallEnabled, customCardStatuses: next.customCardStatuses };
				await this.saveData({ ...raw, ...settings });
				Object.assign(raw, settings);
				setCustomCardStatuses(next.customCardStatuses);
			}
		});
		setCustomCardStatuses(store.data.customCardStatuses);
		const images = new ImageCache(this.app.vault, () => store.data.scryfallEnabled, this.manifest.version);
		this.images = images;
		const roles = new CardRoleCache(this.app.vault, api, () => !this.unloaded && store.data.scryfallEnabled);
		let setup: Promise<void> | undefined;
		const initialize = () => setup ??= notes.initialize(raw.vaultMigrationDone ? undefined : raw.decks).then(async () => {
			if (raw.vaultMigrationDone) return;
			await this.saveData({ ...raw, vaultMigrationDone: true });
			raw.vaultMigrationDone = true;
		}).catch((error: unknown) => {
			setup = undefined;
			throw error;
		});
		const report = (error: unknown) => {
			new Notice(error instanceof Error ? error.message : 'Could not open the vault deck notes.');
		};
		this.app.workspace.onLayoutReady(() => {
			if (!this.unloaded) void initialize().catch(report);
		});
		const workspace = this.app.workspace;
		const flipDocuments = new WeakSet<Document>();
		const registerFlipDocument = (document: Document) => {
			if (flipDocuments.has(document)) return;
			flipDocuments.add(document);
			this.registerDomEvent(document, 'keydown', event => flipHoveredCard(document, event), true);
		};
		registerFlipDocument(workspace.containerEl.ownerDocument);
		workspace.iterateAllLeaves(leaf => { registerFlipDocument(leaf.view.containerEl.ownerDocument); });
		this.registerEvent(workspace.on('window-open', (_window, view) => registerFlipDocument(view.document)));
		let openingTracker = false;
		const openLifeTracker = async () => {
			if (openingTracker || this.unloaded) return;
			openingTracker = true;
			try {
				let leaf = workspace.getLeavesOfType(lifeTrackerViewType)[0];
				if (!leaf) {
					leaf = workspace.getLeaf('tab');
					await leaf.setViewState({ type: lifeTrackerViewType, active: true });
				}
				if (!this.unloaded) await workspace.revealLeaf(leaf);
			} catch (error) {
				new Notice(error instanceof Error ? error.message : 'Could not open the Life tracker.');
			} finally {
				openingTracker = false;
			}
		};
		let openingOpponents = false;
		const openOpponents = async () => {
			if (openingOpponents || this.unloaded) return;
			openingOpponents = true;
			try {
				let leaf = workspace.getLeavesOfType(opponentDecksViewType)[0];
				if (leaf?.view instanceof OpponentDecksView) await leaf.view.refresh();
				if (!leaf) {
					leaf = workspace.getLeaf('tab');
					await leaf.setViewState({ type: opponentDecksViewType, active: true });
				}
				if (!this.unloaded) await workspace.revealLeaf(leaf);
			} catch (error) {
				new Notice(error instanceof Error ? error.message : 'Could not open opponent decks.');
			} finally {
				openingOpponents = false;
			}
		};
		let openingPlaytest = false;
		const openPlaytest = async (entry?: { deckPath: string; file: TFile }) => {
			if (openingPlaytest || this.unloaded) return;
			openingPlaytest = true;
			try {
				await initialize();
				if (this.unloaded) return;
				let leaf = workspace.getLeavesOfType(goldfishViewType)[0];
				if (!leaf) {
					leaf = workspace.getLeaf('tab');
					await leaf.setViewState({ type: goldfishViewType, active: true });
				}
				await leaf.loadIfDeferred();
				if (this.unloaded) return;
				await workspace.revealLeaf(leaf);
				if (leaf.view instanceof GoldfishView) {
					if (entry) await leaf.view.openSavedSession(entry.deckPath, entry.file);
					else leaf.view.showSessions();
				}
			} catch (error) {
				report(error);
			} finally {
				openingPlaytest = false;
			}
		};
		const openPlaytestSessions = () => openPlaytest();
		this.registerView(deckManagerViewType, leaf => new DeckManager(leaf, store, api, images, roles, async () => {
			await initialize();
			await store.reload(() => notes.read());
		}, openOpponents, openLifeTracker, openPlaytestSessions, () => openHome()));
		let opening = false;
		const open = async () => {
			if (opening || this.unloaded) return;
			opening = true;
			try {
				let leaf = workspace.getLeavesOfType(deckManagerViewType)[0];
				if (!leaf) {
					leaf = workspace.getLeaf('tab');
					await leaf.setViewState({ type: deckManagerViewType, active: true });
				}
				if (this.unloaded) return;
				if (leaf.view instanceof DeckManager) await leaf.view.showLanding();
				await workspace.revealLeaf(leaf);
			} catch (error) {
				report(error);
			} finally {
				opening = false;
			}
		};
		const loadDeck = async (path: string) => {
			const deck = store.data.decks.find(deck => deck.notePath === path);
			if (deck) return deck;
			await initialize();
			return (await notes.read()).find(deck => deck.notePath === path);
		};
		const showDeck = (deckPath: string, reveal = false, card?: DeckCard) => openDeckView(this.app, deckPath, reveal, card);
		this.registerView(goldfishViewType, leaf => new GoldfishView(leaf, loadDeck, images, {
			home: () => { void open(); },
			opponents: () => { void openOpponents(); },
			lifeTracker: () => { void openLifeTracker(); },
			cluestoneHome: () => { void openHome(); },
		}, showDeck, path => notes.readTokens(path)));
		this.registerView(opponentDecksViewType, leaf => new OpponentDecksView(leaf, api, images,
			() => store.data.scryfallEnabled, open, openLifeTracker, openPlaytestSessions, () => openHome(), path => showDeck(path, true)));
		this.registerView(lifeTrackerViewType, leaf => new LifeTracker(leaf, open, openOpponents, images, api,
			() => store.data.scryfallEnabled, openPlaytestSessions, () => openHome()));
		this.registerView(lifeReplayViewType, leaf => new LifeTracker(leaf, open, openOpponents, images, api,
			() => false, openPlaytestSessions, () => openHome(), true, openLifeTracker));
		addIcon(cluestoneLogoIcon, cluestoneRibbonIcon);
		this.register(() => removeIcon(cluestoneLogoIcon));
		this.registerView(cluestoneHomeViewType, leaf => new CluestoneHome(leaf, {
			decks: open, opponents: openOpponents, lifeTracker: openLifeTracker, goldfishing: openPlaytestSessions,
		}, async container => {
			await initialize();
			if (container.isConnected) await showCluestoneActivity(container, this.app, images, loadDeck,
				(deckPath, file) => openPlaytest({ deckPath, file }));
		}, async container => {
			await initialize();
			const decks = await notes.read();
			showCluestoneSpotlight(container, this.app, images, decks, (path, card) => showDeck(path, true, card).catch(report),
				api);
		}));
		let openingHome = false;
		const openHome = async () => {
			if (openingHome || this.unloaded) return;
			openingHome = true;
			try {
				let leaf = workspace.getLeavesOfType(cluestoneHomeViewType)[0];
				if (!leaf) {
					leaf = workspace.getLeaf('tab');
					await leaf.setViewState({ type: cluestoneHomeViewType, active: true });
				}
				if (!this.unloaded) await workspace.revealLeaf(leaf);
			} catch (error) {
				report(error);
			} finally {
				openingHome = false;
			}
		};
		this.addRibbonIcon('layers', 'Cluestone', () => { void openHome(); });
		this.addCommand({ id: 'open-cluestone-home', name: 'Open Cluestone home', callback: () => { void openHome(); } });
		this.addCommand({ id: 'open-playtest-sessions', name: 'Open playtest sessions', callback: () => { void openPlaytestSessions(); } });
		this.addCommand({ id: 'open-deck-manager', name: 'Open deck manager', callback: () => { void open(); } });
		this.addCommand({ id: 'open-opponent-decks', name: 'Open opponent decks', callback: () => { void openOpponents(); } });
		this.addSettingTab(new CluestoneSettings(this.app, this, store, () => {
			for (const { view } of this.app.workspace.getLeavesOfType(deckManagerViewType)) {
				if (view instanceof DeckManager) view.refreshCardTags();
			}
		}));
	}

	onunload(): void {
		this.unloaded = true;
		this.images?.stop();
		clearCardTagMenuIcons();
	}
}
