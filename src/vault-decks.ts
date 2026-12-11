import defaultDeckTemplate from './templates/EDH_Decklist.md';
import { readNoteSection, writeNoteSection } from './note-sections';
import { TFile, TFolder, type App } from 'obsidian';
import { cardStatusProperty } from './card-status';
import { type Deck, type DeckCard, type DeckData, putCard, readDeckStatus, sideCardSections, sideCardSectionNames } from './decks';
import { applyDeckTemplate, properties, readCardLinks, writeDeckProperties, updateCardNote, writeCardLinks } from './deck-note-format';
import { migrateDeckNotes } from './vault-deck-migration';
import { ensureCardNotes, readCardNotes } from './vault-card-notes';
import { deckFolderName, decksFolder, ensureFolder, imagesFolder } from './vault-folders';

function textValues(value: unknown): string[] {
	const items: unknown[] = Array.isArray(value) ? value : [value];
	return [...new Set(items.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean))];
}

function commanderColorIdentity(cards: DeckCard[]): string[] | null | undefined {
	const commanders = cards.filter(card => card.commander);
	if (!commanders.length) return null;
	if (commanders.some(({ printing }) => printing.colorIdentity === undefined)) return undefined;
	const colors = new Set(commanders.flatMap(({ printing }) => printing.colorIdentity ?? []));
	return Object.entries({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })
		.filter(([code]) => colors.has(code)).map(([, name]) => name);
}

function deckNoteUpdate(deck: Deck, previous: Deck): ((note: string) => string) | undefined {
	const changes: Parameters<typeof writeDeckProperties>[1] = {};
	if (deck.artwork !== previous.artwork) changes.artwork = deck.artwork;
	if (deck.owner !== previous.owner) changes.owner = deck.owner;
	if (deck.status !== previous.status) changes.status = deck.status;
	if (deck.theorycrafting !== previous.theorycrafting) changes.theorycrafting = deck.theorycrafting;
	if (deck.opponentDeck !== previous.opponentDeck) changes.opponent_deck = deck.opponentDeck;
	if (JSON.stringify(deck.tags ?? []) !== JSON.stringify(previous.tags ?? [])) changes.tags = deck.tags ?? [];
	if (JSON.stringify(deck.maybeboardCategories) !== JSON.stringify(previous.maybeboardCategories)) {
		changes.maybeboard_categories = deck.maybeboardCategories;
	}
	if (JSON.stringify(deck.maybeboardAssignments) !== JSON.stringify(previous.maybeboardAssignments)) {
		changes.maybeboard_assignments = deck.maybeboardAssignments;
	}
	const updateProperties = Object.keys(changes).length > 0;
	const updatePrimer = deck.primer !== previous.primer;
	const updateNotes = deck.notes !== previous.notes;
	const updateOverview = (deck.overview ?? '') !== (previous.overview ?? '');
	if (!updateProperties && !updatePrimer && !updateNotes && !updateOverview) return;
	return note => {
		let updated = updateProperties ? writeDeckProperties(note, changes) : note;
		if (updateOverview) updated = writeNoteSection(updated, 'Overview', deck.overview ?? '', 2);
		if (updatePrimer) updated = writeNoteSection(updated, 'Primer', deck.primer ?? '', 2);
		if (updateNotes) updated = writeNoteSection(updated, 'Notes', deck.notes ?? '', 2);
		return updated;
	};
}

function groupCardsByNote(cards: DeckCard[]): Map<string, DeckCard[]> {
	const groups = new Map<string, DeckCard[]>();
	for (const card of cards) {
		if (!card.notePath) continue;
		const group = groups.get(card.notePath);
		if (group) group.push(card);
		else groups.set(card.notePath, [card]);
	}
	return groups;
}

export class VaultDecks {
	private snapshots = new Map<string, string>();

	constructor(private app: App) {}

	async initialize(legacy?: Deck[]): Promise<void> {
		const vault = this.app.vault;
		await ensureFolder(vault, decksFolder);
		await ensureFolder(vault, imagesFolder);
		await migrateDeckNotes(vault, legacy ?? []);
	}

	async readTokens(deckPath: string): Promise<DeckCard[] | undefined> {
		const vault = this.app.vault;
		const deckFile = vault.getAbstractFileByPath(deckPath);
		if (!(deckFile instanceof TFile) || !deckFile.parent) return;
		const name = sideCardSectionNames.tokens;
		const folder = `${deckFile.parent.path}/${name}`;
		const file = vault.getAbstractFileByPath(`${folder}/${name}.md`);
		if (!(file instanceof TFile)) return;
		const list = { cards: [] as DeckCard[] };
		await this.readCards(list, folder, await vault.read(file), false);
		return list.cards;
	}

	async read(): Promise<Deck[]> {
		const vault = this.app.vault;
		const folder = await ensureFolder(vault, decksFolder);
		const decks: Deck[] = [];
		this.snapshots.clear();
		for (const directory of folder.children) {
			if (!(directory instanceof TFolder)) continue;
			const file = vault.getAbstractFileByPath(`${directory.path}/Decklist.md`);
			if (!(file instanceof TFile)) continue;
			const note = await vault.read(file);
			const deck: Deck = { name: directory.name, notePath: file.path, cards: [] };
			this.snapshots.set(file.path, note);
			try {
				const { tags, commander, color_identity: colorIdentity, artwork, bracket, theorycrafting, status, owner, opponent_deck: opponentDeck, maybeboard_categories: categories, maybeboard_assignments: assignments } = properties(note);
				deck.tags = textValues(tags);
				if (Array.isArray(categories)) deck.maybeboardCategories = textValues(categories);
				if (assignments && typeof assignments === 'object' && !Array.isArray(assignments)) {
					deck.maybeboardAssignments = Object.fromEntries(Object.entries(assignments as Record<string, unknown>)
						.filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
				}
				const bracketValue = typeof bracket === 'number' || typeof bracket === 'string' ? String(bracket).trim() : '';
				if (/^[1-5]$/.test(bracketValue)) deck.bracket = bracketValue;
				deck.theorycrafting = theorycrafting === true;
				deck.overview = readNoteSection(note, 'Overview');
				deck.status = readDeckStatus(status);
				deck.primer = readNoteSection(note, 'Primer');
				deck.notes = readNoteSection(note, 'Notes');
				if (typeof owner === 'string' && owner.trim()) deck.owner = owner.trim();
				if (deck.owner && typeof opponentDeck === 'string' && opponentDeck.trim()) deck.opponentDeck = opponentDeck.trim();
				if (typeof artwork === 'string' && artwork.trim()) deck.artwork = artwork.trim();
				if (Array.isArray(colorIdentity) || typeof colorIdentity === 'string') {
					deck.colorIdentity = textValues(colorIdentity);
				}
				deck.commanderNames = textValues(commander);
				await this.readCards(deck, directory.path, note);
				const identity = commanderColorIdentity(deck.cards);
				if (identity !== undefined) deck.colorIdentity = identity ?? undefined;
			} catch (error) {
				deck.noteIssue = error instanceof Error ? error.message : 'Could not read the deck list.';
			}
			for (const section of sideCardSections) {
				const name = sideCardSectionNames[section];
				const sectionFolder = `${directory.path}/${name}`;
				const sectionFile = vault.getAbstractFileByPath(`${sectionFolder}/${name}.md`);
				if (!(sectionFile instanceof TFile)) continue;
				try {
					const sectionNote = await vault.read(sectionFile);
					this.snapshots.set(sectionFile.path, sectionNote);
					const list = { cards: [] as DeckCard[] };
					await this.readCards(list, sectionFolder, sectionNote, false);
					deck[section] = list.cards;
				} catch (error) {
					deck[`${section}Issue`] = error instanceof Error ? error.message : `Could not read ${name}.`;
				}
			}
			decks.push(deck);
		}
		return decks.sort((a, b) => a.name.localeCompare(b.name));
	}

	async write(next: DeckData, previous: DeckData): Promise<void> {
		const vault = this.app.vault;
		for (const deck of next.decks) {
			const old = previous.decks.find(item => item.notePath === deck.notePath);
			const cardsChanged = !old || JSON.stringify(deck.cards) !== JSON.stringify(old.cards);
			const identity = cardsChanged ? commanderColorIdentity(deck.cards) : undefined;
			if (identity !== undefined) deck.colorIdentity = identity ?? undefined;
			if (!deck.notePath) {
				const template = vault.getAbstractFileByPath('Assets/Templates/EDH_Decklist.md');
				const source = template instanceof TFile ? await vault.read(template) : defaultDeckTemplate;
				const base = applyDeckTemplate(source, deck);
				const folder = await ensureFolder(vault, this.availableFolder(deck.name));
				const rows = await ensureCardNotes(vault, folder.path, deck.cards);
				const note = writeCardLinks(base, rows);
				const file = await vault.create(`${folder.path}/Decklist.md`, note);
				this.snapshots.set(file.path, note);
				deck.notePath = file.path;
				deck.name = folder.name;
				continue;
			}
			if (!old || JSON.stringify(deck) === JSON.stringify(old)) continue;
			const file = this.fileFor(deck.notePath);
			const expected = this.snapshots.get(file.path);
			const folder = file.parent;
			if (!folder) throw new Error('The deck folder is unavailable.');
			const destination = deck.maybeboard?.some(card => card.copyNoteFrom) ? 'maybeboard'
				: deck.cards.some(card => card.copyNoteFrom) ? 'cards' : undefined;
			if (destination) {
				const movedPaths = new Set(deck[destination]?.map(card => card.copyNoteFrom));
				const sources = (['cards', ...sideCardSections] as const).filter(section =>
					section !== destination && old[section]?.some(card => card.notePath && movedPaths.has(card.notePath)));
				const changed: { file: TFile; before: string; after: string }[] = [];
				try {
					for (const section of sources) {
						const name = section === 'cards' ? undefined : sideCardSectionNames[section];
						const sourceFolder = name ? `${folder.path}/${name}` : folder.path;
						const source = name ? this.fileFor(`${sourceFolder}/${name}.md`) : file;
						const before = this.snapshots.get(source.path);
						if (before === undefined) throw new Error('The source card list is unavailable. Refresh the deck and try again.');
						await this.updateCardList(source, sourceFolder, deck[section] ?? [], old[section] ?? [], { moving: true, identity: section === 'cards' ? identity : undefined });
						changed.push({ file: source, before, after: this.snapshots.get(source.path) ?? before });
					}
					if (destination === 'maybeboard') {
						await this.writeSideList(folder.path, 'Maybeboard', deck.maybeboard ?? [], old.maybeboard ?? []);
					} else {
						await this.updateCardList(file, folder.path, deck.cards, old.cards, { identity });
					}
				} catch (error) {
					for (const change of changed.reverse()) {
						await vault.process(change.file, current => {
							if (current !== change.after) throw new Error('The source list changed during the move. Refresh the deck to review it.');
							return change.before;
						});
						this.snapshots.set(change.file.path, change.before);
					}
					throw error;
				}
				continue;
			}
			const updateDeckNote = deckNoteUpdate(deck, old);
			if (deck.name !== old.name) {
				const oldPath = file.path;
				if (await vault.read(file) !== expected) throw new Error('The deck note changed. Reopen the deck manager.');
				const destination = this.availableFolder(deck.name, folder.path);
				if (destination !== folder.path) await this.app.fileManager.renameFile(folder, destination);
				deck.notePath = file.path;
				deck.name = folder.name;
				const oldFolder = oldPath.slice(0, oldPath.lastIndexOf('/'));
				const note = await vault.process(file, content => {
					const moved = content.replaceAll(`[[${oldFolder}/Cards/`, `[[${destination}/Cards/`);
					return updateDeckNote ? updateDeckNote(moved) : moved;
				});
				for (const section of sideCardSections) {
					const name = sideCardSectionNames[section];
					const oldSectionPath = `${oldFolder}/${name}/${name}.md`;
					const newSectionPath = `${destination}/${name}/${name}.md`;
					const sectionFile = vault.getAbstractFileByPath(newSectionPath);
					if (sectionFile instanceof TFile) {
						const sectionNote = await vault.process(sectionFile, content => content.replaceAll(
							`[[${oldFolder}/${name}/Cards/`, `[[${destination}/${name}/Cards/`,
						));
						this.snapshots.set(newSectionPath, sectionNote);
					}
					this.snapshots.delete(oldSectionPath);
				}
				for (const card of [...deck.cards, ...sideCardSections.flatMap(section => deck[section] ?? [])]) {
					if (card.notePath) card.notePath = destination + card.notePath.slice(oldFolder.length);
				}
				this.snapshots.delete(oldPath);
				this.snapshots.set(file.path, note);
			} else {
				if (updateDeckNote) {
					const note = await vault.process(file, current => {
						if (current !== expected) throw new Error('The deck note changed. Refresh and try again.');
						return updateDeckNote(current);
					});
					this.snapshots.set(file.path, note);
				}
				if (cardsChanged) {
					await this.updateCardList(file, folder.path, deck.cards, old.cards, { identity });
				}
				for (const section of sideCardSections) {
					if (JSON.stringify(deck[section]) !== JSON.stringify(old[section])) {
						await this.writeSideList(folder.path, sideCardSectionNames[section], deck[section] ?? [], old[section] ?? []);
					}
				}
			}
		}
		for (const deck of previous.decks) {
			if (!deck.notePath || next.decks.some(item => item.notePath === deck.notePath)
				|| !this.snapshots.has(deck.notePath)) continue;
			const file = this.fileFor(deck.notePath);
			if (!file.parent || await vault.read(file) !== this.snapshots.get(file.path)) {
				throw new Error('The deck note changed. Reopen the deck manager and try again.');
			}
			await this.app.fileManager.trashFile(file.parent);
			this.snapshots.delete(deck.notePath);
		}
	}

	private async writeSideList(deckFolder: string, name: string, cards: DeckCard[], previous: DeckCard[]): Promise<void> {
		const vault = this.app.vault;
		const folder = `${deckFolder}/${name}`;
		const path = `${folder}/${name}.md`;
		const file = vault.getAbstractFileByPath(path);
		if (file instanceof TFile) {
			await this.updateCardList(file, folder, cards, previous);
		} else {
			if (this.snapshots.has(path)) throw new Error(`${name} moved. Refresh the deck and try again.`);
			if (!cards.length) return;
			await ensureFolder(vault, folder);
			const note = writeCardLinks('', await ensureCardNotes(vault, folder, cards));
			await vault.create(path, note);
			this.snapshots.set(path, note);
		}
	}

	private async updateCardList(file: TFile, folderPath: string, cards: DeckCard[], previous: DeckCard[],
		{ moving = false, identity }: { moving?: boolean; identity?: string[] | null } = {}): Promise<void> {
		const vault = this.app.vault;
		const expected = this.snapshots.get(file.path);
		if (expected === undefined || await vault.read(file) !== expected) {
			throw new Error('The card list changed. Refresh the deck and try again.');
		}
		const rows = await ensureCardNotes(vault, folderPath, cards);
		const groups = groupCardsByNote(cards);
		const previousGroups = groupCardsByNote(previous);
		const removedPaths = moving ? [] : [...previousGroups.keys()].filter(path => !groups.has(path));
		const changes = [...groups].flatMap(([path, group]) => {
			const printing = group[0]!.printing;
			const finishes = [...new Set(group.map(card => card.finish))].sort();
			const before = previousGroups.get(path);
			const oldFinishes = [...new Set(before?.map(card => card.finish))].sort();
			const oldId = before?.[0]?.printing.id ?? printing.id;
			return oldId !== printing.id || finishes.join() !== oldFinishes.join()
				? [{ path, oldId, printing, finishes }] : [];
		});
		const note = await vault.process(file, existing => {
			if (existing !== expected) throw new Error('The card list changed. Reopen the deck manager and try again.');
			const updated = writeCardLinks(existing, rows);
			return identity === undefined ? updated : writeDeckProperties(updated, { color_identity: identity });
		});
		const applied: { file: TFile; before: string; after: string }[] = [];
		try {
			for (const { path, oldId, printing, finishes } of changes) {
				const cardFile = this.fileFor(path);
				await vault.process(cardFile, before => {
					const after = updateCardNote(before, oldId, printing, finishes);
					applied.push({ file: cardFile, before, after });
					return after;
				});
			}
			for (const path of removedPaths) {
				const cardFile = vault.getAbstractFileByPath(path);
				if (!(cardFile instanceof TFile)) continue;
				await vault.process(cardFile, before => {
					if (!(cardStatusProperty in properties(before))) return before;
					const after = writeDeckProperties(before, { [cardStatusProperty]: undefined });
					applied.push({ file: cardFile, before, after });
					return after;
				});
			}
		} catch (error) {
			for (const change of applied.reverse()) {
				await vault.process(change.file, current => current === change.after ? change.before : current);
			}
			if (expected !== undefined && note !== expected) {
				await vault.process(file, current => current === note ? expected : current);
			}
			throw error;
		}
		this.snapshots.set(file.path, note);
	}

	private async readCards(deck: Pick<Deck, 'cards'>, path: string, note: string, allowCommanders = true): Promise<void> {
		const cards = await readCardNotes(this.app.vault, `${path}/Cards`);
		const rows = readCardLinks(note);
		const issues: string[] = [];
		for (const row of rows) {
			const basename = row.link.split('/').pop() ?? '';
			const target = basename.endsWith('.md') ? basename : `${basename}.md`;
			const notePath = `${path}/Cards/${target}`;
			const cardNote = cards.get(notePath);
			if (!cardNote) {
				issues.push(row.link);
				continue;
			}
			const { printing, finishes, statuses, customRoles, excludedRoles } = cardNote;
			const finish = finishes.length === 1 && !finishes.includes(row.finish) ? finishes[0]! : row.finish;
			putCard(deck, { printing: { ...printing, finishes: [...new Set([...printing.finishes, finish])] },
				notePath, finish, statuses, customRoles, excludedRoles, quantity: row.quantity,
				commander: allowCommanders && row.commander });
		}
		if (issues.length) throw new Error(`Check these card links: ${issues.join(', ')}.`);
	}

	private fileFor(path: string): TFile {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) throw new Error('The deck note moved. Reopen the deck manager and try again.');
		return file;
	}

	private availableFolder(name: string, current?: string): string {
		const base = `${decksFolder}/${deckFolderName(name)}`;
		let path = base;
		for (let suffix = 2; path !== current && this.app.vault.getAbstractFileByPath(path); suffix++) path = `${base} (${suffix})`;
		return path;
	}
}
