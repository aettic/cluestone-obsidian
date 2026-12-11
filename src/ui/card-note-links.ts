import { getLinkpath, type App, type Component, type TFile } from 'obsidian';
import type { DeckCard } from '../decks';
import type { ImageCache } from '../image-cache';
import { showCardImage } from './card-image';

export interface CardNoteLinks {
	cards: DeckCard[];
	open?: (card: DeckCard) => void;
	section?: 'notes';
}

export function bindCardNoteLinks(
	body: HTMLElement, app: App, component: Component, file: TFile, images: ImageCache, links: CardNoteLinks,
): void {
	const cards = new Map(links.cards.flatMap(card => card.notePath ? [[card.notePath, card] as const] : []));
	let notesDepth = 0;
	let preview: HTMLElement | undefined;
	const hide = () => {
		preview?.remove();
		preview = undefined;
	};
	component.register(hide);
	component.registerDomEvent(body.ownerDocument, 'scroll', hide, true);
	const references = 'a.internal-link, .internal-embed';
	const selector = links.section ? `h1, h2, h3, h4, h5, h6, ${references}` : references;
	for (const node of Array.from(body.querySelectorAll<HTMLElement>(selector))) {
		if (node.matches('h1, h2, h3, h4, h5, h6')) {
			if (node.closest('.internal-embed')) continue;
			const depth = Number(node.tagName.slice(1));
			if (notesDepth && depth <= notesDepth) notesDepth = 0;
			if (node.textContent?.trim().toLowerCase() === 'notes') notesDepth = depth;
			continue;
		}
		if (links.section && !notesDepth) continue;
		if (node.parentElement?.closest('.internal-embed')) continue;
		const path = getLinkpath(node.getAttribute('data-href') ?? node.getAttribute('data-src')
			?? node.getAttribute('src') ?? node.getAttribute('href') ?? '');
		if (!path) continue;
		const resolved = app.metadataCache.getFirstLinkpathDest(path, file.path);
		const card = resolved && cards.get(resolved.path);
		if (!card) continue;
		node.removeAttribute('title');
		node.removeAttribute('data-tooltip-position');
		// The rendered link text already names the card. Obsidian can use aria-label as hover text.
		if (node.textContent?.trim()) node.removeAttribute('aria-label');
		const show = () => {
			hide();
			const doc = node.ownerDocument;
			const viewport = doc.documentElement;
			const width = Math.min(180, viewport.clientWidth - 16, (viewport.clientHeight - 16) * 488 / 680);
			if (width <= 0 || !node.isConnected) return;
			const height = width * 680 / 488;
			const rect = node.getBoundingClientRect();
			const left = Math.max(8, Math.min(rect.left, viewport.clientWidth - width - 8));
			const below = rect.bottom + 8;
			const top = below + height <= viewport.clientHeight - 8 ? below : Math.max(8, rect.top - height - 8);
			preview = doc.body.createDiv({ cls: 'edh-card-note-preview', attr: { 'aria-hidden': 'true' } });
			preview.setCssProps({ width: `${width}px`, top: `${top}px`, left: `${left}px` });
			showCardImage(preview, card.printing, images, { finish: card.finish, fixedFace: 0 });
		};
		component.registerDomEvent(node, 'pointerenter', event => { if (event.pointerType === 'mouse') show(); });
		component.registerDomEvent(node, 'pointerleave', hide);
		component.registerDomEvent(node, 'focus', show);
		component.registerDomEvent(node, 'blur', hide);
		component.registerDomEvent(node, 'mouseover', event => event.stopImmediatePropagation(), true);
		const open = links.open;
		if (!open) continue;
		const jump = (event: MouseEvent | KeyboardEvent) => {
			if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			hide();
			open(card);
		};
		component.registerDomEvent(node, 'click', jump, true);
		if (!node.matches('a[href]')) {
			node.addClass('edh-card-note-jump');
			node.setAttribute('role', 'link');
			node.tabIndex = 0;
			component.registerDomEvent(node, 'keydown', event => {
				if (event.target === node && event.key === 'Enter') jump(event);
			});
		}
	}
}
