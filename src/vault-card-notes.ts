import { customRoleProperty, customRoleValues, excludedRoleProperty } from './card-roles';
import { cardStatusProperty, cardStatusValues, type CardStatus } from './card-status';
import { getLinkpath, TFile, TFolder, type App, type Vault } from 'obsidian';
import type { DeckCard } from './decks';
import { cardNoteFinishes, createCardNote, enrichCardNote, parseCardNote, properties } from './deck-note-format';
import { decksFolder, ensureFolder } from './vault-folders';

export async function linkedCardNotes(app: App, source: TFile) {
	const files = new Map<string, TFile>();
	for (const { link } of app.metadataCache.getFileCache(source)?.links ?? []) {
		const file = app.metadataCache.getFirstLinkpathDest(getLinkpath(link), source.path);
		if (file?.extension === 'md' && file.path.startsWith(`${decksFolder}/`) && file.parent?.name === 'Cards') {
			files.set(file.path, file);
		}
	}
	const cards = await Promise.all([...files.values()].map(async file => {
		try {
			return { file, printing: parseCardNote(await app.vault.read(file)) };
		} catch {
			return undefined;
		}
	}));
	return cards.filter(card => card !== undefined);
}

export function notesIn(folder: TFolder): TFile[] {
	return folder.children.filter((file): file is TFile => file instanceof TFile && file.extension === 'md');
}

export async function readCardNotes(vault: Vault, folderPath: string) {
	const folder = vault.getAbstractFileByPath(folderPath);
	const files = folder instanceof TFolder ? notesIn(folder) : [];
	const entries = await Promise.all(files.map(async file => {
		try {
			const note = await vault.read(file);
			const fields = properties(note);
			return [file.path, { printing: parseCardNote(note), finishes: cardNoteFinishes(fields.finishes),
				statuses: cardStatusValues(fields[cardStatusProperty]), customRoles: customRoleValues(fields[customRoleProperty]), excludedRoles: customRoleValues(fields[excludedRoleProperty]) }] as const;
		} catch {
			return undefined;
		}
	}));
	return new Map(entries.filter(entry => entry !== undefined));
}

export async function findCardNote(app: App, deckPath: string, printingId: string): Promise<TFile | undefined> {
	const folderPath = `${deckPath.slice(0, deckPath.lastIndexOf('/'))}/Cards`;
	const folder = app.vault.getAbstractFileByPath(folderPath);
	if (!(folder instanceof TFolder)) return undefined;
	const cached = notesIn(folder).find(file => (app.metadataCache.getFileCache(file)?.frontmatter as
		{ id?: unknown } | undefined)?.id === printingId);
	if (cached) return cached;
	const notes = await readCardNotes(app.vault, folderPath);
	const path = [...notes].find(([, note]) => note.printing.id === printingId)?.[0];
	const file = path ? app.vault.getAbstractFileByPath(path) : undefined;
	return file instanceof TFile ? file : undefined;
}

export async function ensureCardNotes(vault: Vault, deckFolder: string, cards: DeckCard[]) {
	const path = `${deckFolder}/Cards`;
	await ensureFolder(vault, path);
	const existing = await readCardNotes(vault, path);
	const byId = new Map([...existing].map(([file, note]) => [note.printing.id, file]));
	const checked = new Set<string>();
	const rows = [];
	for (const card of cards) {
		const printing = card.printing;
		const source = card.copyNoteFrom ? vault.getAbstractFileByPath(card.copyNoteFrom) : undefined;
		if (card.copyNoteFrom && !(source instanceof TFile)) throw new Error('The original card note is unavailable.');
		const copy = source instanceof TFile ? await vault.read(source) : undefined;
		const candidate = byId.get(printing.id);
		const candidateFile = candidate ? vault.getAbstractFileByPath(candidate) : undefined;
		const reusable = copy === undefined || (candidateFile instanceof TFile
			&& !cards.some(entry => entry.notePath === candidate) && await vault.read(candidateFile) === copy);
		let file = card.notePath ?? (reusable ? candidate : undefined);
		if (card.notePath && !existing.has(card.notePath)) {
			throw new Error('The original card note moved. Refresh the deck and try again.');
		}
		if (!file) {
			const base = printing.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
				.replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card';
			const stem = `${path}/${base}`;
			file = `${stem}.md`;
			for (let suffix = 2; vault.getAbstractFileByPath(file); suffix++) file = `${stem}-${suffix}.md`;
			file = (await vault.create(file, (copy === undefined ? undefined : enrichCardNote(copy, printing)) ?? createCardNote(printing, [...new Set(cards
				.filter(entry => !entry.notePath && entry.printing.id === printing.id)
				.map(entry => entry.finish))]))).path;
			byId.set(printing.id, file);
			checked.add(file);
		} else if ((printing.cardText || printing.artist || printing.promoTypes?.length)
			&& existing.get(file)?.printing.id === printing.id && !checked.has(file)) {
			const cardNote = vault.getAbstractFileByPath(file);
			if (cardNote instanceof TFile) {
				const current = await vault.read(cardNote);
				if (enrichCardNote(current, printing) !== current) {
					await vault.process(cardNote, note => enrichCardNote(note, printing));
				}
			}
			checked.add(file);
		}
		card.notePath = file;
		delete card.copyNoteFrom;
		card.statuses = existing.get(file)?.statuses ?? card.statuses;
		card.customRoles = existing.get(file)?.customRoles ?? card.customRoles;
		card.excludedRoles = existing.get(file)?.excludedRoles ?? card.excludedRoles;
		rows.push({ card, path: file });
	}
	return rows;
}


export async function setCardStatus(app: App, file: TFile, status: CardStatus, enabled: boolean): Promise<string[]> {
	let saved: string[] = [];
	await app.fileManager.processFrontMatter(file, (fields: Record<string, unknown>) => {
		const values = new Set(cardStatusValues(fields[cardStatusProperty]));
		if (enabled) values.add(status);
		else values.delete(status);
		saved = [...values];
		if (saved.length) fields[cardStatusProperty] = saved;
		else delete fields[cardStatusProperty];
	});
	return saved;
}
