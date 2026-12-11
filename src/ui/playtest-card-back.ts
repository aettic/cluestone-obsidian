import { cluestoneRibbonIcon } from './cluestone-ribbon-icon';

const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350">
	<rect width="250" height="350" rx="14" fill="#181522"/>
	<rect x="10" y="10" width="230" height="330" rx="10" fill="#231e31" stroke="#514565" stroke-width="2"/>
	<circle cx="125" cy="175" r="62" fill="#191523" stroke="#514565" stroke-width="1.5"/>
	<g transform="translate(75 125)" color="#c6aaf4">${cluestoneRibbonIcon}</g>
</svg>`;

export default `data:image/svg+xml,${encodeURIComponent(artwork)}`;
