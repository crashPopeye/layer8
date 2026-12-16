import { createServer } from 'node:http';

const check = (name, conclusion) => ({
	__typename: 'CheckRun', name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion: conclusion ?? '', detailsUrl: 'https://github.com/acme', databaseId: name.length, checkSuite: { app: { slug: 'github-actions' } },
});
const passed = ['lint', 'unit', 'integration'].map((name) => check(name, 'SUCCESS'));
const thread = (path, line, login, body) => ({ isResolved: false, isOutdated: false, path, line, comments: { totalCount: 1, nodes: [{ author: { login }, body, url: 'https://github.com/acme' }] } });

/** Pull requests by head branch. */
const pulls = {
	'eng-482-pr1-schema': { number: 131, state: 'MERGED', base: 'eng-482', checks: passed },
	'eng-482-pr2-api': { number: 132, state: 'OPEN', base: 'eng-482-pr1-schema', checks: [check('lint', 'SUCCESS'), check('unit', 'SUCCESS'), check('integration')] },
	'fix-invoice-rounding': {
		number: 128, state: 'OPEN', base: 'main', checks: [check('lint', 'SUCCESS'), check('unit', 'SUCCESS'), check('integration', 'FAILURE')],
		threads: [thread('internal/billing/invoice.go', 24, 'priya', 'Can this share the rounding helper the tax code uses?')],
	},
	'search-index': { number: 87, state: 'OPEN', base: 'main', checks: passed },
	'rate-limit-guide': { number: 41, state: 'MERGED', base: 'main', checks: passed },
};

const log = ['=== RUN   TestInvoiceExport', '    export_test.go:31: total = 10.13, want 10.12', '--- FAIL: TestInvoiceExport (0.02s)', 'FAIL', '##[error]Process completed with exit code 1.'].join('\n');

/** Starts a fake GitHub API that answers for the demo pull requests. */
export function startGitHub(port) {
	const server = createServer(async (req, res) => {
		let body = '';
		for await (const chunk of req) body += chunk;
		const url = new URL(req.url, 'http://localhost');
		if (url.pathname.endsWith('/logs')) return res.end(log);
		res.setHeader('Content-Type', 'application/json');
		if (url.pathname.endsWith('/pulls')) {
			const pull = pulls[url.searchParams.get('head')?.split(':')[1]];
			return res.end(JSON.stringify(pull ? [{ number: pull.number, state: pull.state === 'OPEN' ? 'open' : 'closed' }] : []));
		}
		if (url.pathname === '/graphql') {
			const { owner, name, number } = JSON.parse(body).variables;
			const pull = Object.values(pulls).find((p) => p.number === number);
			const pullRequest = {
				number, url: `https://github.com/${owner}/${name}/pull/${number}`, state: pull.state, isDraft: false, baseRefName: pull.base, mergeable: 'MERGEABLE', reviewDecision: pull.threads ? 'CHANGES_REQUESTED' : 'APPROVED',
				reviewThreads: { nodes: pull.threads ?? [] }, commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: pull.checks } } } }] },
			};
			return res.end(JSON.stringify({ data: { repository: { pullRequest } } }));
		}
		if (url.pathname === '/user') return res.end(JSON.stringify({ login: 'sam-rivera' }));
		res.statusCode = 404;
		res.end('{}');
	});
	return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
