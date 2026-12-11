import { getLinkpath, getFrontMatterInfo, stringifyYaml, TFile, TFolder, type App, type Vault } from 'obsidian';
import { properties } from './deck-note-format';
import { readNoteSection, writeNoteSection } from './note-sections';
import { ensureFolder } from './vault-folders';

export const opponentsFolder = 'Cluestone/Opponents';

export interface OpponentDeck {
	owner: string;
	name: string;
	commander: string;
	commanderPromoTypes?: string[];
	bracket: string;
	colorIdentity: string[];
	artwork: string;
	manaCost: string;
	manaValue?: number;
	cardText: string;
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function textList(value: unknown): string[] {
	return [...new Set((Array.isArray(value) ? value : [value]).map(text).filter(Boolean))];
}

export function opponentDeckFiles(vault: Vault): TFile[] {
	const root = vault.getAbstractFileByPath(opponentsFolder);
	if (!(root instanceof TFolder)) return [];
	return root.children.flatMap(owner => owner instanceof TFolder
		? owner.children.filter((file): file is TFile => file instanceof TFile && file.extension === 'md')
		: []).sort((a, b) => a.path.localeCompare(b.path));
}

export function linkedOpponentDeck(app: App, value: string | undefined, sourcePath: string): TFile | undefined {
	if (!value) return;
	const path = getLinkpath(value.replace(/^\[\[|\]\]$/g, '').split('|')[0] ?? '');
	const file = app.metadataCache.getFirstLinkpathDest(path, sourcePath) ?? app.vault.getAbstractFileByPath(path);
	return file instanceof TFile && file.path.startsWith(`${opponentsFolder}/`) ? file : undefined;
}

export function readOpponentDeck(file: TFile, note: string): OpponentDeck {
	const fields = properties(note);
	return {
		owner: file.parent?.name ?? '',
		name: file.basename,
		commander: text(fields.commander),
		commanderPromoTypes: textList(fields.commander_promo_types),
		bracket: typeof fields.bracket === 'number' ? String(fields.bracket) : text(fields.bracket),
		colorIdentity: textList(fields.color_identity),
		artwork: text(fields.artwork),
		manaCost: text(fields.commander_mana_cost),
		manaValue: typeof fields.commander_mana_value === 'number' ? fields.commander_mana_value : undefined,
		cardText: readNoteSection(note, 'Card text') ?? '',
	};
}

function noteName(name: string, label: string): string {
	const value = name.trim();
	if (!value || /^[.]|[.]$|[<>:"/\\|?*#[\]^]/.test(value) || Array.from(value).some(character => character < ' ')) {
		throw new Error(`Enter a valid ${label} without slashes or special filename characters.`);
	}
	return value;
}

function writeOpponentDeck(note: string, deck: OpponentDeck): string {
	const fields: Record<string, unknown> = {
		...properties(note),
		commander: deck.commander || null,
		bracket: deck.bracket || null,
		color_identity: deck.colorIdentity,
		artwork: deck.artwork || null,
		commander_mana_cost: deck.manaCost || null,
		commander_mana_value: deck.manaValue ?? null,
	};
	delete fields.tags;
	if (deck.commanderPromoTypes?.length) fields.commander_promo_types = deck.commanderPromoTypes;
	else delete fields.commander_promo_types;
	const newline = note.includes('\r\n') ? '\r\n' : '\n';
	const yaml = stringifyYaml(fields).trimEnd().replace(/\n/g, newline);
	const body = note.slice(getFrontMatterInfo(note).contentStart);
	const updated = `---${newline}${yaml}${newline}---${newline}${body}`;
	return deck.cardText || readNoteSection(note, 'Card text') !== undefined
		? writeNoteSection(updated, 'Card text', deck.cardText, 2) : updated;
}

export async function saveOpponentDeck(app: App, deck: OpponentDeck, original?: { file: TFile; note: string }): Promise<void> {
	const owner = noteName(deck.owner, 'opponent name');
	const name = noteName(deck.name, 'deck name');
	const folder = `${opponentsFolder}/${owner}`;
	const path = `${folder}/${name}.md`;
	const { vault, fileManager } = app;
	const file = original?.file;
	const existing = vault.getAbstractFileByPath(path);
	if (existing && existing !== file) throw new Error('That opponent already has a deck with this name.');
	const updated = writeOpponentDeck(original?.note ?? '', deck);
	if (original && await vault.read(original.file) !== original.note) {
		throw new Error('This note changed. Reopen the editor and try again.');
	}
	await ensureFolder(vault, folder);
	if (!original) {
		await vault.create(path, updated);
		return;
	}
	const previousPath = original.file.path;
	if (previousPath !== path) await fileManager.renameFile(original.file, path);
	try {
		await vault.process(original.file, current => {
			if (current !== original.note) throw new Error('This note changed. Reopen the editor and try again.');
			return updated;
		});
	} catch (error) {
		if (previousPath !== path && !vault.getAbstractFileByPath(previousPath)) {
			await fileManager.renameFile(original.file, previousPath);
		}
		throw error;
	}
}
