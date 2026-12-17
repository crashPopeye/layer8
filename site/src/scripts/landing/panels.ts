import type { Drawing } from './drawing';
import { color } from './palette';

interface Job {
	title: string;
	agent: string;
	state: 'running' | 'needs you' | 'done';
	cost: number;
}

const jobs: Job[] = [
	{ title: 'Fix invoice rounding', agent: 'Claude Code', state: 'running', cost: 1.84 },
	{ title: 'Usage-based billing', agent: 'Codex', state: 'running', cost: 3.1 },
	{ title: 'Dark mode', agent: 'Claude Code', state: 'needs you', cost: 0.92 },
	{ title: 'Faster search', agent: 'Codex', state: 'done', cost: 2.27 },
	{ title: 'Rate limit guide', agent: 'Claude Code', state: 'done', cost: 0.41 },
];

const primary = { fill: color.pink, ink: color.night };

/** The window every panel sits in. */
function frame(d: Drawing) {
	d.raised('window', 0, 0, d.width, d.height, { color: color.night, radius: 34, base: -60 });
	for (let i = 0; i < 3; i++) d.box(`light${i}`, 22 + i * 22, 18, 13, 13, { color: color.rose, radius: 7, z: 3 });
}

function pane(d: Drawing, id: string, x: number, width: number) {
	d.box(id, x, 46, width, d.height - 60, { color: color.deep, radius: 20, z: 2 });
}

function taskList(d: Drawing, x: number, width: number) {
	pane(d, 'list', x, width);
	jobs.forEach((job, i) => {
		const y = 60 + i * 74;
		d.box(`job${i}`, x + 10, y, width - 20, 66, { color: i ? color.deep : color.wine, radius: 14, z: 4 });
		d.box(`job${i}-dot`, x + 22, y + 18, 11, 11, { color: job.state === 'needs you' ? color.hot : color.pink, radius: 6, z: 7 });
		d.text(`job${i}-title`, job.title, x + 42, y + 23, { size: 17, weight: 500, color: color.pale, z: 7 });
		d.text(`job${i}-agent`, `${job.agent}, ${job.state}`, x + 42, y + 46, { size: 14, color: color.soft, z: 7 });
	});
}

/** One agent at work: what it was asked, what it changed, how far it is. */
function session(d: Drawing, i: 0 | 1, x: number, width: number) {
	const { title, agent } = jobs[i];
	const { prompt, reply, code } = [
		{ prompt: 'Round totals half-even', reply: 'Done, with a test.', code: [['- return math.Round(total)', -1], ['+ return roundHalfEven(total)', 1]] },
		{ prompt: 'Bill customers by usage', reply: 'Adding the usage events.', code: [['+ Customer string', 1], ['+ Units    int64', 1]] },
	][i] as { prompt: string; reply: string; code: [string, number][] };
	const id = `session${i}`;

	pane(d, id, x, width);
	d.text(`${id}-title`, title, x + 22, 78, { size: 22, weight: 600, color: color.pale, z: 6 });
	d.chip(`${id}-agent`, agent, x + 20, 98, { size: 16, ...primary, z: 8 });
	const bubble = Math.min(width - 40, 250);
	d.box(`${id}-prompt`, x + width - bubble - 18, 152, bubble, 46, { color: color.wine, radius: 15, z: 6 });
	d.text(`${id}-prompt-text`, prompt, x + width - bubble, 175, { size: 18, color: color.pale, z: 9 });
	d.text(`${id}-reply`, reply, x + 22, 236, { size: 18, color: color.pale, z: 6 });
	d.box(`${id}-code`, x + 16, 262, width - 32, code.length * 34 + 20, { color: color.night, radius: 13, z: 4 });
	code.forEach(([line, change], l) => {
		d.box(`${id}-line${l}`, x + 16, 272 + l * 34, width - 32, 34, { color: change > 0 ? color.added : color.ink, radius: 0, z: 6 });
		d.text(`${id}-line${l}-text`, line, x + 30, 289 + l * 34, { size: 16, mono: true, color: color.pale, z: 9 });
	});
	d.progress(x + 22, 384, Math.min(width - 44, 220), 8, 5 + i * 2, color.pink, 8);
	d.box(`${id}-composer`, x + 16, d.height - 80, width - 32, 54, { color: color.wine, radius: 16, z: 5 });
	d.text(`${id}-composer-text`, `Message ${agent}`, x + 36, d.height - 53, { size: 18, color: color.soft, z: 8 });
}

/** The window as it comes: your tasks and two agents side by side. */
export function work(d: Drawing) {
	frame(d);
	if (d.narrow) return session(d, 0, 14, d.width - 28);
	taskList(d, 14, 250);
	session(d, 0, 276, 350);
	session(d, 1, 638, 348);
}

/** Every open pull request, with a button on the one that failed. */
export function review(d: Drawing) {
	frame(d);
	d.text('heading', 'Open pull requests', 34, 84, { size: d.narrow ? 30 : 42, weight: 600, color: color.pale, z: 6 });
	const rows = [
		{ job: jobs[0], number: '#128', checks: 'Checks failed' },
		{ job: jobs[1], number: '#132', checks: 'Checks running' },
		{ job: jobs[3], number: '#87', checks: 'Checks passed' },
	];
	const height = (d.height - 160) / rows.length;
	rows.forEach(({ job, number, checks }, i) => {
		const y = 132 + i * height;
		const z = i ? 6 : 10;
		d.raised(`row${i}`, 24, y, d.width - 48, height - 14, { color: i ? color.deep : color.wine, radius: 20, z });
		d.text(`row${i}-title`, job.title, 50, y + height * 0.32, { size: d.narrow ? 23 : 31, weight: 500, color: color.pale, z: z + 4 });
		d.text(`row${i}-checks`, `${number}  ${checks}`, 50, y + height * 0.63, { size: d.narrow ? 18 : 23, color: i ? color.soft : color.white, z: z + 4 });
		if (!i) d.button('fix', 'Fix it', d.width - (d.narrow ? 148 : 230), y + height * (d.narrow ? 0.46 : 0.2), d.narrow ? 106 : 178, d.narrow ? 52 : 78, { size: d.narrow ? 21 : 31, ...primary, radius: 18, base: z, z: z + 14 });
		else if (!d.narrow) d.progress(d.width - 330, y + height * 0.38, 280, 8, i === 1 ? 5 : 8, color.pink, z + 6);
	});
}

/** Every agent on one wall, whoever waits for you first. */
export function needs(d: Drawing) {
	frame(d);
	const columns = (['needs you', 'running', 'done'] as const).slice(0, d.narrow ? 2 : 3);
	const width = (d.width - 28 - (columns.length - 1) * 12) / columns.length;
	columns.forEach((state, c) => {
		const x = 14 + c * (width + 12);
		pane(d, ['list', 'session0', 'session1'][c], x, width);
		d.text(`column${c}`, { 'needs you': 'Needs you', running: 'Working', done: 'Done' }[state], x + 22, 82, { size: d.narrow ? 23 : 28, weight: 600, color: color.pale, z: 6 });
		const waiting = state === 'needs you';
		const height = waiting ? 264 : 160;
		jobs.forEach((job, i) => {
			if (job.state !== state) return;
			const row = jobs.slice(0, i).filter((other) => other.state === state).length;
			const y = 114 + row * (height + 12);
			const z = waiting ? 14 : 8;
			d.raised(`job${i}`, x + 12, y, width - 24, height, { color: waiting ? color.wine : color.night, radius: 18, z });
			d.text(`job${i}-title`, job.title, x + 30, y + 38, { size: d.narrow ? 16.5 : 24, weight: 500, color: color.pale, z: z + 4 });
			d.text(`job${i}-agent`, job.agent, x + 30, y + 72, { size: d.narrow ? 15 : 18, color: color.soft, z: z + 4 });
			if (!waiting) return d.progress(x + 30, y + 112, width - 60, 8, state === 'done' ? 8 : 3 + i * 3, color.pink, z + 6);
			d.text('question', d.narrow ? 'Follow the OS?' : 'Follow the system?', x + 30, y + 124, { size: d.narrow ? 18 : 24, color: color.white, z: z + 4 });
			d.button('reply', 'Reply', x + 28, y + 170, width - 56, 68, { size: d.narrow ? 21 : 27, ...primary, radius: 17, base: z, z: z + 14 });
		});
	});
}

/** One button, as large as the window allows. */
export function ship(d: Drawing) {
	frame(d);
	d.text('heading', jobs[0].title, d.width / 2, 100, { size: d.narrow ? 28 : 38, weight: 500, color: color.pale, align: 'center', z: 8 });
	d.button('ship', 'Ship it', d.narrow ? 26 : 100, 176, d.width - (d.narrow ? 52 : 200), d.height - 290, { size: d.narrow ? 84 : 144, fill: color.pink, ink: color.wine, radius: 54, z: 30 });
	d.text('ship-note', 'Checks passed', d.width / 2, d.height - 56, { size: d.narrow ? 22 : 28, color: color.soft, align: 'center', z: 8 });
}

/** What each agent has cost so far. */
export function cost(d: Drawing) {
	frame(d);
	const total = jobs.reduce((sum, job) => sum + job.cost, 0);
	d.text('heading', `$${total.toFixed(2)} so far`, 34, 96, { size: d.narrow ? 42 : 64, weight: 500, color: color.pale, z: 8 });
	const most = Math.max(...jobs.map((job) => job.cost));
	const height = (d.height - 176) / jobs.length;
	const left = d.narrow ? 34 : 330;
	jobs.forEach((job, i) => {
		const y = 150 + i * height;
		d.text(`job${i}-title`, job.title, 34, y + (d.narrow ? 16 : height / 2), { size: d.narrow ? 19 : 26, color: color.pale, z: 8 });
		const bar = (d.width - left - 150) * (job.cost / most) + 30;
		d.raised(`job${i}`, left, y + (d.narrow ? 34 : 14), bar, d.narrow ? height - 46 : height - 28, { color: i === 1 ? color.hot : color.pink, radius: 14, z: 14 + i * 5 });
		d.text(`job${i}-agent`, `$${job.cost.toFixed(2)}`, left + bar + 18, y + (d.narrow ? 12 + height / 2 : height / 2), { size: d.narrow ? 20 : 26, weight: 600, color: color.pale, z: 14 });
	});
}

/** The empty slot while an agent builds the panel. */
export function building(d: Drawing) {
	d.box('window', 0, 0, d.width, d.height, { color: color.white, radius: 34, alpha: 0.4 });
	d.text('heading', 'Building your panel', d.width / 2, d.height / 2 - 24, { size: d.narrow ? 34 : 64, weight: 500, color: color.wine, align: 'center', z: 8 });
	const width = d.narrow ? 220 : 340;
	d.progress((d.width - width) / 2, d.height / 2 + 46, width, 8, 4, color.wine, 14);
}
