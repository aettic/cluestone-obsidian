import { cardRoles, roleDefinitions, rolesForCard, type CardRoleCache } from '../card-roles';
import { App, setIcon } from 'obsidian';
import { CluestoneModal } from './cluestone-modal';
import { finishLabels, type DeckCard, type DeckCardSection, type Finish, type Printing } from '../decks';
import type { ImageCache } from '../image-cache';
import type { CardPage, Scryfall } from '../scryfall';
import { cardSearch, printingResults, showUniversesBeyondBadge } from './card-search';
import { printingLabel, showCardImage } from './card-image';
import { toolbarIcon, toolbarMenu } from './deck-toolbar';

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

function languageName(code: string): string {
	const aliases: Record<string, string> = {
		zhs: 'Chinese (Simplified)', zht: 'Chinese (Traditional)', ph: 'Phyrexian', qya: 'Quenya',
	};
	return aliases[code] ?? languageNames.of(code) ?? code.toUpperCase();
}

export class CardEditor extends CluestoneModal {
	private openNow = false;

	constructor(app: App, private api: Scryfall, private images: ImageCache, private online: boolean,
		private save: (entry: DeckCard, makePrimary: boolean) => Promise<DeckCard | undefined>, private initial?: DeckCard,
		private section: DeckCardSection = 'cards', private onSaved?: (card: DeckCard) => void,
		private alreadyPrimary = false, private roles?: CardRoleCache) {
		super(app);
		this.setTitle(initial ? (section === 'tokens' ? 'Edit token' : 'Edit card')
			: section === 'tokens' ? 'Add token or game aid' : section === 'maybeboard' ? 'Add to Maybeboard' : 'Add card');
	}

	onOpen(): void {
		this.openNow = true;
		this.contentEl.addClass('edh-editor');
		const results = this.contentEl.createDiv({ cls: 'edh-search-results' });
		const quickAddStatus = this.contentEl.createDiv({ attr: { role: 'status' } });
		const selection = this.contentEl.createDiv();
		const roleIndex = this.initial || this.section === 'tokens' ? undefined : this.roles?.read().then(index =>
			index ?? this.roles?.refreshIfStale()).catch(() => undefined);
		const roleLabels = roleDefinitions(this.initial ? [this.initial] : []);
		const showRoles = (container: HTMLElement, printing: Printing, asPills = false) => {
			if (this.initial) return;
			void (roleIndex ?? Promise.resolve(undefined)).then(index => {
				if (!this.openNow || !container.isConnected || this.section === 'tokens') return;
				if (asPills) {
					const roles = rolesForCard({ ...this.initial, printing }, index);
					if (!roles.size) return;
					const tags = container.createDiv({ cls: 'edh-deck-tags edh-card-editor-role-tags' });
					for (const id of roles) tags.createSpan({ cls: 'edh-deck-tag edh-card-role-pill', text: roleLabels.get(id) ?? id });
					return;
				}
				const roles = index?.rolesFor(printing.name) ?? [];
				if (!roles.length) return;
				container.createEl('small', {
					cls: 'edh-search-card-roles',
					text: cardRoles.filter(({ id }) => roles.includes(id)).map(({ label }) => label).join(' · '),
				});
			});
		};
		const { load, clear } = printingResults(results, () => this.openNow, this.images, showRoles);
		let printingFilter: HTMLFormElement | undefined;
		const closePrintingFilter = () => {
			printingFilter?.remove();
			printingFilter = undefined;
		};
		const languages = new Map<string, Promise<Printing[]>>();
		const addQuickAction = (row: HTMLElement, printing: Printing) => {
			const button = toolbarIcon(row, 'plus', `Quick add ${printing.name}`);
			button.addClass('edh-search-quick-add');
			const finish = printing.finishes[0];
			button.disabled = !finish;
			button.onclick = async () => {
				if (!finish || button.getAttribute('aria-disabled') === 'true') return;
				button.setAttribute('aria-disabled', 'true');
				quickAddStatus.setText(`Adding ${printing.name}…`);
				try {
					await this.save({ printing, quantity: 1, finish, commander: false }, false);
					if (row.isConnected) quickAddStatus.setText(`Added ${printing.name}.`);
				} catch (error) {
					if (this.openNow) quickAddStatus.setText(`Could not add ${printing.name}. ${error instanceof Error ? error.message : ''}`.trim());
				} finally {
					button.removeAttribute('aria-disabled');
				}
			};
		};

		const select = (printing: Printing, previous?: DeckCard, makePrimary = this.alreadyPrimary, focusLanguage = false) => {
			closePrintingFilter();
			clear();
			selection.empty();
			const panel = selection.createDiv({ cls: 'edh-selection' });
			showCardImage(panel, printing, this.images, { previewOnly: true });
			const form = panel.createEl('form', { cls: 'edh-card-form' });
			form.createEl('h3', { text: printing.name });
			form.createEl('p', { text: printingLabel(printing) });
			showUniversesBeyondBadge(form, printing.promoTypes);
			showRoles(form, printing, true);
			const fields = form.createDiv({ cls: 'edh-card-preference-fields' });
			const draft = (): DeckCard => {
				const quantity = count.valueAsNumber;
				return { printing, quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,
					commander: commander?.checked ?? false, finish: finish.value as Finish };
			};
			if (this.online) {
				const row = fields.createDiv({ cls: 'edh-card-preference-field' });
				row.createSpan({ text: 'Browse printings' });
				const prints = row.createEl('button', { cls: 'edh-card-printing-button', attr: { type: 'button' } });
				setIcon(prints.createSpan({ attr: { 'aria-hidden': 'true' } }), 'image');
				prints.createSpan({ text: 'Choose a printing' });
				prints.onclick = () => {
					closePrintingFilter();
					printingFilter = results.ownerDocument.createElement('form');
					printingFilter.addClass('edh-search');
					results.before(printingFilter);
					const field = printingFilter.createDiv({ cls: 'edh-card-search-field' });
					const filter = field.createEl('input', { type: 'search', placeholder: 'Set code (e.g. CMM)',
						attr: { 'aria-label': 'Set code', pattern: '[A-Za-z0-9]+', autocapitalize: 'off', spellcheck: 'false' } });
					const reset = field.createEl('button', { cls: 'edh-card-search-clear',
						attr: { type: 'button', 'aria-label': 'Clear set code' } });
					setIcon(reset, 'x');
					reset.hidden = true;
					printingFilter.createEl('button', { text: 'Search', attr: { type: 'submit' } });
					const toggle = printingFilter.createEl('label');
					const universesBeyond = toggle.createEl('input', { type: 'checkbox' });
					toggle.createSpan({ text: 'Universes Beyond' });
					toggle.addClass('edh-printing-filter-toggle');
					const cachePage = (fetch: () => Promise<CardPage>): (() => Promise<CardPage>) => {
						let pending: Promise<CardPage> | undefined;
						return () => pending ??= fetch().then(page => ({
							cards: page.cards, next: page.next && cachePage(page.next),
						})).catch((error: unknown) => {
							pending = undefined;
							throw error;
						});
					};
					const firstPage = cachePage(() => this.api.printings(printing, this.section === 'tokens' ? 'tokens' : 'deck'));
					const matchingPage = async (fetch: () => Promise<CardPage>, prefix: string, includeBeyond: boolean): Promise<CardPage> => {
						let page = await fetch();
						for (;;) {
							const cards = page.cards.filter(card => card.set.toLowerCase().startsWith(prefix)
								&& (includeBeyond || !card.promoTypes?.includes('universesbeyond')));
							const next = page.next;
							if (!next || !field.isConnected) return { cards };
							if (cards.length) return { cards, next: () => matchingPage(next, prefix, includeBeyond) };
							page = await next();
						}
					};
					const searchPrintings = () => {
						const prefix = filter.value.trim().toLowerCase();
						const includeBeyond = universesBeyond.checked;
						reset.hidden = !filter.value;
						void load(() => matchingPage(firstPage, prefix, includeBeyond),
							card => select(card, draft(), primary?.checked ?? false));
					};
					filter.oninput = universesBeyond.onchange = searchPrintings;
					printingFilter.onsubmit = event => {
						event.preventDefault();
						searchPrintings();
					};
					reset.onclick = () => {
						filter.value = '';
						searchPrintings();
						filter.focus();
					};
					searchPrintings();
					filter.focus();
				};
			}
			const languageRow = fields.createDiv({ cls: 'edh-card-preference-field' });
			languageRow.hidden = true;
			languageRow.createSpan({ text: 'Language' });
			const languageControls = languageRow.createDiv({ cls: 'edh-printing-language-controls' });
			const quantityRow = fields.createDiv({ cls: 'edh-card-preference-field' });
			quantityRow.createSpan({ text: 'Quantity' });
			const quantityField = quantityRow.createDiv({ cls: 'edh-card-quantity-field' });
			const count = quantityField.createEl('input', {
				type: 'number', value: String(previous?.quantity ?? 1),
				attr: { 'aria-label': 'Quantity', min: '1', step: '1', required: '' },
			});
			const steppers = quantityField.createDiv({ cls: 'edh-card-quantity-steppers' });
			for (const { delta, icon, label } of [
				{ delta: 1, icon: 'chevron-up', label: 'Increase quantity' },
				{ delta: -1, icon: 'chevron-down', label: 'Decrease quantity' },
			]) {
				const button = steppers.createEl('button', { attr: { type: 'button', 'aria-label': label } });
				setIcon(button, icon);
				button.onclick = () => {
					const current = Number.isSafeInteger(count.valueAsNumber) ? count.valueAsNumber : 1;
					count.valueAsNumber = Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, current + delta));
				};
			}
			const finish = fields.createEl('label', { text: 'Finish' }).createEl('select');
			for (const value of printing.finishes) finish.createEl('option', { value, text: finishLabels[value] });
			if (previous && printing.finishes.includes(previous.finish)) finish.value = previous.finish;
			const commander = this.section !== 'cards' ? undefined : fields.createEl('label', { text: 'Commander' }).createEl('input', { type: 'checkbox' });
			if (commander) commander.checked = previous?.commander ?? false;
			const primaryLabel = commander ? fields.createEl('label', { text: 'Set primary commander' }) : undefined;
			const primary = primaryLabel?.createEl('input', { type: 'checkbox' });
			if (primaryLabel && primary && commander) {
				primary.checked = makePrimary;
				primaryLabel.hidden = !commander.checked;
				commander.onchange = () => {
					primaryLabel.hidden = !commander.checked;
					if (!commander.checked) primary.checked = false;
				};
			}
			const footer = form.createDiv({ cls: 'edh-card-preference-actions' });
			const submit = footer.createEl('button', { text: this.initial ? 'Save changes' : this.section === 'tokens' ? 'Add token or game aid' : this.section === 'maybeboard' ? 'Add to Maybeboard' : 'Add to deck', cls: 'mod-cta', attr: { type: 'submit' } });
			submit.disabled = !printing.finishes.length;
			const status = form.createDiv({ attr: { role: 'status' } });
			let saving = false;
			if (this.online) {
				const key = JSON.stringify([printing.set, printing.number, printing.name]);
				let options = languages.get(key);
				if (!options) {
					options = this.api.printingLanguages(printing).catch(error => {
						languages.delete(key);
						throw error;
					});
					languages.set(key, options);
				}
				const showLanguages = (versions: Printing[]) => {
					if (!this.openNow || !form.isConnected || versions.length < 2) return;
					const button = languageControls.createEl('button', { attr: { type: 'button', 'aria-label': 'Choose printing language' } });
					setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), 'languages');
					button.createSpan({ text: languageName(printing.language) });
					button.disabled = saving;
					languageRow.hidden = false;
					const choices = versions.map(version => ({ version, name: languageName(version.language) }))
						.sort((a, b) => a.name.localeCompare(b.name));
					toolbarMenu(button, menu => {
						for (const { version, name } of choices) menu.addItem(item => item.setTitle(name)
							.setChecked(version.language === printing.language).onClick(() => {
								if (!saving && form.isConnected && version.language !== printing.language) {
									select(version, draft(), primary?.checked ?? false, true);
								}
							}));
					});
					if (focusLanguage && !saving) button.focus({ preventScroll: true });
				};
				void options.then(showLanguages, () => {
					if (form.isConnected) status.setText('Could not check printing languages. Reopen the card to retry.');
				});
			}
			form.onsubmit = event => {
				event.preventDefault();
				if (saving) return;
				const quantity = count.valueAsNumber;
				if (!Number.isSafeInteger(quantity) || quantity < 1) {
					status.setText('Enter a positive whole number.');
					return;
				}
				saving = true;
				for (const control of Array.from(form.elements)) (control as HTMLInputElement).disabled = true;
				void this.save({ printing, quantity, finish: finish.value as Finish, commander: commander?.checked ?? false }, !!commander?.checked && !!primary?.checked)
					.then(saved => {
						if (!this.openNow) return;
						this.close();
						if (saved) this.onSaved?.(saved);
					}, (error: unknown) => {
						saving = false;
						for (const control of Array.from(form.elements)) (control as HTMLInputElement).disabled = false;
						status.setText(error instanceof Error ? error.message : 'Could not save the card.');
					});
			};
		};

		if (!this.initial) {
			cardSearch(this.contentEl, query => {
				closePrintingFilter();
				selection.empty();
				quickAddStatus.empty();
				void load(() => this.api.search(query, this.section === 'tokens' ? 'tokens' : 'deck'), select,
					addQuickAction);
			}, this.section === 'tokens' ? 'Search tokens or game aids' : undefined);
		} else {
			const initial = this.initial;
			select(initial.printing, initial);
		}
	}

	onClose(): void {
		this.openNow = false;
		this.contentEl.empty();
	}
}
