import type { DeckCard, Printing } from './decks';
import type { Scryfall } from './scryfall';

const gameAids = [
	{ trigger: /\b(?:becomes?|you are|you're) the monarch\b/i, names: ['The Monarch'] },
	{ trigger: /\b(?:takes?|have|has) the initiative\b/i, names: ['The Initiative', 'Undercity'] },
	{ trigger: /\b(?:daybound|nightbound|(?:becomes?|it is|it's|neither) (?:day|night))\b/i, names: ['Day // Night'] },
	{ trigger: /\bstart your engines\b/i, names: ['Start Your Engines!'] },
	{ trigger: /\bthe ring tempts\b/i, names: ['The Ring'] },
	{ trigger: /\bventure into the dungeon\b/i, names: ['Dungeon of the Mad Mage', 'Lost Mine of Phandelver', 'Tomb of Annihilation'] },
	{ trigger: /\b(?:venture into undercity|venture into the undercity)\b/i, names: ['Undercity'] },
	{ trigger: /\b(?:investigate|investigates)\b/i, names: ['Clue'] },
	{ trigger: /\b(?:amass|amasses) orcs\b/i, names: ['Orc Army'] },
	{ trigger: /\b(?:amass|amasses) zombies\b/i, names: ['Zombie Army'] },
	{ trigger: /\b(?:incubate|incubates) \d/i, names: ['Incubator'] },
	{ trigger: /\b(?:manifest|manifests) dread\b/i, names: ['Manifest Dread'] },
	{ trigger: /\b(?:suspect|suspects) (?:it|that|target|this)\b/i, names: ['Suspect'] },
];

const predefinedTokens = ['Blood', 'Clue', 'Food', 'Gold', 'Junk', 'Map', 'Powerstone', 'Shard', 'Treasure'];

function normalized(value: string): string {
	return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokenKey(card: Printing): string {
	// A name alone conflates tokens with different stats, colors, or abilities.
	return [card.name, card.type ?? '', [...(card.colors ?? [])].sort().join(''), card.cardText ?? ''].map(normalized).join('|');
}

function namesOf(card: Printing): string[] {
	return [card.name, ...card.name.split(' // ')].map(normalized);
}

function preferredSet(card: Printing, source: Printing): boolean {
	return card.set === source.set || card.set === `t${source.set}`;
}

function chooseFinish(card: Printing) {
	return card.finishes.includes('nonfoil') ? 'nonfoil' : card.finishes[0];
}

function sameToken(existing: Printing, candidate: Printing): boolean {
	if (existing.id === candidate.id) return true;
	if (existing.oracleId && candidate.oracleId) return existing.oracleId === candidate.oracleId;
	if (tokenKey(existing) === tokenKey(candidate)) return true;

	// Older token notes may only expose the saved name, type, colors, and stats.
	return (!existing.cardText || !candidate.cardText)
		&& normalized(existing.name) === normalized(candidate.name)
		&& (!existing.type || !candidate.type || normalized(existing.type) === normalized(candidate.type))
		&& (!existing.colors || !candidate.colors || [...existing.colors].sort().join() === [...candidate.colors].sort().join())
		&& (!existing.powerToughness || !candidate.powerToughness
			|| existing.powerToughness.join() === candidate.powerToughness.join());
}

export function addIdentifiedTokens(cards: DeckCard[], found: readonly Printing[]): number {
	let added = 0;
	for (const printing of found) {
		const finish = chooseFinish(printing);
		if (!finish || cards.some(card => sameToken(card.printing, printing))) continue;
		cards.push({ printing, finish, quantity: 1, commander: false });
		added++;
	}
	return added;
}

export async function identifyDeckTokens(api: Pick<Scryfall, 'collection' | 'search'>, cards: readonly DeckCard[]) {
	const originals = new Map(cards.map(({ printing }) => [printing.id, printing]));
	const ids = [...originals.keys()].filter(id => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id));
	const sources = new Map((await api.collection(ids.map(id => ({ id })))).map(printing => [printing.id, printing]));
	const relatedIds = [...new Set([...sources.values()].flatMap(printing => printing.tokenIds ?? []))];
	const related = new Map((await api.collection(relatedIds.map(id => ({ id })))).map(printing => [printing.id, printing]));
	const found = new Map<string, { printing: Printing; matchedSet: boolean }>();
	const unresolved = new Set<string>();
	const searchCache = new Map<string, Printing[]>();
	const search = async (query: string) => {
		const cached = searchCache.get(query);
		if (cached) return cached;
		const { cards } = await api.search(query, 'tokens');
		searchCache.set(query, cards);
		return cards;
	};
	const add = (printing: Printing, source: Printing) => {
		if (!chooseFinish(printing) || !printing.images.length) return;
		const key = tokenKey(printing);
		const matchedSet = preferredSet(printing, source);
		if (!found.has(key) || (matchedSet && !found.get(key)?.matchedSet)) found.set(key, { printing, matchedSet });
	};

	for (const original of originals.values()) {
		const source = sources.get(original.id) ?? original;
		const linked = (source.tokenIds ?? []).flatMap(id => related.get(id) ?? []);
		const text = source.cardText ?? original.cardText ?? '';
		const setClause = /^[a-z0-9]+$/i.test(source.set) ? `(set:${source.set} or set:t${source.set})` : '';
		for (const token of linked) {
			// Prefer an equivalent printing in the producer's set when the linked one is from elsewhere.
			if (!preferredSet(token, source) && setClause) {
				const candidates = await search(`name:${JSON.stringify(token.name)} ${setClause}`);
				const replacement = candidates.find(candidate => tokenKey(candidate) === tokenKey(token) && chooseFinish(candidate) && candidate.images.length);
				add(replacement ?? token, source);
			} else add(token, source);
		}
		const names = gameAids.flatMap(({ trigger, names }) => trigger.test(text) ? names : []);
		for (const name of predefinedTokens) {
			if (new RegExp(`\\bcreat(?:e|es|ed|ing)\\b[^.\\n]*\\b${name} tokens?\\b`, 'i').test(text)) names.push(name);
		}
		for (const name of new Set(names)) {
			if (linked.some(token => namesOf(token).includes(normalized(name)) && chooseFinish(token) && token.images.length)) continue;
			const query = `name:${JSON.stringify(name)}`;
			const matches = (candidate: Printing) => namesOf(candidate).includes(normalized(name))
				&& !!chooseFinish(candidate) && !!candidate.images.length;
			const match = (setClause ? (await search(`${query} ${setClause}`)).find(matches) : undefined)
				?? (await search(query)).find(matches);
			if (match) add(match, source);
			else unresolved.add(name);
		}
	}
	return {
		printings: [...found.values()].map(({ printing }) => printing),
		unresolved: [...unresolved],
		unavailable: originals.size - sources.size,
	};
}
