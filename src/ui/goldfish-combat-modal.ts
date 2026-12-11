import type { App } from 'obsidian';
import { assignGoldfishBlockers, calculateGoldfishCombat, type CombatStats, type GoldfishAttacker, type GoldfishBlocker } from '../goldfish-combat';
import { CluestoneModal } from './cluestone-modal';

export type CombatOutcome = ReturnType<typeof calculateGoldfishCombat>;

export function attackerLabel(name: string, quantity: number): string {
	return quantity > 1 ? `${name} ×${quantity}` : name;
}

export function blockerLabel(blocker: GoldfishBlocker): string {
	return `#${blocker.id} ${blocker.type} · ${blocker.power}/${blocker.toughness}`;
}

export function showGoldfishCombat(
	app: App, selected: { id: string; name: string; stats: Partial<CombatStats>; quantity: number; token: boolean }[],
	creatures: GoldfishBlocker[], resolve: (outcome: CombatOutcome) => boolean,
): CluestoneModal {
	const modal = new CluestoneModal(app);
	modal.setTitle('Declare attackers');
	const form = modal.contentEl.createEl('form');
	const fields = selected.map(card => {
		const row = form.createDiv({ cls: 'edh-goldfish-combat-stats' });
		row.createEl('strong', { text: attackerLabel(card.name, card.quantity) });
		const fields = (['power', 'toughness'] as const).map(stat => {
			const label = row.createEl('label', { text: stat === 'power' ? 'Power' : 'Toughness' });
			const input = label.createEl('input', { type: 'number', attr: { required: '', step: '1', min: stat === 'power' ? '-10000' : '1', max: '10000' } });
			input.value = String(card.stats[stat] ?? '');
			return input;
		});
		return { card, power: fields[0]!, toughness: fields[1]! };
	});
	const actions = form.createDiv({ cls: 'edh-goldfish-actions' });
	actions.createEl('button', { text: 'Cancel', type: 'button', cls: 'edh-goldfish-combat-cancel' }).onclick = () => modal.close();
	actions.createEl('button', { text: 'Declare attackers', type: 'submit', cls: 'mod-cta' });
	form.onsubmit = event => {
		event.preventDefault();
		const attackers: GoldfishAttacker[] = fields.map(({ card, power, toughness }) => ({
			id: card.id, name: card.name, quantity: card.quantity, power: power.valueAsNumber, toughness: toughness.valueAsNumber,
		}));
		const assignments = assignGoldfishBlockers(attackers, creatures);
		modal.setTitle('Assign combat damage');
		form.remove();
		const body = modal.contentEl.createDiv();
		const summary = modal.contentEl.createDiv({ attr: { role: 'status' } });
		const controls = modal.contentEl.createDiv({ cls: 'edh-goldfish-actions' });
		controls.createEl('button', { text: 'Cancel', type: 'button', cls: 'edh-goldfish-combat-cancel' }).onclick = () => modal.close();
		controls.createEl('button', { text: 'Resolve combat', type: 'button', cls: 'mod-cta' }).onclick = () => {
			if (resolve(calculateGoldfishCombat(attackers, assignments))) modal.close();
		};

		const updateSummary = () => {
			const result = calculateGoldfishCombat(attackers, assignments);
			summary.empty();
			summary.createEl('p', { text: `Damage to opponent: ${result.damage}` });
			if (result.deadBlockers.size) {
				const dead = creatures.filter(blocker => result.deadBlockers.has(blocker.id)).map(blockerLabel);
				summary.createEl('p', { text: `Opponent creatures lost: ${dead.join(', ')}` });
			}
			if (result.lethalAttackers.length) {
				const tokenIds = new Set(selected.filter(card => card.token).map(card => card.id));
				const tokens = result.lethalAttackers.filter(card => tokenIds.has(card.id));
				const others = result.lethalAttackers.filter(card => !tokenIds.has(card.id));
				if (tokens.length) summary.createEl('p', { text: `Tokens lost: ${tokens.map(card => attackerLabel(card.name, card.losses)).join(', ')}.` });
				if (others.length) summary.createEl('p', { text: `Lethal damage to: ${others.map(card => card.name).join(', ')}. Move these cards yourself after resolving.` });
			}
		};
		const showBlockers = (blockers: GoldfishBlocker[]) => {
			if (blockers.length < 2) {
				if (blockers[0]) body.createDiv({ text: blockerLabel(blockers[0]) });
				return;
			}
			const selectors = blockers.map((_, index) => {
				const label = body.createEl('label', { cls: 'edh-goldfish-combat-order', text: `Damage priority ${index + 1}` });
				const select = label.createEl('select');
				for (const blocker of blockers) select.createEl('option', { text: blockerLabel(blocker), value: String(blocker.id) });
				select.value = String(blockers[index]!.id);
				select.onchange = () => {
					const other = blockers.findIndex(blocker => String(blocker.id) === select.value);
					if (other < 0) return;
					[blockers[index], blockers[other]] = [blockers[other]!, blockers[index]!];
					selectors.forEach((control, slot) => { control.value = String(blockers[slot]!.id); });
					updateSummary();
				};
				return select;
			});
		};
		for (const attacker of attackers) {
			const quantity = attacker.quantity ?? 1;
			const blockedCopies = assignments.get(attacker.id) ?? [];
			body.createEl('h4', { text: `${attackerLabel(attacker.name, quantity)} · ${attacker.power}/${attacker.toughness}` });
			const unblocked = quantity - blockedCopies.length;
			if (unblocked) body.createDiv({ text: quantity > 1 ? `Unblocked: ${unblocked}` : 'Unblocked' });
			for (const [index, blockers] of blockedCopies.entries()) {
				if (quantity > 1) body.createDiv({ text: `Blocked token ${index + 1}` });
				showBlockers(blockers);
			}
		}
		updateSummary();
	};
	modal.open();
	return modal;
}
