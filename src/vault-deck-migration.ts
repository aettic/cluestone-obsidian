import { getFrontMatterInfo, TFile, type Vault } from 'obsidian';
import { type Deck, type DeckCard, putCard } from './decks';
import { properties, readCardLinks, writeCardLinks } from './deck-note-format';
import { printingKey, readDeckNote } from './legacy-deck-note';
import { ensureCardNotes, notesIn, readCardNotes } from './vault-card-notes';
import { deckFolderName, decksFolder, ensureFolder } from './vault-folders';

const backupFolder = 'Cluestone/Assets/Deck Backups';

export async function migrateDeckNotes(vault: Vault, legacy: Deck[]): Promise<void> {
	const root = await ensureFolder(vault, decksFolder);
	const migratedNames = new Set<string>();
	for (const file of notesIn(root)) {
		const note = await vault.read(file);
		const parsed = readDeckNote(note);
		if (!parsed) continue;
		const deck: Deck = { name: file.basename, cards: [] };
		for (const { identifier, language, finish, quantity, commander, name } of parsed.rows) {
			const printing = parsed.printings.get(printingKey(identifier.set, identifier.collector_number, language));
			if (!printing) throw new Error(`Missing printing for ${name} in ${file.name}.`);
			putCard(deck, { printing, finish, quantity, commander });
		}
		await migrateDeck(vault, deck, `flat note: ${file.name}`);
		migratedNames.add(deckFolderName(deck.name));
		await ensureFolder(vault, backupFolder);
		const base = `${backupFolder}/${file.basename}`;
		let backup = `${base}.md`;
		for (let suffix = 2; vault.getAbstractFileByPath(backup); suffix++) backup = `${base} (${suffix}).md`;
		if (await vault.read(file) !== note) throw new Error(`${file.name} changed during migration. Reload Obsidian to retry.`);
		await vault.rename(file, backup);
	}
	for (const [index, deck] of legacy.entries()) {
		if (!migratedNames.has(deckFolderName(deck.name))) {
			await migrateDeck(vault, deck, `plugin data: ${index}`);
		}
	}
}

async function migrateDeck(vault: Vault, deck: Deck, source: string): Promise<void> {
	const folder = await ensureFolder(vault, `${decksFolder}/${deckFolderName(deck.name)}`);
	const path = `${folder.path}/Decklist.md`;
	const existing = vault.getAbstractFileByPath(path);
	if (existing && !(existing instanceof TFile)) throw new Error(`“${path}” is occupied by a folder.`);
	const note = existing ? await vault.read(existing) : '';
	const fields = properties(note);
	if (fields.edh_migration === source) return;
	// A migrated note is authoritative if an older plugin-data backup also exists.
	if (fields.edh_migration && source.startsWith('plugin data:')) return;

	const commander = fields.commander;
	const commanders = (Array.isArray(commander) ? commander : [commander])
		.filter((name): name is string => typeof name === 'string').map(name => name.trim().toLowerCase());
	const cards: DeckCard[] = deck.cards.map(card => ({
		...card, commander: card.commander || commanders.includes(card.printing.name.toLowerCase()),
	}));
	const known = await readCardNotes(vault, `${folder.path}/Cards`);
	for (const row of readCardLinks(note)) {
		const basename = (row.link.split('/').pop() ?? '').replace(/\.md$/i, '');
		const printing = known.get(`${folder.path}/Cards/${basename}.md`)?.printing;
		if (!printing || !printing.finishes.includes(row.finish)) throw new Error(`Check ${row.link} in ${path} before migrating.`);
		const index = cards.findIndex(card => card.printing.id === printing.id && card.finish === row.finish);
		const current = cards[index];
		const card = { printing, finish: row.finish, quantity: row.quantity, commander: row.commander || !!current?.commander };
		if (index >= 0) cards[index] = card;
		else cards.push(card);
	}
	const rows = await ensureCardNotes(vault, folder.path, cards);
	const basenames = new Set(rows.map(row => row.path.split('/').pop()?.replace(/\.md$/i, '')));
	const bodyStart = getFrontMatterInfo(note).contentStart;
	const firstHeading = note.slice(bodyStart).search(/^#+[ \t]/m);
	const introEnd = firstHeading === -1 ? note.length : bodyStart + firstHeading;
	const intro = note.slice(bodyStart, introEnd).replace(/^\[\[([^\]|]+)(?:\|[^\]]+)?\]\][ \t]*(?:\r?\n|$)/gm,
		(line: string, link: string) => basenames.has(link.split('/').pop()?.replace(/\.md$/i, '')) ? '' : line);
	const clean = note.slice(0, bodyStart) + intro + note.slice(introEnd);
	const migrated = writeCardLinks(clean, rows, source);
	if (existing) {
		await vault.process(existing, current => {
			if (current !== note) throw new Error(`${path} changed during migration. Reload Obsidian to retry.`);
			return migrated;
		});
	} else {
		await vault.create(path, migrated);
	}
}
