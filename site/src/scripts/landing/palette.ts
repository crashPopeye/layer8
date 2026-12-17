export type Color = readonly [number, number, number];

const hex = (value: string): Color => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as unknown as Color;

export const color = {
	page: hex('#f9c1ce'),
	glow: hex('#ffe3ea'),
	shadow: hex('#8f2a4c'),
	dust: hex('#b8476b'),
	ink: hex('#2a0310'),
	night: hex('#420519'),
	deep: hex('#560a27'),
	wine: hex('#7d133a'),
	added: hex('#a3335c'),
	removed: hex('#e58aa5'),
	rail: hex('#c9587c'),
	rose: hex('#d4708f'),
	soft: hex('#e3a0b4'),
	blush: hex('#eaa0b4'),
	pink: hex('#f9c1ce'),
	pale: hex('#fff0f3'),
	hot: hex('#ff5c8a'),
	white: hex('#ffffff'),
};
