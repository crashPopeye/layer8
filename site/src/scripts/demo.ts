type Checks = 'failure' | 'pending' | 'success';
type Draw = 'card' | 'light' | 'button';

interface Task {
	stage: string;
	checks: Checks;
	actions: string[];
}

interface Step {
	label: string;
	action: string;
	args: string;
	next: Task;
	then?: Task;
}

const failing: Task = { stage: 'In review', checks: 'failure', actions: ['run-workflow', 'set-stage', 'start-session'] };
const fixing: Task = { stage: 'In review', checks: 'pending', actions: ['stop-workflow', 'set-stage', 'start-session'] };
const green: Task = { stage: 'In review', checks: 'success', actions: ['run-workflow', 'set-stage', 'start-session'] };
const finished: Task = { ...green, stage: 'Done' };

const words: Record<Checks, string> = { failure: 'Checks failed', pending: 'An agent is on it', success: 'Checks passed' };

/** What the panel offers for a task: the one useful action valid on it now. */
function offer(task: Task): Step | null {
	if (task.checks === 'failure') return { label: 'Let an agent fix it', action: 'run-workflow', args: 'workflow=pr-care', next: fixing, then: green };
	if (task.checks === 'pending') return null;
	if (task.stage !== 'Done') return { label: 'Mark done', action: 'set-stage', args: 'stage=Done', next: finished };
	return { label: 'Start over', action: 'set-stage', args: 'stage="In review"', next: failing };
}

const button = (task: Task, big = false) => {
	const step = offer(task);
	return `<button type="button" class="act${big ? ' big' : ''}" ${step ? '' : 'disabled'}>${step?.label ?? 'Working…'}</button>`;
};

const lamps: [Checks, string][] = [['failure', 'bad'], ['pending', 'primary'], ['success', 'ok']];

const draws: Record<Draw, (task: Task) => string> = {
	card: (t) => `<div class="task"><strong>Fix invoice rounding</strong><p>${words[t.checks]}, ${t.stage.toLowerCase()}</p>${button(t)}</div>`,
	light: (t) => `<div class="light"><div class="lamps">${lamps.map(([c, colour]) => `<i class="${c === t.checks ? 'on' : ''}" style="color:var(--${colour})"></i>`).join('')}</div><div><p>${words[t.checks]}</p>${button(t)}</div></div>`,
	button: (t) => button(t, true),
};

/** The node as get prints it, with the lines that differ from before marked. */
function print(task: Task, before: Task): string {
	const lines = (t: Task) => ['title: Fix invoice rounding', 'branch: fix-invoice-rounding', `stage: ${t.stage}`, `pr: #128, checks ${t.checks}`, '', 'actions you can run now:', ...t.actions.map((a) => `  ${a}`)];
	const old = lines(before);
	return lines(task).map((line, i) => (line === old[i] ? line : line.replace(/\S.*/, '<mark>$&</mark>'))).join('\n');
}

/** Runs the panel demo: pressing the panel's button applies an action to the node, and both redraw from it. */
export function demo(root: HTMLElement) {
	const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
	const [node, panel, log] = [find('[data-node]'), find('[data-panel]'), find('[data-log]')];
	let task = failing;
	let draw: Draw = 'card';

	const show = (next: Task) => {
		node.innerHTML = print(next, task);
		task = next;
		panel.innerHTML = draws[draw](task);
	};
	const say = (line: string) => {
		log.querySelector('.hint')?.remove();
		log.insertAdjacentHTML('afterbegin', '<li></li>');
		log.firstElementChild!.textContent = line;
	};

	panel.addEventListener('click', (e) => {
		const step = offer(task);
		if (!step || !(e.target as Element).closest('.act')) return;
		say(`do task:fix-invoice-rounding ${step.action} ${step.args}`);
		show(step.next);
		const { then } = step;
		if (then) setTimeout(() => (say('changed: task:fix-invoice-rounding, the panel reads it again'), show(then)), 2400);
		panel.querySelector<HTMLElement>('.act')?.focus();
	});
	root.querySelectorAll<HTMLButtonElement>('[data-draw]').forEach((b) =>
		b.addEventListener('click', () => {
			draw = b.dataset.draw as Draw;
			root.querySelectorAll('[data-draw]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
			panel.innerHTML = draws[draw](task);
		}),
	);
	show(task);
}
