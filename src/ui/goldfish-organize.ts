import type { Printing } from '../decks';
import type { GoldfishCard } from '../goldfish';
import { battlefieldCardPoint } from './goldfish-board';

interface BattlefieldSize {
	width: number;
	height: number;
	cardWidth: number;
	cardHeight: number;
}

function placeStack(stack: GoldfishCard[], anchor: { x: number; y: number }, size: BattlefieldSize): void {
	const { width, height, cardWidth, cardHeight } = size;
	const travelX = width - cardWidth;
	const travelY = height - cardHeight;
	if (!cardWidth || !cardHeight || travelX <= 0 || travelY <= 0) return;
	if (stack.length < 2) return;
	const tappedMargin = stack.some(card => card.tapped) ? Math.min(.5, Math.max(0, cardHeight - cardWidth) / (2 * travelX)) : 0;
	const spanX = Math.min(cardWidth * .55 / travelX, 1 - 2 * tappedMargin, (stack.length - 1) * 12 / travelX);
	const spanY = Math.min(cardHeight * .35 / travelY, 1, (stack.length - 1) * 12 / travelY);
	const left = Math.max(tappedMargin, Math.min(1 - tappedMargin - spanX, anchor.x - spanX / 2));
	const top = Math.max(0, Math.min(1 - spanY, anchor.y - spanY / 2));
	for (const [index, card] of stack.entries()) {
		const fraction = index / (stack.length - 1);
		Object.assign(card, { x: left + spanX * fraction, y: top + spanY * fraction });
	}
}

export function compactBattlefieldCards(cards: GoldfishCard[], selected: ReadonlySet<string>, anchorId: string, size: BattlefieldSize): void {
	const groupIds = new Set(cards.filter(card => selected.has(card.id) && card.groupId).map(card => card.groupId));
	const stack = cards.map((card, index) => ({ card, ...battlefieldCardPoint(card, index) }))
		.filter(({ card }) => !card.attachedTo && (selected.has(card.id) || (card.groupId && groupIds.has(card.groupId))))
		.sort((a, b) => a.x - b.x || a.y - b.y);
	if (stack.length < 2) return;
	const groupId = crypto.randomUUID();
	const members = stack.map(({ card }) => card);
	for (const card of members) card.groupId = groupId;
	placeStack(members, stack.find(({ card }) => card.id === anchorId) ?? stack[0]!, size);
	// Resolve fallback positions before changing the draw order.
	cards.forEach((card, index) => Object.assign(card, battlefieldCardPoint(card, index)));
	const stacked = new Set(members);
	cards.splice(0, cards.length, ...cards.filter(card => !stacked.has(card)), ...members);
}

export function organizeBattlefield(cards: GoldfishCard[], printings: readonly Printing[], size: BattlefieldSize): void {
	const { width, height, cardWidth, cardHeight } = size;
	if (!cardWidth || !cardHeight || width <= cardWidth || height <= cardHeight) return;
	const ids = new Set(cards.map(card => card.id));
	const roots = cards.map((card, index) => {
		const printing = printings[card.print];
		const back = !!printing?.images[1] && Boolean(card.back) !== Boolean(card.faceDown);
		const faces = printing?.type?.split(' // ');
		const type = card.faceDown && !printing?.images[1] ? 'Creature' : faces?.[back ? 1 : 0] ?? faces?.[0] ?? '';
		const types = type.split('—')[0] ?? '';
		return { card, name: printing?.name ?? card.id, ...battlefieldCardPoint(card, index),
			creature: /\bCreature\b/i.test(types), land: /\bLand\b/i.test(types), basic: /\bBasic\b/i.test(types) };
	}).filter(({ card }) => !card.attachedTo || !ids.has(card.attachedTo))
		.sort((a, b) => a.x - b.x || a.y - b.y);
	const stacks = new Map<string, GoldfishCard[]>();
	const entries = roots.filter(({ card }) => {
		if (!card.groupId) return true;
		const stack = stacks.get(card.groupId);
		if (stack) {
			stack.push(card);
			return false;
		}
		stacks.set(card.groupId, [card]);
		return true;
	});

	type Entry = typeof entries[number];
	const basics = new Map<string, Entry[]>();
	const nonbasics: Entry[] = [];
	const creatures: Entry[] = [];
	const other: Entry[] = [];
	for (const entry of entries) {
		if (entry.creature) creatures.push(entry);
		else if (!entry.land) other.push(entry);
		else if (!entry.basic) nonbasics.push(entry);
		else {
			const stack = basics.get(entry.name) ?? [];
			stack.push(entry);
			basics.set(entry.name, stack);
		}
	}
	const travelX = width - cardWidth;
	const travelY = height - cardHeight;
	const cap = (value: number) => Math.max(0, Math.min(1, value));
	const ordered: GoldfishCard[] = [];
	const layout = (groups: Entry[][], row: number, lands = false) => {
		if (!groups.length) return;
		const tappedOverhang = Math.max(0, cardHeight - cardWidth) / 2;
		const overhang = ({ card }: Entry) => card.tapped ? tappedOverhang : 0;
		const placements: { entry: Entry; x: number; y: number; gaps: number }[] = [];
		let x = 0;
		let gaps = 0;
		for (const [groupIndex, group] of groups.entries()) {
			const stack = lands && group[0]?.basic;
			const stackStep = Math.min(cardWidth * .14, cardWidth * .55 / Math.max(1, group.length - 1));
			if (groupIndex > 0) {
				const previousGroup = groups[groupIndex - 1]!;
				x += cardWidth * 1.18 + Math.max(...previousGroup.map(overhang)) + Math.max(...group.map(overhang));
				gaps++;
			}
			for (const [index, entry] of group.entries()) {
				if (index > 0) {
					x += stack ? stackStep : lands ? cardWidth * .32
						: cardWidth * 1.1 + overhang(group[index - 1]!) + overhang(entry);
					if (!lands) gaps++;
				}
				const y = stack ? (index - (group.length - 1) / 2)
					* Math.min(cardHeight * .1, cardHeight * .25 / Math.max(1, group.length - 1)) : 0;
				placements.push({ entry, x, y, gaps });
			}
		}
		const maxOverhang = Math.max(...placements.map(({ entry }) => overhang(entry)));
		const available = Math.max(0, travelX - 2 * (maxOverhang + 8));
		const scale = x > 0 ? Math.min(1, available / x) : 1;
		const extraGap = gaps > 0 ? Math.min(cardWidth * .75, Math.max(0, available - x) / gaps) : 0;
		const position = (placement: typeof placements[number]) => placement.x * scale + placement.gaps * extraGap;
		// A tapped card is wider around its center, even though its stored position is unchanged.
		const left = Math.min(...placements.map(placement => position(placement) - overhang(placement.entry)));
		const right = Math.max(...placements.map(placement => position(placement) + overhang(placement.entry)));
		const offset = (travelX - left - right) / 2;
		const center = Math.max(0, Math.min(travelY, row * travelY));
		for (const placement of placements) {
			const { entry, y } = placement;
			entry.card.x = cap((offset + position(placement)) / travelX);
			entry.card.y = cap((center + y) / travelY);
			const stack = entry.card.groupId ? stacks.get(entry.card.groupId) ?? [entry.card] : [entry.card];
			placeStack(stack, { x: entry.card.x, y: entry.card.y }, size);
			ordered.push(...stack);
		}
	};
	layout(creatures.length ? [creatures] : [], .06);
	layout(other.length ? [other] : [], .5);
	layout([...basics.values(), ...(nonbasics.length ? [nonbasics] : [])], .93, true);
	const placed = new Set(ordered);
	cards.splice(0, cards.length, ...ordered, ...cards.filter(card => !placed.has(card)));
}
