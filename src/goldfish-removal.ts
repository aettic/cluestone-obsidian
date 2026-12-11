import { opponentAggression } from './goldfish-aggression';
import type { GoldfishCard, GoldfishSession } from './goldfish';

const removalSpells = [
	{ effect: 'Destroy target creature.', targets: ['Creature'] },
	{ effect: 'Exile target creature.', targets: ['Creature'] },
	{ effect: 'Destroy target artifact or enchantment.', targets: ['Artifact', 'Enchantment'] },
	{ effect: 'Return target nonland permanent to its owner’s hand.', targets: ['nonland'] },
] as const;

export interface GoldfishRemoval {
	targetId: string;
	targetName: string;
	effect: typeof removalSpells[number]['effect'];
}

export interface GoldfishOpponent {
	enabled: boolean;
	used: number;
	countersUsed?: number;
	aggression?: number;
	lastCastTurn?: number;
	pending?: GoldfishRemoval;
}

function canInteract(opponent: GoldfishOpponent | undefined, turn: number): opponent is GoldfishOpponent {
	return !!opponent?.enabled && !opponent.pending
		&& opponent.used < opponentAggression(opponent.aggression).interactionBudget
		&& (opponent.lastCastTurn === undefined || turn - opponent.lastCastTurn > 1);
}

export function rollGoldfishCounterspell(session: GoldfishSession, card: GoldfishCard, commander: boolean, random = Math.random): boolean {
	const { opponent, life } = session.position;
	if (life.turn < 3 || !canInteract(opponent, life.turn)) return false;
	const { counterChance, counterLimit, spawnChance } = opponentAggression(opponent.aggression);
	const printing = session.printings[card.print];
	if (!printing?.type || /\bLand\b/.test(printing.type.split(' // ')[0] ?? '')
		|| /can.t be countered/i.test(printing.cardText ?? '')
		|| (!commander && (printing.manaValue ?? 0) < 3)
		|| (opponent.countersUsed ?? 0) >= counterLimit) return false;
	// Estimate whether the opponent left mana open using its development rate.
	return random() < counterChance * (1 - spawnChance);
}

export function rollGoldfishRemoval(session: GoldfishSession, random = Math.random): GoldfishRemoval | undefined {
	const { opponent, life, zones } = session.position;
	if (life.turn < 3 || !canInteract(opponent, life.turn)) return;
	const { removalChance } = opponentAggression(opponent.aggression);
	const candidates = zones.battlefield.flatMap(card => {
		const printing = session.printings[card.print];
		const faces = printing?.type?.split(' // ');
		const type = card.faceDown && !printing?.images[1] ? 'Creature'
			: faces?.[Boolean(card.back) !== Boolean(card.faceDown) ? 1 : 0] ?? faces?.[0];
		if (!type) return [];
		const types = new Set(type.split(' — ')[0]?.split(/\s+/));
		const text = printing?.cardText ?? '';
		const engine = /\bdraw (?:a|one|two|three|that many) cards?\b|\bsearch your library\b|\bcreate .+ tokens?\b/i.test(text);
		const weight = card.faceDown ? 1 : 1 + Math.min(6, printing?.manaValue ?? 0) + (engine ? 3 : 0);
		return [{ card, types, weight }];
	});
	const available = removalSpells.flatMap(spell => {
		const targets = candidates.filter(({ types }) => spell.targets.some(type => type === 'nonland' ? !types.has('Land') : types.has(type)));
		return targets.length ? [{ spell, targets }] : [];
	});
	if (!available.length || random() >= removalChance) return;
	const choices = available.flatMap(({ spell, targets }) => targets.map(target => ({ spell, ...target })));
	let roll = random() * choices.reduce((total, choice) => total + choice.weight, 0);
	const choice = choices.find(({ weight }) => (roll -= weight) < 0);
	if (!choice) return;
	const target = choice.card;
	return {
		targetId: target.id,
		targetName: target.faceDown ? 'a face-down card' : session.printings[target.print]?.name ?? 'a permanent',
		effect: choice.spell.effect,
	};
}
