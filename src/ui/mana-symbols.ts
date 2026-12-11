import tap from './mana-symbols/T.svg';
import untap from './mana-symbols/Q.svg';
import white from './mana-symbols/W.svg';
import blue from './mana-symbols/U.svg';
import black from './mana-symbols/B.svg';
import red from './mana-symbols/R.svg';
import green from './mana-symbols/G.svg';
import colorless from './mana-symbols/C.svg';
import whiteGlyph from './mana-symbols/W-glyph.svg';
import blueGlyph from './mana-symbols/U-glyph.svg';
import blackGlyph from './mana-symbols/B-glyph.svg';
import redGlyph from './mana-symbols/R-glyph.svg';
import greenGlyph from './mana-symbols/G-glyph.svg';
import colorlessGlyph from './mana-symbols/C-glyph.svg';
import mana0 from './mana-symbols/0.svg';
import mana1 from './mana-symbols/1.svg';
import mana2 from './mana-symbols/2.svg';
import mana3 from './mana-symbols/3.svg';
import mana4 from './mana-symbols/4.svg';
import mana5 from './mana-symbols/5.svg';
import mana6 from './mana-symbols/6.svg';
import mana7 from './mana-symbols/7.svg';
import mana8 from './mana-symbols/8.svg';
import mana9 from './mana-symbols/9.svg';
import mana10 from './mana-symbols/10.svg';
import mana11 from './mana-symbols/11.svg';
import mana12 from './mana-symbols/12.svg';
import mana13 from './mana-symbols/13.svg';
import mana14 from './mana-symbols/14.svg';
import mana15 from './mana-symbols/15.svg';
import { costSymbols } from '../deck-stats';
import { hybridAndPhyrexianPips } from './hybrid-mana-symbols';

// Bundled Magic mana symbols from Scryfall's symbology CDN.
export const manaGlyphs = {
	W: whiteGlyph, U: blueGlyph, B: blackGlyph, R: redGlyph, G: greenGlyph, C: colorlessGlyph,
};
const symbols = [
	{ code: 'w', name: 'White', src: white },
	{ code: 'u', name: 'Blue', src: blue },
	{ code: 'b', name: 'Black', src: black },
	{ code: 'r', name: 'Red', src: red },
	{ code: 'g', name: 'Green', src: green },
];
const colorlessSymbol = { code: 'c', name: 'Colorless', src: colorless };
const numberedPips = [
	mana0, mana1, mana2, mana3, mana4, mana5, mana6, mana7,
	mana8, mana9, mana10, mana11, mana12, mana13, mana14, mana15,
];
const pipBackgrounds: Record<string, string> = {
	W: '#f8f6d8', U: '#c1d7e9', B: '#c9c2c0', R: '#eaa387', G: '#a3c095', C: '#ccc2c0',
};

export function colorIdentitySymbols(values?: string[]) {
	if (!values) return [];
	const identity = new Set(values.map(value => value.toLowerCase()));
	const colors = symbols.filter(symbol => identity.has(symbol.code) || identity.has(symbol.name.toLowerCase()));
	if (colors.length) return colors;
	return !identity.size || identity.has('c') || identity.has('colorless') ? [colorlessSymbol] : [];
}

export function showManaCost(container: HTMLElement, cost?: string): void {
	if (!cost) return;
	const groups = cost.split(/\s+\/\/\s+/).map(costSymbols).filter(group => group.length);
	if (!groups.length) return;
	const actionLabels: Record<string, string> = { '{T}': 'Tap', '{Q}': 'Untap' };
	const label = actionLabels[cost] ?? `Mana cost ${cost.replace(/\{[TQ]\}/g, token => ` ${actionLabels[token]} `).trim()}`;
	const display = container.createSpan({ cls: 'edh-list-mana-cost', attr: { role: 'img', 'aria-label': label } });
	for (const [index, group] of groups.entries()) {
		if (index) display.createSpan({ text: '//', attr: { 'aria-hidden': 'true' } });
		for (const parts of group) {
			const token = parts.join('/');
			const code = token.toLowerCase();
			const symbol = code === colorlessSymbol.code ? colorlessSymbol : symbols.find(symbol => symbol.code === code);
			const numbered = /^(?:[0-9]|1[0-5])$/.test(token) ? numberedPips[Number(token)] : undefined;
			const image = token === 'T' ? tap : token === 'Q' ? untap : symbol?.src ?? numbered ?? hybridAndPhyrexianPips[token];
			if (image) {
				display.createEl('img', { cls: 'edh-list-mana-pip', attr: { src: image, alt: '' } });
				continue;
			}
			const chip = display.createSpan({ cls: 'edh-list-mana-pip', text: token, attr: { 'aria-hidden': 'true' } });
			if (/^\d+$/.test(token)) chip.addClass('edh-list-mana-number');
			if (parts.length > 1) {
				const [first, second] = parts.map(part => pipBackgrounds[part] ?? '#d1cbc9');
				chip.setCssProps({ '--edh-mana-pip-fill': `linear-gradient(135deg, ${first} 50%, ${second} 50%)` });
			}
		}
	}
}
