import type { Printing } from '../decks';
import type { ImageCache } from '../image-cache';
import type { Scryfall } from '../scryfall';
import type { SetSymbol } from '../set-symbol-cache';

export function setSymbolDecorator(
	images: ImageCache, api: Scryfall, printing: Printing, isCurrent = () => true,
) {
	let assets: Promise<SetSymbol | undefined> | undefined;
	return (line: HTMLElement): void => {
		assets ??= images.getSetSymbol(printing, api);
		void assets.then(asset => {
			if (!asset || !line.isConnected || !isCurrent()) return;
			const { src, rarity, fullColor } = asset;
			const { setName } = printing;
			const label = rarity ? `${setName} · ${rarity === 'mythic' ? 'mythic rare' : rarity}` : setName;
			line.addClass('edh-has-set-symbol');
			const symbol = line.createSpan({ cls: 'edh-card-set-symbol',
				attr: { role: 'img', 'aria-label': label, title: label } });
			symbol.dataset.set = printing.set.toLowerCase();
			if (fullColor) {
				symbol.createEl('img', { attr: { src, alt: '' } });
			} else {
				symbol.addClass('edh-card-set-symbol-mask');
				if (rarity) symbol.dataset.rarity = rarity;
				symbol.setCssProps({ '--edh-set-symbol-mask': `url("${src}")` });
			}
		}).catch(() => {});
	};
}
