import { TFile, TFolder, type App, type Vault } from 'obsidian';
import { deckArtworkFile } from './deck-artwork-file';
import { parseCardNote, properties, readCardLinks } from './deck-note-format';
import type { ImageCache } from './image-cache';
import { linkedOpponentDeck, opponentDeckFiles, opponentsFolder } from './opponent-decks';
import type { Scryfall } from './scryfall';
import { readCardNotes } from './vault-card-notes';
import { decksFolder } from './vault-folders';

export function seatDeck(path: string) {
	const parts = path.split('/');
	const folder = parts[2];
	const filename = parts[3];
	if (parts.length !== 4 || !folder || !filename || !/\.md$/i.test(filename)) return;
	if (path.startsWith(`${decksFolder}/`) && filename === 'Decklist.md') return { player: 'Taylor', name: folder };
	if (path.startsWith(`${opponentsFolder}/`)) return { player: folder, name: filename.slice(0, -3) };
	return undefined;
}

export function seatDeckFiles(vault: Vault): { own: TFile[]; opponents: TFile[] } {
	const root = vault.getAbstractFileByPath(decksFolder);
	const own = root instanceof TFolder ? root.children.flatMap(folder => {
		if (!(folder instanceof TFolder)) return [];
		const file = vault.getAbstractFileByPath(`${folder.path}/Decklist.md`);
		return file instanceof TFile ? [file] : [];
	}) : [];
	return {
		own: own.sort((a, b) => a.path.localeCompare(b.path)),
		opponents: opponentDeckFiles(vault),
	};
}

export type SeatArtworkLookup = (path: string, linked?: ReadonlyMap<string, TFile[]>) => Promise<string | undefined>;

export async function linkedDeckArtwork(
	app: App, files: readonly TFile[], images: ImageCache, api: Scryfall, online: () => boolean,
): Promise<string | undefined> {
	for (const file of files) {
		const artwork = await seatArtwork(app, file.path, images, api, online).catch(() => undefined);
		if (artwork) return artwork;
	}
	return undefined;
}

export async function seatArtwork(
	app: App, path: string, images: ImageCache, api: Scryfall, online: () => boolean, linked?: ReadonlyMap<string, TFile[]>,
): Promise<string | undefined> {
	const deck = seatDeck(path);
	const file = app.vault.getAbstractFileByPath(path);
	if (!deck || !(file instanceof TFile)) return undefined;
	if (path.startsWith(`${opponentsFolder}/`)) {
		const sources = (linked ?? await findLinkedDecks(app)).get(path);
		const art = sources && await linkedDeckArtwork(app, sources, images, api, online);
		if (art) return art;
	}
	const note = await app.vault.read(file);
	const { commander, artwork } = properties(note);
	const name: unknown = Array.isArray(commander) ? commander[0] : commander;
	const image = typeof artwork === 'string' ? deckArtworkFile(app, { artwork, notePath: path }) : undefined;
	if (image) return app.vault.getResourcePath(image);
	if (path.startsWith(`${decksFolder}/`) && file.parent) {
		const row = readCardLinks(note).find(card => card.commander);
		const base = row?.link.split('/').pop()?.replace(/\.md$/i, '');
		if (base) {
			const card = app.vault.getAbstractFileByPath(`${file.parent.path}/Cards/${base}.md`);
			if (card instanceof TFile) {
				const art = await images.getArt(parseCardNote(await app.vault.read(card)));
				if (art) return art;
			}
		} else if (typeof name === 'string') {
			const notes = await readCardNotes(app.vault, `${file.parent.path}/Cards`);
			const card = [...notes.values()].find(({ printing }) => printing.name === name);
			if (card) {
				const art = await images.getArt(card.printing);
				if (art) return art;
			}
		}
	}
	if (online() && typeof name === 'string' && name.trim()) {
		const printing = await api.named(name);
		if (printing) return images.getArt(printing);
	}
	return undefined;
}

export async function findLinkedDecks(app: App): Promise<Map<string, TFile[]>> {
	const matches = await Promise.all(seatDeckFiles(app.vault).own.map(async file => {
		const note = await app.vault.cachedRead(file).catch(() => undefined);
		if (!note) return;
		const { owner, opponent_deck: link } = properties(note);
		const opponent = typeof owner === 'string' && owner.trim() && typeof link === 'string'
			? linkedOpponentDeck(app, link, file.path) : undefined;
		return opponent ? { opponent, file } : undefined;
	}));
	const linked = new Map<string, TFile[]>();
	for (const match of matches) {
		if (!match) continue;
		const files = linked.get(match.opponent.path);
		if (files) files.push(match.file);
		else linked.set(match.opponent.path, [match.file]);
	}
	return linked;
}

