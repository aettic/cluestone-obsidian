export interface RulesFace {
	name: string;
	type_line?: string;
	mana_cost?: string;
	oracle_text?: string;
	artist?: string;
	colors?: string[];
	power?: string;
	toughness?: string;
	loyalty?: string;
	defense?: string;
}

export function formatCardText(face: RulesFace): string {
	const title = face.mana_cost ? `${face.name} ${face.mana_cost}` : face.name;
	const stats = face.power !== undefined && face.toughness !== undefined ? `${face.power}/${face.toughness}`
		: face.loyalty !== undefined ? `Loyalty: ${face.loyalty}`
		: face.defense !== undefined ? `Defense: ${face.defense}` : undefined;
	return [title, face.type_line, face.oracle_text, stats].filter(Boolean).join('  \n');
}

export function primaryCardType(type: string | undefined): string {
	const front = type?.split('//')[0]?.split('—')[0]?.trim();
	return front?.split(/\s+/).pop() || 'Unknown type';
}

export function isRoomCard(type?: string): boolean {
	return type?.split('//').some(face => /\bEnchantment\s+[—–-]\s+(?:\w+\s+)*Room\b/i.test(face)) ?? false;
}
