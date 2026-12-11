declare module '*.md' {
	const text: string;
	export default text;
}
declare module '*.svg' {
	const uri: string;
	export default uri;
}

declare module '*.png' {
	const url: string;
	export default url;
}

declare module '*.ttf' {
	const url: string;
	export default url;
}

declare module 'lucide-static/icon-nodes.json' {
	const icons: Record<string, readonly (readonly [string, Record<string, string | number>])[]>;
	export default icons;
}
