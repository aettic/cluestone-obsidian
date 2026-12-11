import galataSans from './assets/GalataSans.ttf';
import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { isDeckGameLogPath } from '../game-log';

export const cluestoneHomeViewType = 'cluestone-home';
export const cluestoneLogoIcon = 'cluestone-logo';

export class CluestoneHome extends ItemView {
	private activity?: HTMLElement;
	constructor(leaf: WorkspaceLeaf, private destinations: {
		decks: () => Promise<void>;
		opponents: () => Promise<void>;
		lifeTracker: () => Promise<void>;
		goldfishing: () => Promise<void>;
	}, private loadActivity: (container: HTMLElement) => Promise<void>,
	private loadSpotlight: (container: HTMLElement) => Promise<void>) {
		super(leaf);
	}

	getViewType(): string { return cluestoneHomeViewType; }
	getDisplayText(): string { return 'Cluestone'; }
	getIcon(): string { return cluestoneLogoIcon; }

	async onOpen(): Promise<void> {
		this.contentEl.addClass('edh-cluestone-home');
		const page = this.contentEl.createEl('section', { cls: 'edh-cluestone-home-content' });
		const logo = page.createDiv({ cls: 'edh-cluestone-home-logo', attr: { 'aria-hidden': 'true' } });
		setIcon(logo, cluestoneLogoIcon);
		const { fonts } = page.ownerDocument;
		const wordmark = new FontFace('Cluestone Galata Sans', `url(${galataSans}) format("truetype")`);
		fonts.add(wordmark);
		this.register(() => { fonts.delete(wordmark); });
		page.createEl('h1', { text: 'CLUESTONE' });

		const navigation = page.createEl('nav', { cls: 'edh-cluestone-home-nav', attr: { 'aria-label': 'Cluestone apps' } });
		const apps = [
			{ label: 'Decks gallery', icon: 'layers', open: this.destinations.decks },
			{ label: 'Opponents', icon: 'users', open: this.destinations.opponents },
			{ label: 'Goldfishing', icon: 'fish', open: this.destinations.goldfishing },
			{ label: 'Life tracker', icon: 'heart-pulse', open: this.destinations.lifeTracker },
		];
		for (const { label, icon, open } of apps) {
			const button = navigation.createEl('button', { attr: { type: 'button' } });
			setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
			button.createSpan({ text: label });
			button.onclick = () => { void open(); };
		}
		this.activity = page.createEl('section', { cls: 'edh-cluestone-activity' });
		const spotlight = page.createEl('section', { cls: 'edh-cluestone-spotlight' });
		void this.loadSpotlight(spotlight).catch(() => {});
		this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
			if (leaf === this.leaf) this.refreshActivity();
		}));
		this.registerEvent(this.app.vault.on('delete', file => {
			if (isDeckGameLogPath(file.path)) this.refreshActivity();
		}));
		this.refreshActivity();
	}

	private refreshActivity(): void {
		if (!this.activity) return;
		this.activity.empty();
		const content = this.activity.createDiv();
		void this.loadActivity(content).catch(() => {});
	}

	async onClose(): Promise<void> {
		this.activity = undefined;
		this.contentEl.empty();
		this.contentEl.removeClass('edh-cluestone-home');
	}
}
