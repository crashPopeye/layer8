const repo = 'crashPopeye/layer8';

type Mode = 'sticky' | 'view' | 'through';

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** How far the element is through its scroll range, from 0 to 1. */
function progress(el: HTMLElement, mode: Mode): number {
	const { top, height } = el.getBoundingClientRect();
	const vh = window.innerHeight;
	if (mode === 'sticky') return clamp(-top / (height - vh));
	if (mode === 'view') return clamp((vh - top) / (vh * 0.8));
	return clamp((vh * 0.6 - top) / height);
}

/** Feeds scroll progress to [data-progress] elements as --p, and lights their [data-at] children once passed. */
function trackProgress() {
	const tracked = [...document.querySelectorAll<HTMLElement>('[data-progress]')];
	const update = () => {
		for (const el of tracked) {
			const p = progress(el, el.dataset.progress as Mode);
			el.style.setProperty('--p', p.toFixed(4));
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

/** Fades .reveal elements in the first time they enter the viewport. */
function revealOnScroll() {
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				entry.target.classList.add('in');
				observer.unobserve(entry.target);
			}
		},
		{ rootMargin: '0px 0px -10% 0px' },
	);
	document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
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
	revealOnScroll();
	trackProgress();
	copyButtons();
	latestDmg().catch(() => {});
}
