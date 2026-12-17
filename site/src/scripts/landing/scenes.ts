import type { Drawing } from './drawing';
import { noise } from './noise';
import { color, type Color } from './palette';
import * as panels from './panels';

export type Panel = keyof typeof panels;

const GOLDEN_ANGLE = 2.39996;

/** The loop itself: nodes that never stop circling the layers. */
function loop(d: Drawing, z: number) {
	const tones = [color.wine, color.dust];
	for (let i = 0; i < 190; i++) {
		const offset = (noise(i + 7) - 0.5) * 2;
		const pick = noise(i + 70);
		const radius = 655 + offset * Math.abs(offset) * 95;
		const size = pick > 0.9 ? 30 : pick > 0.55 ? 12 + pick * 8 : 6 + pick * 6;
		d.box(`loop${i}`, d.width / 2 + Math.cos(i * GOLDEN_ANGLE) * radius - size / 2, d.height / 2 + Math.sin(i * GOLDEN_ANGLE) * radius - size / 2, size, size, {
			color: pick > 0.93 ? color.white : pick > 0.72 ? color.hot : tones[i % 2],
			radius: size * 0.28,
			alpha: 1 - Math.abs(offset) * 0.55,
			z: z + (noise(i + 200) - 0.5) * 70,
			orbit: 0.17 * (1 - offset * 0.3),
		});
	}
}

function sheet(d: Drawing, id: string, label: string, fill: Color, ink: Color) {
	d.raised(id, 0, 0, d.width, d.height, { color: fill, radius: 34, base: -60 });
	d.text(`${id}-label`, label, 34, d.height - 40, { size: d.narrow ? 30 : 34, weight: 600, color: ink, z: 4 });
}

/** Branches that each end in main. */
function shipped(d: Drawing) {
	sheet(d, 'shipped', 'It ships', color.blush, color.wine);
	const main = d.narrow ? 430 : 470;
	d.box('main', 40, main, d.width - 80, 12, { color: color.wine, radius: 6, z: 3 });
	const branches = d.narrow ? 3 : 4;
	const commits = d.narrow ? 3 : 6;
	for (let i = 0; i < branches; i++) {
		const y = 70 + i * (d.narrow ? 105 : 95);
		const end = d.width - 150 - i * (d.narrow ? 50 : 130);
		d.box(`branch${i}`, 60, y, end - 60, 7, { color: color.rail, radius: 3, z: 3 });
		d.box(`merge${i}`, end - 7, y, 7, main - y, { color: color.rail, radius: 3, z: 3 });
		for (let c = 0; c < commits; c++) d.bar(90 + (c * (end - 120)) / commits, y - 11, 28, 28, { color: color.wine, z: 12 + i });
		d.bar(end - 18, main - 9, 30, 30, { color: color.hot, z: 16 });
	}
	const width = d.narrow ? 180 : 244;
	d.button('merged', '#128 merged', d.width - width - 34, d.height - 96, width, 62, { size: d.narrow ? 22 : 28, fill: color.wine, ink: color.blush, radius: 18, z: 24 });
}

/** A diff, and the comment only a person would leave. */
function reviewed(d: Drawing) {
	sheet(d, 'reviewed', 'You review', color.white, color.night);
	const lines: [string, number][] = [
		['  for _, line := range i.Lines {', 0],
		['    total += line.Amount()', 0],
		['  }', 0],
		['- return math.Round(total*100) / 100', -1],
		['+ return roundHalfEven(total)', 1],
	];
	const height = d.narrow ? 44 : 54;
	lines.forEach(([line, change], i) => {
		const y = 34 + i * height;
		if (change) d.box(`diff${i}`, 0, y, d.width, height, { color: change > 0 ? color.pink : color.removed, radius: 0, z: 2 });
		d.text(`diff${i}-text`, line, d.narrow ? 22 : 40, y + height / 2, { size: d.narrow ? 16.5 : 27, mono: true, color: color.night, z: 5 });
	});
	const y = 34 + lines.length * height + 18;
	const inset = d.narrow ? 24 : 60;
	const comment = d.narrow ? 92 : 112;
	d.raised('comment', inset, y, d.width - 2 * inset, comment, { color: color.wine, radius: 22, z: 34 });
	d.text('comment-text', 'Too clever. Make it boring.', inset + (d.narrow ? 22 : 34), y + comment / 2, { size: d.narrow ? 24 : 40, weight: 500, color: color.pale, z: 40 });
	const width = d.narrow ? 166 : 216;
	d.button('send', 'Send back', d.width - width - 34, d.height - 92, width, 62, { size: d.narrow ? 22 : 27, fill: color.wine, ink: color.white, radius: 18, z: 30 });
}

/** Agents at work, side by side. */
function built(d: Drawing) {
	sheet(d, 'built', 'They build', color.deep, color.pink);
	const agents = [
		['Fix invoice rounding', 'Claude Code'],
		['Usage-based billing', 'Codex'],
		['Dark mode', 'Claude Code'],
		['Webhook retries', 'Codex'],
	].slice(0, d.narrow ? 3 : 4);
	const width = d.narrow ? d.width - 60 : (d.width - 90) / 2;
	const height = d.narrow ? 140 : 230;
	agents.forEach(([task, agent], i) => {
		const x = d.narrow ? 30 : 30 + (i % 2) * (width + 30);
		const y = d.narrow ? 30 + i * (height + 16) : 34 + Math.floor(i / 2) * (height + 24);
		d.box(`agent${i}`, x, y, width, height, { color: i === 2 ? color.wine : color.night, radius: 22, z: 12 });
		d.text(`agent${i}-task`, task, x + 26, y + 40, { size: d.narrow ? 24 : 30, weight: 500, color: color.pale, z: 18 });
		d.chip(`agent${i}-name`, agent, x + 24, y + 68, { size: 20, fill: color.pink, ink: color.night, z: 20 });
		if (!d.narrow) d.progress(x + 26, y + height - 58, 360, 9, 3 + i * 2, i === 2 ? color.hot : color.pink, 20);
	});
}

/** The whole loop: what ships at the bottom, your window on top. */
function stack(d: Drawing, panel: Panel) {
	d.at(-280, () => shipped(d));
	d.at(-40, () => reviewed(d));
	d.at(200, () => built(d));
	d.at(440, () => panels[panel](d));
	loop(d, 80);
}

/** The mark, made of nodes. */
function mark(d: Drawing) {
	const scale = d.narrow ? 1.9 : 2.15;
	const [columns, rows] = [12, 11];
	const [width, height] = [100 / columns, 89 / rows];
	const left = d.width / 2 - 50 * scale;
	const top = d.height / 2 - 97 * scale;
	const block = (x: number, y: number, w: number, h: number, tone: Color, z: number) =>
		d.bar(left + x * scale + 1.5, top + y * scale + 1.5, w * scale - 3, h * scale - 3, { color: tone, radius: 5, z });

	for (const square of [0, 105])
		for (let c = 0; c < columns; c++)
			for (let r = 0; r < rows; r++) {
				const corner = (c === 0 || c === columns - 1) && (r === 0 || r === rows - 1);
				if (!corner) block(c * width, square + r * height, width, height, color.wine, 12 * Math.sin(c * 0.7 + r * 0.5));
			}
	for (const bridge of [21, 72]) for (let i = 0; i < 3; i++) block(bridge, 89 + i * 5.3, 7, 5.3, color.hot, 6);
}

export const scenes = {
	...(Object.fromEntries(Object.keys(panels).map((panel) => [panel, (d: Drawing) => stack(d, panel as Panel)])) as Record<Panel, (d: Drawing) => void>),
	build(d: Drawing) {
		d.at(-330, () => shipped(d));
		d.at(-110, () => reviewed(d));
		d.at(150, () => built(d));
		loop(d, 20);
	},
	taste(d: Drawing) {
		d.at(-200, () => shipped(d));
		d.at(120, () => reviewed(d));
		loop(d, -40);
	},
	mark,
};

export type Scene = keyof typeof scenes;
