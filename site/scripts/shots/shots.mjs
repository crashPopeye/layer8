/** Takes every screenshot of the site from a seeded throwaway layer8: npm run shots [name…]. */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import { addProjects, addTasks, start } from './seed.mjs';

const site = join(import.meta.dirname, '../..');
const out = join(site, 'src/assets/shots');
const app = join(site, '../app');
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const only = process.argv.slice(2);

const macWindow = `
	header[data-tauri-drag-region] { padding-left: 84px !important; position: relative; }
	header[data-tauri-drag-region]::before {
		content: ''; position: absolute; left: 14px; top: 15px; width: 52px; height: 12px;
		background: radial-gradient(circle 6px at 6px 6px, #ff5f57 98%, transparent), radial-gradient(circle 6px at 26px 6px, #febc2e 98%, transparent), radial-gradient(circle 6px at 46px 6px, #28c840 98%, transparent);
	}
	*, *::before, *::after { caret-color: transparent !important; }
`;

async function startApp() {
	const vite = spawn(join(app, 'node_modules/.bin/vite'), { cwd: app, stdio: 'ignore' });
	for (let i = 0; i < 100; i++) {
		if (await fetch('http://localhost:5173').then((r) => r.ok, () => false)) return vite;
		await sleep(100);
	}
	throw new Error('vite did not start on port 5173');
}

const l8 = await start();
const vite = await startApp();
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--hide-scrollbars'] });
const page = await browser.newPage();
const ui = (action, args) => l8.act('ui:layout', action, args);

async function load(width = 1440, height = 900) {
	await page.setViewport({ width, height, deviceScaleFactor: 2 });
	await page.goto(`http://localhost:5173/?url=${l8.url}&token=${l8.token}`);
	await page.addStyleTag({ content: macWindow });
	await sleep(1500);
}

async function shoot(name, target) {
	if (only.length && !only.includes(name)) return;
	await page.mouse.move(700, 4);
	await sleep(900);
	const path = join(out, `${name}.png`);
	if (target) await (await page.waitForSelector(target)).screenshot({ path });
	else await page.screenshot({ path });
	console.log(name);
}

const click = async (selector) => (await page.waitForSelector(selector, { timeout: 5000 })).click();

async function open(addr, wait = 1200) {
	await ui('focus', { addr });
	await sleep(wait);
}

/** Opens Settings on one of its sections. */
async function settings(section) {
	if (!(await page.$('[role="dialog"]'))) await click('button[title="Settings"]');
	await click(`::-p-xpath(//*[@role="dialog"]//button[normalize-space()="${section}"])`);
	await sleep(600);
}

function install(...plugins) {
	mkdirSync(join(l8.home, 'plugins'), { recursive: true });
	for (const name of plugins) cpSync(join(site, 'public/plugins', `${name}.js`), join(l8.home, 'plugins', `${name}.js`));
}

/** Drags the edge of the sidebar so it is width wide. */
async function sidebar(width) {
	const box = await (await page.waitForSelector('aside [role="separator"]')).boundingBox();
	await page.mouse.move(box.x + 3, 400);
	await page.mouse.down();
	await page.mouse.move(width, 400, { steps: 4 });
	await page.mouse.up();
}

/** Closes tabs of the right column by title. */
async function closeTabs(...titles) {
	for (const title of titles) {
		const tab = await page.$(`::-p-xpath(//*[contains(@class, "dv-tab")][normalize-space()="${title}"])`);
		const box = await tab?.boundingBox();
		if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'middle' });
		await sleep(200);
	}
}

async function preset(name) {
	await ui('preset', { name });
	await sleep(900);
}

const marketplace = 'crashPopeye/layer8-plugins';

/** Unfolds the agent's current turn. */
const unfold = () => click('details summary');

try {
	mkdirSync(out, { recursive: true });
	await load(1200, 1010);
	await shoot('welcome');
	await page.goto('about:blank');
	await addProjects(l8);
	const at = await addTasks(l8);
	await load();
	await sidebar(330);

	await open(at.planned);
	await ui('open-panel', { panel: 'artifacts' });
	await shoot('window');

	await click('::-p-xpath(//aside//button[contains(., "1/3")])');
	await shoot('workflow', 'aside');

	await open(at.approval);
	await preset('Focus');
	await unfold();
	await shoot('approval');
	await open(at.question);
	await shoot('question');
	await preset('Default');

	await open('artifact:eng-482/03-plan-billing.md');
	await l8.act('artifact:eng-482/03-plan-billing.md', 'add-comment', { body: 'Daily is enough for the first version.', quote: 'The rollup runs hourly and is safe to run twice.', line: 25, lineEnd: 25 });
	await shoot('artifact');

	await l8.act(at.fix, 'add-comment', { path: 'internal/billing/invoice.go', line: 28, side: 'new', quote: 'func roundHalfEven(amount float64) float64 {', body: 'Move this next to the tax rounding so both share it.' });
	await open(at.fix);
	await preset('Review');
	await ui('open-panel', { panel: 'changes' });
	await shoot('changes');

	await preset('Default');
	await open(at.fixed);
	await closeTabs('Artifacts', 'Files');
	await ui('open-panel', { panel: 'pr' });
	await shoot('pr');

	await page.keyboard.down('Meta');
	await page.keyboard.press('KeyK');
	await page.keyboard.up('Meta');
	await sleep(400);
	await page.keyboard.type('workflow');
	await shoot('palette');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');

	await l8.act(at.fix, 'open-terminal');
	await sleep(1500);
	await page.keyboard.type('git log --stat -1\n');
	await shoot('terminal');

	await page.goto('about:blank');
	await load();
	await open('project:billing-api', 300);
	await page.keyboard.down('Meta');
	await page.keyboard.press('KeyN');
	await page.keyboard.up('Meta');
	await sleep(800);
	await page.keyboard.type('Email customers a receipt when an invoice is paid');
	await click('::-p-xpath(//button[contains(., "Workflow:")])');
	await shoot('new-task');
	await page.keyboard.press('Escape');

	await ui('open-panel', { panel: 'workflows' });
	await sleep(600);
	await click('::-p-xpath(//button[contains(., "feature") and not(contains(., "product"))])').catch(() => {});
	await shoot('workflow-editor');

	await page.goto('about:blank');
	await l8.act('ui:marketplace', 'add-source', { source: marketplace });
	await l8.act('ui:marketplace', 'install', { source: marketplace, id: '988198b3-0965-4512-b176-2e6cbe8f9357' });
	install('review-queue', 'mission-control');
	await l8.act('ui:settings', 'set-status-bar', { left: ['review-queue:count', 'hints'], right: ['usage', 'sessions', 'connection'] });
	await load();
	await open(at.fixed);
	await preset('Default');
	await closeTabs('Artifacts', 'Changes', 'Files');
	await ui('open-panel', { panel: 'review-queue' });
	await shoot('custom-panel');

	await settings('Plugins');
	await shoot('plugins', '[role="dialog"]');
	await settings('Connections');
	await shoot('connections', '[role="dialog"]');
	await settings('Status bar');
	await shoot('status-bar', '[role="dialog"]');
	await settings('Keyboard shortcuts');
	await shoot('settings', '[role="dialog"]');
	await page.keyboard.press('Escape');

	await preset('Focus');
	await ui('open-panel', { panel: 'task-board', position: 'center' });
	await sleep(1500);
	await shoot('task-board');

	await preset('Focus');
	await l8.act('ui:theme', 'set', { theme: 'ocean' });
	await ui('open-panel', { panel: 'mission-control' });
	await click('button[title="Hide the sidebar"]');
	await sleep(1000);
	await shoot('mission-control');

	await l8.act('ui:theme', 'set', { theme: 'ember' });
	await open(at.planned);
	await preset('Default');
	await closeTabs('Artifacts', 'Changes', 'Files');
	await ui('open-panel', { panel: 'theme' });
	await shoot('theme');

	await l8.act('ui:theme', 'set', { theme: 'layer8', mode: 'light' });
	await open(at.fix);
	await preset('Wide diff');
	await shoot('light');

	await l8.act('ui:theme', 'set', { theme: 'graphite', mode: 'dark' });
	await open(at.fixed);
	await preset('Focus');
	await open(at.planned);
	await page.mouse.click(230, 22, { button: 'right' });
	await click('::-p-xpath(//*[@role="menuitem"][contains(., "Split right")])');
	await sleep(800);
	await shoot('layouts');

	if (process.env.SHOTS_KEEP) {
		console.log(JSON.stringify({ at, url: `http://localhost:5173/?url=${l8.url}&token=${l8.token}` }));
		await new Promise(() => {});
	}
} finally {
	await browser.close();
	vite.kill();
	l8.stop();
}
