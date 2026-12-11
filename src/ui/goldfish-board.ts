import { enableCardHoverPreview } from './card-hover-preview';
import { setIcon, setTooltip } from 'obsidian';
import type { Printing } from '../decks';
import { goldfishZones, type GoldfishCard, type GoldfishZone } from '../goldfish';
import type { ImageCache } from '../image-cache';
import { showCardImage } from './card-image';
import { animateCardFlip, registerCardFlipShortcut } from './card-flip';
import { showLockedRoomDoors } from './goldfish-rooms';
import cardBack from './playtest-card-back';

export function animateLibraryShuffle(pile: HTMLElement): void {
	if (pile.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	if (typeof pile.animate !== 'function') return;
	pile.querySelector(':scope > .edh-library-shuffle')?.remove();
	const overlay = pile.createDiv({ cls: 'edh-library-shuffle', attr: { 'aria-hidden': 'true' } });
	const animations = [
		['translate(-36%, -12%) rotate(-11deg)', 'translate(-8%, 1%) rotate(-3deg)'],
		['translate(13%, -23%) rotate(9deg)', 'translate(4%, -3%) rotate(3deg)'],
	].map(([split, merge]) => overlay.createEl('img', { attr: { src: cardBack, alt: '' } }).animate([
		{ transform: 'none', opacity: 0 },
		{ transform: split, opacity: 1, offset: .32 },
		{ transform: merge, opacity: 1, offset: .7 },
		{ transform: 'none', opacity: 0 },
	], { duration: 420, easing: 'ease-in-out' }));
	void Promise.allSettled(animations.map(animation => animation.finished)).then(() => overlay.remove());
}

export function goldfishCardButton(
	container: HTMLElement, card: GoldfishCard, printing: Printing, images: ImageCache, selected: boolean, select?: () => void, forceCardBack = false,
): HTMLButtonElement {
	const showCardBack = forceCardBack || (card.faceDown && !printing.images[1]);
	const button = container.createEl('button', {
		cls: 'edh-goldfish-card',
		attr: { type: 'button', 'aria-pressed': String(selected), 'aria-label': showCardBack ? 'Face-down card' : printing.name, 'data-goldfish-card': card.id },
	});
	if (showCardBack) {
		button.createEl('img', { cls: 'edh-goldfish-deckmaster', attr: { src: cardBack, alt: '' } });
	} else {
		const face = printing.images[1] && Boolean(card.back) !== Boolean(card.faceDown) ? 1 : 0;
		showCardImage(button, printing, images, { fixedFace: face });
	}
	if (!showCardBack && card.unlockedRoomDoors !== undefined) showLockedRoomDoors(button, printing, card.unlockedRoomDoors);
	if (!showCardBack && printing.images[0]) enableGoldfishHover(button);
	if (select) button.onclick = select;
	return button;
}

export function addGoldfishFlipControl(button: HTMLButtonElement, flip: () => void): void {
	const control = button.createSpan({ cls: 'edh-card-flip edh-goldfish-flip-control', attr: { 'aria-hidden': 'true' } });
	setIcon(control, 'flip-horizontal-2');
	setTooltip(control, 'Flip card (F)');
	button.setAttribute('aria-keyshortcuts', 'F');
	registerCardFlipShortcut(button, control);
	control.addEventListener('pointerdown', event => event.stopPropagation());
	control.addEventListener('dblclick', event => event.stopPropagation());
	control.addEventListener('click', event => {
		event.stopPropagation();
		flip();
	});
	button.addEventListener('keydown', event => {
		if (event.key.toLowerCase() !== 'f' || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
		event.preventDefault();
		flip();
	});
}

export function syncGoldfishCards(
	row: HTMLElement, cards: GoldfishCard[],
	create: (card: GoldfishCard) => HTMLButtonElement | undefined,
	update?: (button: HTMLButtonElement, card: GoldfishCard, index: number) => void,
): void {
	const ids = new Set(cards.map(card => card.id));
	const existing = new Map<string, HTMLButtonElement>();
	for (const button of Array.from(row.querySelectorAll<HTMLButtonElement>(':scope > [data-goldfish-card]'))) {
		const id = button.dataset.goldfishCard ?? '';
		if (ids.has(id)) existing.set(id, button);
		else button.remove();
	}
	let previous: HTMLButtonElement | undefined;
	for (const [index, card] of cards.entries()) {
		const face = JSON.stringify([card.print, !!card.faceDown, !!card.back]);
		const visual = JSON.stringify([face, card.counters, card.unlockedRoomDoors, card.tokenQuantity]);
		let button = existing.get(card.id);
		if (button?.dataset.goldfishVisual !== visual) {
			const outdated = button;
			const focused = outdated && outdated.ownerDocument.activeElement === outdated;
			button = create(card);
			if (button) {
				button.dataset.goldfishVisual = visual;
				if (outdated && outdated.dataset.goldfishFace !== face) {
					animateGoldfishFlip(outdated, button);
				}
				button.dataset.goldfishFace = face;
			}
			outdated?.remove();
			if (focused) button?.focus({ preventScroll: true });
		}
		if (!button) continue;
		const next = previous ? previous.nextElementSibling : row.querySelector(':scope > [data-goldfish-card]');
		if (next !== button) row.insertBefore(button, next);
		update?.(button, card, index);
		previous = button;
	}
}

export function animateGoldfishFlip(previous: HTMLButtonElement, next: HTMLButtonElement): void {
	const selector = ':scope > :is(.edh-card-image, .edh-goldfish-deckmaster)';
	const oldFace = previous.querySelector<HTMLElement>(selector);
	const newFace = next.querySelector<HTMLElement>(selector);
	if (!oldFace || !newFace) return;
	animateCardFlip(next, oldFace, newFace);
}

function enableGoldfishHover(button: HTMLButtonElement): void {
	enableCardHoverPreview(button, '.edh-goldfish-view, .edh-goldfish-top-modal', () => {
		const image = button.querySelector<HTMLImageElement>('.edh-card-image > img');
		return image && !image.hidden && image.naturalWidth ? image.currentSrc || image.src : undefined;
	}, {
		centered: button.parentElement?.dataset.goldfishZone === 'battlefield',
		boundTo: '.edh-goldfish-view',
		playtest: true,
	});
}

export function battlefieldCardPoint(card: GoldfishCard, index: number): { x: number; y: number } {
	return { x: card.x ?? (index % 5) / 4, y: card.y ?? Math.min(1, Math.floor(index / 5) / 3) };
}

export function positionBattlefieldCard(
	button: HTMLButtonElement, card: GoldfishCard, index: number,
	move: (x: number, y: number) => void,
): void {
	const { x, y } = battlefieldCardPoint(card, index);
	button.toggleClass('is-tapped', !!card.tapped);
	const place = (left: number, top: number) => button.setCssProps({
		'--edh-goldfish-x': String(left), '--edh-goldfish-y': String(top),
	});
	place(x, y);
	const cap = (value: number) => Math.min(1, Math.max(0, value));
	button.onkeydown = event => {
		const direction: Record<string, [number, number]> = {
			ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
		};
		const step = direction[event.key];
		if (!step) return;
		event.preventDefault();
		const left = cap(x + step[0] * 0.04);
		const top = cap(y + step[1] * 0.04);
		if (left !== x || top !== y) move(left, top);
	};

}

export function enableGoldfishDrag(
	root: HTMLElement, button: HTMLButtonElement,
	drop: (zone: GoldfishZone, point?: { x: number; y: number }) => void,
	companions?: () => HTMLButtonElement[],
): void {
	button.ondragstart = event => event.preventDefault();
	const doc = root.ownerDocument;
	let suppressClick = false;
	button.addEventListener('click', event => {
		if (!suppressClick) return;
		suppressClick = false;
		event.stopImmediatePropagation();
		event.preventDefault();
	}, true);
	button.onpointerdown = start => {
		if (start.button !== 0 || !start.isPrimary) return;
		suppressClick = false;
		const bounds = button.getBoundingClientRect();
		const offsetX = start.clientX - bounds.left;
		const offsetY = start.clientY - bounds.top;
		const ghosts: { source: HTMLElement; element: HTMLElement; left: number; top: number }[] = [];
		let previewObserver: MutationObserver | undefined;
		let hover: HTMLElement | undefined;
		const targetAt = (event: PointerEvent) => {
			const target = doc.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-goldfish-zone]');
			return target && root.contains(target) ? target : undefined;
		};
		button.setPointerCapture(start.pointerId);
		button.onpointermove = event => {
			if (event.pointerId !== start.pointerId) return;
			if (!ghosts.length) {
				if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 6) return;
				for (const source of new Set([...(companions?.() ?? []), button])) {
					const rect = source.getBoundingClientRect();
					const ghost = source.cloneNode(true) as HTMLElement;
					ghost.addClass('edh-goldfish-drag-ghost');
					ghost.setAttrs({ 'aria-hidden': 'true', tabindex: '-1' });
					const transform = doc.defaultView?.getComputedStyle(source).transform ?? 'none';
					ghost.setCssProps({
						width: `${source.offsetWidth}px`, height: `${source.offsetHeight}px`, transform, left: '0px', top: '0px',
					});
					root.append(ghost);
					// Obsidian panes can make fixed positioning local to the pane.
					const origin = ghost.getBoundingClientRect();
					ghosts.push({ source, element: ghost, left: rect.left - origin.left, top: rect.top - origin.top });
					source.addClass('is-drag-source');
				}
				previewObserver = new MutationObserver(() => {
					if (!button.isConnected) cleanup();
				});
				previewObserver.observe(root, { childList: true, subtree: true });
			}
			for (const { element, left, top } of ghosts) {
				element.setCssProps({ left: `${left + event.clientX - start.clientX}px`, top: `${top + event.clientY - start.clientY}px` });
			}
			const target = targetAt(event);
			if (target === hover) return;
			hover?.removeClass('is-drop-target');
			target?.addClass('is-drop-target');
			hover = target;
		};
		const cleanup = () => {
			previewObserver?.disconnect();
			button.onpointermove = button.onpointerup = button.onpointercancel = button.onlostpointercapture = null;
			hover?.removeClass('is-drop-target');
			for (const { source, element } of ghosts) {
				element.remove();
				source.removeClass('is-drag-source');
			}
		};
		button.onpointerup = event => {
			if (event.pointerId !== start.pointerId) return;
			const target = ghosts.length ? targetAt(event) : undefined;
			const zone = goldfishZones.find(zone => zone === target?.dataset.goldfishZone);
			suppressClick = ghosts.length > 0;
			cleanup();
			if (!target || !zone) return;
			if (zone !== 'battlefield' || !target.matches('.edh-goldfish-mat')) {
				drop(zone);
				return;
			}
			const mat = target.getBoundingClientRect();
			const size = target.querySelector<HTMLElement>('.edh-goldfish-mat-size');
			const width = size?.offsetWidth ?? button.offsetWidth;
			const height = size?.offsetHeight ?? button.offsetHeight;
			const rearranging = button.parentElement === target;
			// A tapped card rotates around its center. Convert the grab point back to its layout box.
			const grabX = rearranging ? offsetX + (width - bounds.width) / 2 : width * offsetX / bounds.width;
			const grabY = rearranging ? offsetY + (height - bounds.height) / 2 : height * offsetY / bounds.height;
			const cap = (value: number) => Math.min(1, Math.max(0, value));
			drop(zone, {
				x: cap((event.clientX - mat.left - target.clientLeft - grabX) / Math.max(1, target.clientWidth - width)),
				y: cap((event.clientY - mat.top - target.clientTop - grabY) / Math.max(1, target.clientHeight - height)),
			});
		};
		button.onpointercancel = button.onlostpointercapture = cleanup;
	};
}
