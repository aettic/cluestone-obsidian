import { TFolder, type Vault } from 'obsidian';

export const decksFolder = 'Cluestone/Deck';
export const imagesFolder = 'Cluestone/Assets/Images';

export async function ensureFolder(vault: Vault, path: string): Promise<TFolder> {
	const current = vault.getAbstractFileByPath(path);
	if (current instanceof TFolder) return current;
	if (current) throw new Error(`“${path}” is occupied by a file.`);
	const slash = path.lastIndexOf('/');
	if (slash !== -1) await ensureFolder(vault, path.slice(0, slash));
	try {
		return await vault.createFolder(path);
	} catch (error) {
		const created = vault.getAbstractFileByPath(path);
		if (created instanceof TFolder) return created;
		throw error;
	}
}

export function deckFolderName(name: string): string {
	const printable = Array.from(name).filter(character => character >= ' ').join('');
	return printable.replace(/[<>:"/\\|?*#[\]^]/g, '-').trim().replace(/^\.+|[. ]+$/g, '') || 'Deck';
}
