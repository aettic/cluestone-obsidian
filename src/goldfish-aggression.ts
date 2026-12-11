const aggressionLevels = [
	{ removalChance: 0.10, interactionBudget: 1, counterChance: 0.04, counterLimit: 1, spawnChance: 0.20, crowdedAt: 2 },
	{ removalChance: 0.17, interactionBudget: 2, counterChance: 0.08, counterLimit: 1, spawnChance: 0.35, crowdedAt: 3 },
	{ removalChance: 0.26, interactionBudget: 3, counterChance: 0.12, counterLimit: 1, spawnChance: 0.50, crowdedAt: 3 },
	{ removalChance: 0.38, interactionBudget: 4, counterChance: 0.18, counterLimit: 2, spawnChance: 0.62, crowdedAt: 4 },
	{ removalChance: 0.48, interactionBudget: 5, counterChance: 0.24, counterLimit: 2, spawnChance: 0.75, crowdedAt: 5 },
] as const;

export function aggressionLevel(value?: number): number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= aggressionLevels.length ? value : 3;
}

export function opponentAggression(value?: number) {
	return aggressionLevels[aggressionLevel(value) - 1]!;
}
