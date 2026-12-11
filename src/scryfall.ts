import { readCommanderLegality } from './commander-legality';
import { requestUrl, type RequestUrlParam } from 'obsidian';
import { formatCardText, type RulesFace } from './card-rules';
import type { CardRole } from './card-roles';
import type { Finish, Printing } from './decks';

interface Images { small?: string; normal?: string; jpeg?: string; art_crop?: string; art?: string }

const tokenAndGameAidScope = '(layout:token or layout:double_faced_token or layout:emblem or t:dungeon or settype:token)';
const tokenSearchAliases = new Map([
	['roles', 't:role'],
	['dungeons', 't:dungeon'],
	['day/night', 'name:"Day // Night"'],
]);

interface ScryfallCard extends RulesFace {
	id: string;
	oracle_id?: string;
	legalities?: { commander?: string };
	game_changer?: boolean;
	all_parts?: { id: string; component: string; type_line: string }[];
	color_identity?: string[];
	cmc?: number;
	layout?: string;
	name: string;
	set: string;
	set_name: string;
	collector_number: string;
	lang: string;
	finishes: Finish[];
	promo_types?: string[];
	prints_search_uri: string;
	image_uris?: Images;
	card_faces?: (RulesFace & { image_uris?: Images; cmc?: number })[];
}

export interface CardPage {
	cards: Printing[];
	next?: () => Promise<CardPage>;
}

interface ScryfallPage {
	data: ScryfallCard[];
	next_page?: string;
}

export interface PrintingIdentifier {
	set: string;
	collector_number: string;
}

export function toPrinting(card: ScryfallCard): Printing {
	const faces = card.image_uris ? [card.image_uris] : card.card_faces?.map(face => face.image_uris) ?? [];
	const artCrop = faces[0]?.art_crop ?? faces[0]?.art;
	const rules = card.card_faces?.length ? card.card_faces : [card];
	return {
		id: card.id,
		oracleId: card.oracle_id,
		commanderLegality: readCommanderLegality(card.legalities?.commander),
		gameChanger: card.game_changer,
		tokenIds: card.all_parts?.filter(part => part.id !== card.id
			&& (part.component === 'token' || /\b(?:Token|Emblem|Dungeon)\b/i.test(part.type_line)))
			.map(part => part.id),
		name: card.name,
		type: card.type_line ?? rules[0]?.type_line,
		colors: card.colors ?? [...new Set(rules.flatMap(face => face.colors ?? []))],
		colorIdentity: card.color_identity,
		manaValue: card.cmc ?? card.card_faces?.[0]?.cmc,
		manaCost: card.layout === 'split' ? card.mana_cost ?? rules.map(face => face.mana_cost ?? '').join(' // ')
			: rules[0]?.mana_cost ?? card.mana_cost ?? '',
		artist: card.artist?.trim() || [...new Set(rules.map(face => face.artist?.trim()).filter(Boolean))].join(' & ') || undefined,
		cardText: rules.map(formatCardText).join('\n\n'),
		powerToughness: rules.map(face => face.power !== undefined && face.toughness !== undefined
			? `${face.power}/${face.toughness}` : ''),
		set: card.set,
		setName: card.set_name,
		number: card.collector_number,
		language: card.lang,
		finishes: card.finishes.filter(finish => ['nonfoil', 'foil', 'etched'].includes(finish)),
		promoTypes: card.promo_types ?? [],
		images: faces.map(image => image?.normal ?? image?.jpeg).filter((image): image is string => !!image),
		...(artCrop ? { artCrop } : {}),
		...(faces[0]?.small ? { thumbnail: faces[0].small } : {}),
		printsUrl: card.prints_search_uri,
	};
}

export class Scryfall {
	private nextRequest = 0;
	private blockedUntil = 0;
	private setIcons = new Map<string, Promise<string | undefined>>();

	constructor(private version: string) {}

	setIcon(set: string): Promise<string | undefined> {
		if (!/^[a-z0-9]+$/i.test(set)) return Promise.resolve(undefined);
		const cached = this.setIcons.get(set);
		if (cached) return cached;
		const icon = this.loadSetIcon(set).catch((error: unknown) => {
			this.setIcons.delete(set);
			throw error;
		});
		this.setIcons.set(set, icon);
		return icon;
	}

	private async loadSetIcon(set: string): Promise<string | undefined> {
		const response = await this.request({ url: `https://api.scryfall.com/sets/${set}` });
		if (response.status !== 200) return;
		const { icon_svg_uri: icon } = response.json as { icon_svg_uri?: string };
		if (!icon || new URL(icon).origin !== 'https://svgs.scryfall.io') return;
		const image = await requestUrl({ url: icon, throw: false });
		if (image.status === 200 && /<svg[\s>]/i.test(image.text)) {
			return `data:image/svg+xml,${encodeURIComponent(image.text)}`;
		}
		return undefined;
	}

	async printingRarity(id: string): Promise<string | undefined> {
		if (!/^[\da-f-]{36}$/i.test(id)) return;
		const response = await this.request({ url: `https://api.scryfall.com/cards/${id}` });
		if (response.status === 200) {
			const { rarity } = response.json as { rarity?: string };
			return rarity;
		}
		return undefined;
	}

	async cardNamesWithRole(role: CardRole, online: () => boolean): Promise<string[]> {
		const url = new URL('https://api.scryfall.com/cards/search');
		url.searchParams.set('q', `otag:${role} game:paper`);
		url.searchParams.set('unique', 'cards');
		const names = new Set<string>();
		let next: string | undefined = url.href;
		while (next && online()) {
			const page = await this.fetchPage(next);
			for (const { name } of page.data) names.add(name);
			next = page.next_page;
		}
		return [...names].sort();
	}

	search(query: string, scopeKind: 'deck' | 'tokens' | 'artwork' = 'deck'): Promise<CardPage> {
		const url = new URL('https://api.scryfall.com/cards/search');
		const alias = query.trim().toLowerCase().replace(/\s*\/+\s*/g, '/');
		if (scopeKind === 'tokens') query = tokenSearchAliases.get(alias) ?? query;
		const scope = scopeKind === 'tokens' ? ` ${tokenAndGameAidScope}` : '';
		url.searchParams.set('q', `(${query}) game:paper${scope} prefer:newest`);
		if (scopeKind !== 'deck') url.searchParams.set('include_extras', 'true');
		return this.page(url.href, true);
	}

	async named(name: string): Promise<Printing | undefined> {
		const url = new URL('https://api.scryfall.com/cards/named');
		url.searchParams.set('exact', name);
		const response = await this.request({ url: url.href });
		if (response.status === 404) return undefined;
		if (response.status !== 200) throw new Error(`Scryfall returned HTTP ${response.status}.`);
		return toPrinting(response.json as ScryfallCard);
	}

	printings(card: Printing, scopeKind: 'deck' | 'tokens' | 'artwork' = 'deck'): Promise<CardPage> {
		const url = new URL(card.printsUrl);
		const query = url.searchParams.get('q')?.trim();
		// The Japanese alternate-art Archive printings start after the regular bonus sheet in each set.
		const languages = '(lang:en or (lang:ja (promotype:japanshowcase or (set:sta cn>=64) or (set:soa cn>=66))))';
		const scope = scopeKind === 'tokens' ? tokenAndGameAidScope : languages;
		url.searchParams.set('q', [query && `(${query})`, 'game:paper', scope].filter(Boolean).join(' '));
		if (scopeKind !== 'deck') url.searchParams.set('include_extras', 'true');
		url.searchParams.set('unique', 'prints');
		if (scopeKind !== 'tokens') url.searchParams.set('include_multilingual', 'true');
		url.searchParams.set('include_variations', 'true');
		return this.page(url.href);
	}

	async printingLanguages(printing: Printing): Promise<Printing[]> {
		const url = new URL('https://api.scryfall.com/cards/search');
		url.searchParams.set('q', `set:${printing.set} cn:${JSON.stringify(printing.number)} game:paper`);
		url.searchParams.set('unique', 'prints');
		url.searchParams.set('include_multilingual', 'true');
		url.searchParams.set('include_extras', 'true');
		url.searchParams.set('include_variations', 'true');
		const versions = new Map([[printing.language, printing]]);
		let next: string | undefined = url.href;
		while (next) {
			const page = await this.fetchPage(next);
			for (const card of page.data) {
				if (card.set === printing.set && card.collector_number === printing.number
					&& card.name === printing.name && !versions.has(card.lang)) {
					versions.set(card.lang, toPrinting(card));
				}
			}
			next = page.next_page;
		}
		return [...versions.values()];
	}

	private async fetchPage(url: string): Promise<ScryfallPage> {
		const response = await this.request({ url });
		if (response.status === 404) return { data: [] };
		if (response.status === 400) throw new Error('Scryfall could not read that search. Check the query.');
		if (response.status !== 200) throw new Error(`Scryfall returned HTTP ${response.status}.`);
		return response.json as ScryfallPage;
	}

	private async page(url: string, preferInUniverse = false): Promise<CardPage> {
		const { data, next_page: next } = await this.fetchPage(url);
		const replacements = preferInUniverse ? await this.inUniversePrintings(data) : undefined;
		return {
			cards: data.map(card => toPrinting(replacements?.get(card.oracle_id ?? '') ?? card)),
			next: next ? () => this.page(next, preferInUniverse) : undefined,
		};
	}

	private async inUniversePrintings(cards: ScryfallCard[]): Promise<Map<string, ScryfallCard>> {
		const ids = [...new Set(cards.flatMap(card =>
			card.oracle_id && /^[\da-f-]{36}$/i.test(card.oracle_id) && card.promo_types?.includes('universesbeyond')
				? [card.oracle_id] : []))];
		const replacements = new Map<string, ScryfallCard>();
		// Inspect actual printings. Deduplicating on the server can hide a non-UB printing
		// behind a UB result before we get to check its promo types.
		for (let start = 0; start < ids.length; start += 24) {
			const remaining = new Set(ids.slice(start, start + 24));
			const query = [...remaining].map(id => `oracleid:${id}`).join(' or ');
			const url = new URL('https://api.scryfall.com/cards/search');
			url.searchParams.set('q', `(${query}) game:paper`);
			url.searchParams.set('unique', 'prints');
			url.searchParams.set('include_extras', 'true');
			url.searchParams.set('order', 'released');
			url.searchParams.set('dir', 'desc');
			let next: string | undefined = url.href;
			while (next && remaining.size) {
				const page = await this.fetchPage(next);
				for (const card of page.data) {
					const id = card.oracle_id;
					if (id && !card.promo_types?.includes('universesbeyond') && remaining.delete(id)) {
						replacements.set(id, card);
					}
				}
				next = page.next_page;
			}
		}
		return replacements;
	}

	async collection(identifiers: (PrintingIdentifier | { id: string })[]): Promise<Printing[]> {
		const cards: Printing[] = [];
		for (let start = 0; start < identifiers.length; start += 75) {
			const response = await this.request({
				url: 'https://api.scryfall.com/cards/collection',
				method: 'POST',
				contentType: 'application/json',
				body: JSON.stringify({ identifiers: identifiers.slice(start, start + 75) }),
			});
			if (response.status !== 200) throw new Error(`Scryfall returned HTTP ${response.status}.`);
			const result = response.json as { data: ScryfallCard[] };
			cards.push(...result.data.map(toPrinting));
		}
		return cards;
	}

	private commanderLookups = new Map<string, Promise<Printing | undefined>>();

	async commanderPrintings(ids: string[]): Promise<Map<string, Printing>> {
		const unique = [...new Set(ids.filter(id => /^[\da-f-]{36}$/i.test(id)))];
		const missing = unique.filter(id => !this.commanderLookups.has(id));
		if (missing.length) {
			const batch = this.collection(missing.map(id => ({ id }))).then(cards => new Map(cards.map(card => [card.id, card])));
			for (const id of missing) {
				this.commanderLookups.set(id, batch.then(cards => cards.get(id), () => {
					this.commanderLookups.delete(id);
					return undefined;
				}));
			}
		}
		const resolved = await Promise.all(unique.flatMap(id => this.commanderLookups.get(id) ?? []));
		return new Map(resolved.flatMap(card => card ? [[card.id, card] as const] : []));
	}

	private async request(params: RequestUrlParam) {
		if (new URL(params.url).origin !== 'https://api.scryfall.com') throw new Error('Invalid Scryfall URL.');
		const now = Date.now();
		const start = Math.max(now, this.nextRequest);
		if (now < this.blockedUntil) throw new Error('Scryfall is rate limiting requests. Try again later.');
		this.nextRequest = start + 550;
		if (start > now) await new Promise<void>(resolve => window.setTimeout(resolve, start - now));
		if (Date.now() < this.blockedUntil) throw new Error('Scryfall is rate limiting requests. Try again later.');
		const response = await requestUrl({
			...params,
			headers: { 'User-Agent': `Cluestone/${this.version}`, Accept: 'application/json' },
			throw: false,
		});
		if (response.status === 429) {
			const retryAfter = Number(response.headers['retry-after']);
			this.blockedUntil = Date.now() + Math.max(30, retryAfter || 0) * 1000;
			throw new Error('Scryfall is rate limiting requests. Try again later.');
		}
		return response;
	}
}
