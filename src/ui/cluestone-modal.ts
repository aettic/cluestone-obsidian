import { Modal, type App } from 'obsidian';

export class CluestoneModal extends Modal {
	constructor(app: App) {
		super(app);
		this.modalEl.addClass('edh-plugin-modal');
	}
}
