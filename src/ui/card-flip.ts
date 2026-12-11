export function animateCardFlip(container: HTMLElement, oldFace: HTMLElement, newFace: HTMLElement): void {
	if (container.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	container.querySelector(':scope > .edh-card-flip-overlay')?.remove();
	const overlay = container.createDiv({ cls: 'edh-card-flip-overlay', attr: { 'aria-hidden': 'true' } });
	overlay.append(oldFace.cloneNode(true));
	const edge = 'perspective(600px) rotateY(90deg)';
	const front = 'perspective(600px) rotateY(0deg)';
	const outgoing = overlay.animate([{ transform: front }, { transform: edge }], { duration: 120, easing: 'ease-in' });
	newFace.animate([{ transform: edge }, { transform: front }], { delay: 120, duration: 120, easing: 'ease-out', fill: 'backwards' });
	void outgoing.finished.then(() => overlay.remove(), () => overlay.remove());
}

const flipControls = new WeakMap<HTMLElement, HTMLElement | (() => void)>();

export function registerCardFlipShortcut(host: HTMLElement, control: HTMLElement | (() => void)): void {
	host.setAttribute('data-edh-flip-host', '');
	flipControls.set(host, control);
}

export function flipHoveredCard(document: Document, event: KeyboardEvent): void {
	if (event.defaultPrevented || event.repeat || event.isComposing || event.key.toLowerCase() !== 'f'
		|| event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
	const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
	if (document.activeElement?.closest(editable)) return;
	if (document.activeElement?.matches('.edh-goldfish-mat > .edh-goldfish-card:focus-visible')) return;
	const hovered = Array.from(document.querySelectorAll<HTMLElement>('[data-edh-flip-host]:hover')).pop();
	if (!hovered) return;
	const modals = Array.from(document.querySelectorAll('.modal-container')).filter(modal => modal.getClientRects().length);
	const modal = modals[modals.length - 1];
	if (modal && !modal.contains(hovered)) return;
	const control = flipControls.get(hovered);
	if (!control || (typeof control === 'function' ? hovered : control).closest('[inert], [hidden], :disabled')) return;
	event.preventDefault();
	event.stopPropagation();
	if (typeof control === 'function') control();
	else control.click();
}
