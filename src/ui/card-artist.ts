import nib from './assets/artist-nib.svg';

export function showCardArtist(container: HTMLElement, artist?: string): void {
	if (!artist) return;
	const credit = container.createSpan({ cls: 'edh-card-artist' });
	credit.createEl('img', { attr: { src: nib, alt: 'Illustrated by' } });
	credit.createSpan({ text: artist });
}
