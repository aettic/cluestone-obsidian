import type { GoldfishCard } from '../goldfish';
import { battlefieldCardPoint } from './goldfish-board';

export function canAttachTo(cards: GoldfishCard[], source: GoldfishCard, target: GoldfishCard): boolean {
	const visited = new Set([source.id]);
	let next: GoldfishCard | undefined = target;
	while (next) {
		if (visited.has(next.id)) return false;
		visited.add(next.id);
		const parent: string | undefined = next.attachedTo;
		next = cards.find(card => card.id === parent);
	}
	return true;
}

export function battlefieldAttachmentLayout(cards: GoldfishCard[], mat: HTMLElement) {
	const size = mat.querySelector<HTMLElement>('.edh-goldfish-mat-size');
	const travelX = Math.max(1, mat.clientWidth - (size?.offsetWidth ?? 0));
	const travelY = Math.max(1, mat.clientHeight - (size?.offsetHeight ?? 0));
	const points = new Map<string, { x: number; y: number }>();
	const ordered: GoldfishCard[] = [];
	const children = new Map<string, GoldfishCard[]>();
	const ids = new Set(cards.map(card => card.id));
	for (const card of cards) {
		if (!card.attachedTo || !ids.has(card.attachedTo)) continue;
		const siblings = children.get(card.attachedTo) ?? [];
		siblings.push(card);
		children.set(card.attachedTo, siblings);
	}
	const place = (card: GoldfishCard, point: { x: number; y: number }) => {
		if (points.has(card.id)) return;
		points.set(card.id, point);
		for (const [index, child] of (children.get(card.id) ?? []).entries()) {
			const step = index + 1;
			const dx = step * (size?.offsetWidth ?? 0) * 0.27 / travelX;
			const dy = step * (size?.offsetHeight ?? 0) * 0.16 / travelY;
			place(child, {
				x: Math.max(0, Math.min(1, point.x + (point.x > 0.5 ? -dx : dx))),
				y: Math.max(0, Math.min(1, point.y + (point.y > 0.5 ? -dy : dy))),
			});
		}
		ordered.push(card);
	};
	cards.forEach((card, index) => {
		if (!card.attachedTo || !ids.has(card.attachedTo)) place(card, battlefieldCardPoint(card, index));
	});
	cards.forEach((card, index) => place(card, battlefieldCardPoint(card, index)));
	return { ordered, points };
}
