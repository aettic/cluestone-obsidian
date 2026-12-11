import { opponentAggression } from './goldfish-aggression';
import type { Printing } from './decks';
import type { GoldfishCard, GoldfishPosition } from './goldfish';

export interface CombatStats {
	power: number;
	toughness: number;
}

export interface GoldfishBlocker extends CombatStats {
	id: number;
	type: string;
}

export interface GoldfishCombatBoard {
	nextId: number;
	creatures: GoldfishBlocker[];
}

export interface GoldfishAttacker extends CombatStats {
	id: string;
	name: string;
	quantity?: number;
}

type BlockAssignments = Map<string, GoldfishBlocker[][]>;

const creatureTypes = ['Elephant', 'Beast', 'Monkey', 'Fish', 'Bear', 'Wolf', 'Lizard', 'Insect', 'Bird', 'Boar'];

export function growGoldfishCombatBoard(position: GoldfishPosition, random = Math.random): GoldfishBlocker[] {
	const board = position.combatBoard;
	const { spawnChance, crowdedAt } = opponentAggression(position.opponent?.aggression);
	if (!position.opponent?.enabled || !board) return [];
	const round = position.life.round;
	const crowding = Math.max(0, board.creatures.length - crowdedAt + 1);
	if (random() >= spawnChance * (round <= 2 ? .35 : 1) * .4 ** crowding) return [];
	const count = round >= 6 && !crowding && random() < .2 ? 2 : 1;
	const arrivals = Array.from({ length: count }, () => {
		const min = round <= 2 || count === 2 ? 1 : 2;
		const max = round === 1 ? 1 : round <= 2 || count === 2 ? 2
			: round >= 6 && random() < .2 ? 6 : 4;
		const stat = () => min + Math.floor(random() * (max - min + 1));
		return {
			id: board.nextId++, type: creatureTypes[Math.floor(random() * creatureTypes.length)]!,
			power: stat(), toughness: stat(),
		};
	});
	board.creatures.push(...arrivals);
	return arrivals;
}

export function combatCardStats(card: GoldfishCard, printing?: Printing): Partial<CombatStats> {
	const back = !!printing?.images[1] && Boolean(card.back) !== Boolean(card.faceDown);
	const faceDown = card.faceDown && !printing?.images[1];
	const faces = printing?.type?.split(' // ');
	const faceType = faces?.[back ? 1 : 0];
	const stats = faceDown ? '2/2' : printing?.powerToughness?.[back ? 1 : 0]
		|| (back && faceType?.includes('Creature') && !faces?.[0]?.includes('Creature') ? printing?.powerToughness?.[0] : undefined);
	const counters = (card.counters?.['+1/+1'] ?? 0) - (card.counters?.['-1/-1'] ?? 0);
	const value = (text?: string) => text && /^-?\d+$/.test(text) ? Number(text) + counters : undefined;
	const [power, toughness] = stats?.split('/') ?? [];
	return { power: value(power), toughness: value(toughness) };
}

export function assignGoldfishBlockers(attackers: GoldfishAttacker[], creatures: GoldfishBlocker[]): BlockAssignments {
	const available = [...creatures].sort((a, b) => b.power - a.power || a.toughness - b.toughness || a.id - b.id);
	const assignments: BlockAssignments = new Map();
	for (const attacker of [...attackers].sort((a, b) => b.power - a.power)) {
		if (attacker.power <= 0 || !available.length) continue;
		const blockedCopies: GoldfishBlocker[][] = [];
		for (let copy = 0; copy < (attacker.quantity ?? 1) && available.length; copy++) {
			const blockers: GoldfishBlocker[] = [];
			let power = 0;
			while (available.length && power < attacker.toughness) {
				const blocker = available.shift()!;
				blockers.push(blocker);
				power += blocker.power;
			}
			if (blockers.length) blockedCopies.push(blockers);
		}
		assignments.set(attacker.id, blockedCopies);
	}
	return assignments;
}

export function calculateGoldfishCombat(attackers: GoldfishAttacker[], assignments: BlockAssignments) {
	let damage = 0;
	const deadBlockers = new Set<number>();
	const lethalAttackers: (GoldfishAttacker & { losses: number })[] = [];
	for (const attacker of attackers) {
		const blockedCopies = assignments.get(attacker.id) ?? [];
		let losses = 0;
		for (const blockers of blockedCopies) {
			let remaining = Math.max(0, attacker.power);
			let incoming = 0;
			for (const blocker of blockers) {
				incoming += blocker.power;
				const assigned = Math.min(remaining, blocker.toughness);
				remaining -= assigned;
				if (assigned >= blocker.toughness) deadBlockers.add(blocker.id);
			}
			if (incoming >= attacker.toughness) losses++;
		}
		if (losses) lethalAttackers.push({ ...attacker, losses });
		damage += Math.max(0, attacker.power) * ((attacker.quantity ?? 1) - blockedCopies.length);
	}
	return { damage, deadBlockers, lethalAttackers };
}
