import { promptBox } from './prompt';
import type { Panel, Scene } from './scenes';
import { Stage, type Shot } from './stage';

const LATEST = 'https://api.github.com/repos/crashPopeye/layer8/releases/latest';

/** Points the install buttons at the latest release's DMG. */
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

/** Returns the section in the middle of the window. */
function current(sections: HTMLElement[]): HTMLElement {
	return sections.findLast((section) => section.getBoundingClientRect().top < innerHeight * 0.55) ?? sections[0];
}

/** Brings the landing page to life: the stage follows the scroll, and the prompt box changes the top layer. */
export async function start() {
	latestDmg().catch(() => {});
	document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach(copyOnClick);

	const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const sections = [...document.querySelectorAll<HTMLElement>('[data-shot]')];
	const stage = await Stage.start(document.querySelector('canvas')!, calm);
	let panel: Panel = 'work';

	const direct = () => {
		const { shot, scene } = current(sections).dataset;
		stage?.show((scene ?? panel) as Scene, shot as Shot);
	};
	addEventListener('scroll', direct, { passive: true });
	direct();

	const box = document.querySelector<HTMLElement>('[data-prompt]')!;
	const bend = box.closest<HTMLElement>('[data-shot]')!;
	promptBox(box, (next) => ((panel = next), direct()), () => current(sections) === bend, calm);
}
