import { TFile, type Vault } from 'obsidian';

export async function schemeDeckArtwork(vault: Vault, art: TFile, document: Document): Promise<TFile> {
	const path = `${art.path.slice(0, art.path.lastIndexOf('.'))}-scheme-cover.jpg`;
	const existing = vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) return existing;

	const image = document.createElement('img');
	image.src = vault.getResourcePath(art);
	await image.decode();
	const width = image.naturalWidth;
	const height = Math.min(image.naturalHeight, Math.round(width * 3 / 4));
	if (height === image.naturalHeight) return art;

	// Scheme artwork is taller than most card art. Keep its full width and frame the upper portion.
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) return art;
	context.drawImage(image, 0, 0, width, height, 0, 0, width, height);
	const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
	if (!blob) return art;
	try {
		return await vault.createBinary(path, await blob.arrayBuffer());
	} catch (error) {
		const created = vault.getAbstractFileByPath(path);
		if (created instanceof TFile) return created;
		throw error;
	}
}
