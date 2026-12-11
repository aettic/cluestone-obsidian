import { roleDefinitions, rolesForCard, type CardRoleIndex } from '../card-roles';
import type { DeckCard } from '../decks';

export function showDeckRoleStats(container: HTMLElement, cards: DeckCard[], index: CardRoleIndex | undefined,
	activeRole: string | undefined, select: (role: string) => void, message: string,
	{ open, onToggle, retry }: { open: boolean; onToggle: (open: boolean) => void; retry?: () => void }): void {
	const section = container.createEl('details', { cls: 'edh-deck-note-section edh-card-role-stats' });
	section.createEl('summary').createEl('h3', { text: 'Card roles' });
	section.open = open;
	section.ontoggle = () => { if (section.isConnected) onToggle(section.open); };
	if (!index) {
		section.createEl('p', { text: message, attr: { role: 'status' } });
		if (retry) section.createEl('button', { text: 'Retry', attr: { type: 'button' } }).onclick = retry;
	}
	const labels = roleDefinitions(cards);
	const counts = new Map<string, number>();
	for (const card of cards) {
		for (const role of rolesForCard(card, index)) counts.set(role, (counts.get(role) ?? 0) + card.quantity);
	}
	if (!index && !counts.size) return;
	const breakdown = section.createDiv({ cls: 'edh-card-status-counts', attr: { role: 'group', 'aria-label': 'Filter by card role' } });
	for (const [id, label] of [...labels].sort(([, a], [, b]) => a.localeCompare(b))) {
		const count = counts.get(id) ?? 0;
		if (!index && !count && activeRole !== id) continue;
		const row = breakdown.createEl('button', { cls: 'edh-card-status-count', attr: {
			type: 'button', 'data-color': 'neutral', 'data-card-role': id, 'aria-pressed': String(activeRole === id),
		} });
		row.disabled = !count && activeRole !== id;
		row.createSpan({ cls: 'edh-card-status-count-label', text: label });
		row.createSpan({ cls: 'edh-card-status-count-value', text: String(count) });
		row.onclick = () => select(id);
	}
}
