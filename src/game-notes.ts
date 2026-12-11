import defaultGameTemplate from './templates/EDH_Game_Log.md';
import { TFile, type Vault } from 'obsidian';
import { localGameDate } from './game-dates';
import { ensureFolder } from './vault-folders';

const templatePath = 'Assets/Templates/EDH_Game_Log.md';
const datePlaceholder = '<% tp.date.now("YYYY-MM-DD") %>';
const deckPlaceholder = "<% tp.file.folder(true).split('/')[tp.file.folder(true).split('/').length - 2] %>";

export async function createGameNote(vault: Vault, deckPath: string): Promise<TFile> {
	const decklist = vault.getAbstractFileByPath(deckPath);
	if (!(decklist instanceof TFile) || !decklist.parent) {
		throw new Error('The deck folder moved. Refresh the deck and try again.');
	}
	const template = vault.getAbstractFileByPath(templatePath);

	const date = localGameDate();
	const deck = decklist.parent;
	const source = template instanceof TFile ? await vault.read(template) : defaultGameTemplate;
	const note = source.replaceAll(datePlaceholder, () => date)
		.replaceAll(deckPlaceholder, () => JSON.stringify(deck.name));
	if (note.includes('<%')) throw new Error('The game note template contains an unsupported Templater expression.');

	const folder = await ensureFolder(vault, `${deck.path}/Games`);
	for (let number = 1; ; number++) {
		const suffix = number === 1 ? '' : ` (${number})`;
		const path = `${folder.path}/${date}${suffix}.md`;
		if (vault.getAbstractFileByPath(path)) continue;
		try {
			return await vault.create(path, note);
		} catch (error) {
			if (!vault.getAbstractFileByPath(path)) throw error;
		}
	}
}
