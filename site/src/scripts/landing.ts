import { demo } from './demo';

const repo = 'crashPopeye/layer8';

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** How far the element is through its scroll range, from 0 to 1. */
function progress(el: HTMLElement): number {
	const { top, height } = el.getBoundingClientRect();
	return clamp(-top / (height - window.innerHeight));
}

/** Lights the [data-at] children of [data-progress] elements once the scroll passes them. */
function trackProgress() {
	const tracked = [...document.querySelectorAll<HTMLElement>('[data-progress]')];
	const update = () => {
		for (const el of tracked) {
			const p = progress(el);
			for (const child of el.querySelectorAll<HTMLElement>('[data-at]')) {
				child.classList.toggle('on', p >= Number(child.dataset.at));
			}
		}
	};
	let queued = false;
	const schedule = () => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			update();
		});
	};
	addEventListener('scroll', schedule, { passive: true });
	addEventListener('resize', schedule);
	update();
}

/** Switches the hero window between its interfaces, with the arrow keys moving between tabs. */
function faces() {
	for (const root of document.querySelectorAll<HTMLElement>('[data-faces]')) {
		const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')];
		const select = (tab: HTMLButtonElement) =>
			tabs.forEach((t) => {
				const on = t === tab;
				t.setAttribute('aria-selected', String(on));
				t.tabIndex = on ? 0 : -1;
				document.getElementById(t.getAttribute('aria-controls')!)!.classList.toggle('on', on);
			});
		tabs.forEach((tab, i) => {
			tab.addEventListener('click', () => select(tab));
			tab.addEventListener('keydown', (e) => {
				const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
				if (!by) return;
				const next = tabs[(i + by + tabs.length) % tabs.length];
				select(next);
				next.focus();
			});
		});
	}
}

/** Flips between dark and light, sharing the choice with the docs. */
function themeToggle() {
	document.querySelectorAll('[data-theme-toggle]').forEach((button) =>
		button.addEventListener('click', () => {
			const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
			document.documentElement.dataset.theme = next;
			localStorage.setItem('starlight-theme', next);
		}),
	);
}

/** Copies the code next to a [data-copy] button. */
function copyButtons() {
	document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((button) =>
		button.addEventListener('click', async () => {
			const code = button.parentElement?.querySelector('code')?.textContent ?? '';
			await navigator.clipboard.writeText(code);
			button.dataset.copied = '';
			setTimeout(() => delete button.dataset.copied, 1600);
		}),
	);
}

/** Points the download buttons at the latest release's DMG. */
async function latestDmg() {
	const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`);
	if (!response.ok) return;
	const release = await response.json();
	const dmg = release.assets?.find((a: { name: string }) => a.name.endsWith('.dmg'));
	if (!dmg) return;
	document.querySelectorAll<HTMLAnchorElement>('[data-download]').forEach((a) => (a.href = dmg.browser_download_url));
	document.querySelectorAll('[data-version]').forEach((el) => (el.textContent = release.tag_name));
	document.querySelectorAll('[data-dmg-name]').forEach((el) => (el.textContent = dmg.name));
}

/** Wires up every interactive part of the landing page. */
export function start() {
	themeToggle();
	faces();
	document.querySelectorAll<HTMLElement>('[data-demo]').forEach(demo);
	trackProgress();
	copyButtons();
	latestDmg().catch(() => {});
}
