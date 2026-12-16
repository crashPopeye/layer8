/** What the fake agent says: one scripted turn per task worktree and skill. A step is text, or [tool, input, result]; a tool without a result keeps running, or asks when the turn ends on it. */

const done = (ms, context, cost, steps) => ({ ends: 'done', ms, context, cost, steps });

const turns = {
	'eng-482 research': done(252000, 61000, 0.84, [
		['Bash', { command: 'rg -n "invoice" internal --files-with-matches', description: 'Find the billing code' }, 'internal/billing/invoice.go\ninternal/billing/meter.go'],
		['Read', { file_path: 'internal/billing/invoice.go' }, '…'],
		['Write', { file_path: '02-research-billing.md', content: '# How billing works today\n' }, 'ok'],
		'I wrote `02-research-billing.md`. Invoices are built once a month from the seat count in `internal/billing/invoice.go`; nothing records usage yet. The meter only exists as an interface, with no store behind it.',
	]),
	'eng-482 plan': done(184000, 74000, 0.61, [
		['Read', { file_path: '02-research-billing.md' }, '…'],
		['Write', { file_path: '03-plan-billing.md', content: '# Usage-based billing\n' }, 'ok'],
		['mcp__layer8__do', { ops: [{ target: 'here', action: 'create-subtask', args: { name: 'pr1-schema' } }, { target: 'here', action: 'create-subtask', args: { name: 'pr2-api', base: 'pr1-schema' } }, { target: 'here', action: 'create-subtask', args: { name: 'pr3-ui', base: 'pr2-api' } }] }, 'ok'],
		'The plan is in `03-plan-billing.md`. I split it into three pull requests, each stacked on the one before:\n\n| PR | What it adds | Size |\n|---|---|---|\n| `pr1-schema` | the `usage_events` table and its store | +180 |\n| `pr2-api` | `POST /v1/usage` and the monthly rollup | +240 |\n| `pr3-ui` | usage on the billing page | +160 |\n\nAutopilot starts `implement` in each one, in that order.',
	]),
	'eng-482--pr1-schema implement': done(412000, 88000, 1.32, [
		['Write', { file_path: 'internal/billing/usage.go', content: 'package billing\n' }, 'ok'],
		['Bash', { command: 'go test ./internal/billing/...', description: 'Run the billing tests' }, 'ok  	internal/billing	0.41s'],
		'The `usage_events` table, its migration and the store are in, with tests for the idempotency key. Committed as `feat(billing): store usage events`.',
	]),
	'eng-482--pr2-api implement': {
		ends: 'running', context: 96000, cost: 0.9,
		steps: [
			'`pr1-schema` gives me the store, so this pull request only needs the endpoint and the rollup. I start with the handler.',
			['Read', { file_path: 'internal/billing/usage.go' }, '…'],
			['Edit', { file_path: 'internal/api/routes.go', old_string: '\tr.Post("/v1/invoices", s.createInvoice)', new_string: '\tr.Post("/v1/invoices", s.createInvoice)\n\tr.Post("/v1/usage", s.recordUsage)' }, 'ok'],
			['Bash', { command: 'go test ./internal/api/... ./internal/billing/...', description: 'Run the API and billing tests' }],
		],
	},
	'fix-invoice-rounding implement': done(148000, 42000, 0.38, [
		['Bash', { command: 'rg -n "math.Round" internal/billing', description: 'Find where totals are rounded' }, 'internal/billing/invoice.go:24'],
		['Read', { file_path: 'internal/billing/invoice.go' }, '…'],
		['Edit', { file_path: 'internal/billing/invoice.go', old_string: '\treturn math.Round(total*100) / 100', new_string: '\treturn roundHalfEven(total)' }, 'ok'],
		['Bash', { command: 'go test ./internal/billing/...', description: 'Run the billing tests' }, 'ok  	internal/billing	0.38s'],
		'Invoice totals now round **half-even**, so `10.125` becomes `10.12` and `10.135` becomes `10.14`.\n\n- `roundHalfEven` lives next to `Total` in `internal/billing/invoice.go`\n- a table test covers the three cases from the ticket\n- `go test ./internal/billing/...` passes\n\nCommitted as `fix(billing): round invoice totals half-even`.',
	]),
	'oauth-next implement': {
		ends: 'asks', context: 38000, cost: 0.22, about: 'Run the end-to-end login test',
		steps: [
			['Read', { file_path: 'src/auth/callback.ts' }, '…'],
			['Edit', { file_path: 'src/auth/callback.ts', old_string: "  return redirect('/dashboard');", new_string: "  const next = safeNext(params.get('next'));\n  return redirect(next ?? '/dashboard');" }, 'ok'],
			'The callback keeps `?next=` now, and `safeNext` refuses anything that is not a path on our own domain. I want to run the login flow end to end before I commit.',
			['Bash', { command: 'npx playwright test e2e/login.spec.ts', description: 'Run the end-to-end login test' }],
		],
	},
	'settings-dark-mode implement': {
		ends: 'asks', context: 31000, cost: 0.17,
		steps: [
			['Bash', { command: 'rg -n "prefers-color-scheme|data-theme" src', description: 'Find how themes are applied' }, 'src/styles/tokens.css:3'],
			'The tokens already have a dark set, so the work is in how people choose it. One thing is yours to decide.',
			['AskUserQuestion', {
				questions: [{
					header: 'Theme', multiSelect: false, question: 'How should people pick dark mode on the settings page?',
					options: [
						{ label: 'Light, dark or system (Recommended)', description: 'Three choices; new accounts follow the system' },
						{ label: 'A single switch', description: 'Simpler, but it ignores the system setting' },
						{ label: 'Always follow the system', description: 'No control on the page at all' },
					],
				}],
			}],
		],
	},
	'search-index implement': done(331000, 69000, 0.95, ['The index is rebuilt in the background and swapped in when it is ready. Search p95 went from 840 ms to 120 ms on the sample catalogue.']),
	'rate-limit-guide implement': done(96000, 27000, 0.14, ['The guide is in `docs/rate-limits.md`, with one example per language. I linked it from the API index.']),
};

const fallback = done(21000, 18000, 0.04, ['Done.']);

/** The turn to play for a message sent in a task's worktree. */
export function turnFor(task, text) {
	const skill = text.match(/^\/(?:layer8:)?([a-z-]+)/)?.[1] ?? 'implement';
	return turns[`${task} ${skill}`] ?? fallback;
}

/** A short title for a task's first prompt. */
export const title = (prompt) => prompt.trim().split('\n').at(-1).slice(0, 40);
