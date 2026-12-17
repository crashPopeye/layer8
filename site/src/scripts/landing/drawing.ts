import type { Atlas, UV } from './atlas';
import { color, type Color } from './palette';

/** Where one node of the stage should be, in stage units with y pointing down. */
export interface Node {
	x: number;
	y: number;
	z: number;
	width: number;
	height: number;
	radius: number;
	blur: number;
	color: Color;
	alpha: number;
	text: boolean;
	uv: UV;
	orbit: number;
}

interface BoxStyle {
	color: Color;
	radius?: number;
	z?: number;
	alpha?: number;
	blur?: number;
	orbit?: number;
}

interface TextStyle {
	size: number;
	color: Color;
	weight?: number;
	mono?: boolean;
	align?: 'left' | 'center' | 'right';
	z?: number;
}

interface ButtonStyle {
	size: number;
	fill: Color;
	ink: Color;
	radius?: number;
	base?: number;
	z?: number;
}

export const NO_UV: UV = [0, 0, 0.001, 0.001];
const TEXT_LIFT = 4;

/** A scene being composed: named nodes, so that the same node can be found in the next scene. */
export class Drawing {
	readonly nodes = new Map<string, Node>();
	private level = 0;
	private bars = 0;

	constructor(
		readonly width: number,
		readonly height: number,
		readonly narrow: boolean,
		private readonly atlas: Atlas,
	) {}

	/** Draws at a height above the page. */
	at(z: number, draw: () => void) {
		const below = this.level;
		this.level = z;
		draw();
		this.level = below;
	}

	box(id: string, x: number, y: number, width: number, height: number, style: BoxStyle) {
		const { radius = 8, z = 0, alpha = 1, blur = 0, orbit = 0 } = style;
		this.nodes.set(id, { x: x + width / 2, y: y + height / 2, z: z + this.level, width, height, radius, blur, color: style.color, alpha, text: false, uv: NO_UV, orbit });
	}

	/** An anonymous small box: a line of work, a commit, a step. */
	bar(x: number, y: number, width: number, height: number, style: BoxStyle) {
		this.box(`bar${this.bars++}`, x, y, width, height, { radius: height / 2, ...style });
	}

	/** A box that floats above its base and casts a shadow on it. */
	raised(id: string, x: number, y: number, width: number, height: number, style: BoxStyle & { base?: number }) {
		const { base = 2, z = 0 } = style;
		const gap = z - base;
		this.box(`${id}-shadow`, x + 4, y + gap * 0.5 + 5, width - 8, height, { color: color.shadow, alpha: 0.32, blur: 14 + gap * 0.5, z: base + 1 });
		this.box(id, x, y, width, height, style);
	}

	/** Draws text centred on y and returns its width. */
	text(id: string, text: string, x: number, y: number, style: TextStyle): number {
		const { size, weight, mono, align = 'left', z = 0 } = style;
		const sprite = this.atlas.sprite(text, weight, mono);
		const width = sprite.width * size;
		const centre = { left: x + width / 2, center: x, right: x - width / 2 }[align];
		this.nodes.set(id, { x: centre, y, z: z + this.level, width, height: sprite.height * size, radius: 3, blur: 0, color: style.color, alpha: 1, text: true, uv: sprite.uv, orbit: 0 });
		return width;
	}

	/** A filled label sized to its text. Returns its width. */
	chip(id: string, text: string, x: number, y: number, style: ButtonStyle): number {
		const width = this.atlas.sprite(text, 600).width * style.size + style.size * 1.3;
		const height = style.size * 1.85;
		const { z = 0 } = style;
		this.box(id, x, y, width, height, { color: style.fill, radius: height * 0.3, z });
		this.text(`${id}-text`, text, x + width / 2, y + height / 2, { size: style.size, weight: 600, color: style.ink, align: 'center', z: z + TEXT_LIFT });
		return width;
	}

	button(id: string, text: string, x: number, y: number, width: number, height: number, style: ButtonStyle) {
		const { z = 0 } = style;
		this.raised(id, x, y, width, height, { color: style.fill, radius: style.radius ?? 12, base: style.base, z });
		this.text(`${id}-text`, text, x + width / 2, y + height / 2, { size: style.size, weight: 600, color: style.ink, align: 'center', z: z + TEXT_LIFT });
	}

	/** A row of steps, the first ones done. */
	progress(x: number, y: number, width: number, steps: number, done: number, tone: Color, z: number) {
		const step = width / steps;
		for (let i = 0; i < steps; i++) this.bar(x + i * step, y, step * 0.72, Math.min(16, step * 0.5), { color: tone, radius: 4, alpha: i < done ? 1 : 0.22, z });
	}
}
