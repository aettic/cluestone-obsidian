import { TFile, TFolder, type Vault } from 'obsidian';
import { goldfishZones, type GoldfishSession } from './goldfish';
import { ensureFolder } from './vault-folders';

const stateMarker = '\n## Saved position\n\n```json\n';

function folderFor(vault: Vault, deckPath: string): string {
	const note = vault.getAbstractFileByPath(deckPath);
	if (!(note instanceof TFile) || !note.parent) throw new Error('The deck note is unavailable.');
	return `${note.parent.path}/Goldfish`;
}

export function goldfishNotes(vault: Vault, deckPath: string): TFile[] {
	const folder = vault.getAbstractFileByPath(folderFor(vault, deckPath));
	return folder instanceof TFolder ? folder.children.filter((file): file is TFile => file instanceof TFile && file.extension === 'md')
		.sort((a, b) => b.stat.mtime - a.stat.mtime) : [];
}

function decode(markdown: string): GoldfishSession {
	const start = markdown.lastIndexOf(stateMarker);
	const end = markdown.indexOf('\n```', start + stateMarker.length);
	if (start === -1 || end <= start) throw new Error('This note has no goldfish session.');
	const session = JSON.parse(markdown.slice(start + stateMarker.length, end)) as GoldfishSession;
	const position = session?.position;
	if (session?.version !== 1 || typeof session.revision !== 'string' || typeof session.deck !== 'string'
		|| !Array.isArray(session.printings) || !Array.isArray(session.tokens) || !Array.isArray(session.history)
		|| !position?.life || position.life.life?.length !== 2 || !goldfishZones.every(zone => Array.isArray(position.zones?.[zone]))) {
		throw new Error('This goldfish session could not be restored.');
	}
	return session;
}

export async function readGoldfish(vault: Vault, file: TFile): Promise<GoldfishSession> {
	return decode(await vault.read(file));
}

const observationsMarker = '\n## Notes and observations\n\n';

function historyMarkdown(session: GoldfishSession): string {
	const lines: string[] = [];
	let turn = -1;
	for (const action of session.history) {
		if (action.turn !== turn) {
			turn = action.turn;
			lines.push('', turn ? `## Turn ${turn}` : '## Opening hand', '');
		}
		lines.push(`- ${action.text.replace(/[\r\n]+/g, ' ')}`);
	}
	return lines.length ? '\n' + lines.join('\n') : '';
}

function encode(session: GoldfishSession, observations?: string): string {
	const header = '# Goldfish session';
	const notes = session.endedAt ? '\n' + observationsMarker + (observations?.trim() ?? '') : '';
	return header + notes + historyMarkdown(session) + '\n' + stateMarker
		+ JSON.stringify(session).replaceAll('`', '\\u0060') + '\n```\n';
}

function observationRange(markdown: string, session: GoldfishSession): { start: number; end: number } {
	const marker = markdown.indexOf(observationsMarker);
	const state = markdown.lastIndexOf(stateMarker);
	const history = historyMarkdown(session);
	if (marker < 0 || state < 0) throw new Error('The notes and observations section is missing.');
	const start = marker + observationsMarker.length;
	const body = markdown.slice(start, state);
	// Use the generated history as the boundary so headings inside the notes stay editable.
	const suffix = history + '\n';
	const fallback = body.search(/\n(?=\n## (?:Opening hand|Turn \d+)\s*$)/m);
	const end = start + (body.endsWith(suffix) ? body.length - suffix.length : fallback < 0 ? body.trimEnd().length : fallback);
	return { start, end };
}

export async function readGoldfishRecord(vault: Vault, file: TFile): Promise<{ session: GoldfishSession; observations: string }> {
	const markdown = await vault.read(file);
	const session = decode(markdown);
	if (!session.endedAt) return { session, observations: '' };
	const { start, end } = observationRange(markdown, session);
	return { session, observations: markdown.slice(start, end) };
}

export async function saveGoldfishObservations(vault: Vault, file: TFile, previous: string, observations: string): Promise<void> {
	await vault.process(file, markdown => {
		const session = decode(markdown);
		if (!session.endedAt) throw new Error('This playtest session is still active.');
		const { start, end } = observationRange(markdown, session);
		if (markdown.slice(start, end) !== previous) throw new Error('These notes changed elsewhere. Reopen the session to see the latest version.');
		return markdown.slice(0, start) + observations.trim() + markdown.slice(end);
	});
}

export async function createGoldfishNote(vault: Vault, deckPath: string, session: GoldfishSession): Promise<TFile> {
	const folder = await ensureFolder(vault, folderFor(vault, deckPath));
	const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
	return vault.create(`${folder.path}/${timestamp} ${session.revision.slice(0, 8)}.md`, encode(session));
}

export async function saveGoldfish(vault: Vault, file: TFile, session: GoldfishSession, revision: string, observations?: string): Promise<void> {
	await vault.process(file, current => {
		const saved = decode(current);
		if (saved.endedAt) throw new Error('This playtest session has ended.');
		if (saved.revision !== revision) throw new Error('This session changed in another window. Reopen it to continue.');
		return encode(session, observations);
	});
}
