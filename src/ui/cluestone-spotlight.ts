import { registerCardFlipShortcut } from './card-flip';
import { showCardArtist } from './card-artist';
import { setIcon, TFile, type App } from 'obsidian';
import type { Deck, DeckCard } from '../decks';
import type { ImageCache } from '../image-cache';
import { readNoteSection } from '../note-sections';
import type { Scryfall } from '../scryfall';
import { parseCardRules, showCardRules } from './card-rules-preview';
import { setSymbolDecorator } from './card-set-symbol';
import { toolbarIcon } from './deck-toolbar';

const excluded = new Set([
	'sol ring', 'arcane signet', 'command tower', 'path of ancestry', 'exotic orchard', 'exotic orchards', 'fabled passage',
]);

export function showCluestoneSpotlight(
	container: HTMLElement, app: App, images: ImageCache, decks: Deck[], openDeck: (path: string, card?: DeckCard) => Promise<void>,
	api: Scryfall,
): void {
	const cards = new Map<string, { card: DeckCard; deck: Deck }>();
	for (const deck of decks) {
		for (const card of deck.cards) {
			const name = card.printing.name.trim().toLowerCase();
			if (card.quantity <= 0 || excluded.has(name) || /\bbasic\s+land\b/i.test(card.printing.type ?? '')
				|| /^(?:(?:snow-covered )?(?:plains|island|swamp|mountain|forest)|wastes)$/.test(name)) continue;
			if (!cards.has(name)) cards.set(name, { card, deck });
		}
	}
	const pool = [...cards.values()];
	if (!pool.length || !container.isConnected) return;
	const header = container.createDiv({ cls: 'edh-spotlight-header' });
	header.createEl('h2', { text: 'Card spotlight' });
	const reroll = toolbarIcon(header, 'shuffle', 'Show another card');
	reroll.disabled = pool.length < 2;
	const body = container.createDiv({ cls: 'edh-spotlight-body' });
	let previous = -1;
	let drawVersion = 0;
	const draw = async () => {
		const version = ++drawVersion;
		const excludePrevious = previous >= 0 && pool.length > 1;
		let index = Math.floor(Math.random() * (pool.length - Number(excludePrevious)));
		if (excludePrevious && index >= previous) index++;
		previous = index;
		const { card, deck } = pool[index]!;
		const file = card.notePath ? app.vault.getAbstractFileByPath(card.notePath) : undefined;
		const note = file instanceof TFile ? await app.vault.cachedRead(file).catch(() => undefined) : undefined;
		if (version !== drawVersion || !body.isConnected) return;
		const source = (note && readNoteSection(note, 'Card text')) || card.printing.cardText;
		const panel = body.ownerDocument.createElement('div');
		panel.addClass('edh-spotlight-card');
		const art = panel.createDiv({ cls: 'edh-spotlight-art edh-deck-cover' });
		const deckPath = deck.notePath;
		if (deckPath) {
			const artLink = art.createEl('button', { cls: 'edh-spotlight-art-link', type: 'button',
				attr: { 'aria-label': `Show ${card.printing.name} in ${deck.name}` } });
			artLink.onclick = () => { void openDeck(deckPath, card); };
		}
		let face = 0;
		let imageRequest = 0;
		const showArt = async () => {
			const request = ++imageRequest;
			const selectedFace = face;
			art.querySelector('img')?.remove();
			const crop = await images.getArt(card.printing, selectedFace).catch(() => undefined);
			const artwork = crop ?? await images.get(card.printing, selectedFace);
			if (!artwork || !panel.isConnected || request !== imageRequest) return;
			const image = art.createEl('img', { attr: { alt: '', hidden: '' } });
			image.onload = () => { image.hidden = false; };
			image.onerror = () => image.remove();
			image.src = artwork;
		};
		if (card.printing.images[1]) {
			const flip = toolbarIcon(art, 'flip-horizontal-2', 'Flip card artwork');
			flip.addClass('edh-spotlight-flip');
			flip.setAttribute('aria-keyshortcuts', 'F');
			registerCardFlipShortcut(art, flip);
			flip.setAttribute('aria-pressed', 'false');
			flip.onclick = () => {
				face = face === 0 ? 1 : 0;
				flip.setAttribute('aria-pressed', String(face === 1));
				void showArt().catch(() => {});
			};
		}

		const detail = panel.createDiv({ cls: 'edh-selectable-text' });
		const title = detail.createDiv({ cls: 'edh-spotlight-title' });
		title.createEl('h3', { text: card.printing.name });
		if (deckPath) {
			const link = detail.createEl('button', { type: 'button', cls: 'edh-spotlight-deck-link' });
			setIcon(link.createSpan({ attr: { 'aria-hidden': 'true' } }), 'external-link');
			link.createSpan({ text: deck.name });
			link.onclick = () => { void openDeck(deckPath); };
		}
		const typeLines: HTMLElement[] = [];
		const faces = source && parseCardRules(source, card.printing.name);
		if (faces) {
			title.remove();
			const rules = detail.createDiv();
			detail.prepend(rules);
			showCardRules(rules, faces, card.printing.artist, line => typeLines.push(line));
		} else {
			showCardArtist(title, card.printing.artist);
			const type = card.printing.type;
			if (type) {
				const line = detail.createDiv({ cls: 'edh-card-rules-type' });
				line.createSpan({ text: type });
				typeLines.push(line);
			}
			for (const line of (source ?? '').trim().split(/\r?\n/).filter(line => line.trim() && line.trim() !== type)) {
				detail.createEl('p', { text: line.trim() });
			}
		}

		const page = body.closest<HTMLElement>('.edh-cluestone-home');
		const scrollTop = page?.scrollTop ?? 0;
		if (page) {
			const spaceBelow = page.scrollHeight - page.clientHeight - scrollTop;
			const minHeight = scrollTop > 0 ? Math.max(0, Math.ceil(body.getBoundingClientRect().height - spaceBelow)) : 0;
			body.setCssProps({ '--edh-spotlight-min-height': `${minHeight}px` });
		}
		body.replaceChildren(panel);
		void showArt().catch(() => {});
		const decorateType = setSymbolDecorator(images, api, card.printing, () => version === drawVersion);
		for (const line of typeLines) decorateType(line);
		if (page) page.scrollTop = scrollTop;
	};
	reroll.onclick = () => { void draw(); };
	void draw();
}
