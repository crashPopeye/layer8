import { Atlas, loadFonts } from './atlas';
import { Drawing, NO_UV, type Node } from './drawing';
import { noise } from './noise';
import { color } from './palette';
import { FIELD, Renderer, STRIDE } from './renderer';
import { scenes, type Scene } from './scenes';

/** Where the camera looks from: centre and size as fractions of the viewport, then rotations in radians. */
interface Camera {
	x: number;
	y: number;
	width: number;
	height: number;
	tilt: number;
	turn: number;
	roll: number;
}

export type Shot = 'apart' | 'build' | 'taste' | 'bend' | 'mark';

const camera = (x: number, y: number, width: number, height: number, tilt: number, turn: number, roll: number): Camera => ({ x, y, width, height, tilt, turn, roll });

const wide: Record<Shot, Camera> = {
	apart: camera(0.725, 0.57, 0.42, 0.66, -0.93, 0, -0.62),
	build: camera(0.69, 0.52, 0.48, 0.72, -0.93, 0, -0.62),
	taste: camera(0.285, 0.52, 0.45, 0.72, -0.93, 0, 0.62),
	bend: camera(0.71, 0.66, 0.36, 0.56, -0.58, 0, -0.26),
	mark: camera(0.5, 0.27, 0.6, 0.52, 0.1, -0.2, 0),
};
const tall: Record<Shot, Camera> = {
	apart: camera(0.5, 0.76, 0.5, 0.3, -0.93, 0, -0.62),
	build: camera(0.5, 0.64, 0.64, 0.44, -0.93, 0, -0.62),
	taste: camera(0.5, 0.7, 0.6, 0.42, -0.93, 0, 0.62),
	bend: camera(0.5, 0.82, 0.56, 0.32, -0.62, 0, -0.26),
	mark: camera(0.5, 0.31, 0.9, 0.6, 0.1, -0.2, 0),
};

const NARROW = 760;
const DUST = 260;
const LARGE = 60000;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
const approach = (ms: number, pace: number) => 1 - Math.exp(-ms / pace);

/** Rotates around x, then y, then z, as a row-major matrix. */
function rotation(tilt: number, turn: number, roll: number): number[] {
	const [cx, sx, cy, sy, cz, sz] = [Math.cos(tilt), Math.sin(tilt), Math.cos(turn), Math.sin(turn), Math.cos(roll), Math.sin(roll)];
	return [
		cy * cz, -cy * sz, sy,
		cx * sz - sx * sy * cz, cx * cz + sx * sy * sz, sx * cy,
		-sx * sz - cx * sy * cz, -sx * cz + cx * sy * sz, cx * cy,
	];
}

/** Every node of the page and its flight from one scene to the next. */
export class Stage {
	private narrow = false;
	private size = { width: 1000, height: 640 };
	private slots = new Map<string, number>();
	private drawn = {} as Record<Scene, Map<string, Node>>;
	private scene: Scene | null = null;
	private since = 0;
	private from = new Float32Array();
	private to = new Float32Array();
	private now = new Float32Array();
	private sorted = new Float32Array();
	private delay = new Float32Array();
	private duration = new Float32Array();
	private orbit = new Float32Array();
	private flies = new Uint8Array();
	private order: number[] = [];
	private camera: Camera | null = null;
	private shot: Shot = 'apart';
	private pointer = { x: 0, y: 0, easedX: 0, easedY: 0 };
	private last = 0;

	private constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly renderer: Renderer,
		private readonly calm: boolean,
	) {}

	/** Starts the stage, or returns null where WebGL 2 is not available. */
	static async start(canvas: HTMLCanvasElement, calm: boolean): Promise<Stage | null> {
		const renderer = Renderer.create(canvas);
		if (!renderer) return null;
		await loadFonts();
		const stage = new Stage(canvas, renderer, calm);
		stage.fit();
		stage.compose();
		addEventListener('resize', () => stage.resize());
		addEventListener('pointermove', (e) => Object.assign(stage.pointer, { x: e.clientX / innerWidth - 0.5, y: e.clientY / innerHeight - 0.5 }), { passive: true });
		requestAnimationFrame((time) => stage.frame(time));
		return stage;
	}

	/** Flies every node to its place in a scene, and the camera to a shot. */
	show(scene: Scene, shot: Shot) {
		this.shot = shot;
		if (scene !== this.scene) this.fly(scene, this.calm || this.scene === null);
	}

	private fit() {
		const density = Math.min(devicePixelRatio || 1, 2);
		this.canvas.width = innerWidth * density;
		this.canvas.height = innerHeight * density;
		this.narrow = innerWidth <= NARROW;
	}

	private resize() {
		const { narrow, scene } = this;
		this.fit();
		if (narrow === this.narrow) return;
		this.compose();
		this.camera = null;
		if (scene) this.fly(scene, true);
	}

	/** Draws every scene once, and gives each node that appears in any of them a slot. */
	private compose() {
		const atlas = new Atlas();
		this.size = this.narrow ? { width: 420, height: 600 } : { width: 1000, height: 640 };
		const ids = new Set<string>();
		for (const name of Object.keys(scenes) as Scene[]) {
			const drawing = new Drawing(this.size.width, this.size.height, this.narrow, atlas);
			scenes[name](drawing);
			this.drawn[name] = drawing.nodes;
			for (const id of drawing.nodes.keys()) ids.add(id);
		}
		for (let i = 0; i < DUST; i++) ids.add(`dust${i}`);
		this.slots = new Map([...ids].map((id, i) => [id, i]));
		const count = ids.size;
		for (const field of ['from', 'to', 'now', 'sorted'] as const) this[field] = new Float32Array(count * STRIDE);
		for (const field of ['delay', 'duration', 'orbit'] as const) this[field] = new Float32Array(count);
		this.flies = new Uint8Array(count);
		this.order = [...Array(count).keys()];
		this.scene = null;
		this.renderer.upload(atlas.canvas);
	}

	/** Where a node waits while the scene has no use for it. */
	private rest(slot: number, id: string, scene: Scene): Node {
		const { width, height } = this.size;
		const idle = { blur: 0, text: false, uv: NO_UV, orbit: 0 };
		if (id.endsWith('-shadow')) return { ...idle, x: width / 2, y: height / 2, z: -340, width: 8, height: 8, radius: 2, color: color.shadow, alpha: 0 };
		if (scene === 'mark') {
			const radius = 300 + noise(slot) * 620;
			const size = 3 + noise(slot + 1800) * 8;
			return { ...idle, x: width / 2 + Math.cos(slot * 2.4) * radius, y: height / 2 + Math.sin(slot * 2.4) * radius * 0.75, z: (noise(slot + 900) - 0.5) * 300, width: size, height: size, radius: size * 0.28, color: color.dust, alpha: 0.28 };
		}
		const [column, row] = [slot % 34, Math.floor(slot / 34)];
		return { ...idle, x: width / 2 + (column - 16.5) * 70, y: height / 2 + (row - 9) * 70, z: -340, width: 5, height: 5, radius: 1.4, color: color.dust, alpha: 0.4 };
	}

	private fly(scene: Scene, instantly: boolean) {
		const { from, to, now } = this;
		from.set(now);
		this.since = performance.now();
		const far = scene === 'mark' || this.scene === 'mark';
		this.scene = scene;

		for (const [id, slot] of this.slots) {
			const node = this.drawn[scene].get(id) ?? this.rest(slot, id, scene);
			const at = slot * STRIDE;
			const wasText = from[at + FIELD.text] > 0.5;
			from[at + FIELD.spin] %= Math.PI * 2;
			to.set([node.x, node.y, node.z, node.width, node.height, node.radius, 0, 0, node.blur, ...node.color, node.alpha, Number(node.text), ...node.uv], at);
			if (!node.text && wasText) to.set(from.subarray(at + FIELD.uv, at + STRIDE), at + FIELD.uv);
			if (node.text && !wasText) from.set(node.uv, at + FIELD.uv);
			this.orbit[slot] = node.orbit;

			let moved = 0;
			for (let f = 0; f <= FIELD.height; f++) moved = Math.max(moved, Math.abs(from[at + f] - to[at + f]));
			const luck = noise(slot + 33);
			const large = node.width * node.height > LARGE;
			this.flies[slot] = Number(!instantly && moved > 6 && !node.orbit && !large);
			this.delay[slot] = instantly ? 0 : (node.x / this.size.width) * 240 + luck * (far ? 600 : 280);
			this.duration[slot] = instantly ? 1 : (far ? 1250 : 950) + luck * 350;
			if (this.flies[slot] && !node.text) {
				from[at + FIELD.flip] = (luck > 0.5 ? 2 : -2) * Math.PI;
				from[at + FIELD.spin] += (luck - 0.5) * 2;
			}
		}
		if (instantly) from.set(to);
	}

	private move(time: number) {
		const { from, to, now, size } = this;
		const elapsed = time - this.since;
		for (let slot = 0; slot < this.order.length; slot++) {
			const at = slot * STRIDE;
			const progress = Math.min(1, Math.max(0, (elapsed - this.delay[slot]) / this.duration[slot]));
			const eased = ease(progress);
			for (let f = 0; f < STRIDE; f++) now[at + f] = mix(from[at + f], to[at + f], eased);

			if (progress < 1 && from[at + FIELD.uv] !== to[at + FIELD.uv]) {
				now.set((progress < 0.5 ? from : to).subarray(at + FIELD.uv, at + STRIDE), at + FIELD.uv);
				if (from[at + FIELD.text] > 0.5 && to[at + FIELD.text] > 0.5) now[at + FIELD.alpha] *= Math.abs(2 * progress - 1);
			}
			if (this.orbit[slot]) {
				const angle = (time / 1000) * this.orbit[slot];
				const [dx, dy] = [to[at] - size.width / 2, to[at + 1] - size.height / 2];
				now[at] = mix(from[at], size.width / 2 + dx * Math.cos(angle) - dy * Math.sin(angle), eased);
				now[at + 1] = mix(from[at + 1], size.height / 2 + dx * Math.sin(angle) + dy * Math.cos(angle), eased);
				now[at + FIELD.spin] = mix(from[at + FIELD.spin], angle, eased);
			}
			if (this.flies[slot]) now[at + FIELD.z] += Math.sin(Math.PI * progress) * (120 + noise(slot) * 260);
			if (this.scene === 'mark' && to[at + FIELD.radius] === 5) now[at + FIELD.z] += Math.sin(time / 700 + now[at] * 0.02 + now[at + 1] * 0.016) * 9;
		}
	}

	/** Puts the nodes in painting order, lowest first, centred on the stage. */
	private sort() {
		const { order, now, sorted, size } = this;
		const height = (slot: number) => now[slot * STRIDE + FIELD.z];
		for (let i = 1; i < order.length; i++) {
			const slot = order[i];
			let j = i - 1;
			while (j >= 0 && (height(order[j]) > height(slot) || (height(order[j]) === height(slot) && order[j] > slot))) order[j + 1] = order[j--];
			order[j + 1] = slot;
		}
		order.forEach((slot, i) => {
			sorted.set(now.subarray(slot * STRIDE, (slot + 1) * STRIDE), i * STRIDE);
			sorted[i * STRIDE] -= size.width / 2;
			sorted[i * STRIDE + 1] -= size.height / 2;
		});
	}

	private follow(ms: number): Camera {
		const target = (this.narrow ? tall : wide)[this.shot];
		const current = (this.camera ??= { ...target });
		const step = this.calm ? 1 : approach(ms, 420);
		for (const key of Object.keys(target) as (keyof Camera)[]) current[key] = mix(current[key], target[key], step);
		this.pointer.easedX = mix(this.pointer.easedX, this.pointer.x, approach(ms, 180));
		this.pointer.easedY = mix(this.pointer.easedY, this.pointer.y, approach(ms, 180));
		return current;
	}

	private frame(time: number) {
		requestAnimationFrame((next) => this.frame(next));
		const ms = Math.min(50, time - this.last);
		this.last = time;
		const view = this.follow(ms);
		if (!this.scene) return;
		const clock = this.calm ? 0 : time;
		this.move(clock || this.since + 1);
		this.sort();

		const sway = Number(!this.calm);
		const scale = Math.min((innerWidth * view.width) / this.size.width, (innerHeight * view.height) / this.size.height);
		this.renderer.draw(this.sorted, color.page, {
			rotation: rotation(
				view.tilt + sway * (Math.sin(clock / 3100) * 0.018 - this.pointer.easedY * 0.16),
				view.turn + sway * (Math.sin(clock / 3900) * 0.03 + this.pointer.easedX * 0.26),
				view.roll,
			),
			scale,
			distance: 1500 * Math.max(scale, 0.5),
			centre: [innerWidth * view.x, innerHeight * view.y],
			size: [innerWidth, innerHeight],
			sheen: this.calm ? -9999 : ((clock * 0.22) % 2600) - 900,
		});
	}
}
