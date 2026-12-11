import { showCardArtist } from './card-artist';
import { showManaCost } from './mana-symbols';

interface CardRulesFace {
	name: string;
	cost: string;
	type: string;
	rules: string[];
	stats?: string;
}

const manaRun = /(?:\{[A-Z0-9∞/+½-]+\})+/g;

export function parseCardRules(source: string, cardName: string): CardRulesFace[] | undefined {
	const lines = source.trim().split(/\r?\n/).map(line => line.trim());
	const names = cardName.split(' // ');
	const faces: CardRulesFace[] = [];
	let start = 0;
	for (const [index, name] of names.entries()) {
		const title = lines[start];
		const type = lines[start + 1];
		if (!title || !type || !/^[\p{L}][\p{L}\p{M} /—–’'-]*$/u.test(type)) return;
		const cost = title.slice(name.length).trim();
		if (title !== name && (!title.startsWith(name + ' ') || !cost || cost.replace(manaRun, '').trim())) return;
		const nextName = names[index + 1];
		const end = nextName
			? lines.findIndex((line, index) => index > start + 1 && !lines[index - 1] && (line === nextName || line.startsWith(nextName + ' {')))
			: lines.length;
		if (end < 0) return;
		const rules = lines.slice(start + 2, end).filter(Boolean);
		// Keep custom Markdown in Obsidian's renderer.
		if (rules.some(line => /\[|`|^#{1,6}\s|^[-*>]\s|\*\*|<\w/.test(line))) return;
		const last = rules[rules.length - 1];
		const stats = last && /^(?:[\d*+−-]+\s*\/\s*[\d*+−-]+|(?:Loyalty|Defense):\s*\S+)$/.test(last) ? rules.pop() : undefined;
		faces.push({ name, cost, type, rules, stats });
		start = end;
	}
	return faces;
}

function showRulesLine(parent: HTMLElement, line: string): void {
	for (const part of line.split(/(\([^()]*\))/)) {
		const target = part.startsWith('(') && part.endsWith(')') ? parent.createEl('em') : parent;
		let offset = 0;
		for (const match of part.matchAll(manaRun)) {
			target.append(part.slice(offset, match.index));
			showManaCost(target, match[0]);
			offset = match.index + match[0].length;
		}
		target.append(part.slice(offset));
	}
}

export function showCardRules(parent: HTMLElement, faces: CardRulesFace[], artist?: string, decorateType?: (typeLine: HTMLElement) => void): void {
	const preview = parent.createDiv({ cls: 'edh-card-rules' });
	for (const [index, face] of faces.entries()) {
		const block = preview.createEl('section', { cls: 'edh-card-rules-face' });
		const title = block.createDiv({ cls: 'edh-card-rules-title' });
		title.createEl('strong', { text: face.name });
		showManaCost(title, face.cost);
		if (index === 0) showCardArtist(title, artist);
		const typeLine = block.createDiv({ cls: 'edh-card-rules-type' });
		typeLine.createSpan({ text: face.type });
		decorateType?.(typeLine);
		if (face.rules.length) {
			const rules = block.createDiv({ cls: 'edh-card-rules-abilities' });
			for (const line of face.rules) showRulesLine(rules.createDiv(), line);
		}
		if (face.stats) block.createDiv({ cls: 'edh-card-rules-stats', text: face.stats });
	}
}
