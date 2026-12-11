import { setIcon } from 'obsidian';
import { isRoomCard } from '../card-rules';
import type { Printing } from '../decks';
import { showManaCost } from './mana-symbols';

export function goldfishRoomDoors(printing?: Printing): [string, string] | undefined {
	if (!printing || !isRoomCard(printing.type)) return;
	const [first, second] = printing.name.split(' // ');
	return first && second ? [first, second] : undefined;
}

export function showLockedRoomDoors(parent: HTMLElement, printing: Printing, unlocked: number): void {
	const doors = goldfishRoomDoors(printing);
	if (!doors) return;
	const costs = printing.manaCost?.split('//');
	for (const [index, name] of doors.entries()) {
		if (unlocked & (1 << index)) continue;
		// Split-card artwork is stored sideways, with the first name on the lower half.
		const panel = parent.createDiv({
			cls: ['edh-goldfish-room-door', index === 0 ? 'is-first-door' : 'is-second-door'],
			attr: { 'aria-hidden': 'true' },
		});
		setIcon(panel.createSpan(), 'door-closed');
		panel.createSpan({ text: name });
		showManaCost(panel, costs?.[index]?.trim());
	}
}
