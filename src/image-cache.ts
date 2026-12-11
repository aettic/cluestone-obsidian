import { requestUrl, TFile, type Vault } from 'obsidian';
import type { Printing } from './decks';
import type { Scryfall } from './scryfall';
import { SetSymbolCache, type SetSymbol } from './set-symbol-cache';
import { ensureFolder, imagesFolder } from './vault-folders';

const hour = 60 * 60 * 1000;
const cardMaxAge = 7 * 24 * hour;
const artworkMaxAge = 30 * 24 * hour;

interface PreviewImage {
	blob: Blob;
	src: string;
}

interface PreviewEntry {
	image?: PreviewImage;
	promise?: Promise<PreviewImage | undefined>;
	expires?: number;
	timer?: number;
}
const maxConcurrent = 4;

function legacyArtUrls(image: string | undefined): string[] {
	if (!image || !/^https:\/\/cards\.scryfall\.io\/(normal|jpeg)\/.+\.jpg(?:\?|$)/i.test(image)) return [];
	const crop = image.replace(/\/(normal|jpeg)\//, '/art_crop/');
	return [crop, crop.replace('/art_crop/', '/art/').replace(/\.jpg(?=\?|$)/, '.webp')];
}

export class ImageCache {
	private previews = new Map<string, PreviewEntry>();
	private pending = new Map<string, Promise<TFile | undefined>>();
	private retryAfter = new Map<string, number>();
	private running = 0;
	private waiting: (() => void)[] = [];
	private stopped = false;

	private setSymbols: SetSymbolCache;

	constructor(private vault: Vault, private isOnline: () => boolean, private version: string) {
		this.setSymbols = new SetSymbolCache(vault, () => !this.stopped && this.isOnline());
	}

	getSetSymbol(printing: Printing, api: Scryfall): Promise<SetSymbol | undefined> {
		return this.setSymbols.get(printing, api);
	}

	stop(): void {
		this.stopped = true;
		for (const url of this.previews.keys()) this.removePreview(url);
	}

	async get(card: Printing, face: number): Promise<string | undefined> {
		const file = await this.getImage(card.id, face === 0 ? 'front' : 'back', card.images[face], cardMaxAge);
		return file ? this.vault.getResourcePath(file) : undefined;
	}

	async getArt(card: Printing, face = 0): Promise<string | undefined> {
		const file = await this.getArtFile(card, face);
		return file ? this.vault.getResourcePath(file) : undefined;
	}

	async getArtFile(card: Printing, face = 0): Promise<TFile | undefined> {
		const urls = new Set([face === 0 ? card.artCrop : undefined, ...legacyArtUrls(card.images[face])]);
		for (const url of urls) {
			const art = await this.getImage(card.id, face === 0 ? 'art' : `art-${face}`, url, artworkMaxAge);
			if (art) return art;
		}
		return undefined;
	}

	async getPreview(card: Printing, face = 0): Promise<string | undefined> {
		return this.previewSource(card.id, face === 0 ? 'front' : 'back', card.images[face], cardMaxAge);
	}

	async getArtPreview(card: Printing): Promise<string | undefined> {
		for (const url of new Set([card.artCrop, ...legacyArtUrls(card.images[0])])) {
			const src = await this.previewSource(card.id, 'art', url, artworkMaxAge);
			if (src) return src;
		}
		return undefined;
	}

	private async previewSource(id: string, suffix: string, url: string | undefined, maxAge: number): Promise<string | undefined> {
		if (!url || !/^[a-z0-9-]+$/i.test(id) || this.stopped) return;
		const path = this.imagePath(id, suffix, url);
		if (this.findImage(path) || this.pending.has(path)) {
			const file = await this.getImage(id, suffix, url, maxAge);
			if (file) return this.vault.getResourcePath(file);
		}
		return (await this.loadPreview(url))?.src;
	}

	private removePreview(url: string): void {
		const entry = this.previews.get(url);
		this.previews.delete(url);
		window.clearTimeout(entry?.timer);
		if (entry?.image) URL.revokeObjectURL(entry.image.src);
	}

	private cachedPreview(url: string): PreviewEntry | undefined {
		const entry = this.previews.get(url);
		if (entry?.expires !== undefined && Date.now() >= entry.expires) {
			this.removePreview(url);
			return undefined;
		}
		return entry;
	}

	private loadPreview(url: string): Promise<PreviewImage | undefined> {
		const existing = this.cachedPreview(url);
		if (existing?.image) return Promise.resolve(existing.image);
		if (existing?.promise) return existing.promise;
		if (this.stopped || !this.isOnline()) return Promise.resolve(undefined);
		const entry: PreviewEntry = {};
		const webp = /\.webp(?:\?|$)/i.test(url);
		entry.promise = this.fetchImage(url, webp).then(bytes => {
			if (!bytes || this.stopped) return;
			const blob = new Blob([bytes], { type: webp ? 'image/webp' : 'image/jpeg' });
			entry.image = { src: URL.createObjectURL(blob), blob };
			entry.expires = Date.now() + hour;
			entry.timer = window.setTimeout(() => this.removePreview(url), hour);
			return entry.image;
		}).catch(() => undefined).finally(() => {
			entry.promise = undefined;
			if (!entry.image && this.previews.get(url) === entry) this.previews.delete(url);
		});
		this.previews.set(url, entry);
		return entry.promise;
	}

	private imagePath(id: string, suffix: string, url: string): string {
		return `${imagesFolder}/${id}-${suffix}.${/\.webp(?:\?|$)/i.test(url) ? 'webp' : 'jpg'}`;
	}

	private findImage(path: string): TFile | undefined {
		const file = this.vault.getAbstractFileByPath(path);
		return file instanceof TFile && file.stat.size > 0 ? file : undefined;
	}

	private getImage(id: string, suffix: string, url: string | undefined, maxAge: number): Promise<TFile | undefined> {
		if (!url || !/^[a-z0-9-]+$/i.test(id)) return Promise.resolve(undefined);
		const path = this.imagePath(id, suffix, url);
		const cached = this.findImage(path);
		if (this.stopped || !this.isOnline() || (cached && Date.now() - cached.stat.mtime < maxAge)
			|| Date.now() < (this.retryAfter.get(path) ?? 0)) {
			return Promise.resolve(cached);
		}
		const existing = this.pending.get(path);
		if (existing) return existing;
		const download = this.download(path, url).catch(() => {
			this.retryAfter.set(path, Date.now() + 60_000);
			return cached;
		}).finally(() => this.pending.delete(path));
		this.pending.set(path, download);
		return download;
	}

	private async download(path: string, url: string): Promise<TFile | undefined> {
		const preview = this.cachedPreview(url);
		const reusable = preview?.image ?? await preview?.promise;
		const bytes = reusable ? await reusable.blob.arrayBuffer() : await this.fetchImage(url, /\.webp(?:\?|$)/i.test(url));
		if (!bytes || this.stopped) return;
		await ensureFolder(this.vault, imagesFolder);
		if (this.stopped) return;
		const current = this.vault.getAbstractFileByPath(path);
		if (current instanceof TFile) {
			await this.vault.modifyBinary(current, bytes);
			return current;
		}
		return this.vault.createBinary(path, bytes);
	}

	private async fetchImage(url: string, webp: boolean): Promise<ArrayBuffer | undefined> {
		const origin = new URL(url).origin;
		if (origin !== 'https://cards.scryfall.io' && origin !== 'https://c1.scryfall.com') {
			throw new Error('Invalid Scryfall image URL.');
		}
		if (this.running < maxConcurrent) {
			this.running++;
		} else {
			await new Promise<void>(resolve => this.waiting.push(resolve));
		}
		try {
			if (this.stopped || !this.isOnline()) return undefined;
			const response = await requestUrl({
				url,
				headers: { 'User-Agent': `Cluestone/${this.version}`, Accept: webp ? 'image/webp' : 'image/jpeg' },
			});
			const bytes = new Uint8Array(response.arrayBuffer, 0, Math.min(12, response.arrayBuffer.byteLength));
			const valid = webp ? String.fromCharCode(...bytes.slice(0, 4), ...bytes.slice(8, 12)) === 'RIFFWEBP'
				: bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
			if (!valid) throw new Error('Invalid card image.');
			return this.stopped ? undefined : response.arrayBuffer;
		} finally {
			const next = this.waiting.shift();
			if (next) next();
			else this.running--;
		}
	}
}
