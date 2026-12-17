const LATEST = 'https://api.github.com/repos/crashPopeye/layer8/releases/latest';

/** Points the install button at the latest release's DMG. */
async function latestDmg() {
	const response = await fetch(LATEST);
	if (!response.ok) return;
	const release: { assets?: { name: string; browser_download_url: string }[] } = await response.json();
	const dmg = release.assets?.find((asset) => asset.name.endsWith('.dmg'));
	if (dmg) document.querySelectorAll<HTMLAnchorElement>('[data-download]').forEach((a) => (a.href = dmg.browser_download_url));
}

/** Copies a command when it is clicked, and says so in its place. */
function copyOnClick(button: HTMLButtonElement) {
	const command = button.textContent!;
	button.addEventListener('click', async () => {
		await navigator.clipboard.writeText(command);
		button.textContent = 'Copied. Paste it in a terminal.';
		setTimeout(() => (button.textContent = command), 2400);
	});
}

/** Calls back each time an element enters or leaves the window. */
function onSight(element: Element, threshold: number, callback: (visible: boolean, observer: IntersectionObserver) => void) {
	new IntersectionObserver(([entry], observer) => callback(entry.isIntersecting, observer), { threshold }).observe(element);
}

/** Plays an element's animation the first time it is seen. */
function playOnce(element: Element) {
	onSight(element, 0.35, (visible, observer) => {
		if (!visible) return;
		element.classList.add('on');
		observer.disconnect();
	});
}

/** Links a group's buttons to its views, and returns a function that shows one of them from its start. */
function chooser(group: HTMLElement) {
	const choices = [...group.querySelectorAll<HTMLButtonElement>('[data-choice]')];
	const views = [...group.querySelectorAll<HTMLElement>('[data-view]')];
	const show = (index: number) => {
		choices.forEach((choice, i) => choice.setAttribute('aria-pressed', String(i === index)));
		views.forEach((view) => view.classList.remove('on'));
		void group.offsetWidth;
		views.filter((view) => Number(view.dataset.view) === index).forEach((view) => view.classList.add('on'));
	};
	return { choices, show };
}

/** Shows the panel that answers the chosen request. */
function wishes(group: HTMLElement) {
	const { choices, show } = chooser(group);
	choices.forEach((choice, i) => choice.addEventListener('click', () => show(i)));
	onSight(group, 0.3, (visible, observer) => {
		if (!visible) return;
		show(0);
		observer.disconnect();
	});
}

/** Plays the story's chapters in order, once, while it is in sight. */
function story(element: HTMLElement) {
	const { choices, show } = chooser(element);
	const playback = element.querySelector<HTMLButtonElement>('[data-playback]')!;
	let next: 'pause' | 'play' | 'replay' = 'pause';

	const offer = (action: typeof next) => {
		next = action;
		playback.dataset.playback = action;
		playback.ariaLabel = { pause: 'Pause', play: 'Play', replay: 'Play again' }[action];
		element.classList.toggle('paused', action === 'play');
	};
	const play = (chapter: number) => {
		offer('pause');
		show(chapter);
	};

	choices.forEach((choice, i) => {
		choice.addEventListener('click', () => play(i));
		choice.addEventListener('animationend', () => (i + 1 < choices.length ? play(i + 1) : offer('replay')));
	});
	playback.addEventListener('click', () => (next === 'replay' ? play(0) : offer(next === 'pause' ? 'play' : 'pause')));
	onSight(element, 0.15, (visible) => element.classList.toggle('away', !visible));
	play(matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0);
}

/** Moves a cell's light with the pointer. */
function followPointer(cell: HTMLElement) {
	cell.addEventListener('pointermove', (event) => {
		const box = cell.getBoundingClientRect();
		cell.style.setProperty('--x', `${event.clientX - box.left}px`);
		cell.style.setProperty('--y', `${event.clientY - box.top}px`);
	});
}

/** Brings a product page to life. */
export function start() {
	latestDmg().catch(() => {});
	document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach(copyOnClick);
	document.querySelectorAll('[data-play]').forEach(playOnce);
	document.querySelectorAll<HTMLElement>('[data-wishes]').forEach(wishes);
	document.querySelectorAll<HTMLElement>('[data-story]').forEach(story);
	document.querySelectorAll<HTMLElement>('.cell').forEach(followPointer);
}
