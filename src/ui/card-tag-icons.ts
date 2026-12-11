import { addIcon, getIcon, removeIcon } from 'obsidian';
import icons from 'lucide-static/icon-nodes.json';

export const lucideTagIconIds = Object.keys(icons).sort();
const registered = new Set<string>();

export function cardTagIcon(document: Document, id: string): SVGSVGElement | null {
	const native = getIcon(id);
	if (native) return native;
	const nodes = Object.prototype.hasOwnProperty.call(icons, id) ? icons[id] : undefined;
	if (!nodes) return null;
	const namespace = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(namespace, 'svg');
	for (const [name, value] of Object.entries({
		class: 'svg-icon', viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none',
		stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
	})) svg.setAttribute(name, value);
	for (const [name, attributes] of nodes) {
		const child = document.createElementNS(namespace, name);
		for (const [key, value] of Object.entries(attributes)) child.setAttribute(key, String(value));
		svg.append(child);
	}
	return svg;
}

export function cardTagMenuIcon(document: Document, icon: string): string {
	if (getIcon(icon)) return icon;
	const id = `cluestone-card-tag-${icon}`;
	if (!registered.has(id)) {
		const svg = cardTagIcon(document, icon);
		if (!svg) return 'tag';
		addIcon(id, svg.innerHTML);
		registered.add(id);
	}
	return id;
}

export function clearCardTagMenuIcons(): void {
	for (const id of registered) removeIcon(id);
	registered.clear();
}
