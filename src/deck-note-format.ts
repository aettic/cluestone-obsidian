import { readCommanderLegality } from './commander-legality';
import { inferCardColors } from './deck-card-sort';
import { getFrontMatterInfo, parseYaml, stringifyYaml } from 'obsidian';
import { readNoteSection, writeNoteSection } from './note-sections';
import { finishLabels, type Deck, type DeckCard, type Finish, type Printing } from './decks';

const cardSection = /^## Cards[ \t]*\r?\n([\s\S]*?)(?=^#{1,2}[ \t]|(?![\s\S]))/m;

export function properties(note: string): Record<string, unknown> {
	const info = getFrontMatterInfo(note);
	if (!info.exists) return {};
	return (parseYaml(info.frontmatter) ?? {}) as Record<string, unknown>;
}

export function cardNoteFinishes(value: unknown): Finish[] {
	return (Array.isArray(value) ? value : [value]).filter((item): item is Finish =>
		typeof item === 'string' && Object.prototype.hasOwnProperty.call(finishLabels, item));
}

export function parseCardNote(note: string): Printing {
	const { id, oracleId, commanderLegality, gameChanger, name, set, setName, number, language, finishes, availableFinishes, images, prints, artCrop, type, colors, colorIdentity, manaValue, manaCost, artist, promo_types: promoTypes } = properties(note);
	if (typeof id !== 'string' || !id || typeof name !== 'string' || !name || typeof set !== 'string'
		|| typeof setName !== 'string' || (typeof number !== 'string' && typeof number !== 'number')
		|| typeof language !== 'string' || !Array.isArray(images)
		|| typeof prints !== 'string') throw new Error('Missing card properties.');
	const cardText = readNoteSection(note, 'Card text');
	const faceNames = name.split(' // ');
	const faceLines = cardText?.split(/\r?\n/).map(line => line.trim()) ?? [];
	const frontTitle = faceLines[0];
	const frontName = faceNames[0] ?? name;
	const titleCost = frontTitle === frontName ? '' : frontTitle?.startsWith(`${frontName} `)
		? frontTitle.slice(frontName.length).trim().match(/^(?:\{[^{}]+\})+$/)?.[0] : undefined;
	const savedCost = typeof manaCost === 'string' ? manaCost : titleCost;
	const lastStats = (lines: string[]) => lines.filter(Boolean).at(-1)?.match(/^([\d*+−-]+)\s*\/\s*([\d*+−-]+)$/)?.slice(1).join('/') ?? '';
	const backStart = faceNames[1] ? faceLines.findIndex(line => line === faceNames[1] || line.startsWith(`${faceNames[1]} {`)) : -1;
	const powerToughness = backStart > 0
		? [lastStats(faceLines.slice(0, backStart)), lastStats(faceLines.slice(backStart))]
		: [lastStats(faceLines)];

	return {
		id, name, set, setName, number: String(number), language,
		...(typeof oracleId === 'string' ? { oracleId } : {}),
		commanderLegality: readCommanderLegality(commanderLegality),
		...(typeof gameChanger === 'boolean' ? { gameChanger } : {}),
		finishes: [...new Set([...cardNoteFinishes(availableFinishes), ...cardNoteFinishes(finishes)])],
		images: (images as unknown[]).filter((value): value is string => typeof value === 'string'),
		...(typeof artCrop === 'string' ? { artCrop } : {}),
		...(typeof type === 'string' ? { type } : {}),
		...(typeof manaValue === 'number' && Number.isFinite(manaValue) && manaValue >= 0 ? { manaValue } : {}),
		...(savedCost === undefined ? {} : { manaCost: savedCost }),
		...(Array.isArray(colorIdentity) ? { colorIdentity: (colorIdentity as unknown[]).filter((color): color is string => typeof color === 'string') } : {}),
		colors: Array.isArray(colors) ? (colors as unknown[]).filter((color): color is string => typeof color === 'string')
			: inferCardColors(name, savedCost, cardText),
		...(Array.isArray(promoTypes) ? { promoTypes: (promoTypes as unknown[]).filter((value): value is string => typeof value === 'string') } : {}),
		...(powerToughness.some(Boolean) ? { powerToughness } : {}),
		...(typeof artist === 'string' && artist.trim() ? { artist: artist.trim() } : {}),
		printsUrl: prints,
	};
}

export function applyDeckTemplate(note: string, deck: Deck): string {
	const fields = { ...properties(note), commander: deck.commanderNames?.[0] ?? null,
		color_identity: deck.colorIdentity ?? null, tags: deck.tags ?? [],
		theorycrafting: deck.theorycrafting ?? false,
		...(deck.status ? { status: deck.status } : {}),
		...(deck.owner ? { owner: deck.owner } : {}),
		...(deck.opponentDeck ? { opponent_deck: deck.opponentDeck } : {}) };
	const metadata = deck.bracket ? { ...fields, bracket: deck.bracket } : fields;
	const body = note.slice(getFrontMatterInfo(note).contentStart);
	const decklist = `---\n${stringifyYaml(metadata).trimEnd()}\n---\n${body}`;
	return deck.overview?.trim() ? writeNoteSection(decklist, 'Overview', deck.overview, 2) : decklist;
}

export function writeDeckProperties(note: string, changes: Record<string, string | boolean | string[] | Record<string, string> | null | undefined>): string {
	const info = getFrontMatterInfo(note);
	const fields = properties(note);
	for (const [key, value] of Object.entries(changes)) {
		if (value !== undefined && value !== '') fields[key] = value;
		else delete fields[key];
	}
	const newline = note.includes('\r\n') ? '\r\n' : '\n';
	const header = stringifyYaml(fields).trimEnd().replace(/\n/g, newline);
	return `---${newline}${header}${newline}---${newline}${note.slice(info.contentStart)}`;
}

export function createCardNote(printing: Printing, finishes: Finish[]): string {
	const { printsUrl, cardText: _cardText, powerToughness: _powerToughness, promoTypes, ...fields } = printing;
	const frontmatter = stringifyYaml({ ...fields, ...(promoTypes?.length ? { promo_types: promoTypes } : {}), set: fields.set.toUpperCase(), prints: printsUrl, availableFinishes: printing.finishes, finishes });
	return enrichCardNote(`---\n${frontmatter.trimEnd()}\n---\n\n# Notes\n`, printing);
}

export function updateCardNote(note: string, oldId: string, printing: Printing, finishes: Finish[]): string {
	const current = properties(note);
	if (current.id !== oldId) throw new Error('The card note printing changed. Refresh the deck and try again.');
	const finishFields = {
		finishes,
		availableFinishes: printing.id === oldId
			? [...new Set([...cardNoteFinishes(current.availableFinishes ?? current.finishes), ...printing.finishes])]
			: printing.finishes,
	};
	const fields: Record<string, unknown> = printing.id === oldId ? { ...current, ...finishFields } : {
		...current, ...finishFields,
		id: printing.id, name: printing.name, set: printing.set.toUpperCase(),
		setName: printing.setName, number: printing.number, language: printing.language,
		manaValue: printing.manaValue ?? current.manaValue, manaCost: printing.manaCost ?? current.manaCost,
		images: printing.images, prints: printing.printsUrl,
	};
	if (printing.oracleId) fields.oracleId = printing.oracleId;
	else if (printing.id !== oldId) delete fields.oracleId;
	if (printing.commanderLegality) fields.commanderLegality = printing.commanderLegality;
	else if (printing.id !== oldId) delete fields.commanderLegality;
	if (printing.gameChanger !== undefined) fields.gameChanger = printing.gameChanger;
	else if (printing.id !== oldId) delete fields.gameChanger;
	if (printing.artist && (printing.id !== oldId || !current.artist)) fields.artist = printing.artist;
	else if (printing.id !== oldId) delete fields.artist;
	if (printing.promoTypes?.length) fields.promo_types = printing.promoTypes;
	else if (printing.id !== oldId || printing.promoTypes) delete fields.promo_types;
	if (printing.id !== oldId) {
		delete fields.artCrop;
		if (printing.artCrop) fields.artCrop = printing.artCrop;
	}
	const newline = note.includes('\r\n') ? '\r\n' : '\n';
	const header = stringifyYaml(fields).trimEnd().replace(/\n/g, newline);
	return note.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/,
		() => `---${newline}${header}${newline}---`);
}

export function enrichCardNote(note: string, printing: Printing): string {
	const info = getFrontMatterInfo(note);
	const current = properties(note);
	if (current.id !== printing.id || !info.exists) throw new Error('Card note printing does not match.');
	const newline = note.includes('\r\n') ? '\r\n' : '\n';
	const additions: Record<string, unknown> = {};
	if (!current.oracleId && printing.oracleId) additions.oracleId = printing.oracleId;
	if (!current.commanderLegality && printing.commanderLegality) additions.commanderLegality = printing.commanderLegality;
	if (typeof current.gameChanger !== 'boolean' && printing.gameChanger !== undefined) additions.gameChanger = printing.gameChanger;
	if (typeof current.manaValue !== 'number' && printing.manaValue !== undefined) additions.manaValue = printing.manaValue;
	if (typeof current.manaCost !== 'string' && printing.manaCost !== undefined) additions.manaCost = printing.manaCost;
	if (!current.artist && printing.artist) additions.artist = printing.artist;
	if (!current.type && printing.type) additions.type = printing.type;
	if (!Array.isArray(current.colors) && printing.colors) additions.colors = printing.colors;
	if (!Array.isArray(current.promo_types) && printing.promoTypes?.length) additions.promo_types = printing.promoTypes;
	let header = note.slice(0, info.contentStart);
	if (Object.keys(additions).length) {
		const fields = stringifyYaml(additions).trimEnd().replace(/\n/g, newline);
		header = header.replace(/^---[ \t]*\r?\n([\s\S]*?)(^---[ \t]*(?=\r?$))/m,
			(_match: string, original: string, closing: string) => `---${newline}${original}${fields}${newline}${closing}`);
	}
	const body = note.slice(info.contentStart);
	if (!printing.cardText || readNoteSection(note, 'Card text') !== undefined) return header + body;
	const cardText = printing.cardText.replace(/\n/g, newline);
	const separator = header.endsWith(newline) ? newline : newline + newline;
	return header + separator + '# Card text' + newline + cardText + newline + newline
		+ body.replace(/^(?:\r?\n)+/, '');
}

export function readCardLinks(note: string) {
	const body = getFrontMatterInfo(note).contentStart;
	const section = cardSection.exec(note.slice(body))?.[1];
	const rows = [];
	for (const line of section?.split(/\r?\n/) ?? []) {
		if (!line.trim()) continue;
		const match = /^\s*-\s+(?:(\d+)x\s+)?\[\[([^\]|]+)(?:\|[^\]]+)?\]\](?:\s+\*(F|E)\*)?(\s+\*C\*)?\s*$/i.exec(line);
		const quantity = Number(match?.[1] ?? 1);
		const link = match?.[2]?.trim();
		if (!link || !Number.isSafeInteger(quantity) || quantity < 1) {
			throw new Error(`Check the card link in “${line.trim()}”.`);
		}
		const marker = match?.[3]?.toUpperCase();
		const finish: Finish = marker === 'F' ? 'foil' : marker === 'E' ? 'etched' : 'nonfoil';
		rows.push({ link, quantity, finish, commander: !!match?.[4] });
	}
	return rows;
}

export function writeCardLinks(note: string, rows: { card: DeckCard; path: string }[], migration?: string): string {
	const info = getFrontMatterInfo(note);
	let header = note.slice(0, info.contentStart);
	if (migration && !properties(note).edh_migration) {
		const field = stringifyYaml({ edh_migration: migration }).trimEnd();
		header = info.exists
			? header.replace(/^---[ \t]*\r?\n([\s\S]*?)(^---[ \t]*(?=\r?$))/m,
				(_match: string, fields: string, closing: string) => `---\n${fields}${field}\n${closing}`)
			: `---\n${field}\n---\n\n`;
	}
	const body = note.slice(info.contentStart).replace(/^\r?\n/, '');
	const lines = rows.map(({ card, path }) => {
		const { printing, quantity, finish, commander } = card;
		const title = printing.name.replaceAll('|', '｜').replaceAll(']', '］');
		const marker = finish === 'foil' ? ' *F*' : finish === 'etched' ? ' *E*' : '';
		return `- ${quantity}x [[${path.replace(/\.md$/i, '')}|${title}]]${marker}${commander ? ' *C*' : ''}`;
	});
	const block = ['## Cards', ...lines, '', ''].join('\n');
	return header + (cardSection.test(body) ? body.replace(cardSection, () => block) : block + body);
}
