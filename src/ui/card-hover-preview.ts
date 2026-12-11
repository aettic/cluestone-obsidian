export function enableCardHoverPreview(target: HTMLElement, rootSelector: string,
	imageSource: () => string | undefined | Promise<string | undefined>,
	{ centered = false, boundTo, playtest = false }: { centered?: boolean; boundTo?: string; playtest?: boolean } = {},
): () => void {
	const doc = target.ownerDocument;
	const view = doc.defaultView;
	const duration = () => view?.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 130;
	let timer: number | undefined;
	let preview: HTMLElement | undefined;
	let fadeIn: Animation | undefined;
	let generation = 0;
	const clear = () => {
		generation++;
		view?.clearTimeout(timer);
		timer = undefined;
		const leaving = preview;
		preview = undefined;
		if (!leaving) return;
		const opacity = view?.getComputedStyle(leaving).opacity ?? '1';
		fadeIn?.cancel();
		fadeIn = undefined;
		const fadeOut = leaving.animate([{ opacity }, { opacity: 0 }], { duration: duration(), easing: 'ease-out', fill: 'forwards' });
		void fadeOut.finished.then(() => leaving.remove(), () => leaving.remove());
	};
	const show = (root: HTMLElement) => {
		if (preview || timer !== undefined || !view) return;
		const request = ++generation;
		timer = view.setTimeout(() => {
			timer = undefined;
			void Promise.resolve().then(imageSource).then(src => {
				if (!src || request !== generation || !target.isConnected || !root.contains(target)) return;
				const bounds = target.getBoundingClientRect();
				const pane = boundTo && root.matches(boundTo) ? root.getBoundingClientRect() : doc.documentElement.getBoundingClientRect();
				const leftEdge = Math.max(0, pane.left) + 8;
				const rightEdge = Math.min(doc.documentElement.clientWidth, pane.right) - 8;
				const topEdge = Math.max(0, pane.top) + 8;
				const bottomEdge = Math.min(doc.documentElement.clientHeight, pane.bottom) - 8;
				const overlay = root.createDiv({ cls: playtest ? 'edh-card-hover-preview edh-goldfish-hover' : 'edh-card-hover-preview', attr: { 'aria-hidden': 'true' } });
				const ratio = overlay.offsetHeight / Math.max(1, overlay.offsetWidth);
				const width = Math.min(overlay.offsetWidth, rightEdge - leftEdge, (bottomEdge - topEdge) / ratio);
				if (width <= 0) {
					overlay.remove();
					return;
				}
				const height = width * ratio;
				const left = Math.max(leftEdge, Math.min(bounds.left + (bounds.width - width) / 2, rightEdge - width));
				let preferredTop = bounds.top - height - 8;
				if (centered) preferredTop = bounds.top + (bounds.height - height) / 2;
				else if (preferredTop < topEdge) preferredTop = bounds.bottom + 8;
				const top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - height));
				preview = overlay;
				preview.createEl('img', { attr: { src, alt: '' } });
				preview.setCssProps({ width: `${width}px`, height: `${height}px` });
				const origin = preview.getBoundingClientRect();
				preview.setCssProps({ left: `${left - origin.left}px`, top: `${top - origin.top}px` });
				fadeIn = preview.animate([{ opacity: 0 }, { opacity: 1 }], { duration: duration(), easing: 'ease-out' });
			}).catch(() => {});
		}, 160);
	};
	let stopWatchingHover: (() => void) | undefined;
	const leave = () => {
		stopWatchingHover?.();
		stopWatchingHover = undefined;
		target.removeClass('is-alt-preview');
		clear();
	};
	target.addEventListener('pointerenter', event => {
		if (event.pointerType !== 'mouse' || event.buttons) return;
		const root = target.closest<HTMLElement>(rootSelector);
		if (!view || !root) return;
		leave();
		const observer = new MutationObserver(() => {
			if (!target.isConnected || !root.contains(target)) leave();
		});
		observer.observe(root, { childList: true, subtree: true });
		const updateModifier = (held: boolean) => {
			if (held === target.classList.contains('is-alt-preview')) return;
			target.toggleClass('is-alt-preview', held);
			if (held) show(root);
			else clear();
		};
		const modifierChanged = (key: KeyboardEvent) => updateModifier(key.altKey);
		view.addEventListener('keydown', modifierChanged, true);
		view.addEventListener('keyup', modifierChanged, true);
		view.addEventListener('blur', leave);
		stopWatchingHover = () => {
			observer.disconnect();
			view.removeEventListener('keydown', modifierChanged, true);
			view.removeEventListener('keyup', modifierChanged, true);
			view.removeEventListener('blur', leave);
		};
		updateModifier(event.altKey);
	});
	target.addEventListener('pointerleave', leave);
	target.addEventListener('pointerdown', leave, true);
	target.addEventListener('contextmenu', leave);
	return leave;
}
