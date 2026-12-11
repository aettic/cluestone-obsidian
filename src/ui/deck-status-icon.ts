import { setTooltip } from 'obsidian';
import { deckStatusLabels, type DeckStatus } from '../decks';
import { cardTagIcon } from './card-tag-icons';

export const deckStatusIcons: Record<DeckStatus | 'unspecified', string> = {
	ready: 'circle-check-big', wip: 'hammer', archived: 'archive', unspecified: 'circle-question-mark',
};

export function showDeckStatusIcon(parent: HTMLElement, status?: DeckStatus): void {
	const label = status ? deckStatusLabels[status] : 'Unspecified';
	const badge = parent.createSpan({ cls: 'edh-deck-status-icon', attr: { role: 'img', 'aria-label': label } });
	const icon = cardTagIcon(badge.ownerDocument, deckStatusIcons[status ?? 'unspecified']);
	if (icon) badge.append(icon);
	setTooltip(badge, label);
}
