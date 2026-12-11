import { cardStatuses, setCardStatusIcon, styleCardStatus } from '../card-status';
import { setIcon, setTooltip } from 'obsidian';
import type { Finish, Printing } from '../decks';
import type { ImageCache } from '../image-cache';
import { animateCardFlip, registerCardFlipShortcut } from './card-flip';

export function printingLabel(card: Printing): string {
	const language = card.language === 'en' ? '' : ` · ${card.language.toUpperCase()}`;
	return `${card.setName} (${card.set.toUpperCase()}) #${card.number}${language}`;
}

export function showCardImage(
	container: HTMLElement, card: Printing, cache: ImageCache,
	{ finish, openDetails, statuses, fixedFace, previewOnly }: {
		finish?: Finish;
		openDetails?: () => void;
		statuses?: string[];
		fixedFace?: number;
		previewOnly?: boolean;
	} = {},
): HTMLElement {
	const frame = container.createDiv({ cls: 'edh-card-image' });
	if (finish === 'etched') frame.addClass('edh-card-image-etched');
	const fallback = frame.createDiv({ cls: 'edh-card-placeholder', text: card.name });
	if (openDetails) {
		frame.createEl('button', { cls: 'edh-card-open', attr: { type: 'button', 'aria-label': `View ${card.name}` } })
			.onclick = openDetails;
	}
	const tags = cardStatuses.filter(status => statuses?.includes(status.id));
	if (tags.length) {
		const tabs = frame.createDiv({ cls: 'edh-card-status-tabs' });
		for (const { label, color, icon } of tags) {
			const tab = tabs.createSpan({
				cls: 'edh-card-status-tab',
				attr: { 'data-color': color, role: 'img', 'aria-label': label },
			});
			styleCardStatus(tab, color);
			setCardStatusIcon(tab, icon);
			setTooltip(tab, label);
			if (openDetails) tab.onclick = openDetails;
		}
	}
	if (!card.images[fixedFace ?? 0]) return frame;
	const image = frame.createEl('img', { attr: { alt: card.name, hidden: '' } });
	if (finish === 'foil') frame.addClass('edh-card-image-foil');
	let request = 0;
	const showFace = (face: number, animate = false) => {
		const current = ++request;
		const previousSrc = animate && !image.hidden ? image.currentSrc || image.src : '';
		if (!previousSrc) {
			image.hidden = true;
			fallback.hidden = false;
		}
		void (previewOnly ? cache.getPreview(card, face) : cache.get(card, face)).then(src => {
			if (current !== request || !src || !frame.isConnected) return;
			image.onload = () => {
				if (current !== request) return;
				image.hidden = false;
				fallback.hidden = true;
				if (previousSrc && previousSrc !== src) {
					const previous = frame.ownerDocument.createElement('img');
					previous.src = previousSrc;
					previous.alt = '';
					animateCardFlip(frame, previous, image);
				}
			};
			image.onerror = () => {
				if (current !== request) return;
				image.hidden = true;
				fallback.hidden = false;
				fallback.title = 'Could not display the cached card image.';
			};
			// Reuse the loaded element when flipping back to an already displayed face.
			if (image.src === src && image.complete && image.naturalWidth > 0) {
				image.hidden = false;
				fallback.hidden = true;
			} else {
				image.src = src;
			}
		});
	};
	showFace(fixedFace ?? 0);
	if (fixedFace === undefined && card.images[1]) {
		let reversed = false;
		const flip = frame.createEl('button', { cls: 'edh-card-flip',
			attr: { type: 'button', 'aria-label': `Flip ${card.name}`, 'aria-pressed': 'false' } });
		setIcon(flip, 'flip-horizontal-2');
		setTooltip(flip, 'Flip card (F)');
		flip.setAttribute('aria-keyshortcuts', 'F');
		registerCardFlipShortcut(frame, flip);
		flip.onclick = () => {
			reversed = !reversed;
			showFace(reversed ? 1 : 0, true);
			flip.setAttribute('aria-pressed', String(reversed));
		};
	}
	return frame;
}
