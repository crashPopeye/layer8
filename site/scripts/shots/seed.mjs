import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startGitHub } from './github.mjs';

const here = import.meta.dirname;
const repo = join(here, '../../..');
const root = '/tmp/layer8-shots';
const user = join(root, 'sam');
const home = join(user, '.layer8');
const port = 7990;
const url = `http://127.0.0.1:${port}`;
const identity = { GIT_AUTHOR_NAME: 'Sam Rivera', GIT_AUTHOR_EMAIL: 'sam@acme.example', GIT_COMMITTER_NAME: 'Sam Rivera', GIT_COMMITTER_EMAIL: 'sam@acme.example', GIT_CONFIG_GLOBAL: '/dev/null' };

/** The demo's own connection id, so it never touches the grant a real linear plugin keeps in the keychain. */
export const demoLinear = '00000000-0000-4000-8000-000000000482';
const linear = {
	source: 'crashPopeye/layer8-plugins', version: '1.3.1', name: 'linear',
	connection: { title: 'Linear', api: 'https://api.linear.app', oauth: { clientId: 'demo', authorizeUrl: 'https://linear.app/oauth/authorize', tokenUrl: 'https://api.linear.app/oauth/token' } },
};

const git = (dir, ...args) => execFileSync('/usr/bin/git', ['-C', dir, ...args], { env: { ...process.env, ...identity }, stdio: 'pipe' });

function write(dir, files) {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
}

const invoice = (round) => `package billing

import "math"

// Line is one priced item on an invoice.
type Line struct {
	Name     string
	Quantity int
	Price    float64
}

// Invoice is what a customer owes for a month.
type Invoice struct {
	Customer string
	Lines    []Line
}

// Total returns the sum of every line, rounded to the cent.
func (i Invoice) Total() float64 {
	total := 0.0
	for _, line := range i.Lines {
		total += float64(line.Quantity) * line.Price
	}
${round}`;

const before = invoice('\treturn math.Round(total*100) / 100\n}\n');
const after = invoice(`	return roundHalfEven(total)
}

// roundHalfEven rounds to the cent, sending ties to the even neighbour.
func roundHalfEven(amount float64) float64 {
	return math.RoundToEven(amount*100) / 100
}
`);
const roundingTest = `package billing

import "testing"

func TestTotalRoundsHalfEven(t *testing.T) {
	for _, c := range []struct{ price, want float64 }{
		{10.125, 10.12},
		{10.135, 10.14},
		{10.145, 10.14},
	} {
		got := Invoice{Lines: []Line{{Quantity: 1, Price: c.price}}}.Total()
		if got != c.want {
			t.Errorf("Total(%v) = %v, want %v", c.price, got, c.want)
		}
	}
}
`;

const repos = {
	'acme-web': {
		'package.json': '{ "name": "acme-web" }\n',
		'src/auth/callback.ts': "export function callback(params: URLSearchParams) {\n  return redirect('/dashboard');\n}\n",
		'src/styles/tokens.css': ':root { --bg: #fff; }\n',
		'e2e/login.spec.ts': "test('logs in', async () => {});\n",
	},
	'billing-api': {
		'README.md': '# billing-api\n\nInvoices and usage for Acme.\n',
		'go.mod': 'module github.com/acme/billing-api\n\ngo 1.26\n',
		'internal/billing/invoice.go': before,
		'internal/billing/meter.go': 'package billing\n\n// Meter counts what a customer used.\ntype Meter interface {\n\tRecord(customer string, units int) error\n}\n',
		'internal/api/routes.go': 'package api\n\nfunc (s *Server) routes(r Router) {\n\tr.Post("/v1/invoices", s.createInvoice)\n}\n',
	},
	handbook: { 'docs/index.md': '# Handbook\n' },
};

const artifacts = {
	'01-ticket.md': '# ENG-482 Usage-based billing\n\nBill customers for what they use instead of by seat.\n',
	'02-research-billing.md': '# How billing works today\n\nInvoices are built once a month from the seat count in `internal/billing/invoice.go:18`.\n',
	'03-plan-billing.md': `# Usage-based billing

Record every billable event once, roll events up per month, and bill from the rollup.

\`\`\`mermaid
flowchart LR
  A[POST /v1/usage] --> B[(usage_events)]
  B --> C[monthly rollup]
  C --> D[invoice]
\`\`\`

## Pull requests

| PR | What it adds | Stacked on |
|---|---|---|
| \`pr1-schema\` | the \`usage_events\` table and its store | \`eng-482\` |
| \`pr2-api\` | \`POST /v1/usage\` and the monthly rollup | \`pr1-schema\` |
| \`pr3-ui\` | usage on the billing page | \`pr2-api\` |

## Decisions

- An event carries an idempotency key, so a client can safely retry.
- The rollup runs hourly and is safe to run twice.
- Seat-based customers keep their plan until they switch.
`,
	'04-mockup-usage.html': '<h1>Usage this month</h1>\n',
};

function makeRepos() {
	for (const [name, files] of Object.entries(repos)) {
		const dir = join(user, 'code', name);
		const bare = join(root, 'remotes', `${name}.git`);
		mkdirSync(dir, { recursive: true });
		execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
		git(dir, 'init', '-q', '-b', 'main');
		git(dir, 'config', `url.${bare}.insteadOf`, `https://github.com/acme/${name}.git`);
		git(dir, 'remote', 'add', 'origin', `https://github.com/acme/${name}.git`);
		write(dir, files);
		git(dir, 'add', '.');
		git(dir, 'commit', '-qm', 'Initial commit');
		git(dir, 'push', '-q', 'origin', 'main');
	}
}

async function startDaemon() {
	const bin = join(root, 'layer8d');
	const version = git(repo, 'describe', '--tags', '--abbrev=0').toString().trim().replace('v', '');
	execFileSync('go', ['build', '-ldflags', `-X main.version=${version}`, '-o', bin, './cmd/layer8d'], { cwd: repo, stdio: 'inherit' });
	mkdirSync(home, { recursive: true });
	mkdirSync(join(user, 'bin'));
	symlinkSync(process.execPath, join(user, 'bin/node'));
	writeFileSync(join(home, 'config.json'), JSON.stringify({ addr: `127.0.0.1:${port}`, githubApi: `http://127.0.0.1:${port + 1}`, githubToken: 'demo', maxSessions: 12 }));
	writeFileSync(join(home, 'ui.json'), JSON.stringify({ settings: { defaults: { model: 'opus', effort: 'high' }, installed: { [demoLinear]: linear } } }));
	chmodSync(join(here, 'bin/claude'), 0o755);
	chmodSync(join(here, 'bin/shell'), 0o755);
	const log = openSync(join(root, 'daemon.log'), 'w');
	const daemon = spawn(bin, ['serve'], {
		stdio: ['ignore', log, log],
		env: { ...identity, HOME: user, LAYER8_HOME: home, SHELL: join(here, 'bin/shell'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', USER: 'sam', LANG: 'en_US.UTF-8', TMPDIR: root },
	});
	for (let i = 0; i < 100; i++) {
		if (await fetch(`${url}/api/version`).then((r) => r.ok, () => false)) return daemon;
		await sleep(100);
	}
	throw new Error(`the daemon did not start, see ${root}/daemon.log`);
}

/** Starts a throwaway layer8 with scripted agents and a fake GitHub, and returns how to reach and stop it. */
export async function start() {
	rmSync(root, { recursive: true, force: true });
	mkdirSync(root, { recursive: true });
	makeRepos();
	const github = await startGitHub(port + 1);
	const daemon = await startDaemon();
	const token = readFileSync(join(home, 'token'), 'utf8').trim();
	const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

	const act = async (target, action, args = {}) => {
		const response = await fetch(`${url}/api/do`, { method: 'POST', headers, body: JSON.stringify({ ops: [{ target, action, args }] }) });
		const [result] = (await response.json()).results;
		if (!result.ok) throw new Error(`${target} ${action}: ${result.message}`);
		return result;
	};
	const get = async (addr, depth = 1) => (await fetch(`${url}/api/node?addr=${addr}&depth=${depth}`, { headers })).json();
	const until = async (what, ready) => {
		for (let i = 0; i < 150; i++) {
			if (await ready()) return;
			await sleep(100);
		}
		throw new Error(`timed out waiting for ${what}`);
	};
	const settled = (session) => until(session, async () => ['idle', 'waiting'].includes((await get(session, 0)).fields.status));

	return {
		url, token, act, get, until, settled, user, home,
		stop() {
			daemon.kill('SIGINT');
			github.close();
		},
	};
}

/** Adds the demo projects to an empty layer8. */
export async function addProjects(l8) {
	for (const name of Object.keys(repos)) await l8.act('app', 'add-project', { path: join(l8.user, 'code', name) });
}

/** Fills layer8 with the demo tasks: a feature on autopilot in stacked sub-tasks, a fix in review, and sessions that wait for an answer. Returns the addresses the shots open. */
export async function addTasks(l8) {
	const { act, get, settled } = l8;
	const task = async (project, title, slug, stage) => {
		await act(`project:${project}`, 'create-task', { title, slug, branch: slug });
		if (stage) await act(`task:${slug}`, 'set-stage', { stage });
		return `task:${slug}`;
	};
	const session = async (target, prompt, options = {}) => {
		const { addr } = await act(target, 'start-session', { skill: 'layer8:implement', title: 'implement', model: 'opus', effort: 'high', prompt, ...options });
		return addr;
	};
	const worktree = async (addr) => (await get(addr, 0)).fields.worktree;
	const commit = async (addr, files, message) => {
		write(await worktree(addr), files);
		await act(addr, 'commit', { message });
		await act(addr, 'push');
	};

	const guide = await task('handbook', 'Write the rate limit guide', 'rate-limit-guide', 'Done');
	await settled(await session(guide, 'Write a guide to our rate limits'));
	await commit(guide, { 'docs/rate-limits.md': '# Rate limits\n' }, 'docs: add the rate limit guide');
	await act(guide, 'refresh-pr');

	const search = await task('acme-web', 'Speed up the search index', 'search-index', 'In review');
	await settled(await session(search, 'Search is slow on large catalogues'));
	await commit(search, { 'src/search/index.ts': 'export const rebuild = async () => {};\n' }, 'perf(search): rebuild the index in the background');
	await act(search, 'refresh-pr');

	const dark = await task('acme-web', 'Dark mode on the settings page', 'settings-dark-mode', 'In progress');
	const question = await session(dark, 'Add dark mode to the settings page');
	await settled(question);

	const oauth = await task('acme-web', 'Keep ?next= after an OAuth login', 'oauth-next', 'In progress');
	const approval = await session(oauth, 'After an OAuth login people land on the dashboard instead of the page they came from');
	await settled(approval);

	const fix = await task('billing-api', 'Fix invoice rounding', 'fix-invoice-rounding', 'In review');
	const fixed = await session(fix, 'Invoice totals should round half-even, not half-up');
	await settled(fixed);
	await commit(fix, { 'internal/billing/invoice.go': after, 'internal/billing/invoice_test.go': roundingTest }, 'fix(billing): round invoice totals half-even');
	await act(fix, 'refresh-pr');

	const feature = await task('billing-api', 'Usage-based billing', 'eng-482', 'In progress');
	await act(feature, 'set-link', { url: 'https://linear.app/acme/issue/ENG-482', label: 'ENG-482' });
	write((await get(feature, 0)).fields.artifacts, artifacts);
	const step = async (addr) => {
		const { progress } = (await get(addr, 0)).fields.workflow;
		const running = Object.values(progress).find((p) => p.state === 'running');
		await settled(`session:${running.session}`);
		await act(addr, 'advance');
	};
	await act(feature, 'run-workflow', { workflow: 'feature', autopilot: true });
	await step(feature);
	const planned = `session:${Object.values((await get(feature, 0)).fields.workflow.progress)[0].session}`;
	await settled(planned);
	await act(feature, 'create-subtask', { name: 'pr1-schema' });
	await act(feature, 'create-subtask', { name: 'pr2-api', base: 'pr1-schema' });
	await act(feature, 'create-subtask', { name: 'pr3-ui', base: 'pr2-api' });
	await act(feature, 'advance');
	const [schema, api] = [`${feature}/pr1-schema`, `${feature}/pr2-api`];
	await commit(schema, { 'internal/billing/usage.go': 'package billing\n\n// Event is one billable thing a customer did.\ntype Event struct {\n\tKey, Customer string\n\tUnits         int\n}\n' }, 'feat(billing): store usage events');
	await act(schema, 'refresh-pr');
	await step(schema);
	await commit(api, { 'internal/api/usage.go': 'package api\n\nfunc (s *Server) recordUsage(w Writer, r *Request) {}\n' }, 'feat(api): record usage');
	await act(api, 'refresh-pr');
	await act(schema, 'set-stage', { stage: 'Done' });
	await act(api, 'set-stage', { stage: 'In progress' });

	return { feature, schema, api, fix, oauth, dark, search, guide, fixed, approval, question, planned };
}
