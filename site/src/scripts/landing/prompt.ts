import type { Panel } from './scenes';

const answers: [RegExp, Panel, string][] = [
	[/ship|button|merge|deploy/, 'ship', 'One button. It opens the pull request.'],
	[/who|need|wait|wall|agents|approv/, 'needs', 'Every agent, whoever needs you first.'],
	[/cost|spen[dt]|money|usage|token|\$/, 'cost', 'What each agent has cost so far.'],
	[/pull|\bprs?\b|review|check/, 'review', 'Your open pull requests, with a button on the one that failed.'],
];

const PACE = { letter: 46, read: 420, build: 1500, next: 5200 };

/** Runs the prompt box: a request makes an agent build that panel. It asks for panels by itself until someone does. */
export function promptBox(root: HTMLElement, show: (panel: Panel) => void, visible: () => boolean, calm: boolean) {
	const input = root.querySelector('input')!;
	const note = root.querySelector('[role=status]')!;
	const chips = [...root.querySelectorAll<HTMLButtonElement>('[data-ask]')];
	let taken = false;
	let timer = 0;
	const after = (ms: number, run: () => void) => {
		clearTimeout(timer);
		timer = window.setTimeout(run, ms);
	};

	const ask = (request: string, then = () => {}) => {
		const answer = answers.find(([words]) => words.test(request.toLowerCase()));
		if (!answer) {
			note.textContent = 'This demo knows four panels. In layer8, an agent would build yours.';
			return;
		}
		const [, panel, says] = answer;
		chips.forEach((chip) => chip.setAttribute('aria-pressed', String(chip.textContent === request)));
		note.textContent = 'An agent is building it.';
		show('building');
		after(calm ? 0 : PACE.build, () => {
			show(panel);
			note.textContent = says;
			then();
		});
	};

	const take = () => {
		if (!taken) clearTimeout(timer);
		taken = true;
	};

	root.querySelector('form')!.addEventListener('submit', (e) => {
		e.preventDefault();
		take();
		if (input.value.trim()) ask(input.value.trim());
	});
	input.addEventListener('focus', () => {
		if (!taken) input.value = '';
		take();
	});
	chips.forEach((chip) =>
		chip.addEventListener('click', () => {
			take();
			input.value = chip.textContent!;
			ask(input.value);
		}),
	);

	const type = (turn: number, length = 1) => {
		if (!visible()) return after(400, () => type(turn));
		const request = chips[turn % chips.length].textContent!;
		input.value = request.slice(0, length);
		if (length < request.length) return after(PACE.letter, () => type(turn, length + 1));
		after(PACE.read, () => ask(request, () => after(PACE.next, () => type(turn + 1))));
	};
	if (!calm) after(400, () => type(0));
}
