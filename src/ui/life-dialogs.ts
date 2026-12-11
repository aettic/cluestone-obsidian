import { type Modal, setIcon, type App, type TFile } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { playerColors, playerCounts, type LifeSettings, type PlayerColor, type PlayerCount } from '../life-game';
import { properties } from '../deck-note-format';
import { seatDeckFiles, type SeatArtworkLookup } from '../life-seat-decks';
import { lifeDeckList, lifeSeatPicker } from './life-seat-picker';
import type { GameResult } from '../tracked-game-notes';

const dieOutlines = {
	4: 'M50 6 96 67 50 94 4 67Z M50 6V94',
	6: 'M50 5 91 27V73L50 95 9 73V27Z M9 27 50 49 91 27 M50 49V95',
	8: 'M50 5 91 27V73L50 95 9 73V27Z M9 27H91L50 95Z',
	10: 'M50 5 94 43V61L50 95 6 61V43Z M50 5 23 55 50 72 77 55Z M6 61 23 55 M77 55 94 61 M50 72V95',
	12: 'M50 4 77 13 94 36V64L77 87 50 96 23 87 6 64V36L23 13Z M50 22 77 42 66 74H34L23 42Z M50 4V22 M94 36 77 42 M77 87 66 74 M23 87 34 74 M6 36 23 42',
	20: 'M50 5 91 27V73L50 95 9 73V27Z M50 5 25 38 50 77 75 38Z M25 38H75 M9 27 25 38 9 73 50 77 91 73 75 38 91 27 M50 77V95',
};
const dieSizes = [4, 6, 8, 10, 12, 20, 100] as const;

class LifeBoardModal extends CluestoneModal {
	private resize?: ResizeObserver;

	constructor(app: App, private board: HTMLElement) {
		super(app);
		this.modalEl.addClass('edh-life-board-modal');
	}

	onOpen(): void {
		const center = () => {
			const board = this.board.getBoundingClientRect();
			const overlay = this.containerEl.getBoundingClientRect();
			this.modalEl.setCssProps({
				'--edh-life-dialog-x': `${board.left + board.width / 2 - overlay.left}px`,
				'--edh-life-dialog-y': `${board.top + board.height / 2 - overlay.top}px`,
				'--edh-life-dialog-width': `${board.width}px`,
			});
		};
		center();
		this.resize = new ResizeObserver(center);
		this.resize.observe(this.board);
		this.resize.observe(this.containerEl);
	}

	onClose(): void {
		this.resize?.disconnect();
	}
}

export class DieRoll extends LifeBoardModal {
	private animations: Animation[] = [];
	private dice: HTMLElement;
	private result: HTMLOutputElement;

	constructor(app: App, board: HTMLElement) {
		super(app, board);
		this.setTitle('Die roll');
		this.modalEl.addClass('edh-die-modal');
		this.dice = this.contentEl.createDiv({ cls: 'edh-die-stage', attr: { 'aria-hidden': 'true' } });
		this.result = this.contentEl.createEl('output', { cls: 'edh-die-result', attr: { 'aria-label': 'Die roll result' } });
		const options = this.contentEl.createDiv({
			cls: 'edh-entry-controls edh-die-options', attr: { role: 'group', 'aria-label': 'Dice' },
		});
		for (const sides of dieSizes) {
			const button = options.createEl('button', {
				text: `1d${sides}`, attr: { type: 'button', 'aria-pressed': String(sides === 20) },
			});
			button.onclick = () => {
				options.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
				button.setAttribute('aria-pressed', 'true');
				this.roll(sides);
			};
		}
	}

	private roll(sides: typeof dieSizes[number]): void {
		for (const animation of this.animations) animation.cancel();
		this.animations = [];
		this.dice.empty();
		this.result.empty();
		const roll = 1 + Math.floor(Math.random() * sides);
		const percentile = sides === 100;
		const faces = percentile
			? [String(Math.floor((roll % 100) / 10) * 10).padStart(2, '0'), String(roll % 10)]
			: [String(roll)];
		this.result.toggleClass('edh-die-percentile-result', percentile);
		const path = dieOutlines[sides === 100 ? 10 : sides];
		const dice = faces.map(face => {
			const die = this.dice.createSvg('svg', { cls: 'edh-die-shape', attr: { viewBox: '0 0 100 100' } });
			die.createSvg('path', { attr: { d: path } });
			const number = die.createSvg('g', { cls: 'edh-die-number is-pending' });
			number.createSvg('circle', { attr: { cx: '50', cy: '50', r: '23' } });
			const label = number.createSvg('text', { attr: { x: '50', y: '50', 'dominant-baseline': 'central' } });
			return { die, number, label, face };
		});
		const reveal = () => {
			for (const { number, label, face } of dice) {
				label.textContent = face;
				number.removeClass('is-pending');
			}
			this.result.setText(String(roll));
		};
		if (this.modalEl.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			reveal();
			return;
		}
		const animations = dice.map(({ die }, index) => {
			const direction = index === 0 ? 1 : -1;
			return die.animate([
				{ transform: `translate(${-8 * direction}px, 10px) rotate(-40deg) scale(0.82)` },
				{ transform: `translate(${7 * direction}px, -18px) rotate(${135 * direction}deg) scale(1.08)`, offset: 0.38 },
				{ transform: `translateY(3px) rotate(${345 * direction}deg)`, offset: 0.82 },
				{ transform: `rotate(${360 * direction}deg)` },
			], { duration: 520 + index * 80, easing: 'ease-out' });
		});
		this.animations = animations;
		void Promise.all(animations.map(animation => animation.finished)).then(() => {
			if (this.animations !== animations) return;
			this.animations = [];
			reveal();
		}, () => {});
	}

	onOpen(): void {
		super.onOpen();
		this.roll(20);
	}

	onClose(): void {
		super.onClose();
		for (const animation of this.animations) animation.cancel();
		this.animations = [];
	}
}

export function choosePlayerCount(
	app: App, board: HTMLElement, current: PlayerCount, currentDeck: string | undefined,
	getArtwork: SeatArtworkLookup,
	apply: (count: PlayerCount, deck: string) => void, openOpponents: () => Promise<void>,
): Modal {
	const dialog = new LifeBoardModal(app, board);
	dialog.setTitle('Players');
	dialog.modalEl.addClass('edh-life-players-modal');
	let deckPath: string | null = null;
	const picker = dialog.contentEl.createDiv({ cls: 'edh-life-seat-picker' });
	picker.createEl('h4', { text: 'Your deck' });
	const loading = picker.createEl('p', { text: 'Loading decks…', attr: { role: 'status' } });
	dialog.contentEl.createEl('p', { text: 'Setting up a new game replaces the current tracker history.' });
	const options = dialog.contentEl.createDiv({
		cls: 'edh-entry-controls edh-life-choice-buttons', attr: { role: 'group', 'aria-label': 'Player count' },
	});
	const actions = dialog.contentEl.createDiv({ cls: 'edh-toolbar' });
	const actionButton = (label: string, icon: string, cls?: string) => {
		const button = actions.createEl('button', { cls, attr: { type: 'button' } });
		setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		button.createSpan({ text: label });
		return button;
	};
	const confirm = actionButton('Play', 'play', 'mod-cta');
	confirm.disabled = !deckPath;
	const cancel = actionButton('Cancel', 'x');
	actionButton('Opponent decks', 'users').onclick = () => {
		dialog.close();
		void openOpponents();
	};
	let selected = current;
	cancel.onclick = () => dialog.close();
	for (const count of playerCounts) {
		const button = options.createEl('button', { text: String(count), attr: { type: 'button', 'aria-pressed': String(count === current) } });
		button.onclick = () => {
			selected = count;
			for (const option of Array.from(options.children)) option.setAttribute('aria-pressed', String(option === button));
		};
	}
	confirm.onclick = () => {
		if (!deckPath) return;
		dialog.close();
		apply(selected, deckPath);
	};
	dialog.open();
	void Promise.all(seatDeckFiles(app.vault).own.map(async file => {
		const note = await app.vault.cachedRead(file).catch(() => undefined);
		if (note === undefined) return undefined;
		const { owner } = properties(note);
		const name = typeof owner === 'string' ? owner.trim().toLowerCase() : '';
		return !name || name === 'me' || name === 'taylor' ? file : undefined;
	})).then(files => {
		if (!picker.isConnected) return;
		const decks = files.filter(file => file !== undefined);
		deckPath = decks.find(file => file.path === currentDeck)?.path ?? null;
		confirm.disabled = !deckPath;
		if (!decks.length) {
			loading.setText('No saved decks of your own yet.');
			return;
		}
		loading.remove();
		const list = lifeDeckList(picker, app, decks, deckPath, path => {
			deckPath = path;
			confirm.disabled = false;
		}, getArtwork);
		list.setAttrs({ role: 'group', 'aria-label': 'Your deck' });
	}).catch(() => {
		if (picker.isConnected) loading.setText('Could not load your decks.');
	});
	return dialog;
}

export function chooseSeatSettings(
	app: App, board: HTMLElement,
	seat: { number: number; path: string | null; color: PlayerColor; own: boolean; opponentsOnly: boolean },
	getArtwork: SeatArtworkLookup,
	apply: (path: string | null, color: PlayerColor) => void,
): Modal {
	const dialog = new LifeBoardModal(app, board);
	dialog.setTitle(`Seat ${seat.number} settings`);
	const form = dialog.contentEl.createEl('form', { cls: 'edh-life-settings-form edh-life-seat-settings' });
	const selectedDeck = seat.own ? () => seat.path : lifeSeatPicker(app, form, seat.path, seat.opponentsOnly, getArtwork);
	const colors = form.createDiv({
		cls: 'edh-entry-controls edh-life-seat-colors', attr: { role: 'group', 'aria-label': 'Seat color' },
	});
	let selectedColor = seat.color;
	for (const color of playerColors) {
		const button = colors.createEl('button', {
			text: color.charAt(0).toUpperCase() + color.slice(1),
			attr: { type: 'button', 'data-edh-player-color': color, 'aria-pressed': String(color === selectedColor) },
		});
		button.onclick = () => {
			colors.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
			selectedColor = color;
			button.setAttribute('aria-pressed', 'true');
		};
	}
	const actions = form.createDiv({ cls: 'edh-toolbar' });
	actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } }).onclick = () => dialog.close();
	actions.createEl('button', { text: 'Save seat', cls: 'mod-cta', attr: { type: 'submit' } });
	form.onsubmit = event => {
		event.preventDefault();
		dialog.close();
		apply(selectedDeck(), selectedColor);
	};
	dialog.open();
	return dialog;
}

export function confirmEndGame(
	app: App, board: HTMLElement, seats: { player: string; deck?: string; life: number }[],
	save: (result: GameResult) => Promise<TFile>, openLog: (file: TFile) => void,
): Modal {
	const dialog = new LifeBoardModal(app, board);
	dialog.setTitle('End game');
	const form = dialog.contentEl.createEl('form', { cls: 'edh-life-settings-form' });
	let result: GameResult | undefined;
	const recap = form.createDiv({ cls: 'edh-life-end-recap', attr: { role: 'group', 'aria-label': 'Choose the winner' } });
	const players = seats.map(({ player, deck, life }, index) => {
		const card = recap.createEl('button', { cls: 'edh-life-end-seat', attr: { type: 'button', 'aria-pressed': 'false',
			'aria-label': `Select ${player} as winner · Seat ${index + 1} · ${[deck, `${life} life`].filter(Boolean).join(' · ')}` } });
		const name = card.createSpan({ cls: 'edh-life-end-player' });
		const trophy = name.createSpan({ cls: 'edh-life-end-trophy', attr: { hidden: '', 'aria-hidden': 'true' } });
		setIcon(trophy, 'trophy');
		name.createEl('strong', { text: player });
		if (deck) card.createEl('small', { text: deck });
		card.createSpan({ cls: 'edh-life-end-total', text: String(life) });
		card.onclick = () => selectResult(index);
		return { card, trophy };
	});
	const alternatives = form.createDiv({ cls: 'edh-entry-controls', attr: { role: 'group', 'aria-label': 'Other results' } });
	const otherResults = (['draw', 'unfinished'] as const).map(value => {
		const button = alternatives.createEl('button', { text: value === 'draw' ? 'Draw' : 'Unfinished',
			attr: { type: 'button', 'aria-pressed': 'false' } });
		button.onclick = () => selectResult(value);
		return { button, value };
	});
	const selectResult = (value: GameResult) => {
		result = value;
		confirm.disabled = false;
		for (const [index, { card, trophy }] of players.entries()) {
			const winner = value === index;
			card.toggleClass('is-winner', winner);
			card.setAttribute('aria-pressed', String(winner));
			trophy.hidden = !winner;
		}
		for (const option of otherResults) option.button.setAttribute('aria-pressed', String(value === option.value));
	};
	const status = form.createDiv({ attr: { role: 'status' } });
	const actions = form.createDiv({ cls: 'edh-toolbar' });
	const cancel = actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
	cancel.onclick = () => dialog.close();
	const confirm = actions.createEl('button', { text: 'Save and open game log', cls: 'mod-cta', attr: { type: 'submit' } });
	confirm.disabled = true;
	const choices = [...players.map(({ card }) => card), ...otherResults.map(({ button }) => button)];
	form.onsubmit = event => {
		event.preventDefault();
		if (result === undefined || confirm.disabled) return;
		confirm.disabled = cancel.disabled = true;
		for (const choice of choices) choice.disabled = true;
		status.setText('Saving game…');
		void save(result).then(file => {
			dialog.close();
			openLog(file);
		}, (error: unknown) => {
			status.setText(error instanceof Error ? error.message : 'Could not save the game.');
			confirm.disabled = cancel.disabled = false;
			for (const choice of choices) choice.disabled = false;
		});
	};
	dialog.open();
	return dialog;
}

export function showLifeSettings(app: App, board: HTMLElement, settings: LifeSettings, apply: (value: LifeSettings) => void): Modal {
	const dialog = new LifeBoardModal(app, board);
	dialog.setTitle('Life tracker settings');
	const form = dialog.contentEl.createEl('form', { cls: 'edh-life-settings-form' });
	form.createSpan({ text: 'Starting life total' });
	const choices = form.createDiv({
		cls: 'edh-entry-controls edh-life-choice-buttons', attr: { role: 'group', 'aria-label': 'Starting life total' },
	});
	const presets = [20, 40, 60];
	let selected = presets.includes(settings.startingLife) ? settings.startingLife : undefined;
	const presetButtons = presets.map(life => choices.createEl('button', {
		text: String(life), attr: { type: 'button' },
	}));
	const customChoice = choices.createDiv({ cls: 'edh-life-custom-choice' });
	const custom = customChoice.createEl('input', {
		type: 'text', value: selected === undefined ? String(settings.startingLife) : '',
		placeholder: ' ', attr: { inputmode: 'numeric', 'aria-label': 'Custom starting life' },
	});
	setIcon(customChoice.createSpan({ attr: { 'aria-hidden': 'true' } }), 'pencil');
	const updateSelection = () => {
		presetButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(selected === presets[index])));
		custom.toggleClass('is-selected', selected === undefined);
		custom.required = selected === undefined;
		custom.setCustomValidity('');
	};
	presetButtons.forEach((button, index) => {
		button.onclick = () => {
			selected = presets[index];
			updateSelection();
		};
	});
	custom.onfocus = () => {
		if (selected === undefined) return;
		selected = undefined;
		updateSelection();
	};
	custom.oninput = () => {
		selected = undefined;
		updateSelection();
	};
	updateSelection();
	form.createEl('p', { text: 'Applies when you start a new game or reset.' });
	const syncLabel = form.createEl('label', { cls: 'edh-life-sync-label' });
	const sync = syncLabel.createEl('input', { type: 'checkbox' });
	sync.checked = settings.syncCommanderDamage;
	syncLabel.createSpan({ text: 'Sync commander damage' });
	form.createEl('p', { text: 'Adding commander damage subtracts life. Removing it restores life.' });
	const actions = form.createDiv({ cls: 'edh-toolbar' });
	actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } }).onclick = () => dialog.close();
	actions.createEl('button', { text: 'Save', cls: 'mod-cta', attr: { type: 'submit' } });
	form.onsubmit = event => {
		event.preventDefault();
		const life = selected ?? (/^\d+$/.test(custom.value.trim()) ? Number(custom.value) : NaN);
		if (!Number.isSafeInteger(life) || life < 1) {
			custom.setCustomValidity('Enter a positive whole number.');
			custom.reportValidity();
			return;
		}
		dialog.close();
		apply({ startingLife: life, syncCommanderDamage: sync.checked });
	};
	dialog.open();
	return dialog;
}

export function confirmLifeReset(
	app: App, board: HTMLElement, startingLife: number, reset: () => void, clearTracker = false,
): Modal {
	const dialog = new LifeBoardModal(app, board);
	dialog.setTitle(clearTracker ? 'Clear life tracker?' : 'Reset game?');
	dialog.contentEl.createEl('p', {
		text: clearTracker
			? `This clears the current session, seat assignments, commander damage, and turn history. The board returns to four empty seats at ${startingLife} life. Saved game logs are kept.`
			: `Everyone returns to ${startingLife} life. Commander damage and turn history are cleared, and a starting player is chosen at random.`,
	});
	const actions = dialog.contentEl.createDiv({ cls: 'edh-toolbar' });
	const cancel = actions.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
	const confirm = actions.createEl('button', {
		text: clearTracker ? 'Clear tracker' : 'Reset game', cls: 'mod-warning', attr: { type: 'button' },
	});
	cancel.onclick = () => dialog.close();
	confirm.onclick = () => {
		dialog.close();
		reset();
	};
	dialog.open();
	cancel.focus();
	return dialog;
}
