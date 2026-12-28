import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { branchDiffSize, worktreeDiffSize } from './diff-size.ts';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.ts';
import { aggregate, estimateCost, main, parseRunMetrics, RunMetricsError } from './run-metrics.ts';
import * as blockModule from './run-metrics-block.ts';
import { renderMetricsSection, renderUnavailableSection } from './run-metrics-section.ts';
import {
	agentsOf,
	collectRunEvents,
	costsOfRun,
	modelAliasOf,
	renderTokensTable,
	roleModelGroupsOf,
	summarizeCollectedRun,
	summarizeTokens,
} from './run-metrics-tokens.ts';

const { buildRunMetricsBlock, parseMetricsFile, renderRunMetricsComment } = blockModule;

process.chdir(createProjectWithoutCore());
after(disposeFixtureProjects);

const phaseNames = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];

const minute = 60_000;

const startOfRuns = Date.parse('2026-11-01T10:00:00.000Z');

function span(minutes) {
	return { start: new Date(startOfRuns).toISOString(), end: new Date(startOfRuns + minutes * minute).toISOString() };
}

function runOf({ lane = 'change', size = 'M', resumed = false, phases = {} } = {}) {
	return {
		v: 1,
		issue: 'EVAL-1234',
		change: lane === 'change' ? 'some-change' : 'none',
		lane,
		size,
		environments: ['backend'],
		context: 'interactive',
		resumed,
		verdict: 'APPROVED',
		phases: Object.fromEntries(phaseNames.map((name) => [name, name in phases ? phases[name] : null])),
		counts: {
			implementerBatches: 2,
			testWriterBatches: 2,
			reviewRounds: 1,
			fixRounds: 0,
			verificationFailures: 0,
			decisions: 1,
			doubts: 0,
			followUps: 0,
			replan: false,
		},
	};
}

function roundOf(n, kind, minutes, { resumed = false, end = true, critical = 0, warning = 0, confirmedCritical = 0 } = {}) {
	const { start, end: finish } = span(minutes);
	return { n, kind, start, end: end ? finish : null, resumed, critical, warning, confirmedCritical };
}

function v2RunOf({ rounds = [], approvals = { count: 0, waitMinutes: 0 }, ciFixRounds = 0, ...options } = {}) {
	return { ...runOf(options), v: 2, rounds, approvals, quality: { ciFixRounds, postMerge: null } };
}

function withoutStalledCell(row) {
	return row === undefined ? undefined : [row[0], row[1], ...row.slice(-2)];
}

function bodyWith(comment) {
	return [
		'**Sesión de Claude:** https://claude.ai/code/session_x',
		'',
		'## Resumen',
		'Texto.',
		'',
		'## Métricas',
		'| Fase | Duración |',
		'|------|----------|',
		'| plan | 12 min |',
		comment,
		'',
	].join('\n');
}

describe('parseRunMetrics', () => {
	test('should return the metrics object when the body carries a run-metrics comment', () => {
		const run = runOf({ resumed: true, phases: { plan: span(12), ci: { start: span(0).start, end: null } } });

		assert.deepEqual(parseRunMetrics(bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`)), run);
	});

	test('should return null when the body carries no run-metrics comment', () => {
		assert.equal(parseRunMetrics(bodyWith('<!-- some other comment -->')), null);
	});

	test('should return null when the body is empty or null', () => {
		assert.equal(parseRunMetrics(''), null);
		assert.equal(parseRunMetrics(null), null);
	});

	test('should throw a RunMetricsError when the run-metrics JSON does not parse', () => {
		assert.throws(() => parseRunMetrics(bodyWith('<!-- run-metrics {"v":1,"issue": -->')), RunMetricsError);
	});

	test('should return the stored metrics object of an older pull request body unchanged when the schema version is 2', () => {
		const run = v2RunOf({
			phases: { plan: span(12) },
			rounds: [roundOf(1, 'first', 30, { critical: 2, warning: 3, confirmedCritical: 1 }), roundOf(2, 'fix', 10, { resumed: true, end: false })],
			approvals: { count: 1, waitMinutes: 10 },
			ciFixRounds: 1,
		});
		const body = bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`);

		assert.doesNotThrow(() => parseRunMetrics(body), 'a v2 run is rejected');
		assert.deepEqual(parseRunMetrics(body), run);
	});

	test('should parse a v2 run that carries unknown extra keys', () => {
		const run = { ...v2RunOf({ rounds: [] }), futureField: { x: 1 } };
		const body = bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`);

		assert.doesNotThrow(() => parseRunMetrics(body), 'a v2 run with an unknown key is rejected');
		assert.equal(parseRunMetrics(body).v, 2);
	});

	test('should throw a RunMetricsError when the schema version is neither 1, 2, 3, 4 nor 5', () => {
		for (const v of [6, 0]) {
			const run = { ...runOf(), v };
			assert.throws(() => parseRunMetrics(bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`)), RunMetricsError, `v ${v} is accepted`);
		}
	});

	test('should throw a RunMetricsError when the schema version is missing', () => {
		const { v, ...unversioned } = runOf();

		assert.equal(v, 1);
		assert.throws(() => parseRunMetrics(bodyWith(`<!-- run-metrics ${JSON.stringify(unversioned)} -->`)), RunMetricsError);
	});

	test('should return the last block when the body quotes an example run-metrics comment before the real one', () => {
		const run = runOf({ phases: { plan: span(12) } });
		const body = `El orchestrator escribe \`<!-- run-metrics {"v":1,…} -->\` en el PR.\n${bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`)}`;

		assert.deepEqual(parseRunMetrics(body), run);
	});

	test('should return the last block when the body carries two valid run-metrics comments', () => {
		const earlier = runOf({ size: 'S' });
		const later = runOf({ size: 'L' });
		const body = `<!-- run-metrics ${JSON.stringify(earlier)} -->\n${bodyWith(`<!-- run-metrics ${JSON.stringify(later)} -->`)}`;

		assert.deepEqual(parseRunMetrics(body), later);
	});

	test('should throw a RunMetricsError when the last run-metrics comment does not parse after a valid one', () => {
		const body = `<!-- run-metrics ${JSON.stringify(runOf())} -->\n${bodyWith('<!-- run-metrics {"v":1,"issue": -->')}`;

		assert.throws(() => parseRunMetrics(body), RunMetricsError);
	});
});

function approvalLine(event, id, at, { session = 'session-1', command = 'git reset --hard', rule = 'git-reset-hard' } = {}) {
	const record = event === 'ask' ? { event, id, session, command, rule, at } : { event, id, session, command, at };
	return JSON.stringify(record);
}

const groupHeading = /^## (total|lane |size )/;

function groupSectionsOf(stdout) {
	return stdout.split(/\n(?=#+ )/).filter((section) => groupHeading.test(section));
}

function metricsBody(run) {
	return bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`);
}

function noWorkflowRuns() {
	return [];
}

function runMain(argv, fetchPullRequests, { fetchWorkflowRuns = noWorkflowRuns } = {}) {
	const stdout = [];
	const stderr = [];
	const code = main(argv, {
		fetchPullRequests,
		fetchWorkflowRuns,
		stdout: { write: (chunk) => stdout.push(String(chunk)) },
		stderr: { write: (chunk) => stderr.push(String(chunk)) },
	});
	return { code, stdout: stdout.join(''), stderr: stderr.join('') };
}

function unreachableFetch() {
	throw new Error('fetchPullRequests must not be called');
}

describe('main', () => {
	const validRun = runOf({ lane: 'change', size: 'M', phases: { plan: span(12) } });

	test('should aggregate the valid PR, skip the PR with no metrics silently, report the PR whose JSON does not parse and exit 0', () => {
		const pullRequests = [
			{ number: 101, body: metricsBody(validRun) },
			{ number: 102, body: bodyWith('<!-- some other comment -->') },
			{ number: 103, body: bodyWith('<!-- run-metrics {"v":1,"issue": -->') },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate([validRun]));
		assert.match(stderr, /^run-metrics: skipped PR #103: /m);
		assert.doesNotMatch(stderr, /#101|#102/);
		assert.equal(stderr.split('\n').filter((line) => line !== '').length, 1);
	});

	test('should skip a PR whose body is null silently', () => {
		const { code, stdout, stderr } = runMain(['--json'], () => [{ number: 7, body: null }]);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate([]));
		assert.equal(stderr, '');
	});

	test('should report and skip a PR whose schema version is unknown and exit 0', () => {
		const pullRequests = [
			{ number: 201, body: metricsBody({ ...validRun, v: 6 }) },
			{ number: 202, body: metricsBody(validRun) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate([validRun]));
		assert.match(stderr, /^run-metrics: skipped PR #201: .*schema version 6/m);
		assert.doesNotMatch(stderr, /#202/);
	});

	test('should aggregate a v1 PR and a v2 PR together without reporting either', () => {
		const newRun = v2RunOf({
			phases: { plan: span(20) },
			rounds: [roundOf(1, 'first', 30, { critical: 1 })],
			approvals: { count: 1, waitMinutes: 10 },
		});
		const pullRequests = [
			{ number: 301, body: metricsBody(validRun) },
			{ number: 302, body: metricsBody(newRun) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		assert.equal(stderr, '');
		const summary = JSON.parse(stdout);
		assert.deepEqual(summary, aggregate([validRun, newRun]));
		assert.equal(summary.total.runs, 2);
	});

	test('should print the aggregate object as JSON when --json is passed', () => {
		const runs = [validRun, runOf({ lane: 'small-product', size: null, resumed: true, phases: { plan: span(20), ci: span(5) } })];

		const { code, stdout } = runMain(['--json'], () => runs.map((run, index) => ({ number: index + 1, body: metricsBody(run) })));

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate(runs));
	});

	test('should print the total table alone when no PR carries metrics', () => {
		const { code, stdout } = runMain([], () => []);

		assert.equal(code, 0);
		assert.deepEqual(
			stdout.split('\n').filter((line) => groupHeading.test(line)),
			['## total — 0 runs'],
		);
	});

	test('should return 2 with the usage on stderr and never read the PRs when an argument is unknown', () => {
		for (const argv of [['--csv'], ['--json', 'extra']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /^run-metrics: unknown argument /);
			assert.match(stderr, /usage: node \.agent-factory\/bin\/run-metrics\.mjs \[--json\]/);
		}
	});

	test('should return 1 with the reason on stderr and print nothing when the PRs cannot be read', () => {
		const { code, stdout, stderr } = runMain(['--json'], () => {
			throw new Error('gh: command not found');
		});

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /^run-metrics: could not read the pull requests: gh: command not found$/m);
	});

	function runWithFakeGh(pages, { routes = {}, argv = ['--json'] } = {}) {
		const directory = mkdtempSync(join(tmpdir(), 'run-metrics-gh-'));
		try {
			const callsFile = join(directory, 'calls.jsonl');
			writeFileSync(callsFile, '');
			writeFileSync(
				join(directory, 'gh'),
				[
					`#!${process.execPath}`,
					'const args = process.argv.slice(2);',
					"require('node:fs').appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');",
					"const endpoint = args.find((arg) => arg.startsWith('repos/')) ?? '';",
					"const page = Number(new URLSearchParams(endpoint.split('?')[1] ?? '').get('page'));",
					"const routes = JSON.parse(process.env.FAKE_GH_ROUTES ?? '{}');",
					"process.stdout.write(endpoint in routes ? routes[endpoint] : (JSON.parse(process.env.FAKE_GH_PAGES)[page - 1] ?? ''));",
					'',
				].join('\n'),
				{ mode: 0o755 },
			);

			const result = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.ts'), ...argv], {
				encoding: 'utf8',
				env: {
					...process.env,
					PATH: `${directory}${delimiter}${process.env.PATH}`,
					FAKE_GH_CALLS: callsFile,
					FAKE_GH_PAGES: JSON.stringify(pages),
					FAKE_GH_ROUTES: JSON.stringify(routes),
				},
			});
			const calls = readFileSync(callsFile, 'utf8')
				.split('\n')
				.filter((line) => line !== '')
				.map((line) => JSON.parse(line));
			return { result, calls };
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	}

	const pageOf = (rows) => `${rows.map((row) => JSON.stringify(row)).join('\n\n')}\n`;

	const pageQuery = (endpoint) => new URLSearchParams(endpoint.split('?')[1] ?? '');

	const pullCallsOf = (calls) => calls.filter((args) => String(args[1]).startsWith('repos/{owner}/{repo}/pulls?'));

	test('should read the CI runs of each PR branch and the first job start of each through gh api when no workflow reader is injected', () => {
		const runsEndpoint = 'repos/{owner}/{repo}/actions/runs?branch=feature%2Fx&per_page=100';
		const jobsEndpoint = (id) => `repos/{owner}/{repo}/actions/runs/${id}/jobs?per_page=100`;
		const { result, calls } = runWithFakeGh([pageOf([{ number: 1, head: 'feature/x', body: metricsBody(validRun) }])], {
			argv: [],
			routes: {
				[runsEndpoint]: [
					{ id: 7, name: 'Tests', createdAt: '2026-11-05T10:00:00Z', updatedAt: '2026-11-05T10:20:00Z' },
					{ id: 8, name: 'Lint', createdAt: '2026-11-05T10:00:00Z', updatedAt: '2026-11-05T10:30:00Z' },
				]
					.map((run) => `${JSON.stringify(run)}\n`)
					.join(''),
				[jobsEndpoint(7)]: '{"startedAt":"2026-11-05T10:04:00Z"}\n',
			},
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		const endpoints = calls.map((args) => args[1]);
		assert.ok(endpoints.includes(runsEndpoint), JSON.stringify(endpoints));
		assert.ok(endpoints.includes(jobsEndpoint(7)), JSON.stringify(endpoints));
		assert.equal(endpoints.includes(jobsEndpoint(8)), false, 'the jobs of a workflow other than CI are read');
		assert.deepEqual(withoutStalledCell(tableRows(result.stdout).find((cells) => cells[0] === 'CI')), ['CI', '1', '4.0 min', '16.0 min']);
	});

	test('should report the runs of the Tests workflow in the CI row when no workflow reader is injected', () => {
		const runsEndpoint = 'repos/{owner}/{repo}/actions/runs?branch=feature%2Fy&per_page=100';
		const { result } = runWithFakeGh([pageOf([{ number: 1, head: 'feature/y', body: metricsBody(validRun) }])], {
			argv: [],
			routes: {
				[runsEndpoint]: `${JSON.stringify({ id: 9, name: 'Tests', createdAt: '2026-11-05T11:00:00Z', updatedAt: '2026-11-05T11:32:00Z' })}\n`,
				'repos/{owner}/{repo}/actions/runs/9/jobs?per_page=100': '{"startedAt":"2026-11-05T11:02:00Z"}\n',
			},
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(withoutStalledCell(tableRows(result.stdout).find((cells) => cells[0] === 'CI')), ['CI', '1', '2.0 min', '30.0 min']);
	});

	test('should read no workflow run for a PR without metrics and report no run when gh prints nothing', () => {
		const { result, calls } = runWithFakeGh(
			[
				pageOf([
					{ number: 1, head: 'with-metrics', body: metricsBody(validRun) },
					{ number: 2, head: 'without-metrics', body: null },
				]),
			],
			{ argv: [] },
		);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		const endpoints = calls.map((args) => args[1]);
		assert.ok(endpoints.some((endpoint) => endpoint.includes('branch=with-metrics')));
		assert.equal(
			endpoints.some((endpoint) => endpoint.includes('branch=without-metrics')),
			false,
		);
		assert.deepEqual(withoutStalledCell(tableRows(result.stdout).find((cells) => cells[0] === 'CI')), ['CI', '0', '—', '—']);
	});

	test('should read the repository pull requests through gh api page by page with a jq filter and no --paginate when no reader is injected', () => {
		const otherRun = runOf({ lane: 'small-product', size: null, resumed: true, phases: { plan: span(20), ci: span(5) } });
		const fullPage = [
			{ number: 1, head: 'branch-1', body: metricsBody(validRun) },
			...Array.from({ length: 99 }, (_, index) => ({ number: index + 2, head: `branch-${index + 2}`, body: null })),
		];
		const shortPage = [{ number: 101, head: 'branch-101', body: metricsBody(otherRun) }];

		const { result, calls: allCalls } = runWithFakeGh([
			pageOf(fullPage),
			pageOf(shortPage),
			pageOf([{ number: 999, head: 'branch-999', body: metricsBody(validRun) }]),
		]);
		const calls = pullCallsOf(allCalls);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		assert.deepEqual(JSON.parse(result.stdout), aggregate([validRun, otherRun]));
		assert.equal(calls.length, 2, 'the reader does not stop on the first page with fewer than 100 rows');
		for (const [index, args] of calls.entries()) {
			const [command, endpoint, jqFlag, jqFilter] = args;
			assert.equal(args.length, 4, `call ${index + 1}: ${JSON.stringify(args)}`);
			assert.ok(!args.includes('--paginate'), `call ${index + 1} still uses --paginate`);
			assert.deepEqual([command, jqFlag], ['api', '--jq']);
			assert.equal(jqFilter, '.[] | {number, body, head: .head.ref}');
			assert.match(endpoint, /^repos\/\{owner\}\/\{repo\}\/pulls\?/, 'the reader does not list the repository pull requests');
			const query = pageQuery(endpoint);
			assert.equal(query.get('state'), 'all', 'the reader does not list closed and merged pull requests too');
			assert.equal(query.get('per_page'), '100');
			assert.equal(query.get('page'), String(index + 1), `call ${index + 1} requests the wrong page`);
		}
	});

	test('should request a single page when the first page returns fewer than 100 rows', () => {
		const { result, calls: allCalls } = runWithFakeGh([
			pageOf([{ number: 1, head: 'branch-1', body: metricsBody(validRun) }]),
			pageOf([{ number: 2, head: 'branch-2', body: metricsBody(validRun) }]),
		]);
		const calls = pullCallsOf(allCalls);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout), aggregate([validRun]));
		assert.equal(calls.length, 1);
		assert.equal(pageQuery(calls[0][1]).get('page'), '1');
	});

	test('should request the next page when a page returns exactly 100 rows and stop on an empty page', () => {
		const fullPage = Array.from({ length: 100 }, (_, index) => ({
			number: index + 1,
			head: `branch-${index + 1}`,
			body: index === 0 ? metricsBody(validRun) : null,
		}));

		const { result, calls: allCalls } = runWithFakeGh([pageOf(fullPage), '']);
		const calls = pullCallsOf(allCalls);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout), aggregate([validRun]));
		assert.deepEqual(
			calls.map((args) => pageQuery(args[1]).get('page')),
			['1', '2'],
		);
	});

	test('should report the gh stderr when the failed read carries one', () => {
		const { code, stderr } = runMain([], () => {
			throw Object.assign(new Error('Command failed: gh api'), {
				stderr: Buffer.from('gh: To get started with GitHub CLI, please run: gh auth login\n'),
			});
		});

		assert.equal(code, 1);
		assert.match(stderr, /could not read the pull requests: gh: To get started with GitHub CLI, please run: gh auth login$/m);
		assert.doesNotMatch(stderr, /Command failed/);
	});
});

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.ts');

const opus = 'claude-opus-5-5';

const sonnet = 'claude-sonnet-5';

const tokenColumns = ['entrada', 'salida', 'lectura caché', 'escritura caché', '% caché', 'total'];

function tokenEvent(
	at,
	{ session = 's1', agentId = null, querySource = 'main', model = opus, input = 0, output = 0, cacheRead = 0, cacheCreation = 0 } = {},
) {
	return { timestamp: at, sessionId: session, agentId, querySource, model, input, output, cacheRead, cacheCreation };
}

function sessionLogOf(sessions, agents = []) {
	return [
		...sessions.map((session) => ({ event: 'session', session })),
		...agents.map(({ session, agentId, agentType }) => ({ event: 'agent', session, agentId, agentType })),
	]
		.map((record) => `${JSON.stringify(record)}\n`)
		.join('');
}

function bucket(...[input, output, cacheRead, cacheCreation, cacheRatio]) {
	return { input, output, cacheRead, cacheCreation, cacheRatio };
}

function roleBucket(agents, ...figures) {
	return { ...bucket(...figures), agents };
}

function unmeasuredTokens(reason) {
	return { total: null, byRole: null, byModel: null, unmeasuredReason: reason };
}

function unmeasuredBlockTokens(reason) {
	return { total: null, byRole: null, byModel: null, byRoleModel: null, unmeasuredReason: reason };
}

const roleModelCaption = '**Tokens por rol y modelo**';

const roleModelHeader = '| rol | modelo | agentes | peticiones | tokens | contexto pico | coste |';

const fullModelIds = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

function fullModelIdsIn(text) {
	return fullModelIds.filter((id) => text.includes(id));
}

function captionedTableOf(stdout, captionLine = roleModelCaption) {
	const lines = stdout.split('\n');
	const caption = lines.indexOf(captionLine);
	if (caption === -1) return null;
	const tableStart = lines.findIndex((line, index) => index > caption && line.startsWith('|'));
	if (tableStart === -1) return { caption, header: null, rows: [] };
	const tableEnd = lines.findIndex((line, index) => index > tableStart && !line.startsWith('|'));
	const tableLines = lines.slice(tableStart, tableEnd === -1 ? lines.length : tableEnd);
	return { caption, header: tableLines[0], rows: tableRows(tableLines.slice(1).join('\n')) };
}

function metricsTextOf(milestones) {
	return ['issue EVAL-1234', 'change some-change', 'lane change', 'size M', 'environments harness', 'context interactive', ...milestones, ''].join(
		'\n',
	);
}

const runMetricsText = metricsTextOf([
	'plan start 2026-11-05T08:00:00Z',
	'plan end 2026-11-05T08:10:00Z',
	'implement start 2026-11-05T08:10:00Z',
	'implement end 2026-11-05T08:30:00Z',
	'review start 2026-11-05T08:40:00Z',
	'round 1 first start 2026-11-05T08:41:00Z',
]);

function summarizeRun({ events, sessionLog = sessionLogOf(['s1']), metricsText = runMetricsText, codex = false }) {
	return summarizeTokens({ events, sessionLog, metricsText, codex });
}

function tableRows(table) {
	return table
		.split('\n')
		.filter((line) => line.startsWith('|') && !/^\|(\s*:?-+:?\s*\|)+$/.test(line))
		.map((line) =>
			line
				.split('|')
				.slice(1, -1)
				.map((cell) => cell.trim()),
		);
}

describe('summarizeTokens', () => {
	test('should ignore the events of a session the run did not record when two runs share one events log', () => {
		const result = summarizeRun({
			events: [
				tokenEvent('2026-11-05T08:05:00Z', { session: 's1', input: 100, output: 10 }),
				tokenEvent('2026-11-05T08:06:00Z', { session: 's2', input: 5000, output: 500, cacheRead: 900 }),
			],
		});

		assert.deepEqual(result.total, bucket(100, 10, 0, 0, 0));
		assert.deepEqual(result.byRole, { orchestrator: roleBucket(0, 100, 10, 0, 0, 0) });
		assert.equal(result.unmeasuredReason, null);
	});

	test('should count an event without agentId for the orchestrator whether its query source is main or sdk, and an auxiliary one in its own row', () => {
		const result = summarizeRun({
			events: [
				tokenEvent('2026-11-05T08:01:00Z', { querySource: 'main', input: 100, output: 10, cacheRead: 300, cacheCreation: 100 }),
				tokenEvent('2026-11-05T08:02:00Z', { querySource: 'sdk', input: 50, output: 5, cacheCreation: 50 }),
				tokenEvent('2026-11-05T08:03:00Z', { querySource: 'auxiliary', input: 5, output: 1 }),
			],
		});

		assert.deepEqual(result.byRole, { orchestrator: roleBucket(0, 150, 15, 300, 150, 0.5), auxiliary: roleBucket(0, 5, 1, 0, 0, 0) });
		assert.deepEqual(result.total, bucket(155, 16, 300, 150, 0.496));
	});

	test('should count an agent with a recorded type for that type and an agent without one, or with a type recorded only in another session, for desconocido', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(
				['s1', 's9'],
				[
					{ session: 's1', agentId: 'a1', agentType: 'implementer' },
					{ session: 's9', agentId: 'a3', agentType: 'reviewer-correctness' },
				],
			),
			events: [
				tokenEvent('2026-11-05T08:01:00Z', { agentId: 'a1', input: 200, output: 20, cacheRead: 600, cacheCreation: 200 }),
				tokenEvent('2026-11-05T08:02:00Z', { agentId: 'a2', input: 10, output: 1 }),
				tokenEvent('2026-11-05T08:03:00Z', { agentId: 'a3', input: 20, output: 2 }),
			],
		});

		assert.deepEqual(result.byRole, { implementer: roleBucket(1, 200, 20, 600, 200, 0.6), desconocido: roleBucket(2, 30, 3, 0, 0, 0) });
		assert.deepEqual(result.total, bucket(230, 23, 600, 200, 0.583));
	});

	test('should count one agent once when two of its records carry the same session and agentId, and twice when the sessions differ', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(
				['s1', 's2'],
				[
					{ session: 's1', agentId: 'a1', agentType: 'implementer' },
					{ session: 's2', agentId: 'a1', agentType: 'implementer' },
				],
			),
			events: [
				tokenEvent('2026-11-05T08:01:00Z', { session: 's1', agentId: 'a1', input: 10 }),
				tokenEvent('2026-11-05T08:02:00Z', { session: 's1', agentId: 'a1', input: 10 }),
				tokenEvent('2026-11-05T08:03:00Z', { session: 's2', agentId: 'a1', input: 10 }),
			],
		});

		assert.equal(result.byRole.implementer.agents, 2);
	});

	test('should count the distinct agents of each role and none for the orchestrator and the auxiliary role', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(
				['s1'],
				[
					{ session: 's1', agentId: 'a1', agentType: 'implementer' },
					{ session: 's1', agentId: 'a2', agentType: 'implementer' },
					{ session: 's1', agentId: 'a3', agentType: 'test-writer' },
				],
			),
			events: [
				tokenEvent('2026-11-05T08:01:00Z', { agentId: 'a1', input: 10 }),
				tokenEvent('2026-11-05T08:02:00Z', { agentId: 'a2', input: 10 }),
				tokenEvent('2026-11-05T08:03:00Z', { agentId: 'a2', input: 10 }),
				tokenEvent('2026-11-05T08:04:00Z', { agentId: 'a3', input: 10 }),
				tokenEvent('2026-11-05T08:05:00Z', { input: 10 }),
				tokenEvent('2026-11-05T08:06:00Z', { agentId: 'a1', querySource: 'auxiliary', input: 10 }),
			],
		});

		assert.deepEqual(Object.fromEntries(Object.entries(result.byRole).map(([role, { agents }]) => [role, agents])), {
			implementer: 2,
			'test-writer': 1,
			orchestrator: 0,
			auxiliary: 0,
		});
	});

	test('should expose agentsOf as the number of distinct session and agentId pairs of the given events, auxiliary queries left out', () => {
		const agentTypes = new Map();
		const events = [
			tokenEvent('2026-11-05T08:01:00Z', { agentId: 'a1' }),
			tokenEvent('2026-11-05T08:02:00Z', { agentId: 'a1' }),
			tokenEvent('2026-11-05T08:03:00Z', { agentId: 'a2' }),
			tokenEvent('2026-11-05T08:04:00Z', {}),
			tokenEvent('2026-11-05T08:05:00Z', { agentId: 'a3', querySource: 'auxiliary' }),
		];

		assert.equal(agentsOf(events, agentTypes), 2);
		assert.equal(agentsOf([], agentTypes), 0);
	});

	test('should drop an event before the first milestone and count every later event in the total, the role and the model rows', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(['s1'], [{ session: 's1', agentId: 'a1', agentType: 'implementer' }]),
			events: [
				tokenEvent('2026-11-05T07:59:00Z', { input: 7000, output: 700 }),
				tokenEvent('2026-11-05T08:05:00Z', { input: 100, cacheRead: 100 }),
				tokenEvent('2026-11-05T08:20:00Z', { agentId: 'a1', model: sonnet, input: 200, output: 20 }),
				tokenEvent('2026-11-05T08:35:00Z', { input: 40 }),
				tokenEvent('2026-11-05T08:50:00Z', { input: 60, output: 6 }),
			],
		});

		assert.deepEqual(result.total, bucket(400, 26, 100, 0, 0.2));
		assert.deepEqual(result.byRole, { orchestrator: roleBucket(0, 200, 6, 100, 0, 0.333), implementer: roleBucket(1, 200, 20, 0, 0, 0) });
		assert.deepEqual(result.byModel, { [opus]: bucket(200, 6, 100, 0, 0.333), [sonnet]: bucket(200, 20, 0, 0, 0) });
	});

	test('should keep an event after the last milestone in the total and the role rows', () => {
		const result = summarizeRun({
			metricsText: metricsTextOf(['plan start 2026-11-05T08:00:00Z', 'plan end 2026-11-05T08:10:00Z']),
			events: [tokenEvent('2026-11-05T08:05:00Z', { input: 100 }), tokenEvent('2026-11-05T08:20:00Z', { input: 30 })],
		});

		assert.deepEqual(result.total, bucket(130, 0, 0, 0, 0));
		assert.deepEqual(result.byRole, { orchestrator: roleBucket(0, 130, 0, 0, 0, 0) });
	});

	test('should give the cache ratio as cache read over input plus cache read plus cache creation, rounded to three decimals', () => {
		const result = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { input: 100, output: 999, cacheRead: 100, cacheCreation: 100 })] });

		assert.deepEqual(result.total, bucket(100, 999, 100, 100, 0.333));
	});

	test('should give a null cache ratio when input, cache read and cache creation are all zero, and zero when only one input token is spent', () => {
		const zero = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { output: 50 })] });
		const one = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { input: 1, output: 50 })] });

		assert.deepEqual(zero.total, bucket(0, 50, 0, 0, null));
		assert.deepEqual(zero.byRole, { orchestrator: roleBucket(0, 0, 50, 0, 0, null) });
		assert.deepEqual(one.total, bucket(1, 50, 0, 0, 0));
	});

	test('should sum the events of both sessions of a resumed run', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(['s1', 's2']),
			events: [tokenEvent('2026-11-05T08:05:00Z', { session: 's1', input: 100 }), tokenEvent('2026-11-05T08:20:00Z', { session: 's2', input: 50 })],
		});

		assert.deepEqual(result.total, bucket(150, 0, 0, 0, 0));
	});

	test('should give every figure null with the reason Codex for a Codex run, whatever the events', () => {
		const result = summarizeRun({ codex: true, events: [tokenEvent('2026-11-05T08:05:00Z', { input: 100 })] });

		assert.deepEqual(result, unmeasuredTokens('Codex'));
	});

	test('should give every figure null with the reason receptor no disponible when the events log could not be read', () => {
		assert.deepEqual(summarizeRun({ events: null }), unmeasuredTokens('receptor no disponible'));
	});

	test('should give every figure null with the reason sin sesiones when tokens.md is missing or lists no session', () => {
		const events = [tokenEvent('2026-11-05T08:05:00Z', { input: 100 })];

		assert.deepEqual(summarizeRun({ events, sessionLog: null }), unmeasuredTokens('sin sesiones'));
		assert.deepEqual(summarizeRun({ events, sessionLog: '' }), unmeasuredTokens('sin sesiones'));
	});

	test('should give every figure null with the reason telemetría no activada when no event belongs to the run sessions', () => {
		assert.deepEqual(
			summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { session: 's2', input: 100 })] }),
			unmeasuredTokens('telemetría no activada'),
		);
	});

	test('should give every figure null with the reason telemetría no activada when the events log is empty', () => {
		assert.deepEqual(summarizeRun({ events: [] }), unmeasuredTokens('telemetría no activada'));
	});
});

test('should export the tokens and diff size functions from their own modules and no longer from run-metrics.mjs', async () => {
	const [runMetricsModule, tokensModule, diffSizeModule] = await Promise.all([
		import('./run-metrics.ts'),
		import('./run-metrics-tokens.ts'),
		import('./diff-size.ts'),
	]);

	for (const name of ['summarizeTokens', 'renderTokensTable', 'diffSize', 'branchDiffSize', 'worktreeDiffSize']) {
		assert.equal(name in runMetricsModule, false, `run-metrics.mjs still exports ${name}`);
	}
	assert.equal(typeof tokensModule.summarizeTokens, 'function');
	assert.equal(typeof tokensModule.renderTokensTable, 'function');
	assert.equal(typeof diffSizeModule.branchDiffSize, 'function');
	assert.equal(typeof diffSizeModule.worktreeDiffSize, 'function');
	assert.equal('diffSize' in diffSizeModule, false, 'diff-size.ts still exports diffSize');
});

describe('renderTokensTable', () => {
	test('should say no medido with the reason when the tokens are not measured', () => {
		assert.match(renderTokensTable(unmeasuredTokens('Codex')), /no medido \(Codex\)/);
		assert.match(renderTokensTable(unmeasuredTokens('receptor no disponible')), /no medido \(receptor no disponible\)/);
	});

	test('should say no medido (telemetría no activada) when the figures are null and the tokens carry no reason', () => {
		const { unmeasuredReason, ...withoutReason } = unmeasuredTokens(null);

		assert.equal(unmeasuredReason, null);
		assert.equal(renderTokensTable(withoutReason), 'Tokens: no medido (telemetría no activada)\n');
		assert.equal(renderTokensTable(unmeasuredTokens(null)), 'Tokens: no medido (telemetría no activada)\n');
	});
});

function withTokensRun({ events, sessionLog = sessionLogOf(['s1']), metricsText = runMetricsText, logIsDirectory = false, logText = null }, use) {
	const directory = mkdtempSync(join(tmpdir(), 'run-metrics-tokens-'));
	try {
		const progress = join(directory, 'progress');
		mkdirSync(progress);
		const metricsFile = join(progress, 'metrics_some-change.md');
		writeFileSync(metricsFile, metricsText);
		if (sessionLog !== null) writeFileSync(join(progress, 'tokens.md'), sessionLog);
		const log = join(directory, 'otel-events.jsonl');
		if (logIsDirectory) mkdirSync(log);
		if (logText !== null) writeFileSync(log, logText);
		if (events !== null) writeFileSync(log, events.map((event) => `${JSON.stringify(event)}\n`).join(''));
		return use({ log, metricsFile });
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

describe('main tokens', () => {
	const orchestratorEvent = tokenEvent('2026-11-05T08:05:00Z', { input: 100, output: 10, cacheRead: 300, cacheCreation: 100 });
	const orchestratorBucket = bucket(100, 10, 300, 100, 0.6);
	const orchestratorRoleBucket = roleBucket(0, 100, 10, 300, 100, 0.6);

	test('should print the v3 tokens object of the run sessions read from the tokens.md next to the metrics file and exit 0', () => {
		const { code, stdout, stderr } = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(JSON.parse(stdout), {
			total: orchestratorBucket,
			byRole: { orchestrator: orchestratorRoleBucket },
			byModel: { [opus]: orchestratorBucket },
			unmeasuredReason: null,
		});
	});

	test('should print the Tokens markdown table when --table is passed', () => {
		const { code, stdout } = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile, '--table'], unreachableFetch),
		);

		assert.equal(code, 0);
		const rows = tableRows(stdout);
		assert.deepEqual(rows.find((cells) => cells[0] === 'orchestrator')?.slice(0, 8), [
			'orchestrator',
			'0',
			'100',
			'10',
			'300',
			'100',
			'60.0%',
			'510',
		]);
	});

	test('should print all-null tokens with the reason Codex and exit 0 when --codex is passed', () => {
		const { code, stdout } = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile, '--codex'], unreachableFetch),
		);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), unmeasuredTokens('Codex'));
	});

	test('should print all-null tokens with the reason receptor no disponible and exit 0 when the events log is missing or unreadable', () => {
		for (const options of [{ events: null }, { events: null, logIsDirectory: true }]) {
			const { code, stdout } = withTokensRun(options, ({ log, metricsFile }) => runMain(['tokens', log, metricsFile], unreachableFetch));

			assert.equal(code, 0, JSON.stringify(options));
			assert.deepEqual(JSON.parse(stdout), unmeasuredTokens('receptor no disponible'));
		}
	});

	test('should print all-null tokens with the reason sin sesiones and exit 0 when tokens.md is missing', () => {
		const { code, stdout } = withTokensRun({ events: [orchestratorEvent], sessionLog: null }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), unmeasuredTokens('sin sesiones'));
	});

	test('should print all-null tokens with the reason telemetría no activada and exit 0 when no event of the log belongs to the run', () => {
		const { code, stdout } = withTokensRun(
			{ events: [tokenEvent('2026-11-05T08:05:00Z', { session: 'other-run', input: 100 })] },
			({ log, metricsFile }) => runMain(['tokens', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), unmeasuredTokens('telemetría no activada'));
	});

	test('should print all-null tokens with the reason telemetría no activada and exit 0 when the events log exists and is empty', () => {
		const { code, stdout } = withTokensRun({ events: [] }, ({ log, metricsFile }) => runMain(['tokens', log, metricsFile], unreachableFetch));

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), unmeasuredTokens('telemetría no activada'));
	});

	test('should render the tokens table with no medido (telemetría no activada) when the events log exists and is empty', () => {
		const { code, stdout } = withTokensRun({ events: [] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile, '--table'], unreachableFetch),
		);

		assert.equal(code, 0);
		assert.match(stdout, /no medido \(telemetría no activada\)/);
	});

	test('should print the tokens object when the tokens subcommand runs from the command line', () => {
		const result = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			spawnSync(process.execPath, [scriptPath, 'tokens', log, metricsFile], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout).total, orchestratorBucket);
	});
});

const defaultPrices = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json'), 'utf8'));

const tokenTableColumns = ['agentes', ...tokenColumns, 'coste'];

const tokenCountColumns = [2, 3, 4, 5, 7];

function defaultPriceOf(model) {
	const [prefix] = Object.keys(defaultPrices.models)
		.filter((candidate) => model.startsWith(candidate))
		.sort((left, right) => right.length - left.length);
	return prefix === undefined ? null : defaultPrices.models[prefix];
}

function dollarsOf(events) {
	return events.reduce((sum, { model, input, output, cacheRead, cacheCreation }) => {
		const price = defaultPriceOf(model);
		assert.ok(price !== null, `${model} has no price in model-prices.json`);
		return sum + (input * price.input + output * price.output + cacheRead * price.cacheRead + cacheCreation * price.cacheWrite) / 1_000_000;
	}, 0);
}

function dollarCell(events) {
	return `$${dollarsOf(events).toFixed(2)}`;
}

function tokenTablesOf(stdout) {
	const [roleCaption, roleTable = ''] = stdout.replace(/\n$/, '').split('\n\n');
	return { roleCaption, roleTable, roleRows: tableRows(roleTable) };
}

function rowOf(rows, label) {
	return rows.find((cells) => cells[0] === label);
}

function columnSums(rows) {
	return tokenCountColumns.map((column) => rows.reduce((sum, cells) => sum + Number(cells[column]), 0));
}

function countCells(row) {
	return tokenCountColumns.map((column) => Number(row?.[column]));
}

describe('main tokens table by role', () => {
	const tableSessionLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'a1', agentType: 'implementer' },
			{ session: 's1', agentId: 'a2', agentType: 'reviewer-tests' },
		],
	);
	const planOrchestrator = tokenEvent('2026-11-05T08:05:00Z', { input: 1_234_567, output: 123_457, cacheRead: 2_345_679, cacheCreation: 456_791 });
	const implementImplementer = tokenEvent('2026-11-05T08:20:00Z', {
		agentId: 'a1',
		model: sonnet,
		input: 512_345,
		output: 51_237,
		cacheRead: 1_012_347,
	});
	const gapOrchestrator = tokenEvent('2026-11-05T08:35:00Z', { input: 203_457, output: 20_351 });
	const reviewImplementer = tokenEvent('2026-11-05T08:50:00Z', {
		agentId: 'a1',
		model: sonnet,
		input: 301_237,
		output: 30_129,
		cacheRead: 600_431,
		cacheCreation: 100_237,
	});
	const reviewOrchestrator = tokenEvent('2026-11-05T08:55:00Z', { input: 100_391, output: 10_217, cacheCreation: 50_129 });
	const reviewUnpriced = tokenEvent('2026-11-05T08:57:00Z', { agentId: 'a2', model: 'acme-model-1', input: 10_000, output: 1_000 });
	const gappedEvents = [planOrchestrator, implementImplementer, gapOrchestrator, reviewImplementer, reviewOrchestrator];

	function runTokensTable(events) {
		return withTokensRun({ events, sessionLog: tableSessionLog }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile, '--table'], unreachableFetch),
		);
	}

	test('should print a Tokens por rol caption and table with one row per role in first-event order and a total row summing the role rows', () => {
		const { code, stdout, stderr } = runTokensTable(gappedEvents);

		assert.equal(code, 0, stderr);
		const { roleCaption, roleTable, roleRows } = tokenTablesOf(stdout);
		assert.equal(roleCaption, '**Tokens por rol**', stdout);
		assert.equal(roleTable.split('\n')[0], '| rol | agentes | entrada | salida | lectura caché | escritura caché | % caché | total | coste |');
		assert.deepEqual(roleRows[0], ['rol', ...tokenTableColumns]);
		assert.deepEqual(
			roleRows.slice(1).map(([label]) => label),
			['orchestrator', 'implementer', 'total'],
		);
		const total = rowOf(roleRows, 'total');
		assert.deepEqual(countCells(total), columnSums(roleRows.slice(1, -1)));
		const [input, , cacheRead, cacheCreation] = countCells(total);
		const ratio = Math.round((cacheRead / (input + cacheRead + cacheCreation)) * 1000) / 1000;
		assert.equal(total?.[6], `${(ratio * 100).toFixed(1)}%`);
		assert.deepEqual(
			roleRows.slice(1).map((cells) => cells[1]),
			['0', '1', '—'],
		);
	});

	test('should keep the role figures and the — cache cell of a role with no input in the role table', () => {
		const events = [
			tokenEvent('2026-11-05T08:05:00Z', { input: 150, output: 15, cacheRead: 300, cacheCreation: 150 }),
			tokenEvent('2026-11-05T08:20:00Z', { agentId: 'a1', input: 200, output: 20 }),
			tokenEvent('2026-11-05T08:50:00Z', { querySource: 'auxiliary', output: 5 }),
		];

		const { code, stdout, stderr } = runTokensTable(events);

		assert.equal(code, 0, stderr);
		const { roleRows } = tokenTablesOf(stdout);
		assert.deepEqual(
			roleRows.slice(1).map((cells) => cells.slice(0, 8)),
			[
				['orchestrator', '0', '150', '15', '300', '150', '50.0%', '615'],
				['implementer', '1', '200', '20', '0', '0', '0.0%', '220'],
				['auxiliary', '0', '0', '5', '0', '0', '—', '5'],
				['total', '—', '350', '40', '300', '150', '37.5%', '840'],
			],
		);
	});

	test('should show the dollar cost of every role row and of the total when every model of the run has a price', () => {
		assert.ok(defaultPriceOf(opus) !== null && defaultPriceOf(sonnet) !== null, 'the fixture models must have a default price');

		const { code, stdout, stderr } = runTokensTable(gappedEvents);

		assert.equal(code, 0, stderr);
		const { roleRows } = tokenTablesOf(stdout);
		const costs = (rows) => Object.fromEntries(rows.slice(1).map((cells) => [cells[0], cells[8]]));
		assert.deepEqual(costs(roleRows), {
			orchestrator: dollarCell([planOrchestrator, gapOrchestrator, reviewOrchestrator]),
			implementer: dollarCell([implementImplementer, reviewImplementer]),
			total: dollarCell(gappedEvents),
		});
	});

	test('should read sin precio in the cost of a row with an unpriced model and a partial priced sum in the total', () => {
		assert.equal(defaultPriceOf(reviewUnpriced.model), null, 'the unpriced fixture model must have no default price');

		const { code, stdout, stderr } = runTokensTable([...gappedEvents, reviewUnpriced]);

		assert.equal(code, 0, stderr);
		const { roleRows } = tokenTablesOf(stdout);
		const costs = (rows) => Object.fromEntries(rows.slice(1).map((cells) => [cells[0], cells[8]]));
		const partialTotal = `${dollarCell(gappedEvents)} (parcial)`;
		assert.deepEqual(costs(roleRows), {
			orchestrator: dollarCell([planOrchestrator, gapOrchestrator, reviewOrchestrator]),
			implementer: dollarCell([implementImplementer, reviewImplementer]),
			'reviewer-tests': 'sin precio',
			total: partialTotal,
		});
	});

	test('should read sin precio in every cost cell, the total included, when no model of the run has a price', () => {
		const { code, stdout, stderr } = runTokensTable([reviewUnpriced]);

		assert.equal(code, 0, stderr);
		const { roleRows } = tokenTablesOf(stdout);
		assert.deepEqual(
			roleRows.slice(1).map((cells) => [cells[0], cells[8]]),
			[
				['reviewer-tests', 'sin precio'],
				['total', 'sin precio'],
			],
			stdout,
		);
	});

	test('should still print only the Tokens no medido line with its reason and no table when the tokens are not measured', () => {
		const { code, stdout, stderr } = runTokensTable([]);

		assert.equal(code, 0, stderr);
		assert.equal(stdout, 'Tokens: no medido (telemetría no activada)\n');
	});
});

describe('costsOfRun and the cost cells of renderTokensTable', () => {
	const costSessionLog = sessionLogOf(['s1'], [{ session: 's1', agentId: 'a1', agentType: 'implementer' }]);
	const planOpus = tokenEvent('2026-11-05T08:05:00Z', { input: 1_000_000 });
	const implementSonnet = tokenEvent('2026-11-05T08:20:00Z', { agentId: 'a1', model: sonnet, input: 1_000_000, output: 100_000 });
	const gapOpus = tokenEvent('2026-11-05T08:35:00Z', { output: 50_000 });
	const reviewUnpricedOrchestrator = tokenEvent('2026-11-05T08:50:00Z', { model: 'acme-model-1', input: 10 });
	const pricedEvents = [planOpus, implementSonnet, gapOpus];
	const mixedEvents = [...pricedEvents, reviewUnpricedOrchestrator];

	function collectedRun(events, codex = false) {
		return collectRunEvents({ events, sessionLog: costSessionLog, metricsText: runMetricsText, codex });
	}

	function costCellsOf(table) {
		return tokenTablesOf(table)
			.roleRows.slice(1)
			.map((cells) => [cells[0], cells[8]]);
	}

	test('should give the dollars of each role and a whole total when every model has a price', () => {
		assert.deepEqual(costsOfRun(collectedRun(pricedEvents), priceTable), {
			byRole: { orchestrator: 6.25, implementer: 4.5 },
			byRoleModel: [6.25, 4.5],
			total: { dollars: 10.75, partial: false },
		});
	});

	test('should price each role and model row from the full ids of its events, one entry per row in first-event order, null for a row with an unpriced model', () => {
		const run = collectedRun(mixedEvents);

		assert.deepEqual(
			roleModelGroupsOf(run.runEvents, run.agentTypes).map(({ role, model }) => [role, model]),
			[
				['orchestrator', 'opus'],
				['implementer', 'sonnet'],
				['orchestrator', 'desconocido'],
			],
		);
		assert.deepEqual(costsOfRun(run, priceTable).byRoleModel, [6.25, 4.5, null]);
	});

	test('should give a null cost to a role mixing a priced and an unpriced model while its priced part still counts in a partial total', () => {
		const run = collectedRun(mixedEvents);

		assert.deepEqual(costsOfRun(run, priceTable), {
			byRole: { orchestrator: null, implementer: 4.5 },
			byRoleModel: [6.25, 4.5, null],
			total: { dollars: 10.75, partial: true },
		});
		assert.deepEqual(costCellsOf(renderTokensTable(summarizeCollectedRun(run), costsOfRun(run, priceTable))), [
			['orchestrator', 'sin precio'],
			['implementer', '$4.50'],
			['total', '$10.75 (parcial)'],
		]);
	});

	test('should read sin precio in every cost cell, the total included, when the price table could not be read', () => {
		const run = collectedRun(pricedEvents);

		assert.deepEqual(costCellsOf(renderTokensTable(summarizeCollectedRun(run), costsOfRun(run, null))), [
			['orchestrator', 'sin precio'],
			['implementer', 'sin precio'],
			['total', 'sin precio'],
		]);
	});

	test('should read sin precio in every cost cell when renderTokensTable gets no costs', () => {
		const cells = costCellsOf(renderTokensTable(summarizeCollectedRun(collectedRun(pricedEvents))));

		assert.ok(cells.length > 0);
		assert.deepEqual(
			cells.filter(([, cost]) => cost !== 'sin precio'),
			[],
		);
	});

	test('should give null costs for an unmeasured run, a Codex run or a run with no event', () => {
		assert.equal(costsOfRun(collectedRun([]), priceTable), null);
		assert.equal(costsOfRun(collectedRun(pricedEvents, true), priceTable), null);
		assert.equal(costsOfRun(collectRunEvents({ events: pricedEvents, sessionLog: null, metricsText: runMetricsText }), priceTable), null);
	});

	test('should pass the costs through to the token part of renderMetricsSection and keep rendering with the block alone', () => {
		const args = blockArgsOf({ events: pricedEvents, sessionLog: costSessionLog });
		const block = buildRunMetricsBlock(args);
		const costs = costsOfRun(collectRunEvents(args), priceTable);

		const withCosts = renderMetricsSection(block, costs);
		const withoutCosts = renderMetricsSection(block);

		assert.ok(withCosts.includes(renderTokensTable(block.tokens, costs).replace(/\n$/, '')), withCosts);
		assert.ok(withCosts.includes('| total | — | 2000000 | 150000 | 0 | 0 | 0.0% | 2150000 | $10.75 |'), withCosts);
		assert.ok(withoutCosts.includes(renderTokensTable(block.tokens).replace(/\n$/, '')), withoutCosts);
		assert.equal(withCosts.split('\n\n').at(-1), withoutCosts.split('\n\n').at(-1));
	});
});

describe('costsOfRun long-context pricing per request', () => {
	const haiku = 'claude-haiku-5-5';
	const longContextSessionLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'a1', agentType: 'implementer' },
			{ session: 's1', agentId: 'a2', agentType: 'reviewer-tests' },
		],
	);
	const overThreshold = { agentId: 'a1', model: haiku, input: 20_000, output: 2_000, cacheRead: 75_000, cacheCreation: 10_000 };
	const justOverThreshold = { agentId: 'a1', model: haiku, input: 20_001, output: 2_000, cacheRead: 70_000, cacheCreation: 10_000 };
	const belowThreshold = { agentId: 'a1', model: haiku, input: 10_000, output: 1_000, cacheRead: 50_000, cacheCreation: 1_000 };
	const atThreshold = { agentId: 'a1', model: haiku, input: 30_000, output: 1_000, cacheRead: 60_000, cacheCreation: 10_000 };

	function longContextRun(events, sessionLog = longContextSessionLog) {
		return collectRunEvents({ events, sessionLog, metricsText: runMetricsText, codex: false });
	}

	function roundedCosts(costs) {
		const round = (value) => (value === null ? null : Math.round(value * 1e9) / 1e9);
		return {
			byRole: Object.fromEntries(Object.entries(costs.byRole).map(([role, dollars]) => [role, round(dollars)])),
			byRoleModel: (costs.byRoleModel ?? []).map(round),
			total: { dollars: round(costs.total.dollars), partial: costs.total.partial },
		};
	}

	test('should price a claude-haiku-5-5 request at the long-context rates when its input, cache reads and cache writes add up to over 100000 tokens', () => {
		const run = longContextRun([tokenEvent('2026-11-05T08:20:00Z', overThreshold)]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { implementer: 0.025 },
			byRoleModel: [0.025],
			total: { dollars: 0.025, partial: false },
		});
	});

	test('should price a claude-haiku-5-5 request at the long-context rates when its prompt is exactly 100001 tokens', () => {
		const run = longContextRun([tokenEvent('2026-11-05T08:20:00Z', justOverThreshold)]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { implementer: 0.0247505 },
			byRoleModel: [0.0247505],
			total: { dollars: 0.0247505, partial: false },
		});
	});

	test('should price a claude-haiku-5-5 request at the base rates when its prompt is below 100000 tokens', () => {
		const run = longContextRun([tokenEvent('2026-11-05T08:20:00Z', belowThreshold)]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { implementer: 0.002125 },
			byRoleModel: [0.002125],
			total: { dollars: 0.002125, partial: false },
		});
	});

	test('should price a claude-haiku-5-5 request at the base rates when its prompt is exactly 100000 tokens', () => {
		const run = longContextRun([tokenEvent('2026-11-05T08:20:00Z', atThreshold)]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { implementer: 0.00535 },
			byRoleModel: [0.00535],
			total: { dollars: 0.00535, partial: false },
		});
	});

	test('should sum the per-request costs into the agent, role and total costs when one agent has a request over and one under the threshold', () => {
		const run = longContextRun([
			tokenEvent('2026-11-05T08:05:00Z', { model: haiku, input: 5_000, output: 500 }),
			tokenEvent('2026-11-05T08:20:00Z', overThreshold),
			tokenEvent('2026-11-05T08:25:00Z', belowThreshold),
		]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { orchestrator: 0.00075, implementer: 0.027125 },
			byRoleModel: [0.00075, 0.027125],
			total: { dollars: 0.027875, partial: false },
		});
	});

	test('should price a model with no long-context tier at its base rates when its prompt is over 100000 tokens', () => {
		assert.equal(defaultPrices.models[opus].longContext, undefined, 'the fixture model must have no long-context tier');
		const run = longContextRun([
			tokenEvent('2026-11-05T08:20:00Z', { agentId: 'a2', model: opus, input: 50_000, output: 2_000, cacheRead: 90_000, cacheCreation: 10_000 }),
		]);

		assert.deepEqual(roundedCosts(costsOfRun(run, defaultPrices)), {
			byRole: { 'reviewer-tests': 0.308 },
			byRoleModel: [0.308],
			total: { dollars: 0.308, partial: false },
		});
	});

	test('should apply the threshold and the rates of the long-context tier the price table gives the model', () => {
		const tieredTable = {
			unit: 'USD per million tokens',
			models: {
				'claude-sonnet': {
					input: 3,
					output: 15,
					cacheRead: 0.3,
					cacheWrite: 3.75,
					longContext: { threshold: 200_000, input: 6, output: 22.5, cacheRead: 0.6, cacheWrite: 7.5 },
				},
			},
		};
		const run = longContextRun([
			tokenEvent('2026-11-05T08:05:00Z', { model: sonnet, input: 250_000, output: 1_000 }),
			tokenEvent('2026-11-05T08:20:00Z', { model: sonnet, input: 150_000, output: 1_000 }),
		]);

		assert.deepEqual(roundedCosts(costsOfRun(run, tieredTable)), {
			byRole: { orchestrator: 1.9875 },
			byRoleModel: [1.9875],
			total: { dollars: 1.9875, partial: false },
		});
	});

	test('should ship the claude-haiku-5-5 long-context tier over 100000 tokens next to its unchanged base rates, and a finite threshold and four finite rates in every tier', () => {
		assert.deepEqual(defaultPrices.models[haiku], {
			input: 0.1,
			output: 0.5,
			cacheRead: 0.01,
			cacheWrite: 0.125,
			longContext: { threshold: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
		});
		for (const [model, prices] of Object.entries(defaultPrices.models)) {
			if (prices.longContext === undefined) continue;
			for (const field of ['threshold', 'input', 'output', 'cacheRead', 'cacheWrite']) {
				assert.ok(Number.isFinite(prices.longContext[field]), `${model} longContext ${field}`);
			}
		}
	});

	const validTier = { threshold: 200_000, input: 6, output: 22.5, cacheRead: 0.6, cacheWrite: 7.5 };
	const { cacheWrite: _cacheWrite, ...tierWithoutCacheWrite } = validTier;
	const { threshold: _threshold, ...tierWithoutThreshold } = validTier;
	const invalidTiers = [
		['a null tier', null],
		['a tier that is not an object', 'long'],
		['a tier with no threshold', tierWithoutThreshold],
		['a tier whose threshold is a string', { ...validTier, threshold: '200000' }],
		['a tier whose threshold is infinite', { ...validTier, threshold: Number.POSITIVE_INFINITY }],
		['a tier with no cacheWrite rate', tierWithoutCacheWrite],
		['a tier whose input rate is null', { ...validTier, input: null }],
		['a tier whose output rate is a string', { ...validTier, output: '22.5' }],
	];

	for (const [description, longContext] of invalidTiers) {
		test(`should price a request over the threshold at the base rates when the model has ${description}`, () => {
			const table = {
				unit: 'USD per million tokens',
				models: { 'claude-sonnet': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75, longContext } },
			};
			const run = longContextRun([tokenEvent('2026-11-05T08:05:00Z', { model: sonnet, input: 250_000, output: 1_000 })]);

			assert.deepEqual(roundedCosts(costsOfRun(run, table)), {
				byRole: { orchestrator: 0.765 },
				byRoleModel: [0.765],
				total: { dollars: 0.765, partial: false },
			});
		});
	}

	test('should keep estimateCost at the base rates of claude-haiku-5-5 when its aggregated prompt tokens are over the long-context threshold', () => {
		const aggregated = bucket(1_000_000, 0, 1_000_000, 0, 0.5);

		assert.equal(estimateCost({ total: aggregated, byModel: { [haiku]: aggregated } }, defaultPrices), 0.11);
	});
});

const gitEnv = {
	...process.env,
	GIT_AUTHOR_NAME: 'Run Metrics Test',
	GIT_AUTHOR_EMAIL: 'run-metrics@test.invalid',
	GIT_COMMITTER_NAME: 'Run Metrics Test',
	GIT_COMMITTER_EMAIL: 'run-metrics@test.invalid',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_CONFIG_GLOBAL: devNull,
};

function git(cwd, args) {
	return execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnv });
}

function withDiffRepo(use) {
	const cwd = mkdtempSync(join(tmpdir(), 'run-metrics-diff-'));
	try {
		git(cwd, ['init', '-q', '-b', 'base']);
		writeFileSync(join(cwd, 'a.txt'), 'one\ntwo\nthree\n');
		writeFileSync(join(cwd, 'b.txt'), 'gone\nalso gone\n');
		git(cwd, ['add', '-A']);
		git(cwd, ['commit', '-q', '-m', 'base']);
		git(cwd, ['checkout', '-q', '-b', 'feature']);
		writeFileSync(join(cwd, 'a.txt'), 'one\nTWO\nthree\n');
		rmSync(join(cwd, 'b.txt'));
		writeFileSync(join(cwd, 'c.txt'), 'c1\nc2\nc3\nc4\n');
		writeFileSync(join(cwd, 'bin.dat'), Buffer.from([0, 1, 2, 0, 255, 0]));
		git(cwd, ['add', '-A']);
		git(cwd, ['commit', '-q', '-m', 'feature']);
		git(cwd, ['checkout', '-q', 'base']);
		writeFileSync(join(cwd, 'base-only.txt'), `${Array.from({ length: 10 }, (_, index) => `line ${index}`).join('\n')}\n`);
		git(cwd, ['add', '-A']);
		git(cwd, ['commit', '-q', '-m', 'base moves on']);
		git(cwd, ['checkout', '-q', 'feature']);
		return use(cwd);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

function dirtyWorktree(cwd) {
	writeFileSync(join(cwd, 'c.txt'), 'c1\nc2\nc3\nc4\nc5\nc6\n');
	writeFileSync(join(cwd, 'staged.txt'), 's1\n');
	git(cwd, ['add', 'staged.txt']);
	writeFileSync(join(cwd, 'untracked.txt'), 'u1\nu2\nu3\n');
}

function untrackedNestedRepository(cwd) {
	const nested = join(cwd, 'nested');
	mkdirSync(nested);
	git(nested, ['init', '-q', '-b', 'main']);
	writeFileSync(join(nested, 'inner.txt'), 'i1\ni2\n');
	git(nested, ['add', '-A']);
	git(nested, ['commit', '-q', '-m', 'nested']);
	writeFileSync(join(cwd, 'untracked.txt'), 'u1\nu2\nu3\n');
	assert.ok(git(cwd, ['ls-files', '--others', '--exclude-standard']).split('\n').includes('nested/'));
}

describe('branchDiffSize and worktreeDiffSize', () => {
	test('should count the files and the lines added and removed since the merge base, a binary file as a file with no lines', () => {
		const size = withDiffRepo((cwd) => branchDiffSize({ cwd, base: 'base' }));

		assert.deepEqual(size, { files: 4, added: 5, removed: 3 });
	});

	test('should count the worktree changes against HEAD and every line of an untracked file as added in the worktree form', () => {
		const size = withDiffRepo((cwd) => {
			dirtyWorktree(cwd);
			return worktreeDiffSize({ cwd });
		});

		assert.deepEqual(size, { files: 3, added: 6, removed: 0 });
	});

	test('should count an untracked binary file as a file with no lines and every line of an untracked file without a trailing newline in the worktree form', () => {
		const size = withDiffRepo((cwd) => {
			writeFileSync(join(cwd, 'untracked.bin'), Buffer.from([0x61, 0x0a, 0, 0x62, 0x0a, 0xff]));
			writeFileSync(join(cwd, 'no-newline.txt'), 'n1\nn2\nn3');
			return worktreeDiffSize({ cwd });
		});

		assert.deepEqual(size, { files: 2, added: 3, removed: 0 });
	});

	test('should skip a nested git repository listed as an untracked directory and count the other untracked files in the worktree form', () => {
		const size = withDiffRepo((cwd) => {
			untrackedNestedRepository(cwd);
			return worktreeDiffSize({ cwd });
		});

		assert.deepEqual(size, { files: 1, added: 3, removed: 0 });
	});

	test('should skip an untracked dangling symlink without throwing and count the other untracked files in the worktree form', () => {
		const size = withDiffRepo((cwd) => {
			symlinkSync(join(cwd, 'missing-target.txt'), join(cwd, 'dangling-link'));
			writeFileSync(join(cwd, 'untracked.txt'), 'u1\nu2\nu3\n');
			assert.ok(git(cwd, ['ls-files', '--others', '--exclude-standard']).split('\n').includes('dangling-link'));
			return worktreeDiffSize({ cwd });
		});

		assert.deepEqual(size, { files: 1, added: 3, removed: 0 });
	});

	test('should print one JSON diff line and exit 0 from main diff --worktree and from the command line when an untracked entry is a nested git repository', () => {
		const results = withDiffRepo((cwd) => {
			untrackedNestedRepository(cwd);
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				const inProcess = runMain(['diff', '--worktree'], unreachableFetch);
				const cli = spawnSync(process.execPath, [scriptPath, 'diff', '--worktree'], { cwd, encoding: 'utf8' });
				return { inProcess, cli };
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(results.inProcess.code, 0, results.inProcess.stderr);
		assert.equal(results.inProcess.stdout, '{"files":1,"added":3,"removed":0}\n');
		assert.equal(results.inProcess.stderr, '');
		assert.equal(results.cli.status, 0, results.cli.stderr);
		assert.equal(results.cli.stdout, '{"files":1,"added":3,"removed":0}\n');
	});

	test('should print the diff size as JSON and exit 0 when the diff subcommand runs from the command line', () => {
		const results = withDiffRepo((cwd) => {
			const base = spawnSync(process.execPath, [scriptPath, 'diff', '--base', 'base'], { cwd, encoding: 'utf8' });
			dirtyWorktree(cwd);
			const worktree = spawnSync(process.execPath, [scriptPath, 'diff', '--worktree'], { cwd, encoding: 'utf8' });
			return { base, worktree };
		});

		assert.equal(results.base.status, 0, results.base.stderr);
		assert.deepEqual(JSON.parse(results.base.stdout), { files: 4, added: 5, removed: 3 });
		assert.equal(results.worktree.status, 0, results.worktree.stderr);
		assert.deepEqual(JSON.parse(results.worktree.stdout), { files: 3, added: 6, removed: 0 });
	});
});

function tokensOfTotal(total) {
	return total === null
		? unmeasuredTokens('telemetría no activada')
		: { total, byRole: { orchestrator: total }, byPhase: {}, byModel: { [opus]: total }, unmeasuredReason: null };
}

function v3RunOf({ tokensTotal = bucket(200, 400, 300, 100, 0.5), diff = { files: 1, added: 10, removed: 0 }, ...options } = {}) {
	return { ...v2RunOf(options), v: 3, tokens: tokensOfTotal(tokensTotal), diff };
}

describe('schema version 3', () => {
	test('should return the v3 metrics object with its tokens, diff and per-round refuted and byLens', () => {
		const run = v3RunOf({
			phases: { plan: span(12) },
			rounds: [{ ...roundOf(1, 'first', 30, { critical: 1, warning: 2 }), refuted: 1, byLens: { correctness_harness: { critical: 1, warning: 2 } } }],
		});
		const body = metricsBody(run);

		assert.doesNotThrow(() => parseRunMetrics(body), 'a v3 run is rejected');
		assert.deepEqual(parseRunMetrics(body), run);
	});

	test('should aggregate total tokens, cache ratio and tokens per changed line over the measured v3 runs only, per lane and per size', () => {
		const runs = [
			v3RunOf({ lane: 'change', size: 'M', tokensTotal: bucket(200, 400, 300, 100, 0.5), diff: { files: 2, added: 60, removed: 40 } }),
			v3RunOf({ lane: 'change', size: 'M', tokensTotal: bucket(300, 1600, 100, 0, 0.25), diff: { files: 0, added: 0, removed: 0 } }),
			v3RunOf({ lane: 'small-product', size: 'S', tokensTotal: bucket(100, 3600, 300, 0, 0.75), diff: { files: 3, added: 150, removed: 50 } }),
			v3RunOf({ lane: 'change', size: 'M', tokensTotal: null, diff: { files: 1, added: 5, removed: 5 } }),
			{ ...v2RunOf({ lane: 'change', size: 'M' }), tokens: tokensOfTotal(bucket(1, 0, 0, 0, 0)), diff: { files: 1, added: 1, removed: 0 } },
			runOf({ lane: 'change', size: 'M' }),
		];

		const result = aggregate(runs);

		assert.deepEqual(result.total.tokens, {
			measured: 3,
			unmeasured: 1,
			total: { median: 2000, p90: 4000 },
			cacheRatio: { median: 0.5 },
			perChangedLine: { median: 15 },
		});
		assert.deepEqual(result.byLane.change.tokens, {
			measured: 2,
			unmeasured: 1,
			total: { median: 1500, p90: 2000 },
			cacheRatio: { median: 0.375 },
			perChangedLine: { median: 10 },
		});
		assert.deepEqual(result.bySize.S.tokens, {
			measured: 1,
			unmeasured: 0,
			total: { median: 4000, p90: 4000 },
			cacheRatio: { median: 0.75 },
			perChangedLine: { median: 20 },
		});
	});

	test('should print a tokens table in every section of the markdown output, with the measured and unmeasured runs, the tokens median and p90, the cache median and the tokens per changed line', () => {
		const runs = [
			v3RunOf({ lane: 'change', size: 'M', tokensTotal: bucket(200, 400, 300, 100, 0.5), diff: { files: 2, added: 60, removed: 40 } }),
			v3RunOf({ lane: 'change', size: 'M', tokensTotal: null, diff: { files: 1, added: 5, removed: 5 } }),
			v3RunOf({ lane: 'small-product', size: 'S', tokensTotal: bucket(100, 3600, 300, 0, 0.75), diff: { files: 3, added: 150, removed: 50 } }),
		];
		const tokensHeader = '| tokens measured | unmeasured | median tokens | p90 tokens | median % caché | median tokens per changed line |';

		const { code, stdout, stderr } = runMain([], () => runs.map((run, index) => ({ number: index + 1, body: metricsBody(run) })));

		assert.equal(code, 0, stderr);
		const tokenRowOf = (section) => {
			const lines = section.split('\n');
			const header = lines.indexOf(tokensHeader);
			assert.ok(header >= 0, `the tokens table is missing:\n${section}`);
			assert.equal(lines[header + 1], '|---|---|---|---|---|---|', section);
			return lines[header + 2];
		};
		const rowsByHeading = new Map(groupSectionsOf(stdout).map((section) => [section.split('\n')[0], tokenRowOf(section)]));
		assert.deepEqual(Object.fromEntries(rowsByHeading), {
			'## total — 3 runs': '| 2 | 1 | 2500 | 4000 | 62.5% | 15 |',
			'## lane change — 2 runs': '| 1 | 1 | 1000 | 1000 | 50.0% | 10 |',
			'## lane small-product — 1 runs': '| 1 | 0 | 4000 | 4000 | 75.0% | 20 |',
			'## size M — 2 runs': '| 1 | 1 | 1000 | 1000 | 50.0% | 10 |',
			'## size S — 1 runs': '| 1 | 0 | 4000 | 4000 | 75.0% | 20 |',
		});
	});

	test('should print a tokens table with no measured run and an empty cell for every median and p90 when no run is v3', () => {
		const { code, stdout } = runMain([], () => [{ number: 1, body: metricsBody(v2RunOf({ phases: { plan: span(12) } })) }]);

		assert.equal(code, 0);
		const lines = stdout.split('\n');
		const header = lines.indexOf('| tokens measured | unmeasured | median tokens | p90 tokens | median % caché | median tokens per changed line |');
		assert.ok(header >= 0, stdout);
		assert.equal(lines[header + 2], '| 0 | 0 | — | — | — | — |');
	});

	test('should aggregate v1, v2 and v3 PRs together and still report and skip an unparsable and an unknown-version JSON', () => {
		const oldRun = runOf({ phases: { plan: span(10) } });
		const v2Run = v2RunOf({ phases: { plan: span(20) }, rounds: [roundOf(1, 'first', 30)] });
		const v3Run = v3RunOf({ phases: { plan: span(30) }, rounds: [{ ...roundOf(1, 'first', 40), refuted: 1, byLens: {} }] });
		const pullRequests = [
			{ number: 401, body: metricsBody(oldRun) },
			{ number: 402, body: metricsBody(v2Run) },
			{ number: 403, body: metricsBody(v3Run) },
			{ number: 404, body: bodyWith('<!-- run-metrics {"v":3,"issue": -->') },
			{ number: 405, body: metricsBody({ ...v3Run, v: 6 }) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		const summary = JSON.parse(stdout);
		assert.equal(summary.total.runs, 3, stderr);
		assert.equal(summary.total.tokens.measured, 1);
		assert.deepEqual(
			stderr
				.split('\n')
				.filter((line) => line !== '')
				.map((line) => /#(\d+)/.exec(line)?.[1]),
			['404', '405'],
		);
	});
});

describe('tokens edge cases', () => {
	test('should keep every event in the total when the metrics file has no milestone', () => {
		const result = summarizeRun({ metricsText: metricsTextOf([]), events: [tokenEvent('2020-01-01T00:00:00Z', { input: 5, output: 1 })] });

		assert.deepEqual(result.total, bucket(5, 1, 0, 0, 0));
	});

	test('should count an event whose timestamp does not parse in the total, the role and the model rows', () => {
		const result = summarizeRun({
			events: [tokenEvent('not-a-date', { input: 30 }), tokenEvent('2026-11-05T08:05:00Z', { input: 10 })],
		});

		assert.deepEqual(result.total, bucket(40, 0, 0, 0, 0));
		assert.deepEqual(result.byRole, { orchestrator: roleBucket(0, 40, 0, 0, 0, 0) });
		assert.deepEqual(result.byModel, { [opus]: bucket(40, 0, 0, 0, 0) });
	});

	test('should skip the malformed lines of the events log and of tokens.md and exit 0', () => {
		const event = tokenEvent('2026-11-05T08:05:00Z', { input: 100, output: 10 });
		const logText = ['not json', JSON.stringify(event), '{"truncated":', '42', 'null', ''].join('\n');
		const sessionLog = ['garbage', JSON.stringify({ event: 'session', session: 's1' }), '{"event":"agent",', ''].join('\n');

		const { code, stdout, stderr } = withTokensRun({ events: null, logText, sessionLog }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(JSON.parse(stdout).total, bucket(100, 10, 0, 0, 0));
	});

	test('should return 2 with the usage on stderr and print nothing when the tokens subcommand lacks an operand, has one too many or an unknown flag', () => {
		for (const argv of [
			['tokens'],
			['tokens', 'log.jsonl'],
			['tokens', 'a', 'b', 'c'],
			['tokens', 'a', 'b', '--unknown'],
			['tokens', '--table', '--codex'],
		]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /tokens <events log> <metrics file> \[--codex\] \[--table\]/);
		}
	});

	test('should return 2 with the usage on stderr and print nothing when the diff subcommand has no target, a base without ref or an unknown argument', () => {
		for (const argv of [
			['diff'],
			['diff', '--base'],
			['diff', '--base', '--worktree'],
			['diff', '--worktree', '--base', 'main'],
			['diff', '--worktree', 'extra'],
			['diff', '--bogus'],
		]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /diff --base <ref> \| --worktree/);
		}
	});

	test('should return 1 with the git reason on stderr and print nothing when the diff base is an unknown ref', () => {
		const result = withDiffRepo((cwd) => {
			assert.throws(() => branchDiffSize({ cwd, base: 'no-such-ref' }));
			return spawnSync(process.execPath, [scriptPath, 'diff', '--base', 'no-such-ref'], { cwd, encoding: 'utf8' });
		});

		assert.equal(result.status, 1, result.stdout);
		assert.equal(result.stdout, '');
		assert.match(result.stderr, /^run-metrics: could not measure the diff: .*no-such-ref/s);
	});
});

function isoAt(time) {
	return `2026-11-05T${time.length === 5 ? `${time}:00` : time}.000Z`;
}

const blockKeys = [
	'v',
	'issue',
	'change',
	'lane',
	'size',
	'environments',
	'context',
	'harnessVersion',
	'verdict',
	'endReason',
	'phases',
	'counts',
	'rounds',
	'diff',
	'tokens',
	'nullReasons',
];

const metricsPhases = ['plan', 'implement', 'verify', 'review', 'deliver'];

const emptyCounts = {
	reviewRounds: 0,
	fixRounds: 0,
	verificationFailures: 0,
	decisions: 0,
	doubts: 0,
	followUps: 0,
	openDoubts: 0,
	openFollowUps: 0,
};

const fullMetricsRoundOne = {
	n: 1,
	kind: 'first',
	start: isoAt('08:41'),
	end: isoAt('08:55'),
	critical: 2,
	warning: 3,
	confirmedCritical: 1,
	refuted: 1,
	byLens: { correctness_harness: { critical: 2, warning: 1 }, tests: { critical: 0, warning: 2 } },
};

function unobservedPhases(observed) {
	return Object.fromEntries(metricsPhases.map((phase) => [phase, observed[phase] ?? { start: null, end: null }]));
}

const fullMetricsText = [
	'issue EVAL-2709',
	'change none',
	'lane small-product',
	'size M',
	'environments harness,backend',
	'context unattended',
	'harnessVersion abc1234',
	`plan start ${isoAt('08:00')}`,
	`plan end ${isoAt('08:10')}`,
	`implement start ${isoAt('08:10')}`,
	`implement start ${isoAt('08:20')}`,
	'implementerBatches 1',
	'decision d1',
	'decision d2',
	'replan true',
	'ciFixRounds 1',
	'implementerBatches 3',
	'resumed',
	'verdict APPROVED con 2 warnings',
	`round 1 first start ${isoAt('08:41')}`,
	`round 1 first end ${isoAt('08:55')}`,
	'round 1 findings critical=2 warning=3 confirmed=1 refuted=1',
	'round 1 lens correctness_harness critical=2 warning=1',
	'round 1 lens tests critical=0 warning=2',
	`round 2 fix start ${isoAt('09:10')}`,
	`round 2 fix start ${isoAt('09:30')}`,
	'round 2 resumed',
	'',
].join('\n');

const bareMetricsText = [
	'issue EVAL-2709',
	'change none',
	'lane small-product',
	'environments harness',
	'context interactive',
	`plan start ${isoAt('08:00')}`,
	`plan end ${isoAt('08:10')}`,
	'',
].join('\n');

const tenMinuteApprovals = `${[approvalLine('ask', 'toolu_1', isoAt('08:00')), approvalLine('done', 'toolu_1', isoAt('08:10'))].join('\n')}\n`;

function blockArgsOf({
	metricsText = runMetricsText,
	events = [],
	sessionLog = sessionLogOf(['s1']),
	diff = null,
	diffError = null,
	codex = false,
} = {}) {
	return { metricsText, events, sessionLog, diff, diffError, codex };
}

describe('parseMetricsFile', () => {
	test('should read the identity, environments, harness version, verdict, counters with the last value winning, phases and rounds keeping the first of a repeated start when the metrics file records them', async () => {
		const { rounds, ...parsed } = parseMetricsFile(fullMetricsText);

		assert.deepEqual(parsed, {
			issue: 'EVAL-2709',
			change: 'none',
			lane: 'small-product',
			size: 'M',
			environments: ['harness', 'backend'],
			context: 'unattended',
			harnessVersion: 'abc1234',
			verdict: 'APPROVED con 2 warnings',
			endReason: null,
			counts: { ...emptyCounts, reviewRounds: 1, decisions: 2 },
			phases: unobservedPhases({ plan: { start: isoAt('08:00'), end: isoAt('08:10') }, implement: { start: isoAt('08:10'), end: null } }),
		});
		assert.deepEqual(rounds[0], fullMetricsRoundOne);
		assert.deepEqual(
			rounds.slice(1).map(({ n, kind, start, end }) => ({ n, kind, start, end })),
			[{ n: 2, kind: 'fix', start: isoAt('09:10'), end: null }],
		);
	});

	test('should count every registered Doubt and Follow-up as raised and the ones with no close line as open when the file records entries', async () => {
		const parsed = parseMetricsFile(
			[
				'decision d1',
				'decision d2',
				'decision d3',
				'doubt q1',
				'doubt q2',
				'doubt q3',
				'close q1 answered',
				'close q3 resolved',
				'followup f1',
				'followup f2',
				'close f2 fixed',
				'',
			].join('\n'),
		);

		assert.deepEqual(parsed.counts, { ...emptyCounts, decisions: 3, doubts: 3, followUps: 2, openDoubts: 1, openFollowUps: 1 });
	});

	test('should count the distinct rounds that have an end line as reviewRounds when the file records rounds', async () => {
		const twoEnded = parseMetricsFile(
			[
				`round 1 first start ${isoAt('08:41')}`,
				`round 1 first end ${isoAt('08:55')}`,
				`round 2 fix start ${isoAt('09:10')}`,
				`round 2 fix end ${isoAt('09:20')}`,
				'',
			].join('\n'),
		);
		const startOnly = parseMetricsFile([`round 1 first start ${isoAt('08:41')}`, ''].join('\n'));
		const oneEndedOneOpen = parseMetricsFile(
			[`round 1 first start ${isoAt('08:41')}`, `round 1 first end ${isoAt('08:55')}`, `round 2 fix start ${isoAt('09:10')}`, ''].join('\n'),
		);

		assert.equal(twoEnded.counts.reviewRounds, 2);
		assert.equal(startOnly.counts.reviewRounds, 0);
		assert.equal(oneEndedOneOpen.counts.reviewRounds, 1);
	});

	test('should ignore a reviewRounds line when the file carries one', async () => {
		const parsed = parseMetricsFile(
			['reviewRounds 5', `round 1 first start ${isoAt('08:41')}`, `round 1 first end ${isoAt('08:55')}`, 'reviewRounds 7', ''].join('\n'),
		);
		const withoutRounds = parseMetricsFile(['reviewRounds 5', ''].join('\n'));

		assert.equal(parsed.counts.reviewRounds, 1);
		assert.equal(withoutRounds.counts.reviewRounds, 0);
	});

	test('should not set the entry counts when the file carries a decisions, doubts or followUps counter line', async () => {
		const parsed = parseMetricsFile(['decisions 4', 'doubts 5', 'followUps 6', 'openDoubts 7', 'openFollowUps 8', ''].join('\n'));

		assert.deepEqual(parsed.counts, emptyCounts);
	});

	test('should give null identity values, zero counters, no round and unobserved phases when the file holds only a milestone', async () => {
		assert.deepEqual(parseMetricsFile(`plan start ${isoAt('08:00')}\n`), {
			issue: null,
			change: null,
			lane: null,
			size: null,
			environments: null,
			context: null,
			harnessVersion: null,
			verdict: null,
			endReason: null,
			phases: unobservedPhases({ plan: { start: isoAt('08:00'), end: null } }),
			counts: emptyCounts,
			rounds: [],
		});
	});

	test('should record the start and end of every phase from plan to deliver when the file closes each of them', async () => {
		const parsed = parseMetricsFile(
			metricsPhases.flatMap((phase, index) => [`${phase} start ${isoAt(`1${index}:00`)}`, `${phase} end ${isoAt(`1${index}:30`)}`]).join('\n'),
		);

		assert.deepEqual(
			parsed.phases,
			Object.fromEntries(metricsPhases.map((phase, index) => [phase, { start: isoAt(`1${index}:00`), end: isoAt(`1${index}:30`) }])),
		);
	});

	test('should read the end reason when the file records an end line', async () => {
		for (const reason of ['approved', 'stalled', 'early']) {
			assert.equal(parseMetricsFile(`end ${reason}\n`).endReason, reason, reason);
		}
	});

	test('should read needs-decision as the end reason when the file records an end needs-decision line', async () => {
		assert.equal(parseMetricsFile('end needs-decision\n').endReason, 'needs-decision');
	});

	test('should give a null end reason when the file records no end line', async () => {
		assert.equal(parseMetricsFile(fullMetricsText).endReason, null);
		assert.equal(parseMetricsFile('').endReason, null);
	});

	test('should keep the milestone lines when an end approved line sits next to a review end milestone', async () => {
		const parsed = parseMetricsFile([`review start ${isoAt('09:00')}`, `review end ${isoAt('09:30')}`, 'end approved', ''].join('\n'));

		assert.equal(parsed.endReason, 'approved');
		assert.deepEqual(parsed.phases.review, { start: isoAt('09:00'), end: isoAt('09:30') });
	});

	test('should ignore an unknown key, a non-integer counter, an unparsable milestone, a curate milestone, a ci milestone and the quality and resume lines when the metrics file carries them', async () => {
		const parsed = parseMetricsFile(
			[
				'plan start not-a-time',
				`plan start ${isoAt('08:00')}`,
				`curate start ${isoAt('08:20')}`,
				`ci start ${isoAt('08:30')}`,
				`ci end ${isoAt('08:40')}`,
				'reviewRounds two',
				'reviewRounds 2',
				'implementerBatches 4',
				'testWriterBatches 3',
				'someUnknownKey 5',
				'replan true',
				'ciFixRounds 1',
				'resumed',
				'round 1 resumed',
				'',
			].join('\n'),
		);

		assert.deepEqual(parsed.phases, unobservedPhases({ plan: { start: isoAt('08:00'), end: null } }));
		assert.deepEqual(parsed.counts, emptyCounts);
		for (const key of ['someUnknownKey', 'replan', 'quality', 'resumed', 'implementerBatches', 'testWriterBatches']) {
			assert.equal(key in parsed, false, `${key} is parsed`);
		}
		assert.equal('implementerBatches' in parsed.counts, false);
		assert.equal('testWriterBatches' in parsed.counts, false);
	});

	test('should read the latest verdict line when finalize appended one verdict per round', async () => {
		const parsed = parseMetricsFile(['verdict CHANGES_REQUESTED', 'verdict APPROVED', ''].join('\n'));
		const reversed = parseMetricsFile(['verdict APPROVED', 'verdict CHANGES_REQUESTED', ''].join('\n'));

		assert.equal(parsed.verdict, 'APPROVED');
		assert.equal(reversed.verdict, 'CHANGES_REQUESTED');
	});

	test('should publish the latest verdict line in the block when finalize appended one verdict per round', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: 'verdict CHANGES_REQUESTED\nverdict APPROVED\n', events: null }));

		assert.equal(block.verdict, 'APPROVED');
		assert.equal('verdict' in block.nullReasons, false);
	});
});

describe('buildRunMetricsBlock', () => {
	test('should build a v5 block with every key, zero counters, no round and a reason for each unrecorded size, harness version, verdict, diff and unobserved phase when the file records none', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));

		assert.equal(block.v, 5);
		assert.deepEqual(Object.keys(block).sort(), [...blockKeys].sort());
		assert.equal(block.diff, null);
		assert.deepEqual(block.counts, emptyCounts);
		assert.deepEqual(block.rounds, []);
		assert.deepEqual(block.environments, ['harness']);
		assert.equal(block.context, 'interactive');
		assert.equal(block.harnessVersion, null);
		assert.deepEqual(block.phases.plan, { start: isoAt('08:00'), end: isoAt('08:10'), idleMinutes: null });
		assert.equal(block.nullReasons.size, 'sin tamaño');
		assert.equal(block.nullReasons.harnessVersion, 'no registrado');
		assert.equal(block.nullReasons.verdict, 'sin veredicto');
		assert.equal(block.nullReasons.diff, 'no medido');
		assert.deepEqual(Object.keys(block.phases), metricsPhases);
		for (const phase of metricsPhases.slice(1)) {
			assert.deepEqual(block.phases[phase], { start: null, end: null, idleMinutes: null }, phase);
		}
		assert.deepEqual(
			Object.keys(block.nullReasons).filter((path) => path.startsWith('phases.')),
			metricsPhases.slice(1).map((phase) => `phases.${phase}`),
		);
		assert.equal(block.nullReasons['phases.implement'], 'no observado');
	});

	test('should record the identity, environments, context, harness version, size, verdict, counters, rounds and diff of the run and give none of them a null reason', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: fullMetricsText, events: null, diff: { files: 2, added: 10, removed: 3 } }));
		const { phases, ...parsed } = parseMetricsFile(fullMetricsText);

		for (const [key, value] of Object.entries(parsed)) assert.deepEqual(block[key], value, key);
		assert.deepEqual(block.diff, { files: 2, added: 10, removed: 3 });
		for (const path of ['issue', 'size', 'environments', 'context', 'harnessVersion', 'verdict', 'diff', 'phases.plan']) {
			assert.equal(path in block.nullReasons, false, `${path} is given a null reason`);
		}
		assert.equal(block.nullReasons['phases.implement'], 'no observado');
	});

	test('should publish the end reason right after the verdict when the file records an end line', async () => {
		for (const reason of ['stalled', 'approved']) {
			const block = buildRunMetricsBlock(blockArgsOf({ metricsText: `verdict CHANGES\nend ${reason}\n`, events: null }));

			assert.equal(block.endReason, reason, reason);
			assert.equal('endReason' in block.nullReasons, false, reason);
			const keys = Object.keys(block);
			assert.equal(keys[keys.indexOf('verdict') + 1], 'endReason');
		}
	});

	test('should carry needs-decision as the end reason of the block when the file records an end needs-decision line', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: 'verdict CHANGES\nend needs-decision\n', events: null }));

		assert.equal(block.endReason, 'needs-decision');
		assert.equal('endReason' in block.nullReasons, false);
	});

	test('should give a null end reason with the reason no registrado when the file records no end line', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));

		assert.equal(block.endReason, null);
		assert.equal(block.nullReasons.endReason, 'no registrado');
	});

	test('should give the diff error as the null reason of the diff when the diff could not be measured', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ diff: null, diffError: 'error: fatal: bad revision' }));

		assert.equal(block.diff, null);
		assert.equal(block.nullReasons.diff, 'error: fatal: bad revision');
	});

	test('should give every token bucket and the role and model rows null with the reason receptor no disponible, and every idle time null, when the receiver did not answer', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ events: null }));

		assert.deepEqual(block.tokens, unmeasuredBlockTokens('receptor no disponible'));
		for (const phase of ['plan', 'implement']) {
			assert.equal(block.phases[phase]?.idleMinutes, null, `${phase} idleMinutes`);
		}
	});

	test('should give every token bucket and the role and model rows null with the reason Codex for a Codex run, whatever the events', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ codex: true, events: [tokenEvent(isoAt('08:05'), { input: 100 })] }));

		assert.deepEqual(block.tokens, unmeasuredBlockTokens('Codex'));
	});
});

describe('buildRunMetricsBlock tokens', () => {
	const metricsText = metricsTextOf([
		`plan start ${isoAt('08:00')}`,
		`plan end ${isoAt('09:00')}`,
		`review start ${isoAt('09:00')}`,
		`round 1 first start ${isoAt('09:00')}`,
		`round 1 first end ${isoAt('09:30')}`,
		`round 2 fix start ${isoAt('10:00')}`,
		`round 2 fix end ${isoAt('10:30')}`,
		`round 3 fix start ${isoAt('11:00')}`,
		`round 3 fix end ${isoAt('11:30')}`,
		`review end ${isoAt('12:00')}`,
	]);
	const sessionLog = sessionLogOf(
		['s1'],
		[
			['p1', 'implementer'],
			['r1c', 'reviewer-correctness'],
			['r1v', 'finding-verifier'],
			['f1i', 'implementer'],
			['f1t', 'test-writer'],
			['r2t', 'reviewer-tests'],
			['f2i', 'implementer'],
			['r3s', 'reviewer-security'],
		].map(([agentId, agentType]) => ({ session: 's1', agentId, agentType })),
	);
	const events = [
		tokenEvent(isoAt('08:10'), { input: 100 }),
		tokenEvent(isoAt('08:20'), { agentId: 'p1', input: 50, output: 5 }),
		tokenEvent(isoAt('09:05'), { agentId: 'r1c', input: 1000, output: 100, cacheRead: 4000, cacheCreation: 500 }),
		tokenEvent(isoAt('09:10'), { agentId: 'r1c', input: 200, output: 50, cacheRead: 6000 }),
		tokenEvent(isoAt('09:20'), { agentId: 'r1v', input: 300, output: 30 }),
		tokenEvent(isoAt('09:35'), { agentId: 'f1i', input: 400, output: 40, cacheRead: 1000 }),
		tokenEvent(isoAt('09:45'), { agentId: 'f1t', input: 100, output: 10 }),
		tokenEvent(isoAt('09:50'), { input: 10 }),
		tokenEvent(isoAt('10:05'), { agentId: 'r2t', input: 500, output: 50 }),
		tokenEvent(isoAt('10:10'), { agentId: 'f1i', input: 20, output: 2 }),
		tokenEvent(isoAt('10:40'), { agentId: 'f2i', input: 600, output: 60 }),
		tokenEvent(isoAt('11:05'), { agentId: 'r3s', input: 700, output: 70 }),
		tokenEvent(isoAt('11:10'), { querySource: 'auxiliary', input: 5 }),
	];

	test('should give one row per role and model over every run event, orchestrator and auxiliary included, with requests, peak context and tokens, in the order of its first event', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(tokens.byRoleModel, [
			{
				role: 'orchestrator',
				model: 'opus',
				requests: 2,
				agents: 0,
				peakContext: 100,
				input: 110,
				output: 0,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
			{
				role: 'implementer',
				model: 'opus',
				requests: 4,
				agents: 3,
				peakContext: 1400,
				input: 1070,
				output: 107,
				cacheRead: 1000,
				cacheCreation: 0,
				cacheRatio: 0.483,
			},
			{
				role: 'reviewer-correctness',
				model: 'opus',
				requests: 2,
				agents: 1,
				peakContext: 6200,
				input: 1200,
				output: 150,
				cacheRead: 10000,
				cacheCreation: 500,
				cacheRatio: 0.855,
			},
			{
				role: 'finding-verifier',
				model: 'opus',
				requests: 1,
				agents: 1,
				peakContext: 300,
				input: 300,
				output: 30,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
			{
				role: 'test-writer',
				model: 'opus',
				requests: 1,
				agents: 1,
				peakContext: 100,
				input: 100,
				output: 10,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
			{
				role: 'reviewer-tests',
				model: 'opus',
				requests: 1,
				agents: 1,
				peakContext: 500,
				input: 500,
				output: 50,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
			{
				role: 'reviewer-security',
				model: 'opus',
				requests: 1,
				agents: 1,
				peakContext: 700,
				input: 700,
				output: 70,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
			{
				role: 'auxiliary',
				model: 'opus',
				requests: 1,
				agents: 0,
				peakContext: 5,
				input: 5,
				output: 0,
				cacheRead: 0,
				cacheCreation: 0,
				cacheRatio: 0,
			},
		]);
		assert.equal('agents' in tokens, false);
		assert.equal('agentsOmitted' in tokens, false);
	});

	test('should keep one row per run agent grouped under its role and never omit the rows when 61 agents ran', async () => {
		const ran = Array.from({ length: 61 }, (_, index) => ({ session: 's1', agentId: `a${index}`, agentType: 'implementer' }));

		const { tokens } = buildRunMetricsBlock(
			blockArgsOf({ sessionLog: sessionLogOf(['s1'], ran), events: ran.map(({ agentId }) => tokenEvent(isoAt('08:05'), { agentId, input: 1 })) }),
		);

		assert.deepEqual(
			tokens.byRoleModel?.map(({ role, model, requests, agents }) => [role, model, requests, agents]),
			[['implementer', 'opus', 61, 61]],
		);
		assert.equal('agentsOmitted' in tokens, false);
	});

	test('should key the model buckets by tier alias, merging every model id of one tier and keeping an unknown model apart, and split a role across its models', async () => {
		const mixedEvents = [
			tokenEvent(isoAt('08:05'), { model: 'claude-opus-5-5', input: 10 }),
			tokenEvent(isoAt('08:06'), { model: 'claude-opus-4-1-20250805', input: 20 }),
			tokenEvent(isoAt('08:07'), { model: 'claude-sonnet-5-5', input: 30 }),
			tokenEvent(isoAt('08:08'), { model: 'claude-haiku-5-5', input: 40 }),
			tokenEvent(isoAt('08:09'), { model: 'acme-model-1', input: 50 }),
		];

		const { tokens } = buildRunMetricsBlock(blockArgsOf({ events: mixedEvents }));

		assert.deepEqual(Object.keys(tokens.byModel ?? {}), ['opus', 'sonnet', 'haiku', 'desconocido']);
		assert.deepEqual(tokens.byModel?.opus, bucket(30, 0, 0, 0, 0));
		assert.deepEqual(
			tokens.byRoleModel?.map(({ role, model, requests, input }) => [role, model, requests, input]),
			[
				['orchestrator', 'opus', 2, 30],
				['orchestrator', 'sonnet', 1, 30],
				['orchestrator', 'haiku', 1, 40],
				['orchestrator', 'desconocido', 1, 50],
			],
		);
	});

	test('should keep the total and role buckets exactly as summarizeTokens gives them and the model bucket of one tier as the total', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));
		const summary = summarizeTokens({ events, sessionLog, metricsText, codex: false });

		assert.deepEqual(
			{ total: tokens.total, byRole: tokens.byRole, byModel: tokens.byModel },
			{ total: summary.total, byRole: summary.byRole, byModel: { opus: summary.total } },
		);
	});
});

describe('buildRunMetricsBlock idle time', () => {
	const metricsText = metricsTextOf([
		`plan start ${isoAt('07:50')}`,
		`plan end ${isoAt('08:00')}`,
		`implement start ${isoAt('08:00')}`,
		`implement end ${isoAt('09:30')}`,
		`verify start ${isoAt('09:30')}`,
		`verify end ${isoAt('09:42:30')}`,
		`review start ${isoAt('09:42:30')}`,
		`deliver start ${isoAt('10:00')}`,
		`deliver end ${isoAt('10:10:06')}`,
	]);
	const sessionLog = sessionLogOf(['s1'], [{ session: 's1', agentId: 'a1', agentType: 'implementer' }]);
	const events = [
		tokenEvent(isoAt('08:05'), { input: 10 }),
		tokenEvent(isoAt('08:15'), { input: 10 }),
		tokenEvent(isoAt('08:25'), { session: 's2', input: 10 }),
		tokenEvent(isoAt('08:55'), { agentId: 'a1', input: 10 }),
		tokenEvent(isoAt('09:05'), { input: 10 }),
		tokenEvent(isoAt('09:15'), { input: 10 }),
		tokenEvent(isoAt('09:25'), { input: 10 }),
	];

	test('should report 40 idle minutes when a phase has one 40-minute gap and gaps of at most 10 minutes otherwise, ignoring another run session', async () => {
		const { phases } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(phases?.implement, { start: isoAt('08:00'), end: isoAt('09:30'), idleMinutes: 40 });
	});

	test('should give a null idle time when the phase is not closed', async () => {
		const { phases } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(phases?.review, { start: isoAt('09:42:30'), end: null, idleMinutes: null });
	});
});

describe('buildRunMetricsBlock open phases', () => {
	test('should give the deliverer its own role and model row in the block and in the section when deliver is started and never closed', () => {
		const metricsText = metricsTextOf([
			`review start ${isoAt('10:00')}`,
			`round 1 first start ${isoAt('10:00')}`,
			`review end ${isoAt('10:30')}`,
			`deliver start ${isoAt('10:30')}`,
		]);
		const sessionLog = sessionLogOf(
			['s1'],
			[
				{ session: 's1', agentId: 'panel', agentType: 'reviewer-correctness' },
				{ session: 's1', agentId: 'deliverer', agentType: 'deliverer' },
			],
		);
		const events = [tokenEvent(isoAt('10:10'), { agentId: 'panel', input: 20 }), tokenEvent(isoAt('11:30'), { agentId: 'deliverer', input: 30 })];

		const block = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(
			(block.tokens.byRoleModel ?? []).map(({ role, model, requests }) => [role, model, requests]),
			[
				['reviewer-correctness', 'opus', 1],
				['deliverer', 'opus', 1],
			],
		);
		assert.deepEqual(
			captionedTableOf(renderMetricsSection(block))?.rows.map((cells) => cells.slice(0, 5)),
			[
				['reviewer-correctness', 'opus', '1', '1', '20'],
				['deliverer', 'opus', '1', '1', '30'],
			],
		);
	});

	test('should end the deliver phase at deliver end when the CI loop runs inside the deliver phase', () => {
		const metricsText = metricsTextOf([
			`review start ${isoAt('10:00')}`,
			`review end ${isoAt('10:30')}`,
			`deliver start ${isoAt('10:30')}`,
			`ci start ${isoAt('10:45')}`,
			`ci end ${isoAt('11:30')}`,
			`deliver end ${isoAt('11:40')}`,
		]);
		const sessionLog = sessionLogOf(['s1'], [{ session: 's1', agentId: 'deliverer', agentType: 'deliverer' }]);
		const events = [tokenEvent(isoAt('11:35'), { agentId: 'deliverer', input: 30 })];

		const block = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual({ start: block.phases?.deliver?.start, end: block.phases?.deliver?.end }, { start: isoAt('10:30'), end: isoAt('11:40') });
		assert.ok(
			renderMetricsSection(block)
				.split('\n')
				.some((line) => line.startsWith('| deliver | 10:30:00Z | 11:40:00Z | 70 |')),
			'the section closes the deliver row at deliver end',
		);
	});
});

describe('modelAliasOf', () => {
	test('should give the tier alias contained in the model id', () => {
		assert.equal(modelAliasOf('claude-opus-5-5'), 'opus');
		assert.equal(modelAliasOf('claude-sonnet-5-5'), 'sonnet');
		assert.equal(modelAliasOf('claude-haiku-5-5'), 'haiku');
	});

	test('should give the tier alias when the model id is dated, versioned or carries a prefix or suffix', () => {
		assert.equal(modelAliasOf('claude-opus-4-1-20250805'), 'opus');
		assert.equal(modelAliasOf('claude-3-5-haiku-20241022'), 'haiku');
		assert.equal(modelAliasOf('claude-sonnet-5-5[1m]'), 'sonnet');
	});

	test('should give the first of opus, sonnet and haiku when the id contains several', () => {
		assert.equal(modelAliasOf('claude-haiku-sonnet-opus'), 'opus');
		assert.equal(modelAliasOf('haiku-sonnet'), 'sonnet');
	});

	test('should give desconocido when the id names no tier or is empty', () => {
		assert.equal(modelAliasOf('gpt-5'), 'desconocido');
		assert.equal(modelAliasOf('acme-model-1'), 'desconocido');
		assert.equal(modelAliasOf('desconocido'), 'desconocido');
		assert.equal(modelAliasOf(''), 'desconocido');
	});
});

describe('roleModelGroupsOf', () => {
	const groupsLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'a1', agentType: 'implementer' },
			{ session: 's1', agentId: 'a2', agentType: 'implementer' },
		],
	);
	const groupsRun = (events) => collectRunEvents({ events, sessionLog: groupsLog, metricsText: runMetricsText, codex: false });

	test('should group every run event by role and model alias in first-event order, merging the agents of one role and the ids of one tier', () => {
		const first = tokenEvent('2026-11-05T08:05:00Z', { input: 1 });
		const second = tokenEvent('2026-11-05T08:10:00Z', { agentId: 'a1', model: 'claude-sonnet-5-5', input: 2 });
		const third = tokenEvent('2026-11-05T08:15:00Z', { agentId: 'a2', model: sonnet, input: 3 });
		const fourth = tokenEvent('2026-11-05T08:20:00Z', { model: 'claude-opus-4-1-20250805', input: 4 });
		const fifth = tokenEvent('2026-11-05T08:25:00Z', { agentId: 'a1', model: 'claude-haiku-5-5', input: 5 });
		const sixth = tokenEvent('2026-11-05T08:30:00Z', { querySource: 'auxiliary', model: 'acme-model-1', input: 6 });
		const run = groupsRun([first, second, third, fourth, fifth, sixth]);

		assert.deepEqual(roleModelGroupsOf(run.runEvents, run.agentTypes), [
			{ role: 'orchestrator', model: 'opus', events: [first, fourth] },
			{ role: 'implementer', model: 'sonnet', events: [second, third] },
			{ role: 'implementer', model: 'haiku', events: [fifth] },
			{ role: 'auxiliary', model: 'desconocido', events: [sixth] },
		]);
	});

	test('should give the role unknown to the agent log as desconocido and nothing for no event', () => {
		const orphan = tokenEvent('2026-11-05T08:05:00Z', { agentId: 'ghost', input: 1 });
		const run = groupsRun([orphan]);

		assert.deepEqual(roleModelGroupsOf(run.runEvents, run.agentTypes), [{ role: 'desconocido', model: 'opus', events: [orphan] }]);
		assert.deepEqual(roleModelGroupsOf([], new Map()), []);
	});
});

describe('renderRunMetricsComment', () => {
	test('should render the block as one run-metrics comment line that parseRunMetrics reads back', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ events: [tokenEvent(isoAt('08:05'), { input: 100, output: 10 })] }));

		const comment = renderRunMetricsComment(block);

		assert.equal(comment.includes('\n'), false, 'the comment spans more than one line');
		assert.match(comment, /^<!-- run-metrics \{.*\} -->$/);
		assert.deepEqual(parseRunMetrics(comment), block);
	});
});

describe('main block', () => {
	const orchestratorEvent = tokenEvent(isoAt('08:05'), { input: 100, output: 10, cacheRead: 300, cacheCreation: 100 });
	const orchestratorBucket = bucket(100, 10, 300, 100, 0.6);

	function runBlock(runOptions, extraArgs = []) {
		return withTokensRun(runOptions, ({ log, metricsFile }) => runMain(['block', log, metricsFile, ...extraArgs], unreachableFetch));
	}

	test('should print the v5 block as one run-metrics comment line with the tokens of tokens.md, and exit 0', () => {
		const { code, stdout, stderr } = runBlock({ events: [orchestratorEvent] });

		assert.equal(code, 0, stderr);
		assert.match(stdout, /^<!-- run-metrics \{.*\} -->\n$/);
		const block = parseRunMetrics(stdout);
		assert.equal(block.v, 5);
		assert.deepEqual(block.tokens.total, orchestratorBucket);
		assert.equal(block.diff, null);
		assert.equal(block.nullReasons.diff, 'no medido');
	});

	test('should print a block whose tokens are unmeasured with the reason receptor no disponible and exit 0 when the events log is missing', () => {
		const { code, stdout, stderr } = runBlock({ events: null });

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout).tokens, unmeasuredBlockTokens('receptor no disponible'));
	});

	test('should print a block whose tokens are unmeasured with the reason Codex when --codex is passed', () => {
		const { code, stdout, stderr } = runBlock({ events: [orchestratorEvent] }, ['--codex']);

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout).tokens, unmeasuredBlockTokens('Codex'));
	});

	test('should measure the diff from the merge base when --base is passed, and give a null diff with an error reason and exit 0 when the base is unknown', () => {
		const results = withDiffRepo((cwd) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return {
					measured: runBlock({ events: [orchestratorEvent] }, ['--base', 'base']),
					failed: runBlock({ events: [orchestratorEvent] }, ['--base', 'no-such-ref']),
				};
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(results.measured.code, 0, results.measured.stderr);
		assert.deepEqual(parseRunMetrics(results.measured.stdout).diff, { files: 4, added: 5, removed: 3 });
		assert.equal(results.failed.code, 0, results.failed.stderr);
		const failedBlock = parseRunMetrics(results.failed.stdout);
		assert.equal(failedBlock.diff, null);
		assert.match(failedBlock.nullReasons.diff, /^error: /);
	});

	test('should print the end reason in the run-metrics comment when the metrics file records an end line', () => {
		const metricsText = `${runMetricsText}end stalled\n`;

		const { code, stdout, stderr } = withTokensRun({ events: [orchestratorEvent], metricsText }, ({ log, metricsFile }) =>
			runMain(['block', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.equal(parseRunMetrics(stdout).endReason, 'stalled');
	});

	test('should return 2 with the usage on stderr and print nothing when the block subcommand lacks an operand, has one too many or an unknown flag', () => {
		for (const argv of [['block'], ['block', 'log.jsonl'], ['block', 'a', 'b', 'c'], ['block', 'a', 'b', '--bogus'], ['block', 'a', 'b', '--base']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /block <events log> <metrics file>/);
		}
	});

	test('should print the run-metrics comment when the block subcommand runs from the command line', () => {
		const result = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			spawnSync(process.execPath, [scriptPath, 'block', log, metricsFile], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /^<!-- run-metrics \{.*\} -->\n$/);
	});
});

describe('main entries', () => {
	const binding = loadRepositoryBinding();
	const none = resolveProjectKey(binding, 'reports.none');
	const followUpsHeading = `## ${resolveProjectKey(binding, 'reports.sections.follow_ups')}`;

	function withEntries({ lines, entries }, use) {
		const directory = mkdtempSync(join(tmpdir(), 'run-metrics-entries-'));
		try {
			const metricsFile = join(directory, 'metrics_none.md');
			writeFileSync(metricsFile, `${lines.join('\n')}\n`);
			for (const [id, text] of Object.entries(entries)) writeFileSync(join(directory, `entry_${id}.md`), `${text}\n`);
			return use(metricsFile);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	}

	function entriesOf(operand, fixture) {
		return withEntries(fixture, (metricsFile) => runMain(['entries', metricsFile, operand], unreachableFetch));
	}

	function bodyOf(stdout) {
		return stdout.trimEnd().split('\n').filter(Boolean);
	}

	test('should print the Doubts heading then the open Doubts files in registration order with the what-change ones first, closed ones omitted, when entries runs on doubts', () => {
		const { code, stdout, stderr } = entriesOf('doubts', {
			lines: ['issue FRE-67', 'doubt q1', 'doubt q2', 'doubt q3', 'doubt q4', 'close q4 answered', 'decision d1'],
			entries: {
				q1: 'q1 plain first',
				q2: 'q2 what-change second',
				q3: 'q3 plain third',
				q4: 'q4 closed one',
				d1: 'd1 decision text',
			},
		});

		assert.equal(code, 0, stderr);
		assert.equal(bodyOf(stdout)[0], '## Doubts');
		assert.deepEqual(bodyOf(stdout).slice(1), ['q2 what-change second', 'q1 plain first', 'q3 plain third']);
	});

	test('should print the Decisions heading then every decision file in registration order when entries runs on decisions', () => {
		const { code, stdout, stderr } = entriesOf('decisions', {
			lines: ['issue FRE-67', 'decision d2', 'doubt q1', 'decision d1'],
			entries: { d1: 'd1 text', d2: 'd2 text', q1: 'q1 text' },
		});

		assert.equal(code, 0, stderr);
		assert.deepEqual(bodyOf(stdout), ['## Decisions', 'd2 text', 'd1 text']);
	});

	test('should print the Follow-ups heading from the binding then the open Follow-ups files, closed ones omitted, when entries runs on follow-ups', () => {
		const { code, stdout, stderr } = entriesOf('follow-ups', {
			lines: ['issue FRE-67', 'followup f1', 'followup f2', 'followup f3', 'close f2 fixed'],
			entries: { f1: 'f1 text', f2: 'f2 text', f3: 'f3 text' },
		});

		assert.equal(code, 0, stderr);
		assert.deepEqual(bodyOf(stdout), [followUpsHeading, 'f1 text', 'f3 text']);
	});

	test('should print the heading and the binding none text when the operand has no open entry', () => {
		for (const [operand, heading] of [
			['doubts', '## Doubts'],
			['decisions', '## Decisions'],
			['follow-ups', followUpsHeading],
		]) {
			const { code, stdout, stderr } = entriesOf(operand, {
				lines: ['issue FRE-67', 'doubt q1', 'close q1 resolved', 'followup f1', 'close f1 fixed'],
				entries: { q1: 'q1 text', f1: 'f1 text' },
			});

			assert.equal(code, 0, `${operand}: ${stderr}`);
			assert.deepEqual(bodyOf(stdout), [heading, none], operand);
		}
	});

	test('should exit 1 naming the operand when entries gets an unknown operand', () => {
		const { code, stdout, stderr } = entriesOf('questions', { lines: ['issue FRE-67'], entries: {} });

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /questions/);
	});

	test('should exit 1 naming the entry file when an open entry has no file next to the metrics file', () => {
		const { code, stdout, stderr } = entriesOf('doubts', { lines: ['issue FRE-67', 'doubt q1'], entries: {} });

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /entry_q1\.md/);
	});
});

describe('main section', () => {
	const sectionMetricsText = metricsTextOf([
		`plan start ${isoAt('08:00')}`,
		`plan end ${isoAt('08:20')}`,
		`implement start ${isoAt('08:20')}`,
		`implement end ${isoAt('08:50:30')}`,
		`verify start ${isoAt('08:50:30')}`,
		`verify end ${isoAt('09:00:30')}`,
		`review start ${isoAt('09:00:30')}`,
		`round 1 first start ${isoAt('09:01')}`,
		`round 1 first end ${isoAt('09:15')}`,
		'round 1 findings critical=2 warning=3 confirmed=1 refuted=1',
		'round 1 lens correctness_harness critical=2 warning=1',
		'round 1 lens tests critical=0 warning=2',
		`round 2 fix start ${isoAt('09:20')}`,
		`round 2 fix end ${isoAt('09:30:30')}`,
		'round 2 findings critical=0 warning=0 confirmed=0 refuted=0',
		`review end ${isoAt('09:40:30')}`,
		`deliver start ${isoAt('09:40:30')}`,
		`deliver end ${isoAt('09:50:30')}`,
		`ci start ${isoAt('09:50:30')}`,
		'harnessVersion abc1234',
		'fixRounds 1',
		'ciFixRounds 1',
		'resumed',
		'verdict APPROVED',
	]);
	const sectionEvents = [
		tokenEvent(isoAt('08:05'), { input: 100, output: 10 }),
		...['08:25', '08:35', '08:45', '09:05', '09:15', '09:25', '09:35'].map((time) => tokenEvent(isoAt(time), { input: 10 })),
	];

	function runSection(runOptions, extraArgs = []) {
		return withTokensRun({ metricsText: sectionMetricsText, ...runOptions }, ({ log, metricsFile }) => {
			const codexArgs = extraArgs.filter((argument) => argument === '--codex');
			return {
				section: runMain(['section', log, metricsFile, ...extraArgs], unreachableFetch),
				block: runMain(['block', log, metricsFile, ...extraArgs], unreachableFetch),
				tokensTable: runMain(['tokens', log, metricsFile, '--table', ...codexArgs], unreachableFetch),
			};
		});
	}

	function bulletLinesOf(stdout) {
		return stdout.split('\n').filter((line) => line.startsWith('- '));
	}

	const phasesHeader = ['| fase | inicio | fin | duración (min) | inactivo (min) |', '|---|---|---|---|---|'];
	const roundsHeader = [
		'| ronda | tipo | inicio | fin | duración (min) | critical | warning | confirmed | refuted | por lente |',
		'|---|---|---|---|---|---|---|---|---|---|',
	];

	test('should print the heading, the phases and rounds tables, the bullet lines, the tokens table and the run-metrics comment last, and exit 0, when a run with rounds and only orchestrator events is measured', () => {
		const { section, block, tokensTable } = runSection({ events: sectionEvents });

		assert.equal(section.code, 0, section.stderr);
		assert.equal(block.code, 0, block.stderr);
		assert.equal(tokensTable.code, 0, tokensTable.stderr);
		assert.ok(tokensTable.stdout.endsWith('\n'));
		const expected = [
			'## Métricas',
			'',
			...phasesHeader,
			'| plan | 08:00:00Z | 08:20:00Z | 20 | 15 |',
			'| implement | 08:20:00Z | 08:50:30Z | 30.5 | 0 |',
			'| verify | 08:50:30Z | 09:00:30Z | 10 | 0 |',
			'| review | 09:00:30Z | 09:40:30Z | 40 | 0 |',
			'| deliver | 09:40:30Z | 09:50:30Z | 10 | 0 |',
			'',
			...roundsHeader,
			'| 1 | first | 09:01:00Z | 09:15:00Z | 14 | 2 | 3 | 1 | 1 | correctness_harness 2/1, tests 0/2 |',
			'| 2 | fix | 09:20:00Z | 09:30:30Z | 10.5 | 0 | 0 | 0 | 0 | — |',
			'',
			'- Versión del harness: abc1234',
			'- Contadores: fixRounds=1, verificationFailures=0, reviewRounds=2, decisions=0, doubts=0, followUps=0, openDoubts=0, openFollowUps=0',
			'- Diff: — (no medido)',
			'- Veredicto: APPROVED',
			'',
			tokensTable.stdout.slice(0, -1),
			'',
			roleModelCaption,
			'',
			roleModelHeader,
			'|---|---|---|---|---|---|---|',
			`| orchestrator | opus | 0 | 8 | 180 | 100 | ${dollarCell(sectionEvents)} |`,
			'',
			block.stdout,
		].join('\n');
		assert.equal(section.stdout, expected);
	});

	function tokenPartOf(stdout) {
		const parts = stdout.split('\n\n');
		const first = parts.findIndex((part) => part.startsWith('**Tokens por rol**') || part.startsWith('Tokens: no medido'));
		const roleModel = parts.findIndex((part) => part.startsWith(roleModelCaption));
		return `${parts.slice(first, roleModel === -1 ? -1 : roleModel).join('\n\n')}\n`;
	}

	test('should print the same Tokens por rol table as tokens --table and the same last line as block for the same files, with ## Métricas first, also for a Codex run', () => {
		for (const extraArgs of [[], ['--codex']]) {
			const { section, block, tokensTable } = runSection({ events: sectionEvents }, extraArgs);

			assert.equal(section.code, 0, section.stderr);
			const parts = section.stdout.split('\n\n');
			assert.equal(parts[0], '## Métricas', `the section does not start with its heading for ${extraArgs.join(' ')}`);
			assert.equal(parts.at(-1), block.stdout, `the last line is not the block output for ${extraArgs.join(' ')}`);
			assert.equal(tokenPartOf(section.stdout), tokensTable.stdout, `the tokens part differs from tokens --table for ${extraArgs.join(' ')}`);
			assert.ok(section.stdout.endsWith(' -->\n') && !section.stdout.endsWith('\n\n'), 'the section does not end with one newline after the comment');
		}
	});

	test('should print the role token table with its caption as its token part, the same as tokens --table', () => {
		const { section, tokensTable } = runSection({ events: sectionEvents });

		assert.equal(section.code, 0, section.stderr);
		const tokenPart = tokenPartOf(section.stdout);
		assert.equal(tokenPart, tokensTable.stdout);
		const { roleCaption, roleRows } = tokenTablesOf(tokenPart);
		assert.equal(roleCaption, '**Tokens por rol**', tokenPart);
		assert.equal(roleRows.at(-1)?.[0], 'total');
	});

	test('should keep the run-metrics comment at schema 5 with no cost or money field, identical to the block output, when the tables show costs', () => {
		const { section, block } = runSection({ events: sectionEvents });

		assert.equal(block.code, 0, block.stderr);
		assert.equal(section.stdout.split('\n\n').at(-1), block.stdout);
		assert.match(block.stdout, /^<!-- run-metrics \{.*\} -->\n$/);
		const json = block.stdout.slice('<!-- run-metrics '.length, -' -->\n'.length);
		assert.equal(JSON.parse(json).v, 5);
		assert.equal(/coste|cost|\$|precio|dollar|usd/i.test(json), false, json);
	});

	test('should return 2 with the usage on stderr and print nothing when the section subcommand lacks an operand, has one too many or an unknown flag', () => {
		for (const argv of [
			['section'],
			['section', 'log.jsonl'],
			['section', 'a', 'b', 'c'],
			['section', 'a', 'b', '--bogus'],
			['section', 'a', 'b', '--base'],
		]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /section <events log> <metrics file>/);
		}
	});

	test('should print the section when the section subcommand runs from the command line', () => {
		const result = withTokensRun({ events: sectionEvents, metricsText: sectionMetricsText }, ({ log, metricsFile }) =>
			spawnSync(process.execPath, [scriptPath, 'section', log, metricsFile], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /^## Métricas\n\n\| fase \| inicio \|[\s\S]*\n\*\*Tokens por rol\*\*\n\n[\s\S]*\n<!-- run-metrics \{.*\} -->\n$/);
	});

	test('should keep the block subcommand usage message naming block and its flags after the section subcommand was added', () => {
		const { code, stdout, stderr } = runMain(['block', 'log.jsonl'], unreachableFetch);

		assert.equal(code, 2);
		assert.equal(stdout, '');
		assert.equal(
			stderr.split('\n')[0],
			'run-metrics: block takes an events log, a metrics file and optionally --codex and --base <ref> or --worktree',
		);
		assert.match(stderr, /run-metrics\.mjs block <events log> <metrics file> \[--codex\] \[--base <ref> \| --worktree\]/);
	});

	test('should keep the ## Métricas heading and the Tokens por rol table when the metrics are reduced to tokens and cost per role', () => {
		const { section } = runSection({ events: sectionEvents });

		assert.equal(section.code, 0, section.stderr);
		assert.equal(section.stdout.split('\n\n')[0], '## Métricas');
		assert.ok(section.stdout.split('\n').includes('**Tokens por rol**'), section.stdout);
	});

	const agentSessionLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'impl', agentType: 'implementer' },
			{ session: 's1', agentId: 'panel', agentType: 'reviewer-correctness' },
		],
	);
	const agentEvents = [
		...sectionEvents,
		tokenEvent(isoAt('08:30'), { agentId: 'impl', model: sonnet, input: 1000, output: 100 }),
		tokenEvent(isoAt('09:05'), { agentId: 'panel', input: 2000, output: 200 }),
	];

	test('should print the Tokens por rol y modelo table after the role table and before the comment with the alias, requests, tokens, peak context and cost of each role and model, when the section subcommand runs', () => {
		const section = withTokensRun({ events: agentEvents, sessionLog: agentSessionLog, metricsText: sectionMetricsText }, ({ log, metricsFile }) =>
			runMain(['section', log, metricsFile], unreachableFetch),
		);

		assert.equal(section.code, 0, section.stderr);
		const lines = section.stdout.split('\n');
		const table = captionedTableOf(section.stdout);
		assert.ok(table, section.stdout);
		assert.ok(table.caption > lines.indexOf('**Tokens por rol**'), section.stdout);
		assert.equal(lines.at(-2)?.startsWith('<!-- run-metrics '), true);
		assert.equal(table.header, roleModelHeader);
		assert.deepEqual(table.rows, [
			['orchestrator', 'opus', '0', '8', '180', '100', dollarCell(sectionEvents)],
			['implementer', 'sonnet', '1', '1', '1100', '1000', dollarCell([agentEvents[8]])],
			['reviewer-correctness', 'opus', '1', '1', '2200', '2000', dollarCell([agentEvents[9]])],
		]);
	});

	test('should print no full model id in the whole section or block of a run whose events use the opus, sonnet and haiku ids, only their alias', () => {
		const events = [
			tokenEvent(isoAt('08:05'), { model: 'claude-opus-5-5', input: 100, output: 10 }),
			tokenEvent(isoAt('08:30'), { agentId: 'impl', model: 'claude-sonnet-5-5', input: 1000, output: 100 }),
			tokenEvent(isoAt('09:05'), { agentId: 'panel', model: 'claude-haiku-5-5', input: 2000, output: 200 }),
			tokenEvent(isoAt('09:06'), { agentId: 'panel', model: 'claude-opus-5-5', input: 3000, output: 300 }),
		];

		const { section, block } = runSection({ events, sessionLog: agentSessionLog });

		assert.equal(section.code, 0, section.stderr);
		assert.equal(block.code, 0, block.stderr);
		for (const stdout of [section.stdout, block.stdout]) {
			assert.deepEqual(fullModelIdsIn(stdout), []);
			assert.equal(/claude-/.test(stdout), false, stdout);
		}
		assert.deepEqual(
			captionedTableOf(section.stdout)?.rows.map((cells) => cells.slice(0, 4)),
			[
				['orchestrator', 'opus', '0', '1'],
				['implementer', 'sonnet', '1', '1'],
				['reviewer-correctness', 'haiku', '1', '1'],
				['reviewer-correctness', 'opus', '1', '1'],
			],
		);
		assert.deepEqual(Object.keys(parseRunMetrics(block.stdout).tokens.byModel), ['opus', 'sonnet', 'haiku']);
	});

	test('should price a role and model row from the full ids of its events and read sin precio for a row with an unpriced model', () => {
		const events = [
			tokenEvent(isoAt('08:05'), { model: 'claude-opus-5-5', input: 1_000_000 }),
			tokenEvent(isoAt('08:30'), { agentId: 'impl', model: 'claude-sonnet-5-5', input: 1_000_000, output: 100_000 }),
			tokenEvent(isoAt('09:05'), { agentId: 'panel', model: 'acme-model-1', input: 10 }),
		];

		const { section } = runSection({ events, sessionLog: agentSessionLog });

		assert.deepEqual(
			captionedTableOf(section.stdout)?.rows.map((cells) => [cells[0], cells[1], cells.at(-1)]),
			[
				['orchestrator', 'opus', dollarCell([events[0]])],
				['implementer', 'sonnet', dollarCell([events[1]])],
				['reviewer-correctness', 'desconocido', 'sin precio'],
			],
		);
	});

	test('should print the role and model table with one row for 61 agents of one role and no omitted line or Tokens por agente table', () => {
		const ran = Array.from({ length: 61 }, (_, index) => ({ session: 's1', agentId: `a${index}`, agentType: 'implementer' }));
		const events = ran.map(({ agentId }) => tokenEvent(isoAt('08:25'), { agentId, input: 10 }));

		const { section } = runSection({ events, sessionLog: sessionLogOf(['s1'], ran) });

		assert.equal(section.code, 0, section.stderr);
		assert.deepEqual(captionedTableOf(section.stdout)?.rows, [['implementer', 'opus', '61', '61', '610', '10', dollarCell(events)]]);
		assert.equal(section.stdout.includes('Tokens por agente'), false, section.stdout);
		assert.equal(section.stdout.includes('omitidos'), false, section.stdout);
	});

	test('should print no role and model table for a Codex run or a run with no telemetry, only the Tokens no medido line', () => {
		for (const extraArgs of [['--codex'], []]) {
			const { section } = runSection({ events: extraArgs.length === 0 ? [] : sectionEvents }, extraArgs);

			assert.equal(section.code, 0, section.stderr);
			assert.equal(section.stdout.includes('Tokens por rol y modelo'), false, section.stdout);
			assert.ok(section.stdout.includes('Tokens: no medido ('), section.stdout);
		}
	});

	test('should print only the heading and the line Métricas no disponibles: sin fichero de métricas and exit 0 when the metrics file does not exist', () => {
		const { code, stdout, stderr } = withTokensRun({ events: sectionEvents }, ({ log, metricsFile }) =>
			runMain(['section', log, join(dirname(metricsFile), 'missing.md')], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.equal(stdout, '## Métricas\n\nMétricas no disponibles: sin fichero de métricas\n');
	});

	test('should print only the heading and the line Métricas no disponibles: fichero de métricas vacío and exit 0 when the metrics file has no non-blank line', () => {
		for (const metricsText of ['', '\n', '  \n\t\n\n']) {
			const { code, stdout, stderr } = runSection({ events: sectionEvents, metricsText }).section;

			assert.equal(code, 0, stderr);
			assert.equal(stdout, '## Métricas\n\nMétricas no disponibles: fichero de métricas vacío\n', JSON.stringify(metricsText));
		}
	});

	test('should keep printing the run-metrics block as before when the metrics file is missing or empty', () => {
		const empty = runSection({ events: sectionEvents, metricsText: '' }).block;
		const missing = withTokensRun({ events: sectionEvents }, ({ log, metricsFile }) =>
			runMain(['block', log, join(dirname(metricsFile), 'missing.md')], unreachableFetch),
		);

		for (const { code, stdout, stderr } of [empty, missing]) {
			assert.equal(code, 0, stderr);
			assert.match(stdout, /^<!-- run-metrics \{.*\} -->\n$/);
			assert.equal(parseRunMetrics(stdout).issue, null);
		}
	});

	test('should print no Tokens por fase table when the metrics are reduced to tokens and cost per role', () => {
		const { section } = runSection({ events: sectionEvents });

		assert.equal(section.code, 0, section.stderr);
		assert.equal(section.stdout.split('\n').includes('**Tokens por fase**'), false, 'the section prints a Tokens por fase table');
	});

	test('should print no Aprobaciones or Presupuesto bullet even when an approvals.md sits beside the metrics file', () => {
		const section = withTokensRun({ events: sectionEvents, metricsText: sectionMetricsText }, ({ log, metricsFile }) => {
			writeFileSync(join(dirname(metricsFile), 'approvals.md'), tenMinuteApprovals);
			return runMain(['section', log, metricsFile], unreachableFetch);
		});

		assert.equal(section.code, 0, section.stderr);
		const bullets = bulletLinesOf(section.stdout);
		assert.deepEqual(
			bullets.filter((line) => line.startsWith('- Aprobaciones:') || line.startsWith('- Presupuesto:')),
			[],
		);
	});

	test('should accept a metrics file with lane issue and emit "lane":"issue" in the block', () => {
		const result = withTokensRun(
			{ events: sectionEvents, metricsText: sectionMetricsText.replace('lane change', 'lane issue') },
			({ log, metricsFile }) => runMain(['block', log, metricsFile], unreachableFetch),
		);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /"lane":"issue"/);
	});
});

describe('renderMetricsSection', () => {
	function sectionBlockOf(overrides = {}, args = {}) {
		return { ...buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null, ...args })), ...overrides };
	}

	function linesOf(section) {
		return section.split('\n');
	}

	const phasesHeader = ['| fase | inicio | fin | duración (min) | inactivo (min) |', '|---|---|---|---|---|'];

	test('should print one phases row per phase from plan to deliver and no ci row, with — for an unobserved phase and for the idle minutes of unmeasured tokens, when the run closed only plan', () => {
		const section = renderMetricsSection(sectionBlockOf());

		const parts = section.split('\n\n');
		assert.equal(parts[0], '## Métricas');
		assert.deepEqual(linesOf(parts[1] ?? ''), [
			...phasesHeader,
			'| plan | 08:00:00Z | 08:10:00Z | 10 | — |',
			'| implement | — | — | — | — |',
			'| verify | — | — | — | — |',
			'| review | — | — | — | — |',
			'| deliver | — | — | — | — |',
		]);
	});

	test('should print the diff size bullet when the run measured the diff', () => {
		const lines = linesOf(renderMetricsSection(sectionBlockOf({ diff: { files: 2, added: 10, removed: 3 } })));

		assert.ok(lines.includes('- Diff: 2 ficheros, +10 / -3'), lines.join('\n'));
	});

	const agentMetricsText = metricsTextOf([
		`plan start ${isoAt('08:00')}`,
		`plan end ${isoAt('09:00')}`,
		`review start ${isoAt('09:00')}`,
		`round 1 first start ${isoAt('09:00')}`,
		`round 1 first end ${isoAt('09:30')}`,
		`review end ${isoAt('10:00')}`,
	]);
	const agentSessionLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'a1', agentType: 'implementer' },
			{ session: 's1', agentId: 'a2', agentType: 'reviewer-correctness' },
			{ session: 's1', agentId: 'a3', agentType: 'finding-verifier' },
		],
	);
	const agentEvents = [
		tokenEvent(isoAt('08:05'), { input: 10 }),
		tokenEvent(isoAt('08:10'), { agentId: 'a1', input: 100_000, output: 10_000 }),
		tokenEvent(isoAt('09:05'), { agentId: 'a2', input: 200_000, cacheRead: 100_000 }),
		tokenEvent(isoAt('09:10'), { agentId: 'a2', model: sonnet, input: 100_000, output: 20_000 }),
		tokenEvent(isoAt('09:20'), { agentId: 'a3', model: 'gpt-5', input: 50_000 }),
	];

	function agentRunOf() {
		const args = blockArgsOf({
			metricsText: agentMetricsText,
			sessionLog: agentSessionLog,
			events: agentEvents,
		});
		return { block: buildRunMetricsBlock(args), costs: costsOfRun(collectRunEvents(args), priceTable) };
	}

	test('should give the cost of each role and model row aligned with the block rows, null for a row with an unpriced model, when the run is measured', () => {
		const { block, costs } = agentRunOf();

		assert.deepEqual(
			block.tokens.byRoleModel?.map(({ role, model }) => [role, model]),
			[
				['orchestrator', 'opus'],
				['implementer', 'opus'],
				['reviewer-correctness', 'opus'],
				['reviewer-correctness', 'sonnet'],
				['finding-verifier', 'desconocido'],
			],
		);
		assert.deepEqual(
			(costs.byRoleModel ?? []).map((dollars) => (dollars === null ? null : Number(dollars.toFixed(2)))),
			[0, 0.75, 1.05, 0.6, null],
		);
	});

	test('should print the Tokens por rol y modelo table after the role table and before the comment, with the alias, requests, tokens, peak context and cost of each role and model', () => {
		const { block, costs } = agentRunOf();

		const section = renderMetricsSection(block, costs);

		const lines = linesOf(section);
		const table = captionedTableOf(section);
		assert.ok(table, `the section prints no Tokens por rol y modelo table:\n${section}`);
		assert.ok(table.caption > lines.indexOf('**Tokens por rol**'), section);
		assert.equal(table.header, roleModelHeader);
		assert.equal(lines[table.caption + 3], '|---|---|---|---|---|---|---|');
		assert.deepEqual(table.rows, [
			['orchestrator', 'opus', '0', '1', '10', '10', '$0.00'],
			['implementer', 'opus', '1', '1', '110000', '100000', '$0.75'],
			['reviewer-correctness', 'opus', '1', '1', '300000', '300000', '$1.05'],
			['reviewer-correctness', 'sonnet', '1', '1', '120000', '100000', '$0.60'],
			['finding-verifier', 'desconocido', '1', '1', '50000', '50000', 'sin precio'],
		]);
		assert.equal(lines.at(-2), renderRunMetricsComment(block));
	});

	test('should print the haiku alias and a priced cost in the role and model row when a light-tier agent ran on claude-haiku-5-5', () => {
		const haiku = 'claude-haiku-5-5';
		const args = blockArgsOf({
			metricsText: agentMetricsText,
			sessionLog: sessionLogOf(['s1'], [{ session: 's1', agentId: 'v1', agentType: 'verify-runner' }]),
			events: [
				tokenEvent(isoAt('08:05'), { input: 10 }),
				tokenEvent(isoAt('08:10'), { agentId: 'v1', model: haiku, input: 1_000_000, output: 100_000 }),
			],
		});
		const block = buildRunMetricsBlock(args);

		const section = renderMetricsSection(block, costsOfRun(collectRunEvents(args), defaultPrices));

		assert.deepEqual(
			captionedTableOf(section)?.rows.map((cells) => [cells[0], cells[1], cells.at(-1)]),
			[
				['orchestrator', 'opus', '$0.00'],
				['verify-runner', 'haiku', '$0.75'],
			],
		);
		assert.deepEqual(fullModelIdsIn(section), []);
	});

	test('should print the role and model table with only the orchestrator row, and no Tokens por agente table, Coste por table or omitted line, when only the orchestrator ran', () => {
		const block = buildRunMetricsBlock(blockArgsOf({ events: [tokenEvent(isoAt('08:05'), { input: 100 })] }));

		const section = renderMetricsSection(block);

		assert.deepEqual(captionedTableOf(section)?.rows, [['orchestrator', 'opus', '0', '1', '100', '100', 'sin precio']]);
		assert.equal(section.includes('Tokens por agente'), false, section);
		assert.equal(section.includes('Coste por'), false, section);
		assert.equal(section.includes('omitidos'), false, section);
	});

	test('should print sin precio in every cost cell of the role and model table when the section gets no costs', () => {
		const { block } = agentRunOf();

		const section = renderMetricsSection(block);

		assert.deepEqual(
			captionedTableOf(section)?.rows.map((cells) => cells.at(-1)),
			['sin precio', 'sin precio', 'sin precio', 'sin precio', 'sin precio'],
		);
	});

	test('should print the cost of each row from the position of its entry in the costs byRoleModel array', () => {
		const { block, costs } = agentRunOf();

		const section = renderMetricsSection(block, { ...costs, byRoleModel: [0.5, null, 1, 2.345, 3] });

		assert.deepEqual(
			captionedTableOf(section)?.rows.map((cells) => cells.at(-1)),
			['$0.50', 'sin precio', '$1.00', '$2.35', '$3.00'],
		);
	});

	test('should print the role and model table for any number of rows and never an omitted line when the block holds 61 rows', () => {
		const { block, costs } = agentRunOf();
		const [row] = block.tokens.byRoleModel ?? [];
		const rows = Array.from({ length: 61 }, (_, index) => ({ ...row, role: `role-${index}` }));

		const section = renderMetricsSection({ ...block, tokens: { ...block.tokens, byRoleModel: rows } }, { ...costs, byRoleModel: rows.map(() => 1) });

		assert.equal(captionedTableOf(section)?.rows.length, 61, section);
		assert.equal(section.includes('omitidos'), false, section);
	});

	test('should print — in the agentes cell of every role and model row and role row when a stored block carries no agents figure', () => {
		const { block } = agentRunOf();
		const stripAgents = ({ agents, ...rest }) => rest;
		const stored = {
			...block,
			tokens: {
				...block.tokens,
				byRole: Object.fromEntries(Object.entries(block.tokens.byRole).map(([role, entry]) => [role, stripAgents(entry)])),
				byRoleModel: block.tokens.byRoleModel.map(stripAgents),
			},
		};

		const section = renderMetricsSection(stored);

		assert.deepEqual(
			captionedTableOf(section)?.rows.map((cells) => cells[2]),
			['—', '—', '—', '—', '—'],
		);
		const parts = section.split('\n\n');
		const roleTable = parts[parts.indexOf('**Tokens por rol**') + 1] ?? '';
		assert.deepEqual(
			tableRows(roleTable)
				.slice(1)
				.map((cells) => cells[1]),
			['—', '—', '—', '—', '—'],
		);
	});

	test('should print no role and model table when the block has no byRoleModel', () => {
		const section = renderMetricsSection(sectionBlockOf());

		assert.equal(section.includes('Tokens por rol y modelo'), false, section);
	});

	test('should print only the heading and the unavailable line from renderUnavailableSection with the reason given', () => {
		assert.equal(renderUnavailableSection('sin fichero de métricas'), '## Métricas\n\nMétricas no disponibles: sin fichero de métricas\n');
		assert.equal(renderUnavailableSection('fichero de métricas vacío'), '## Métricas\n\nMétricas no disponibles: fichero de métricas vacío\n');
	});

	test('should print no Coste por fase or Coste por ronda table when the agents ran in phases and rounds', () => {
		const { block, costs } = agentRunOf();
		const roundWithoutAgents = { ...fullMetricsRoundOne, n: 2, kind: 'fix', start: isoAt('09:40'), end: isoAt('09:50') };

		const section = renderMetricsSection({ ...block, rounds: [...block.rounds, roundWithoutAgents] }, costs);

		assert.equal(section.includes('Coste por'), false, section);
		assert.equal(section.includes('Tokens por agente'), false, section);
	});

	test('should print the Tokens no medido line with its reason in place of the tokens table when the tokens are not measured', () => {
		const parts = renderMetricsSection(sectionBlockOf()).split('\n\n');

		assert.equal(parts.at(-2), 'Tokens: no medido (receptor no disponible)');
	});
});

function v4RunOf({ harnessVersion = 'abc1234', ...options } = {}) {
	return { ...v3RunOf(options), v: 4, harnessVersion };
}

const priceTable = {
	unit: 'USD per million tokens',
	models: {
		'claude-opus': { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
		'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
		'claude-sonnet': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
	},
};

function withPricesFile(prices, use) {
	const directory = mkdtempSync(join(tmpdir(), 'run-metrics-prices-'));
	try {
		const file = join(directory, 'prices.json');
		writeFileSync(file, JSON.stringify(prices));
		return use(file);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

describe('schema version 4', () => {
	test('should return the v4 metrics object with its harness version', () => {
		const run = v4RunOf({ phases: { plan: { ...span(12), idleMinutes: 0 } } });
		const body = metricsBody(run);

		assert.doesNotThrow(() => parseRunMetrics(body), 'a v4 run is rejected');
		assert.deepEqual(parseRunMetrics(body), run);
	});

	test('should count the v4 runs in the token stats', () => {
		const result = aggregate([v3RunOf({ rounds: [{ ...roundOf(1, 'first', 30), refuted: 0, byLens: {} }] }), v4RunOf({ rounds: [] })]);

		assert.equal(result.total.tokens.measured, 2);
	});

	test('should estimate the dollar cost from the longest matching price prefix of each model, rounded to two decimals', async () => {
		const tokens = {
			...tokensOfTotal(bucket(1_500_000, 150_000, 2_000_000, 400_000, 0.513)),
			byModel: {
				[opus]: bucket(1_000_000, 100_000, 2_000_000, 400_000, 0.588),
				[sonnet]: bucket(500_000, 50_000, 0, 0, 0),
			},
		};

		assert.equal(estimateCost(tokens, priceTable), 13.25);
		assert.equal(estimateCost({ ...tokens, byModel: { [opus]: bucket(1234, 0, 0, 0, 0) } }, priceTable), 0.01);
	});

	test('should give a null cost when a model has no price or the tokens are not measured', async () => {
		const priced = bucket(1_000_000, 0, 0, 0, 0);

		assert.equal(estimateCost({ ...tokensOfTotal(priced), byModel: { 'gpt-5': priced } }, priceTable), null);
		assert.equal(estimateCost({ ...tokensOfTotal(priced), byModel: { [opus]: priced, 'gpt-5': priced } }, priceTable), null);
		assert.equal(estimateCost(tokensOfTotal(null), priceTable), null);
	});

	test('should ship a default price table in USD per million tokens with four finite prices per model', () => {
		const file = join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json');

		assert.ok(existsSync(file), 'scripts/model-prices.json does not exist');
		const table = JSON.parse(readFileSync(file, 'utf8'));
		assert.equal(table.unit, 'USD per million tokens');
		assert.ok(Object.keys(table.models).length > 0);
		for (const [model, prices] of Object.entries(table.models)) {
			for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) {
				assert.ok(Number.isFinite(prices[field]), `${model} ${field}`);
			}
		}
	});

	const runA = v4RunOf({
		harnessVersion: 'abc1234',
		lane: 'change',
		size: 'M',
		phases: { plan: span(12), implement: span(30) },
		tokensTotal: bucket(1_000_000, 100_000, 2_000_000, 400_000, 0.588),
	});
	const runB = v4RunOf({
		harnessVersion: 'def5678',
		lane: 'small-product',
		size: 'S',
		phases: { plan: span(5) },
		tokensTotal: bucket(10, 0, 0, 0, 0),
	});
	const runC = v4RunOf({ harnessVersion: 'ghi9012', phases: { plan: span(8) } });
	const pullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));

	test('should print one per-run row with the PR, issue, lane, size, verdict, total tokens and estimated dollars', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () =>
				pullRequestsOf([
					[501, runA],
					[502, runB],
				]),
			),
		);

		assert.equal(code, 0, stderr);
		const row = tableRows(stdout).find((cells) => /^#?501$/.test(cells[0]));
		assert.ok(row, `no per-run row for PR 501:\n${stdout}`);
		for (const cell of ['EVAL-1234', 'change', 'M', 'APPROVED', '3500000']) {
			assert.ok(row.includes(cell), `the PR 501 row lacks ${cell}: ${row.join(' | ')}`);
		}
		assert.ok(
			row.some((cell) => /^\$?11(\.00)?$/.test(cell)),
			`the PR 501 row lacks the estimated cost: ${row.join(' | ')}`,
		);
		assert.ok(
			tableRows(stdout).some((cells) => /^#?502$/.test(cells[0])),
			`no per-run row for PR 502:\n${stdout}`,
		);
	});

	test('should return 2 with the usage on stderr and never read the PRs when --prices lacks a file', () => {
		const { code, stdout, stderr } = runMain(['--prices'], unreachableFetch);

		assert.equal(code, 2, '--prices is accepted');
		assert.equal(stdout, '');
		assert.match(stderr, /--prices <file>/);
	});

	test('should report the CI queue minutes apart from the run minutes, skip a PR whose runs cannot be read and exit 0', () => {
		const workflowRuns = {
			501: [
				{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: isoAt('11:02'), updatedAt: isoAt('11:32') },
				{ name: 'Lint', createdAt: isoAt('12:00'), firstJobStartedAt: isoAt('12:30'), updatedAt: isoAt('12:40') },
			],
			502: [{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: isoAt('11:04'), updatedAt: isoAt('11:24') }],
		};
		const fetched = [];
		const fetchWorkflowRuns = (pullRequest) => {
			fetched.push(pullRequest);
			if (pullRequest.number === 503) throw new Error('gh: boom');
			return workflowRuns[pullRequest.number];
		};
		const pullRequests = [
			...pullRequestsOf([
				[501, runA],
				[502, runB],
				[503, runC],
			]),
			{ number: 504, head: 'b-504', body: bodyWith('<!-- no metrics -->') },
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequests, { fetchWorkflowRuns }));

		assert.equal(code, 0, stderr);
		assert.deepEqual(fetched.map(({ number }) => number).sort(), [501, 502, 503]);
		assert.equal(fetched.find(({ number }) => number === 501)?.head, 'b-501');
		assert.match(stderr, /^run-metrics: .*#503.*boom$/m);
		const rows = tableRows(stdout);
		for (const [name, queue, run] of [['CI', '3.0 min', '25.0 min']]) {
			const row = rows.find((cells) => cells[0] === name);
			assert.ok(row, `no ${name} row:\n${stdout}`);
			assert.ok(row.includes(queue) && row.includes(run), `the ${name} row is wrong: ${row.join(' | ')}`);
			assert.ok(row.indexOf(queue) < row.indexOf(run), `the ${name} queue minutes do not come before the run minutes: ${row.join(' | ')}`);
		}
		assert.equal(
			rows.some((cells) => cells[0] === 'Lint'),
			false,
			'a workflow other than CI is reported',
		);
	});
});

function v5RunOf({ tokensTotal = bucket(200, 400, 300, 100, 0.5), ...options } = {}) {
	const run = v4RunOf(options);
	const tokens = {
		total: tokensTotal,
		byRole: { orchestrator: tokensTotal },
		byModel: { opus: tokensTotal },
		byRoleModel: [{ role: 'orchestrator', model: 'opus', requests: 1, peakContext: 400, ...tokensTotal }],
		unmeasuredReason: null,
	};
	return { ...run, v: 5, tokens };
}

describe('schema version 5', () => {
	const v5PullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));

	test('should return the v5 metrics object with its role and model rows', () => {
		const run = v5RunOf({ phases: { plan: { ...span(12), idleMinutes: 0 } } });

		assert.doesNotThrow(() => parseRunMetrics(metricsBody(run)), 'a v5 run is rejected');
		assert.deepEqual(parseRunMetrics(metricsBody(run)), run);
	});

	test('should read a v5 block printed by the block subcommand back through parseRunMetrics', () => {
		const { stdout } = withTokensRun({ events: [tokenEvent(isoAt('08:05'), { input: 100 })] }, ({ log, metricsFile }) =>
			runMain(['block', log, metricsFile], unreachableFetch),
		);

		assert.equal(parseRunMetrics(stdout).v, 5);
		assert.deepEqual(aggregate([parseRunMetrics(stdout)]).total.tokens.measured, 1);
	});

	test('should count the v5 runs in the token stats next to the older schemas', () => {
		const result = aggregate([
			v3RunOf({ rounds: [{ ...roundOf(1, 'first', 30), refuted: 0, byLens: {} }] }),
			v4RunOf({ rounds: [] }),
			v5RunOf({ rounds: [] }),
		]);

		assert.equal(result.total.tokens.measured, 3);
	});

	test('should still reject a schema version above 5', () => {
		assert.throws(() => parseRunMetrics(metricsBody({ ...v5RunOf(), v: 6 })), RunMetricsError);
	});

	test('should price a byModel keyed by tier alias with the default price table the same as the full model id of that tier', () => {
		const million = bucket(1_000_000, 1_000_000, 1_000_000, 1_000_000, 0.333);
		const costOf = (model) => estimateCost({ total: million, byModel: { [model]: million } }, defaultPrices);

		assert.equal(costOf('opus'), 29.2);
		assert.equal(costOf('sonnet'), 14.6);
		assert.ok(costOf('haiku') !== null && costOf('haiku') > 0);
		for (const [alias, model] of [
			['opus', 'claude-opus-5-5'],
			['sonnet', 'claude-sonnet-5-5'],
			['haiku', 'claude-haiku-5-5'],
		]) {
			assert.equal(costOf(alias), costOf(model), alias);
		}
	});

	test('should ship the alias keys opus, sonnet and haiku in the default price table with the base rates of claude-opus-5-5, claude-sonnet-5-5 and claude-haiku-5-5', () => {
		for (const [alias, model] of [
			['opus', 'claude-opus-5-5'],
			['sonnet', 'claude-sonnet-5-5'],
			['haiku', 'claude-haiku-5-5'],
		]) {
			const { input, output, cacheRead, cacheWrite } = defaultPrices.models[model];
			const aliasRates = defaultPrices.models[alias];
			assert.ok(aliasRates, `${alias} has no price`);
			assert.deepEqual(
				{ input: aliasRates.input, output: aliasRates.output, cacheRead: aliasRates.cacheRead, cacheWrite: aliasRates.cacheWrite },
				{ input, output, cacheRead, cacheWrite },
				alias,
			);
		}
	});

	test('should print the estimated cost of a v5 run in its per-run row with the default price table', () => {
		const priced = bucket(1_000_000, 0, 0, 0, 0);
		const run = v5RunOf({ harnessVersion: 'abc1234', phases: { plan: span(12) }, tokensTotal: priced });

		const { code, stdout, stderr } = runMain([], () => v5PullRequestsOf([[601, run]]));

		assert.equal(code, 0, stderr);
		const row = tableRows(stdout).find((cells) => /^#?601$/.test(cells[0]));
		assert.ok(row, stdout);
		const expected = estimateCost(run.tokens, defaultPrices);
		assert.ok(expected !== null && expected > 0);
		assert.ok(
			row.some((cell) => Number(cell.replace('$', '')) === expected),
			`the PR 601 row lacks the estimated cost ${expected}: ${row.join(' | ')}`,
		);
	});
});

describe('buildRunMetricsBlock null reasons', () => {
	test('should give every null identity field the reason no registrado when the metrics file is empty', async () => {
		const { nullReasons } = buildRunMetricsBlock(blockArgsOf({ metricsText: '', events: null }));

		for (const key of ['issue', 'change', 'lane', 'environments', 'context', 'harnessVersion']) {
			assert.equal(nullReasons[key], 'no registrado', key);
		}
		for (const phase of metricsPhases) {
			assert.equal(nullReasons[`phases.${phase}`], 'no observado', `phases.${phase}`);
		}
	});
});

describe('renderRunMetricsComment escaping', () => {
	test('should keep the comment open until its own end when the verdict carries a comment close, and read the verdict back unchanged', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: `verdict CHANGES --> later\n`, events: null }));

		const comment = renderRunMetricsComment(block);

		assert.equal(comment.indexOf('-->'), comment.length - '-->'.length);
		assert.equal(parseRunMetrics(comment).verdict, 'CHANGES --> later');
	});
});

describe('main block diff and missing files', () => {
	const orchestratorEvent = tokenEvent(isoAt('08:05'), { input: 100 });

	test('should measure the worktree diff when --worktree is passed and keep a diff error off stderr', () => {
		const results = withDiffRepo((cwd) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return ['--worktree', '--base no-such-ref'].map((flags) =>
					withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
						runMain(['block', log, metricsFile, ...flags.split(' ')], unreachableFetch),
					),
				);
			} finally {
				process.chdir(previousCwd);
			}
		});

		const [worktree, failed] = results;
		assert.equal(worktree.code, 0, worktree.stderr);
		assert.deepEqual(parseRunMetrics(worktree.stdout).diff, { files: 0, added: 0, removed: 0 });
		assert.equal(failed.code, 0);
		assert.equal(failed.stderr, '');
	});

	test('should print a block with a null issue and its reason and exit 0 when the metrics file does not exist', () => {
		const { code, stdout, stderr } = withTokensRun({ events: [orchestratorEvent] }, ({ log, metricsFile }) =>
			runMain(['block', log, join(dirname(metricsFile), 'missing.md')], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		const block = parseRunMetrics(stdout);
		assert.equal(block.issue, null);
		assert.equal(block.nullReasons.issue, 'no registrado');
	});
});

describe('aggregator options', () => {
	const tokenRun = v4RunOf({ harnessVersion: 'abc1234', phases: { plan: span(12) } });
	const pullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));

	test('should return 1 with the reason on stderr and never read the PRs when the price table cannot be read', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', `${file}.missing`], unreachableFetch));

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /^run-metrics: could not read the price table: /);
	});

	test('should print the aggregate JSON without reading the price table or the workflow runs when --json is passed', () => {
		const { code, stdout, stderr } = runMain(
			['--json', '--prices', join(tmpdir(), 'run-metrics-no-such-prices.json')],
			() => pullRequestsOf([[1, tokenRun]]),
			{
				fetchWorkflowRuns: () => {
					throw new Error('fetchWorkflowRuns must not be called');
				},
			},
		);

		assert.equal(code, 0, stderr);
		assert.equal(stderr, '');
		assert.deepEqual(JSON.parse(stdout), aggregate([tokenRun]));
	});

	test('should leave the tokens and estimated cost cells empty in the per-run row of a run without tokens', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf([[7, runOf()]])));

		assert.equal(code, 0, stderr);
		const row = tableRows(stdout).find((cells) => cells[0] === '#7');
		assert.deepEqual(row?.slice(-2), ['—', '—'], stdout);
	});

	test('should count a workflow run without a first job start in its runs and leave it out of the queue and run medians', () => {
		const fetchWorkflowRuns = () => [
			{ name: 'Tests', createdAt: isoAt('10:00'), firstJobStartedAt: isoAt('10:04'), updatedAt: isoAt('10:20') },
			{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: null, updatedAt: isoAt('11:30') },
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[1, tokenRun]]), { fetchWorkflowRuns }),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(withoutStalledCell(tableRows(stdout).find((cells) => cells[0] === 'CI')), ['CI', '2', '4.0 min', '16.0 min']);
	});

	test('should give a null cost when the longest matching price prefix lacks one of its four prices', async () => {
		const priced = bucket(1_000_000, 0, 0, 0, 0);
		const prices = { unit: 'USD per million tokens', models: { 'claude-opus': { input: 5, output: 25, cacheRead: 0.5 } } };

		assert.equal(estimateCost({ ...tokensOfTotal(priced), byModel: { [opus]: priced } }, prices), null);
	});

	test('should count an injected run of the Tests workflow in the CI row', () => {
		const fetchWorkflowRuns = () => [{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: isoAt('11:02'), updatedAt: isoAt('11:32') }];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[1, tokenRun]]), { fetchWorkflowRuns }),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(withoutStalledCell(tableRows(stdout).find((cells) => cells[0] === 'CI')), ['CI', '1', '2.0 min', '30.0 min']);
	});
});

describe('default price table and module boundaries', () => {
	test('should price one million tokens of each kind per model from the default price table by its longest matching prefix', () => {
		const prices = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json'), 'utf8'));
		const million = bucket(1_000_000, 1_000_000, 1_000_000, 1_000_000, 0.333);

		const costs = Object.fromEntries(
			[
				'claude-opus-5-5',
				'claude-opus-4-1-20250805',
				'claude-opus-4-20250514',
				'claude-opus-4-8',
				'claude-3-5-haiku-20241022',
				'claude-sonnet-5-5',
			].map((model) => [model, estimateCost({ total: million, byModel: { [model]: million } }, prices)]),
		);

		assert.deepEqual(costs, {
			'claude-opus-5-5': 29.2,
			'claude-opus-4-1-20250805': 110.25,
			'claude-opus-4-20250514': 110.25,
			'claude-opus-4-8': 36.75,
			'claude-3-5-haiku-20241022': 5.88,
			'claude-sonnet-5-5': 14.6,
		});
	});

	test('should price one million tokens of each kind from the default price table for each tier alias key', () => {
		const prices = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json'), 'utf8'));
		const million = bucket(1_000_000, 1_000_000, 1_000_000, 1_000_000, 0.333);

		const costs = Object.fromEntries(
			['opus', 'sonnet', 'haiku'].map((alias) => [alias, estimateCost({ total: million, byModel: { [alias]: million } }, prices)]),
		);

		assert.deepEqual(costs, { opus: 29.2, sonnet: 14.6, haiku: 0.74 });
	});

	test('should keep run-metrics-block.mjs free of any import of run-metrics.mjs', () => {
		const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'run-metrics-block.ts'), 'utf8');

		assert.equal(source.includes("from './run-metrics.ts'"), false, 'run-metrics-block.mjs imports run-metrics.mjs again');
	});
});

function contextEvent(at, agentId, context, { session = 's1', querySource = 'main' } = {}) {
	return tokenEvent(at, { session, agentId, querySource, input: 1000, output: 50, cacheRead: context - 10_000, cacheCreation: 9000 });
}

function runContext(events, operands) {
	return withTokensRun({ events }, ({ log }) => runMain(['context', log, ...operands], unreachableFetch));
}

describe('main context', () => {
	const events = [
		contextEvent(isoAt('08:30'), 'impl-1', 180_000),
		contextEvent(isoAt('08:05'), 'impl-1', 150_000),
		contextEvent(isoAt('08:20'), 'impl-1', 250_000, { session: 's2' }),
		contextEvent(isoAt('08:40'), 'impl-1', 300_000, { querySource: 'auxiliary' }),
		contextEvent(isoAt('08:50'), 'other', 400_000),
		contextEvent(isoAt('09:00'), null, 500_000),
	];

	test('should print the requests, last and peak context of the agent over every session, leaving auxiliary queries out', () => {
		const { code, stdout, stderr } = runContext(events, ['impl-1']);

		assert.equal(code, 0, stderr);
		assert.match(stdout, /^\{.*\}\n$/);
		assert.deepEqual(JSON.parse(stdout), {
			agentId: 'impl-1',
			requests: 3,
			lastContext: 180_000,
			peakContext: 250_000,
			threshold: 350_000,
			overThreshold: false,
		});
	});

	test('should compare the last context with the threshold given by --threshold, equal being not over', () => {
		const atLast = runContext(events, ['impl-1', '--threshold', '180000']);
		const belowLast = runContext(events, ['impl-1', '--threshold', '179999']);

		assert.equal(atLast.code, 0, atLast.stderr);
		assert.deepEqual(
			{ threshold: JSON.parse(atLast.stdout).threshold, overThreshold: JSON.parse(atLast.stdout).overThreshold },
			{ threshold: 180_000, overThreshold: false },
		);
		assert.equal(belowLast.code, 0, belowLast.stderr);
		assert.equal(JSON.parse(belowLast.stdout).overThreshold, true);
	});

	test('should be over the default threshold only when the last context exceeds 350000', () => {
		const atDefault = runContext([contextEvent(isoAt('08:05'), 'impl-1', 350_000)], ['impl-1']);
		const overDefault = runContext([contextEvent(isoAt('08:05'), 'impl-1', 350_001)], ['impl-1']);

		assert.equal(atDefault.code, 0, atDefault.stderr);
		assert.equal(JSON.parse(atDefault.stdout).threshold, 350_000);
		assert.equal(JSON.parse(atDefault.stdout).overThreshold, false);
		assert.equal(overDefault.code, 0, overDefault.stderr);
		assert.equal(JSON.parse(overDefault.stdout).overThreshold, true);
	});

	test('should not be over the default threshold when the last context is the former default of 100001', () => {
		const { code, stdout, stderr } = runContext([contextEvent(isoAt('08:05'), 'impl-1', 100_001)], ['impl-1']);

		assert.equal(code, 0, stderr);
		assert.equal(JSON.parse(stdout).overThreshold, false);
	});

	test('should print null contexts, zero requests and a reason and exit 0 when the agent made no request', () => {
		const { code, stdout, stderr } = runContext(events, ['nobody']);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'nobody', requests: 0, lastContext: null, peakContext: null, threshold: 350_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});

	test('should print null contexts, zero requests and a reason and exit 0 when the events log does not exist', () => {
		const { code, stdout, stderr } = runMain(['context', join(tmpdir(), 'run-metrics-no-such-events.jsonl'), 'impl-1'], unreachableFetch);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'impl-1', requests: 0, lastContext: null, peakContext: null, threshold: 350_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});

	test('should return 2 with the context usage on stderr and print nothing when the operands are wrong', () => {
		for (const argv of [['context'], ['context', 'log.jsonl'], ['context', 'a', 'b', 'c'], ['context', 'a', 'b', '--threshold']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /context <events log> <agent id>/);
		}
	});

	test('should print null contexts, zero requests and a reason when every request of the agent is an auxiliary query', () => {
		const auxiliaryOnly = [
			contextEvent(isoAt('08:05'), 'impl-2', 250_000, { querySource: 'auxiliary' }),
			contextEvent(isoAt('08:10'), 'impl-2', 260_000, { querySource: 'auxiliary' }),
		];

		const { code, stdout, stderr } = runContext(auxiliaryOnly, ['impl-2']);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'impl-2', requests: 0, lastContext: null, peakContext: null, threshold: 350_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});

	test('should echo the given threshold when the agent made no request', () => {
		const { code, stdout, stderr } = runContext(events, ['nobody', '--threshold', '150000']);

		assert.equal(code, 0, stderr);
		assert.equal(JSON.parse(stdout).threshold, 150_000);
		assert.equal(JSON.parse(stdout).overThreshold, null);
	});

	test('should accept the threshold flag before the operands', () => {
		const { code, stdout, stderr } = runContext(events, ['--threshold', '179999', 'impl-1']);

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			{ agentId: JSON.parse(stdout).agentId, threshold: JSON.parse(stdout).threshold, overThreshold: JSON.parse(stdout).overThreshold },
			{ agentId: 'impl-1', threshold: 179_999, overThreshold: true },
		);
	});

	test('should be over a zero threshold whenever the agent made a request', () => {
		const { code, stdout, stderr } = runContext(events, ['impl-1', '--threshold', '0']);

		assert.equal(code, 0, stderr);
		assert.equal(JSON.parse(stdout).overThreshold, true);
	});

	const invalidThresholds = [
		['a non-numeric threshold', ['impl-1', '--threshold', 'abc']],
		['a negative threshold', ['impl-1', '--threshold', '-5']],
		['a fractional threshold', ['impl-1', '--threshold', '1.5']],
		['an empty threshold', ['impl-1', '--threshold', '']],
		['an unknown flag', ['impl-1', '--codex']],
	];

	for (const [label, operands] of invalidThresholds) {
		test(`should return 2 with the context usage and print nothing when given ${label}`, () => {
			const { code, stdout, stderr } = runContext(events, operands);

			assert.equal(code, 2, `${operands.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /context <events log> <agent id>/);
		});
	}

	test('should count only the readable requests when the events log carries an unparsable line', () => {
		const logText = [
			JSON.stringify(contextEvent(isoAt('08:05'), 'impl-1', 150_000)),
			'{not json',
			JSON.stringify(contextEvent(isoAt('08:10'), 'impl-1', 410_000)),
			'',
		].join('\n');

		const { code, stdout, stderr } = withTokensRun({ events: null, logText }, ({ log }) => runMain(['context', log, 'impl-1'], unreachableFetch));

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			{ requests: JSON.parse(stdout).requests, lastContext: JSON.parse(stdout).lastContext, overThreshold: JSON.parse(stdout).overThreshold },
			{ requests: 2, lastContext: 410_000, overThreshold: true },
		);
	});

	test('should print null contexts and a reason and exit 0 when the events log is a directory', () => {
		const { code, stdout, stderr } = withTokensRun({ events: null, logIsDirectory: true }, ({ log }) =>
			runMain(['context', log, 'impl-1'], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'impl-1', requests: 0, lastContext: null, peakContext: null, threshold: 350_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});
});

describe('the lsp numbers of refs.jsonl', () => {
	const records = [
		{ form: 'symbols', symbols: 2, references: 5, newFiles: 1, empty: 0, ms: 1200, ok: true },
		{ form: 'changed', symbols: 3, references: 4, newFiles: 2, empty: 2, ms: 800, ok: false },
	];

	function outputsWith(recordLines) {
		return withTokensRun({ events: [] }, ({ log, metricsFile }) => {
			if (recordLines !== null) writeFileSync(join(dirname(metricsFile), 'refs.jsonl'), recordLines.map((line) => `${line}\n`).join(''));
			return {
				block: runMain(['block', log, metricsFile], unreachableFetch),
				section: runMain(['section', log, metricsFile], unreachableFetch),
			};
		});
	}

	test('should add the totals of the calls to the v5 block and one line to the section when refs.jsonl sits beside the metrics file', () => {
		const { block, section } = outputsWith(records.map((record) => JSON.stringify(record)));

		assert.equal(block.code, 0, block.stderr);
		const parsed = parseRunMetrics(block.stdout);
		assert.equal(parsed.v, 5);
		assert.deepEqual(parsed.lsp, { calls: 2, failed: 1, symbols: 5, references: 9, newFiles: 3, empty: 2, ms: 2000 });
		assert.deepEqual(
			section.stdout.split('\n').filter((line) => line.startsWith('- LSP')),
			['- LSP: llamadas=2, fallidas=1, símbolos=5, referencias=9, ficheros nuevos=3, respuestas vacías=2, tiempo=2000 ms'],
		);
	});

	test('should add neither the lsp key nor the line when there is no refs.jsonl', () => {
		const { block, section } = outputsWith(null);

		assert.equal('lsp' in parseRunMetrics(block.stdout), false);
		assert.doesNotMatch(section.stdout, /^- LSP/m);
	});
});
