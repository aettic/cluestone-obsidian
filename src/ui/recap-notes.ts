import { openDeckView } from './deck-navigation';
import { decksFolder } from '../vault-folders';
import { Component, MarkdownRenderer, Notice, setIcon, TFile, type App } from 'obsidian';
import { parseCardNote, properties } from '../deck-note-format';
import type { ImageCache } from '../image-cache';
import { readNoteSection, writeNoteSection } from '../note-sections';
import { enableCardHoverPreview } from './card-hover-preview';
import { showCardImage } from './card-image';
import type { CluestoneModal } from './cluestone-modal';

export function showRecapNotes(
	container: HTMLElement, modal: CluestoneModal, app: App, file: TFile, deckPath: string, images: ImageCache,
	observations: string, saveNotes: (previous: string, draft: string) => Promise<void>,
	{ heading = 'Notes and observations', prompts, startEditing = false, editButton }: {
		heading?: string; prompts?: readonly string[]; startEditing?: boolean; editButton?: HTMLButtonElement;
	} = {},
): () => void {
	const section = container.createEl('section', { cls: 'edh-goldfish-observations' });
	const deckFolder = deckPath.slice(0, deckPath.lastIndexOf('/'));
	const cardFolder = `${deckFolder}/Cards/`;
	let preview: Component | undefined;
	const clear = () => {
		preview?.unload();
		preview = undefined;
		section.empty();
	};

	const button = (parent: HTMLElement, text: string, icon?: string, submit = false) => {
		const control = parent.createEl('button', { attr: { type: submit ? 'submit' : 'button' } });
		if (icon) setIcon(control.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		control.createSpan({ text });
		return control;
	};

	const renderMarkdown = async (target: HTMLElement, component: Component) => {
		const cards = new Map<string, { file: TFile; note: string }>();
		const links = [...observations.matchAll(/!?(?<!\[)\[\[([^\]\n]+)\]\]/g)];
		const replacements = await Promise.all(links.map(async ([original, reference]) => {
			const [link, alias] = reference!.split('|', 2);
			const [path, fragment] = link!.trim().split(/(?=#)/, 2);
			if (!path) return original;
			const local = (folder: string) => app.vault.getAbstractFileByPath(`${folder}${path.replace(/\.md$/i, '')}.md`);
			const destination = path.includes('/') ? app.metadataCache.getFirstLinkpathDest(path, file.path)
				: local(cardFolder) ?? local(`${deckFolder}/Games/`) ?? app.metadataCache.getFirstLinkpathDest(path, file.path);
			if (!(destination instanceof TFile)) return original;
			const suffix = fragment ?? '';
			if (destination.extension !== 'md') return original;
			if (destination.parent?.name !== 'Cards') return `[[${destination.path}${suffix}|${alias ?? path}]]`;
			const note = await app.vault.cachedRead(destination).catch(() => '');
			let name = alias ?? destination.basename;
			try {
				const frontmatterName = properties(note).name;
				if (typeof frontmatterName === 'string' && frontmatterName.trim()) name = frontmatterName;
			} catch { /* Use the link label when frontmatter cannot be read. */ }
			cards.set(destination.path, { file: destination, note });
			return `[[${destination.path}${suffix}|${name.replace(/[|\]]/g, '')}]]`;
		}));
		if (preview !== component) return;
		let markdown = observations;
		for (let index = links.length - 1; index >= 0; index--) {
			const match = links[index]!;
			markdown = markdown.slice(0, match.index) + replacements[index] + markdown.slice(match.index + match[0].length);
		}
		await MarkdownRenderer.render(app, markdown, target, file.path, component);
		if (preview !== component || !cards.size) return;
		for (const link of target.querySelectorAll<HTMLAnchorElement>('a.internal-link')) {
			const path = (link.dataset.href ?? link.getAttribute('href'))?.split('#')[0];
			if (!path) continue;
			const card = (cards.get(path) ?? cards.get(`${path}.md`))?.file;
			if (!card) continue;
			link.addEventListener('click', event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				openLink(path, card);
			}, { capture: true });
		}
		section.createEl('h3', { text: 'Mentioned cards' });
		const gallery = section.createDiv({ cls: 'edh-game-card-gallery' });
		for (const { file: card, note } of cards.values()) {
			const openDetails = () => openLink(card.path, card);
			try {
				const printing = parseCardNote(note);
				const frame = showCardImage(gallery, printing, images, { openDetails });
				component.register(enableCardHoverPreview(frame, '.edh-plugin-modal', () => {
					const face = frame.querySelector<HTMLImageElement>(':scope > img:not([hidden])');
					return face?.currentSrc || images.get(printing, 0);
				}, { centered: true, boundTo: '.edh-plugin-modal' }));
			} catch {
				button(gallery, card.basename).onclick = openDetails;
			}
		}
	};

	const openLink = (path: string, card?: TFile) => {
		const deck = card?.path.startsWith(`${decksFolder}/`) ? card.path.slice(decksFolder.length + 1).split('/')[0] : undefined;
		const open = card && deck ? openDeckView(app, `${decksFolder}/${deck}/Decklist.md`, true, card.path)
			: app.workspace.openLinkText(path, file.path, 'tab');
		void open.then(() => modal.close())
			.catch(() => new Notice('Could not open the linked note.'));
	};

	const read = (focus = false) => {
		clear();
		const header = heading || !editButton ? section.createDiv({ cls: 'edh-goldfish-observations-header' }) : undefined;
		if (heading) header?.createEl('h3', { text: heading });
		const control = editButton ?? button(header!, 'Edit', 'pencil');
		control.disabled = false;
		control.onclick = edit;
		if (focus) control.focus();
		if (!observations) {
			section.createEl('p', { text: 'No notes yet.' });
			return;
		}
		const target = section.createDiv({ cls: 'markdown-rendered edh-selectable-text' });
		target.onclick = event => {
			const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a.internal-link');
			const path = link?.dataset.href ?? link?.getAttribute('href');
			if (!path) return;
			event.preventDefault();
			event.stopPropagation();
			openLink(path);
		};
		const component = new Component();
		component.load();
		preview = component;
		void renderMarkdown(target, component).catch(() => {
			if (preview === component) target.setText(observations);
		});
	};

	const edit = () => {
		clear();
		if (editButton) editButton.disabled = true;
		const form = section.createEl('form');
		const sections = prompts?.map(prompt => ({ prompt, text: readNoteSection(observations, prompt) }));
		const unstructured = sections?.every(({ text }) => text === undefined) ?? false;
		const fields = (sections ?? [{ prompt: heading, text: observations }]).map(({ prompt, text }, index) => {
			const label = form.createEl('label', { cls: 'edh-goldfish-end-notes', text: prompt });
			const notes = label.createEl('textarea', { attr: { rows: '6', 'aria-label': prompt || 'Game notes' } });
			notes.value = text?.trim() ?? (unstructured && index === 0 ? observations : '');
			notes.setSelectionRange(0, 0);
			return { prompt, notes };
		});
		const controls = form.createDiv({ cls: 'edh-goldfish-actions' });
		const cancel = button(controls, 'Cancel');
		cancel.onclick = () => read(true);
		const save = button(controls, 'Save', 'check', true);
		save.addClass('mod-cta');
		form.onsubmit = event => {
			event.preventDefault();
			if (save.disabled) return;
			const draft = (prompts
				? fields.reduce((body, { prompt, notes }) => writeNoteSection(body, prompt,
					notes.value.trim(), 2), unstructured ? '' : observations)
				: fields[0]?.notes.value ?? '').trim();
			save.disabled = cancel.disabled = true;
			for (const { notes } of fields) notes.disabled = true;
			void saveNotes(observations, draft).then(() => {
				observations = draft;
				if (form.isConnected) read(true);
			}).catch((error: unknown) => {
				new Notice(error instanceof Error ? error.message : 'Could not save the notes.');
				save.disabled = cancel.disabled = false;
				for (const { notes } of fields) notes.disabled = false;
			});
		};
		fields[0]?.notes.focus({ preventScroll: !editButton });
	};

	if (startEditing) edit();
	else read();
	return clear;
}
