import { setIcon, type App, type TFile } from 'obsidian';
import { properties } from '../deck-note-format';
import { findLinkedDecks, seatDeck, seatDeckFiles, type SeatArtworkLookup } from '../life-seat-decks';
import { opponentsFolder, readOpponentDeck } from '../opponent-decks';
import { showOpponentDeckDetails, showOpponentLink } from './opponent-deck-row';

export function lifeSeatPicker(
	app: App, form: HTMLElement, current: string | null, opponentsOnly: boolean,
	getArtwork: SeatArtworkLookup,
): () => string | null {
	const picker = form.createDiv({ cls: 'edh-life-seat-picker' });
	const files = seatDeckFiles(app.vault);
	const groups = new Map<string, { name: string; decks: TFile[] }>();
	if (!opponentsOnly && files.own.length) groups.set('own', { name: 'Taylor', decks: files.own });
	for (const file of files.opponents) {
		if (!file.parent) continue;
		const key = file.parent.path;
		const group = groups.get(key);
		if (group) group.decks.push(file);
		else groups.set(key, { name: file.parent.name, decks: [file] });
	}
	let selected = current;

	const showDecks = (name: string, decks: TFile[]) => {
		picker.empty();
		const header = picker.createDiv({ cls: 'edh-life-seat-picker-heading' });
		const back = header.createEl('button', { text: 'Back', attr: { type: 'button' } });
		back.onclick = () => {
			showPlayers();
			picker.querySelector<HTMLButtonElement>('[data-player-name]')?.focus();
		};
		header.createEl('h4', { text: `${name}’s decks` });
		const list = lifeDeckList(picker, app, decks, selected, path => { selected = path; }, getArtwork);
		(list.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? back).focus();
	};

	const showPlayers = () => {
		picker.empty();
		picker.createEl('h4', { text: 'Choose a player' });
		const list = picker.createDiv({ cls: 'edh-opponent-deck-list edh-life-seat-picker-list' });
		for (const { name, decks } of groups.values()) {
			const { button, details } = pickerRow(list, name);
			button.dataset.playerName = name;
			const icon = button.createSpan({ cls: 'edh-life-player-picker-icon', attr: { 'aria-hidden': 'true' } });
			setIcon(icon, 'user');
			button.prepend(icon);
			const assigned = decks.find(file => file.path === selected);
			if (assigned) {
				button.setAttribute('aria-current', 'true');
				details.createEl('small', { text: seatDeck(assigned.path)?.name ?? assigned.basename });
			}
			button.onclick = () => showDecks(name, decks);
		}
		if (!groups.size) list.createEl('p', { text: 'No players with saved decks yet.' });
		const { button: unassign } = pickerRow(list, 'Unassigned');
		unassign.setAttribute('aria-pressed', String(selected === null));
		unassign.onclick = () => {
			selected = null;
			showPlayers();
			picker.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
		};
	};
	showPlayers();
	return () => selected;
}

function pickerRow(list: HTMLElement, name: string) {
	const button = list.createEl('button', { cls: 'edh-opponent-deck', attr: { type: 'button' } });
	const details = button.createSpan({ cls: 'edh-opponent-deck-details' });
	details.createEl('strong', { text: name });
	return { button, details };
}

export function lifeDeckList(
	container: HTMLElement, app: App, decks: TFile[], selected: string | null,
	onSelect: (path: string) => void, getArtwork?: SeatArtworkLookup,
): HTMLElement {
	const list = container.createDiv({ cls: 'edh-opponent-deck-list edh-life-seat-picker-list' });
	const links = decks.some(file => file.path.startsWith(`${opponentsFolder}/`)) ? findLinkedDecks(app) : undefined;
	for (const file of decks) {
		const { button, details } = pickerRow(list, seatDeck(file.path)?.name ?? file.basename);
		void links?.then(linked => {
			if (button.isConnected && linked.has(file.path)) showOpponentLink(button);
		}).catch(() => {});
		button.setAttribute('aria-pressed', String(selected === file.path));
		button.onclick = () => {
			list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
			onSelect(file.path);
			button.setAttribute('aria-pressed', 'true');
		};
		void app.vault.read(file).then(note => {
			if (!list.isConnected) return;
			const deck = readOpponentDeck(file, note);
			const commander = properties(note).commander;
			if (Array.isArray(commander)) {
				deck.commander = commander.filter((name): name is string => typeof name === 'string').join(' / ');
			}
			showOpponentDeckDetails(app, button, details, file, deck, getArtwork && (async () => getArtwork(file.path, await links)));
		}).catch(() => {
			if (list.isConnected) showOpponentDeckDetails(app, button, details, file);
		});
	}
	return list;
}
