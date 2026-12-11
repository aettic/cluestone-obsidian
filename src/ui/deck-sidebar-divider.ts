export function addDeckSidebarDivider(columns: HTMLElement, width: number | undefined, rememberWidth: (width: number) => void): void {
	const minimum = () => Math.round(Math.min(240, columns.clientWidth * 0.3));
	const maximum = () => Math.round(columns.clientWidth * 0.55);
	const divider = columns.createDiv({
		cls: 'edh-deck-sidebar-divider',
		attr: {
			role: 'separator', tabindex: '0', 'aria-label': 'Resize deck summary',
			'aria-orientation': 'vertical',
		},
	});
	const sidebar = () => divider.nextElementSibling?.getBoundingClientRect().width ?? width ?? 380;
	const updateAccessibility = () => {
		const actual = Math.round(sidebar());
		divider.setAttrs({
			'aria-valuemin': String(minimum()), 'aria-valuemax': String(maximum()),
			'aria-valuenow': String(actual), 'aria-valuetext': `${actual} pixels`,
		});
	};
	const applyWidth = (value: number) => {
		columns.setCssProps({ '--edh-deck-sidebar-width': `${value}px` });
	};
	const setWidth = (value: number) => {
		const next = Math.round(Math.max(minimum(), Math.min(maximum(), value)));
		applyWidth(next);
		updateAccessibility();
		rememberWidth(next);
	};
	if (width !== undefined) applyWidth(width);
	divider.onfocus = updateAccessibility;

	let drag: { pointer: number; x: number; width: number; direction: number } | undefined;
	const direction = () => columns.ownerDocument.defaultView?.getComputedStyle(columns).direction === 'rtl' ? -1 : 1;
	divider.onpointerdown = event => {
		if (event.button !== 0 || !event.isPrimary) return;
		event.preventDefault();
		divider.focus();
		divider.setPointerCapture(event.pointerId);
		drag = { pointer: event.pointerId, x: event.clientX, width: sidebar(), direction: direction() };
		divider.addClass('is-resizing');
	};
	divider.onpointermove = event => {
		if (drag?.pointer !== event.pointerId) return;
		setWidth(drag.width - drag.direction * (event.clientX - drag.x));
	};
	divider.onlostpointercapture = () => {
		drag = undefined;
		divider.removeClass('is-resizing');
	};
	divider.onkeydown = event => {
		const step = event.shiftKey ? 48 : 16;
		switch (event.key) {
			case 'ArrowLeft': setWidth(sidebar() + direction() * step); break;
			case 'ArrowRight': setWidth(sidebar() - direction() * step); break;
			case 'Home': setWidth(minimum()); break;
			case 'End': setWidth(maximum()); break;
			default: return;
		}
		event.preventDefault();
	};
}
