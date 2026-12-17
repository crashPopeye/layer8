export type UV = readonly [number, number, number, number];

export interface Sprite {
	uv: UV;
	width: number;
	height: number;
}

const SIZE = 2048;
const FONT_SIZE = 40;
const LINE = 56;
const BASELINE = 41;
const PADDING = 4;

const SANS = '"Funnel Display Variable"';
const MONO = '"JetBrains Mono Variable"';

/** Resolves once every font drawn on the stage is ready. */
export const loadFonts = () =>
	Promise.all([...[400, 500, 600].map((weight) => `${weight} ${FONT_SIZE}px ${SANS}`), `400 ${FONT_SIZE}px ${MONO}`].map((font) => document.fonts.load(font)));

/** One texture holding every piece of text on the stage. Sprite sizes are in ems. */
export class Atlas {
	readonly canvas = document.createElement('canvas');
	private readonly context: CanvasRenderingContext2D;
	private readonly sprites = new Map<string, Sprite>();
	private x = PADDING;
	private y = PADDING;

	constructor() {
		this.canvas.width = this.canvas.height = SIZE;
		this.context = this.canvas.getContext('2d')!;
		this.context.fillStyle = '#fff';
	}

	sprite(text: string, weight = 400, mono = false): Sprite {
		const key = `${weight} ${mono} ${text}`;
		const known = this.sprites.get(key);
		if (known) return known;

		this.context.font = `${weight} ${FONT_SIZE}px ${mono ? MONO : SANS}, sans-serif`;
		const width = Math.ceil(this.context.measureText(text).width) + 2 * PADDING;
		if (this.x + width > SIZE) {
			this.x = PADDING;
			this.y += LINE + PADDING;
		}
		this.context.fillText(text, this.x + PADDING, this.y + BASELINE);
		const sprite: Sprite = {
			uv: [this.x / SIZE, this.y / SIZE, (this.x + width) / SIZE, (this.y + LINE) / SIZE],
			width: width / FONT_SIZE,
			height: LINE / FONT_SIZE,
		};
		this.x += width + PADDING;
		this.sprites.set(key, sprite);
		return sprite;
	}
}
