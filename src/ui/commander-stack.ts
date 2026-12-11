export function stackCommanders(list: HTMLElement) {
	list.addClass('edh-commander-stack');
	const cards: { frame: HTMLElement; name: string }[] = [];
	let front: HTMLElement | undefined;
	let animating = false;

	const update = () => {
		for (const { frame, name } of cards) {
			const inFront = frame === front;
			frame.toggleClass('is-front', inFront);
			frame.querySelector('.edh-card-open')?.setAttribute('aria-label', inFront ? `View ${name}` : `Bring ${name} to front`);
		}
	};

	const bringForward = (frame: HTMLElement): boolean => {
		if (animating) return true;
		if (frame === front) return false;
		const outgoing = front;
		const incomingTransform = list.ownerDocument.defaultView?.getComputedStyle(frame).transform ?? 'translate(-8%, 0)';
		front = frame;
		update();
		if (!outgoing || list.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
		animating = true;
		const timing = { duration: 360, easing: 'ease-in-out' };
		const incomingAnimation = frame.animate([
			{ transform: incomingTransform, zIndex: 1 },
			{ transform: 'translate(-17%, 4%)', zIndex: 3, offset: 0.48 },
			{ transform: 'translate(0, 12%)', zIndex: 3 },
		], timing);
		const outgoingAnimation = outgoing.animate([
			{ transform: 'translate(0, 12%)', zIndex: 2 },
			{ transform: 'translate(0, 12%)', zIndex: 2, offset: 0.48 },
			{ transform: 'translate(-8%, 0)', zIndex: 1 },
		], timing);
		void Promise.allSettled([incomingAnimation.finished, outgoingAnimation.finished]).then(() => {
			animating = false;
		});
		return true;
	};

	return {
		add(frame: HTMLElement, name: string) {
			cards.push({ frame, name });
			front ??= frame;
			update();
		},
		bringForward,
	};
}
