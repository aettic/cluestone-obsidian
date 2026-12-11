import { requestUrl, TFile, type Vault } from 'obsidian';
import type { Printing } from './decks';
import type { Scryfall } from './scryfall';
import { setSymbolAlias, setSymbolRoutes } from './set-symbol-routes';
import { ensureFolder, imagesFolder } from './vault-folders';

const folder = `${imagesFolder}/Set symbols`;
const raritySuffix = new Map([
	['common', 'C'], ['uncommon', 'U'], ['rare', 'R'],
	['mythic', 'M'], ['special', 'T'],
]);

export interface SetSymbol {
	src: string;
	rarity?: string;
	fullColor: boolean;
}

function isSetSymbolSvg(text: string): boolean {
	if (text.length > 250_000 || /<!DOCTYPE/i.test(text)) return false;
	const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
	return svg.localName === 'svg' && svg.namespaceURI === 'http://www.w3.org/2000/svg' &&
		!svg.querySelector('parsererror, script, foreignObject, style') &&
		[svg, ...Array.from(svg.querySelectorAll('*'))].every(element =>
			Array.from(element.attributes).every(attr =>
				!/^on/i.test(attr.localName) &&
				(!/^(href|src)$/i.test(attr.localName) || attr.value.startsWith('#')) &&
				!/url\(\s*['"]?(?!['"#])/i.test(attr.value)));
}

export class SetSymbolCache {
	private pending = new Map<string, Promise<SetSymbol | undefined>>();
	private downloads = new Map<string, Promise<string | undefined>>();

	constructor(private vault: Vault, private online: () => boolean) {}

	async get(printing: Printing, api: Scryfall): Promise<SetSymbol | undefined> {
		if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(printing.id)) return;
		for (const rarity of raritySuffix.keys()) {
			const file = this.vault.getAbstractFileByPath(this.path(printing, rarity));
			if (file instanceof TFile) {
				return { src: this.vault.getResourcePath(file), rarity, fullColor: true };
			}
		}
		if (!this.online()) return;
		const current = this.pending.get(printing.id);
		if (current) return current;
		const loading = this.load(printing, api).finally(() => this.pending.delete(printing.id));
		this.pending.set(printing.id, loading);
		return loading;
	}

	private path(printing: Printing, rarity: string): string {
		return `${folder}/${printing.id}-${rarity}.svg`;
	}

	private async load(printing: Printing, api: Scryfall): Promise<SetSymbol | undefined> {
		const rarity = await api.printingRarity(printing.id).catch(() => undefined);
		const suffix = rarity && raritySuffix.get(rarity);
		if (rarity && suffix) {
			const svg = await this.download(printing.set, suffix);
			if (svg && this.online()) return this.save(printing, rarity, svg);
		}
		if (!this.online()) return;
		const icon = await api.setIcon(printing.set).catch(() => undefined);
		return icon ? { src: icon, rarity, fullColor: false } : undefined;
	}

	private async save(printing: Printing, rarity: string, svg: string): Promise<SetSymbol> {
		try {
			await ensureFolder(this.vault, folder);
			const path = this.path(printing, rarity);
			const existing = this.vault.getAbstractFileByPath(path);
			const file = existing instanceof TFile ? existing : await this.vault.create(path, svg);
			return { src: this.vault.getResourcePath(file), rarity, fullColor: true };
		} catch {
			return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, rarity, fullColor: true };
		}
	}

	private async download(set: string, suffix: string): Promise<string | undefined> {
		const code = set.toUpperCase();
		if (!/^[A-Z0-9]+$/.test(code)) return;
		for (const candidate of new Set([code, setSymbolRoutes[code], setSymbolAlias[code]])) {
			if (!candidate || candidate === 'DEFAULT' || !this.online()) continue;
			const key = `${candidate}/${suffix}`;
			let download = this.downloads.get(key);
			if (!download) {
				download = this.fetch(key).catch(() => {
					this.downloads.delete(key);
					return undefined;
				});
				this.downloads.set(key, download);
			}
			const svg = await download;
			if (svg) return svg;
		}
		return undefined;
	}

	private async fetch(key: string): Promise<string | undefined> {
		const response = await requestUrl({
			url: `https://raw.githubusercontent.com/Investigamer/mtg-vectors/main/svg/optimized/set/${key}.svg`,
			throw: false,
		});
		if (response.status === 404) return;
		if (response.status !== 200) throw new Error(`Set symbol request failed (${response.status})`);
		return isSetSymbolSvg(response.text) ? response.text : undefined;
	}
}
