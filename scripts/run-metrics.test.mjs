import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { approvalLogPath, recordAsk, recordDone } from '../../harness/hooks/lib/approval-log.mjs';
import { branchDiffSize, worktreeDiffSize } from './diff-size.mjs';
import { aggregate, main, parseRunMetrics, RunMetricsError, summarizeApprovals } from './run-metrics.mjs';
import { renderTokensTable, summarizeTokens } from './run-metrics-tokens.mjs';

const phaseNames = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];

const roundKinds = ['first', 'fix', 'polish', 'leftover', 'guardrails', 'post-approval'];

const qualitySignals = ['critical', 'warning', 'confirmedCritical', 'ciFixRounds', 'preflightRounds', 'approvals', 'approvalWaitMinutes'];

const minute = 60_000;

const startOfRuns = Date.parse('2026-11-01T10:00:00.000Z');

function span(minutes) {
	return { start: new Date(startOfRuns).toISOString(), end: new Date(startOfRuns + minutes * minute).toISOString() };
}

function runOf({ lane = 'change', size = 'M', resumed = false, phases = {} } = {}) {
	return {
		v: 1,
		issue: 'FLUX-1234',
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

function v2RunOf({ rounds = [], approvals = { count: 0, waitMinutes: 0 }, ciFixRounds = 0, preflightRounds = 0, ...options } = {}) {
	return { ...runOf(options), v: 2, rounds, approvals, quality: { ciFixRounds, preflightRounds, postMerge: null } };
}

function emptyRounds() {
	return Object.fromEntries(roundKinds.map((kind) => [kind, { count: 0, resumed: 0, median: null, p90: null, refuted: 0 }]));
}

function emptyQuality() {
	return Object.fromEntries(qualitySignals.map((signal) => [signal, { total: 0, median: null }]));
}

function emptyTokens() {
	return { measured: 0, unmeasured: 0, total: { median: null, p90: null }, cacheRatio: { median: null }, perChangedLine: { median: null } };
}

function emptyV2() {
	return { v2Runs: 0, rounds: emptyRounds(), quality: emptyQuality(), tokens: emptyTokens() };
}

function planRuns(minutesList, options = {}) {
	return minutesList.map((minutes) => runOf({ ...options, phases: { plan: span(minutes) } }));
}

function emptyPhases() {
	return Object.fromEntries(phaseNames.map((name) => [name, { count: 0, median: null, p90: null }]));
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

	test('should return the v2 metrics object with its rounds, approvals and quality when the schema version is 2', () => {
		const run = v2RunOf({
			phases: { plan: span(12) },
			rounds: [roundOf(1, 'first', 30, { critical: 2, warning: 3, confirmedCritical: 1 }), roundOf(2, 'fix', 10, { resumed: true, end: false })],
			approvals: { count: 1, waitMinutes: 10 },
			ciFixRounds: 1,
			preflightRounds: 2,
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

	test('should throw a RunMetricsError when the schema version is neither 1, 2 nor 3', () => {
		for (const v of [4, 0]) {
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
		const body = `El leader escribe \`<!-- run-metrics {"v":1,…} -->\` en el PR.\n${bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`)}`;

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

describe('aggregate', () => {
	test('should return zero runs and every phase empty when there are no runs', () => {
		assert.deepEqual(aggregate([]), { total: { runs: 0, resumed: 0, phases: emptyPhases(), ...emptyV2() }, byLane: {}, bySize: {} });
	});

	test('should give count, median and p90 in milliseconds per phase, split by lane and by size', () => {
		const runs = [
			runOf({ lane: 'change', size: 'M', phases: { plan: span(10), implement: span(30) } }),
			runOf({ lane: 'small-product', size: null, phases: { plan: span(20) } }),
		];
		const plan = (minutes) => ({ count: 1, median: minutes * minute, p90: minutes * minute });
		const changeGroup = { runs: 1, resumed: 0, phases: { ...emptyPhases(), plan: plan(10), implement: plan(30) }, ...emptyV2() };
		const smallProductGroup = { runs: 1, resumed: 0, phases: { ...emptyPhases(), plan: plan(20) }, ...emptyV2() };

		assert.deepEqual(aggregate(runs), {
			total: {
				runs: 2,
				resumed: 0,
				phases: { ...emptyPhases(), plan: { count: 2, median: 15 * minute, p90: 20 * minute }, implement: plan(30) },
				...emptyV2(),
			},
			byLane: { change: changeGroup, 'small-product': smallProductGroup },
			bySize: { M: changeGroup, unknown: smallProductGroup },
		});
	});

	test('should take the middle value as the median when the count is odd and the mean of the two middle values when it is even', () => {
		assert.equal(aggregate(planRuns([50, 10, 30])).total.phases.plan.median, 30 * minute);
		assert.equal(aggregate(planRuns([40, 10, 30, 20])).total.phases.plan.median, 25 * minute);
	});

	test('should take the p90 by nearest rank when there are 10 runs', () => {
		const stats = aggregate(planRuns([10, 9, 8, 7, 6, 5, 4, 3, 2, 1])).total.phases.plan;

		assert.deepEqual(stats, { count: 10, median: 5.5 * minute, p90: 9 * minute });
	});

	test('should take the p90 by nearest rank when there are 11 runs', () => {
		const stats = aggregate(planRuns([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])).total.phases.plan;

		assert.deepEqual(stats, { count: 11, median: 6 * minute, p90: 10 * minute });
	});

	test('should split the stats of each lane and each size into their own groups', () => {
		const result = aggregate([
			...planRuns([10, 20], { lane: 'change', size: 'S' }),
			...planRuns([30, 50, 70], { lane: 'change', size: 'L' }),
			...planRuns([5], { lane: 'small-product', size: null }),
		]);

		assert.deepEqual(Object.keys(result.byLane).sort(), ['change', 'small-product']);
		assert.deepEqual(Object.keys(result.bySize).sort(), ['L', 'S', 'unknown']);
		assert.deepEqual(result.byLane.change.phases.plan, { count: 5, median: 30 * minute, p90: 70 * minute });
		assert.deepEqual(result.byLane['small-product'].phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute });
		assert.deepEqual(result.bySize.S.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute });
		assert.deepEqual(result.bySize.L.phases.plan, { count: 3, median: 50 * minute, p90: 70 * minute });
		assert.equal(result.bySize.unknown.runs, 1);
		assert.deepEqual(result.bySize.unknown.phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute });
		assert.equal(result.total.runs, 6);
		assert.deepEqual(result.total.phases.plan, { count: 6, median: 25 * minute, p90: 70 * minute });
	});

	test('should ignore a phase whose time is null or whose start or end is null', () => {
		const { start, end } = span(40);
		const result = aggregate([
			runOf({ phases: { review: span(20) } }),
			runOf({ phases: { review: null } }),
			runOf({ phases: { review: { start, end: null } } }),
			runOf({ phases: { review: { start: null, end } } }),
		]);

		assert.equal(result.total.runs, 4);
		assert.deepEqual(result.total.phases.review, { count: 1, median: 20 * minute, p90: 20 * minute });
		assert.deepEqual(result.total.phases.ci, { count: 0, median: null, p90: null });
	});

	test('should ignore a half-open span in every lane and size group, whether the group keeps a complete span or none', () => {
		const { start, end } = span(40);
		const result = aggregate([
			runOf({ lane: 'change', size: 'M', phases: { review: span(20) } }),
			runOf({ lane: 'change', size: 'M', phases: { review: { start, end: null } } }),
			runOf({ lane: 'small-product', size: 'S', phases: { review: { start: null, end } } }),
			runOf({ lane: 'small-product', size: 'S', phases: { review: { start, end: null } } }),
		]);
		const complete = { count: 1, median: 20 * minute, p90: 20 * minute };
		const none = { count: 0, median: null, p90: null };

		assert.deepEqual(
			{
				total: result.total.phases.review,
				change: result.byLane.change.phases.review,
				smallProduct: result.byLane['small-product'].phases.review,
				M: result.bySize.M.phases.review,
				S: result.bySize.S.phases.review,
			},
			{ total: complete, change: complete, smallProduct: none, M: complete, S: none },
		);
	});

	test('should skip a span whose end does not parse or comes before its start when it computes the stats', () => {
		const runs = [
			runOf({ phases: { plan: span(10) } }),
			runOf({ phases: { plan: span(20) } }),
			runOf({ phases: { plan: { start: span(0).start, end: '—' } } }),
			runOf({ phases: { plan: { start: '2026-11-01T10:30:00.000Z', end: '2026-11-01T10:00:00.000Z' } } }),
		];

		assert.deepEqual(aggregate(runs).total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute });
	});

	test('should skip a span whose start does not parse when it computes the stats', () => {
		const runs = [
			runOf({ phases: { plan: span(10) } }),
			runOf({ phases: { plan: span(20) } }),
			runOf({ phases: { plan: { start: 'not-a-date', end: span(30).end } } }),
		];

		assert.deepEqual(aggregate(runs).total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute });
	});

	test('should keep a resumed run in the stats and count it as resumed in every group it belongs to', () => {
		const result = aggregate([
			runOf({ lane: 'change', size: 'M', resumed: true, phases: { verify: span(8) } }),
			runOf({ lane: 'change', size: 'S', resumed: false, phases: { verify: span(4) } }),
		]);

		assert.deepEqual(result.total.phases.verify, { count: 2, median: 6 * minute, p90: 8 * minute });
		assert.equal(result.total.resumed, 1);
		assert.equal(result.byLane.change.resumed, 1);
		assert.deepEqual({ M: result.bySize.M.resumed, S: result.bySize.S.resumed }, { M: 1, S: 0 });
		assert.deepEqual(result.bySize.M.phases.verify, { count: 1, median: 8 * minute, p90: 8 * minute });
	});

	test('should count the resumed runs of each lane and each size apart from the total when the counts differ per group', () => {
		const result = aggregate([
			runOf({ lane: 'change', size: 'M', resumed: true }),
			runOf({ lane: 'change', size: 'S', resumed: true }),
			runOf({ lane: 'change', size: 'S', resumed: false }),
			runOf({ lane: 'small-product', size: 'S', resumed: true }),
			runOf({ lane: 'small-product', size: 'L', resumed: false }),
		]);
		const counts = (group) => ({ runs: group.runs, resumed: group.resumed });

		assert.deepEqual(
			{
				total: counts(result.total),
				change: counts(result.byLane.change),
				smallProduct: counts(result.byLane['small-product']),
				M: counts(result.bySize.M),
				S: counts(result.bySize.S),
				L: counts(result.bySize.L),
			},
			{
				total: { runs: 5, resumed: 3 },
				change: { runs: 3, resumed: 2 },
				smallProduct: { runs: 2, resumed: 1 },
				M: { runs: 1, resumed: 1 },
				S: { runs: 3, resumed: 2 },
				L: { runs: 1, resumed: 0 },
			},
		);
	});

	test('should aggregate v1 and v2 runs together, the v1 run counting only towards the runs, the resumed runs and the phases', () => {
		const oldRun = runOf({ resumed: true, phases: { plan: span(10) } });
		const newRun = v2RunOf({
			phases: { plan: span(20) },
			rounds: [roundOf(1, 'first', 30, { critical: 2, warning: 1, confirmedCritical: 1 })],
			approvals: { count: 1, waitMinutes: 10 },
			ciFixRounds: 1,
			preflightRounds: 2,
		});

		const { total } = aggregate([oldRun, newRun]);

		assert.equal(total.runs, 2);
		assert.equal(total.resumed, 1);
		assert.deepEqual(total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute });
		assert.equal(total.v2Runs, 1);
		assert.deepEqual(total.rounds, { ...emptyRounds(), first: { count: 1, resumed: 0, median: 30 * minute, p90: 30 * minute, refuted: 0 } });
		assert.deepEqual(total.quality, {
			critical: { total: 2, median: 2 },
			warning: { total: 1, median: 1 },
			confirmedCritical: { total: 1, median: 1 },
			ciFixRounds: { total: 1, median: 1 },
			preflightRounds: { total: 2, median: 2 },
			approvals: { total: 1, median: 1 },
			approvalWaitMinutes: { total: 10, median: 10 },
		});
	});

	test('should keep every round kind and every quality signal empty with null medians when no run is v2', () => {
		const result = aggregate([runOf({ phases: { plan: span(10) } }), runOf({ lane: 'small-product', size: 'S' })]);

		for (const [label, group] of [
			['total', result.total],
			['lane change', result.byLane.change],
			['size S', result.bySize.S],
		]) {
			assert.equal(group.v2Runs, 0, `${label} v2Runs`);
			assert.deepEqual(group.rounds, emptyRounds(), `${label} rounds`);
			assert.deepEqual(group.quality, emptyQuality(), `${label} quality`);
		}
	});

	test('should give count, resumed, median and p90 of the round durations per round kind, every kind present', () => {
		const result = aggregate([
			v2RunOf({ rounds: [roundOf(1, 'first', 30), roundOf(2, 'fix', 10), roundOf(3, 'polish', 5)] }),
			v2RunOf({ rounds: [roundOf(1, 'first', 50), roundOf(2, 'fix', 20)] }),
		]);

		assert.equal(result.total.v2Runs, 2);
		assert.deepEqual(Object.keys(result.total.rounds ?? {}), roundKinds);
		assert.deepEqual(result.total.rounds, {
			...emptyRounds(),
			first: { count: 2, resumed: 0, median: 40 * minute, p90: 50 * minute, refuted: 0 },
			fix: { count: 2, resumed: 0, median: 15 * minute, p90: 20 * minute, refuted: 0 },
			polish: { count: 1, resumed: 0, median: 5 * minute, p90: 5 * minute, refuted: 0 },
		});
		assert.equal(result.total.v2Runs, 2);
	});

	test('should count a resumed round and a round without both times in its kind and leave them out of the durations', () => {
		const result = aggregate([
			v2RunOf({
				rounds: [
					roundOf(1, 'first', 30),
					roundOf(2, 'fix', 12, { resumed: true, end: false }),
					roundOf(3, 'fix', 10),
					{ n: 4, kind: 'post-approval', start: null, end: null, resumed: false, critical: 0, warning: 0, confirmedCritical: 0 },
				],
			}),
		]);

		assert.equal(result.total.v2Runs, 1);
		assert.deepEqual(result.total.rounds?.fix, { count: 2, resumed: 1, median: 10 * minute, p90: 10 * minute, refuted: 0 });
		assert.deepEqual(result.total.rounds['post-approval'], { count: 1, resumed: 0, median: null, p90: null, refuted: 0 });
	});

	test('should accept a v2 run with no rounds as a valid run with zero findings', () => {
		const result = aggregate([v2RunOf({ rounds: [], phases: { plan: span(5) } })]);

		assert.equal(result.total.runs, 1);
		assert.equal(result.total.v2Runs, 1);
		assert.deepEqual(result.total.rounds, emptyRounds());
		assert.deepEqual(result.total.quality.critical, { total: 0, median: 0 });
		assert.deepEqual(result.total.quality.warning, { total: 0, median: 0 });
		assert.deepEqual(result.total.phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute });
	});

	test('should sum the quality signals over the v2 runs and take their median per run, ignoring the v1 runs', () => {
		const result = aggregate([
			v2RunOf({
				rounds: [
					roundOf(1, 'first', 30, { critical: 2, warning: 4, confirmedCritical: 2 }),
					roundOf(2, 'fix', 10, { critical: 1, warning: 0, confirmedCritical: 0 }),
				],
				approvals: { count: 2, waitMinutes: 10 },
				ciFixRounds: 1,
				preflightRounds: 1,
			}),
			v2RunOf({ rounds: [roundOf(1, 'first', 20)], approvals: { count: 0, waitMinutes: 0 }, ciFixRounds: 0, preflightRounds: 1 }),
			v2RunOf({
				rounds: [roundOf(1, 'first', 25, { critical: 1, warning: 2, confirmedCritical: 1 })],
				approvals: { count: 1, waitMinutes: 2.5 },
				ciFixRounds: 2,
				preflightRounds: 2,
			}),
			runOf(),
		]);

		assert.equal(result.total.v2Runs, 3);
		assert.deepEqual(result.total.quality, {
			critical: { total: 4, median: 1 },
			warning: { total: 6, median: 2 },
			confirmedCritical: { total: 3, median: 1 },
			ciFixRounds: { total: 3, median: 1 },
			preflightRounds: { total: 4, median: 1 },
			approvals: { total: 3, median: 1 },
			approvalWaitMinutes: { total: 12.5, median: 2.5 },
		});
	});

	test('should take the mean of the two middle runs as the quality median when the v2 run count is even', () => {
		const result = aggregate([v2RunOf({ ciFixRounds: 1 }), v2RunOf({ ciFixRounds: 4 })]);

		assert.equal(result.total.v2Runs, 2);
		assert.deepEqual(result.total.quality?.ciFixRounds, { total: 5, median: 2.5 });
	});

	test('should split the v2 runs, rounds and quality by lane and by size', () => {
		const result = aggregate([
			v2RunOf({ lane: 'change', size: 'M', rounds: [roundOf(1, 'first', 30, { critical: 2 })], ciFixRounds: 1 }),
			v2RunOf({ lane: 'small-product', size: 'S', rounds: [roundOf(1, 'first', 10)], ciFixRounds: 0 }),
			runOf({ lane: 'small-product', size: 'S' }),
		]);

		assert.deepEqual(
			{
				change: result.byLane.change.v2Runs,
				smallProduct: result.byLane['small-product'].v2Runs,
				M: result.bySize.M.v2Runs,
				S: result.bySize.S.v2Runs,
			},
			{ change: 1, smallProduct: 1, M: 1, S: 1 },
		);
		assert.deepEqual(result.byLane.change.rounds.first, { count: 1, resumed: 0, median: 30 * minute, p90: 30 * minute, refuted: 0 });
		assert.deepEqual(result.bySize.S.rounds.first, { count: 1, resumed: 0, median: 10 * minute, p90: 10 * minute, refuted: 0 });
		assert.deepEqual(result.bySize.M.quality.critical, { total: 2, median: 2 });
		assert.deepEqual(result.byLane['small-product'].quality.ciFixRounds, { total: 0, median: 0 });
	});
});

function approvalLine(event, id, at, { session = 'session-1', command = 'git reset --hard', rule = 'git-reset-hard' } = {}) {
	const record = event === 'ask' ? { event, id, session, command, rule, at } : { event, id, session, command, at };
	return JSON.stringify(record);
}

describe('summarizeApprovals', () => {
	test('should count one ask and ten minutes of wait when one ask is paired with a done ten minutes later', () => {
		const text = [approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'), approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z')].join('\n');

		assert.deepEqual(summarizeApprovals(`${text}\n`), { count: 1, waitMinutes: 10 });
	});

	test('should count an ask with no done and add no wait for it', () => {
		const text = [
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('ask', 'toolu_2', '2026-11-01T11:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z'),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 2, waitMinutes: 10 });
	});

	test('should pair an ask and a done by session and command when they carry no id', () => {
		const text = [
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z', { session: 's-a', command: 'git clean -fd', rule: 'git-clean' }),
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z', { session: 's-b', command: 'git clean -fd', rule: 'git-clean' }),
			approvalLine('done', null, '2026-11-01T10:04:00.000Z', { session: 's-a', command: 'git clean -fd' }),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 2, waitMinutes: 4 });
	});

	test('should round the total wait to one decimal', () => {
		const text = [
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:01:20.000Z'),
			approvalLine('ask', 'toolu_2', '2026-11-01T10:05:00.000Z'),
			approvalLine('done', 'toolu_2', '2026-11-01T10:05:20.000Z'),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 2, waitMinutes: 1.7 });
	});

	test('should skip the lines that are not readable records', () => {
		const text = [
			'not json',
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			'{"event":"ask",',
			'',
			approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z'),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 1, waitMinutes: 10 });
	});

	test('should return no ask and no wait for an empty log', () => {
		assert.deepEqual(summarizeApprovals(''), { count: 0, waitMinutes: 0 });
	});

	test('should add no ask and no wait for a done that matches no ask', () => {
		const text = [
			approvalLine('done', 'toolu_9', '2026-11-01T10:10:00.000Z'),
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:03:00.000Z'),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 1, waitMinutes: 3 });
	});

	test('should add no wait for a done whose time comes before its ask', () => {
		const text = [approvalLine('ask', 'toolu_1', '2026-11-01T10:10:00.000Z'), approvalLine('done', 'toolu_1', '2026-11-01T10:00:00.000Z')].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 1, waitMinutes: 0 });
	});

	test('should pair each done with one ask only when the same command is asked twice in a session with no id', () => {
		const text = [
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z'),
			approvalLine('done', null, '2026-11-01T10:02:00.000Z'),
			approvalLine('ask', null, '2026-11-01T11:00:00.000Z'),
			approvalLine('done', null, '2026-11-01T11:05:00.000Z'),
		].join('\n');

		assert.deepEqual(summarizeApprovals(text), { count: 2, waitMinutes: 7 });
	});

	test('should count one approval and about ten minutes when the log is written by recordAsk and recordDone ten minutes apart', () => {
		const root = mkdtempSync(join(tmpdir(), 'run-metrics-approval-log-'));
		try {
			mkdirSync(join(root, 'openspec', 'progress'), { recursive: true });
			const payload = { tool_use_id: 'toolu_e2e', session_id: 'session-e2e', tool_input: { command: 'git reset --hard' } };
			recordAsk(payload, { root, now: new Date('2026-11-01T10:00:00.000Z'), rule: 'git-reset-hard' });
			recordDone(payload, { root, now: new Date('2026-11-01T10:10:00.000Z') });

			const stdout = [];
			const code = main(['approvals', approvalLogPath(root)], {
				fetchPullRequests: () => {
					throw new Error('fetchPullRequests must not be called');
				},
				stdout: { write: (chunk) => stdout.push(String(chunk)) },
				stderr: { write: () => {} },
			});

			assert.equal(code, 0);
			assert.equal(stdout.join(''), '{"count":1,"waitMinutes":10}\n');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

function metricsBody(run) {
	return bodyWith(`<!-- run-metrics ${JSON.stringify(run)} -->`);
}

function runMain(argv, fetchPullRequests) {
	const stdout = [];
	const stderr = [];
	const code = main(argv, {
		fetchPullRequests,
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
			{ number: 201, body: metricsBody({ ...validRun, v: 4 }) },
			{ number: 202, body: metricsBody(validRun) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate([validRun]));
		assert.match(stderr, /^run-metrics: skipped PR #201: .*schema version 4/m);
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
		assert.equal(summary.total.v2Runs, 1);
	});

	test('should add a round-kind table and a quality table after the phase table of every section', () => {
		const newRun = v2RunOf({
			lane: 'change',
			size: 'M',
			phases: { plan: span(12) },
			rounds: [roundOf(1, 'first', 30, { critical: 3, warning: 2, confirmedCritical: 1 })],
			approvals: { count: 1, waitMinutes: 10 },
		});

		const { code, stdout } = runMain([], () => [{ number: 1, body: metricsBody(newRun) }]);

		assert.equal(code, 0);
		const sections = stdout.split(/\n(?=## )/);
		assert.equal(sections.length, 3);
		for (const section of sections) {
			const lines = section.split('\n');
			const phaseHeader = lines.indexOf('| phase | count | median | p90 |');
			const roundHeader = lines.indexOf('| round kind | count | resumed | median | p90 |');
			const qualityHeader = lines.indexOf('| signal | total | median per run |');
			assert.ok(phaseHeader >= 0, `a section lost its phase table:\n${section}`);
			assert.ok(roundHeader > phaseHeader, `the round-kind table is missing or before the phase table:\n${section}`);
			assert.ok(qualityHeader > roundHeader, `the quality table is missing or before the round-kind table:\n${section}`);
			const firstCells = (from) =>
				lines
					.slice(from + 2)
					.filter((line) => line.startsWith('| '))
					.map((line) => line.split('|')[1].trim());
			assert.deepEqual(firstCells(roundHeader).slice(0, roundKinds.length), roundKinds, `round kinds out of order:\n${section}`);
			assert.deepEqual(firstCells(qualityHeader).slice(0, qualitySignals.length), qualitySignals, `quality signals out of order:\n${section}`);
			assert.ok(lines.includes('| first | 1 | 0 | 30.0 min | 30.0 min |'), `the first round row is wrong:\n${section}`);
			assert.ok(lines.includes('| fix | 0 | 0 | — | — |'), `the empty fix round row is wrong:\n${section}`);
			assert.ok(lines.includes('| critical | 3 | 3 |'), `the critical row is wrong:\n${section}`);
		}
	});

	test('should show an empty median cell in the quality table when no run is v2', () => {
		const { code, stdout } = runMain([], () => [{ number: 1, body: metricsBody(validRun) }]);

		assert.equal(code, 0);
		assert.ok(stdout.includes('| signal | total | median per run |'), stdout);
		assert.ok(stdout.includes('| critical | 0 | — |'), stdout);
		assert.ok(stdout.includes('| first | 0 | 0 | — | — |'), stdout);
	});

	test('should print the aggregate object as JSON when --json is passed', () => {
		const runs = [validRun, runOf({ lane: 'small-product', size: null, resumed: true, phases: { plan: span(20), ci: span(5) } })];

		const { code, stdout } = runMain(['--json'], () => runs.map((run, index) => ({ number: index + 1, body: metricsBody(run) })));

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate(runs));
	});

	test('should print one markdown table for the total, each lane and each size, with durations in minutes and an empty cell for a phase with no sample', () => {
		const { code, stdout, stderr } = runMain([], () => [{ number: 1, body: metricsBody(validRun) }]);

		assert.equal(code, 0);
		assert.equal(stderr, '');
		const headings = stdout.split('\n').filter((line) => line.startsWith('## '));
		assert.deepEqual(headings, ['## total — 1 runs, 0 resumed', '## lane change — 1 runs, 0 resumed', '## size M — 1 runs, 0 resumed']);
		for (const section of stdout.split(/\n(?=## )/)) {
			assert.ok(section.includes('| phase | count | median | p90 |'), `a table lost its header row:\n${section}`);
			assert.ok(section.includes('| plan | 1 | 12.0 min | 12.0 min |'), `a table lost the plan row:\n${section}`);
			for (const phase of phaseNames.filter((name) => name !== 'plan')) {
				assert.ok(section.includes(`| ${phase} | 0 | — | — |`), `the ${phase} row is not empty:\n${section}`);
			}
		}
	});

	test('should print the total table alone when no PR carries metrics', () => {
		const { code, stdout } = runMain([], () => []);

		assert.equal(code, 0);
		assert.deepEqual(
			stdout.split('\n').filter((line) => line.startsWith('## ')),
			['## total — 0 runs, 0 resumed'],
		);
	});

	test('should return 2 with the usage on stderr and never read the PRs when an argument is unknown', () => {
		for (const argv of [['--csv'], ['--json', 'extra']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /^run-metrics: unknown argument /);
			assert.match(stderr, /usage: node scripts\/harness\/run-metrics\.mjs \[--json\]/);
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

	function runWithFakeGh(pages) {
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
					"process.stdout.write(JSON.parse(process.env.FAKE_GH_PAGES)[page - 1] ?? '');",
					'',
				].join('\n'),
				{ mode: 0o755 },
			);

			const result = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.mjs'), '--json'], {
				encoding: 'utf8',
				env: {
					...process.env,
					PATH: `${directory}${delimiter}${process.env.PATH}`,
					FAKE_GH_CALLS: callsFile,
					FAKE_GH_PAGES: JSON.stringify(pages),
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

	test('should read the repository pull requests through gh api page by page with a jq filter and no --paginate when no reader is injected', () => {
		const otherRun = runOf({ lane: 'small-product', size: null, resumed: true, phases: { plan: span(20), ci: span(5) } });
		const fullPage = [{ number: 1, body: metricsBody(validRun) }, ...Array.from({ length: 99 }, (_, index) => ({ number: index + 2, body: null }))];
		const shortPage = [{ number: 101, body: metricsBody(otherRun) }];

		const { result, calls } = runWithFakeGh([pageOf(fullPage), pageOf(shortPage), pageOf([{ number: 999, body: metricsBody(validRun) }])]);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		assert.deepEqual(JSON.parse(result.stdout), aggregate([validRun, otherRun]));
		assert.equal(calls.length, 2, 'the reader does not stop on the first page with fewer than 100 rows');
		for (const [index, args] of calls.entries()) {
			const [command, endpoint, jqFlag, jqFilter] = args;
			assert.equal(args.length, 4, `call ${index + 1}: ${JSON.stringify(args)}`);
			assert.ok(!args.includes('--paginate'), `call ${index + 1} still uses --paginate`);
			assert.deepEqual([command, jqFlag], ['api', '--jq']);
			assert.equal(jqFilter, '.[] | {number, body}');
			assert.match(endpoint, /^repos\/\{owner\}\/\{repo\}\/pulls\?/, 'the reader does not list the repository pull requests');
			const query = pageQuery(endpoint);
			assert.equal(query.get('state'), 'all', 'the reader does not list closed and merged pull requests too');
			assert.equal(query.get('per_page'), '100');
			assert.equal(query.get('page'), String(index + 1), `call ${index + 1} requests the wrong page`);
		}
	});

	test('should request a single page when the first page returns fewer than 100 rows', () => {
		const { result, calls } = runWithFakeGh([
			pageOf([{ number: 1, body: metricsBody(validRun) }]),
			pageOf([{ number: 2, body: metricsBody(validRun) }]),
		]);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout), aggregate([validRun]));
		assert.equal(calls.length, 1);
		assert.equal(pageQuery(calls[0][1]).get('page'), '1');
	});

	test('should request the next page when a page returns exactly 100 rows and stop on an empty page', () => {
		const fullPage = Array.from({ length: 100 }, (_, index) => ({ number: index + 1, body: index === 0 ? metricsBody(validRun) : null }));

		const { result, calls } = runWithFakeGh([pageOf(fullPage), '']);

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

	function withApprovalsFile(content, use) {
		const directory = mkdtempSync(join(tmpdir(), 'run-metrics-approvals-'));
		try {
			const file = join(directory, 'approvals.md');
			if (content !== null) writeFileSync(file, content);
			return use(file);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	}

	const tenMinuteWait = `${[approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'), approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z')].join('\n')}\n`;

	test('should print the approvals summary of the file as one JSON line and never read the PRs when the approvals subcommand runs', () => {
		const { code, stdout, stderr } = withApprovalsFile(tenMinuteWait, (file) => runMain(['approvals', file], unreachableFetch));

		assert.equal(code, 0, stderr);
		assert.equal(stdout, '{"count":1,"waitMinutes":10}\n');
		assert.equal(stderr, '');
	});

	test('should print zero asks and zero wait when the approvals file does not exist', () => {
		const { code, stdout } = withApprovalsFile(null, (file) => runMain(['approvals', file], unreachableFetch));

		assert.equal(code, 0);
		assert.equal(stdout, '{"count":0,"waitMinutes":0}\n');
	});

	test('should return 2 with the usage on stderr when the approvals subcommand has no file or more than one', () => {
		for (const argv of [['approvals'], ['approvals', 'a.md', 'b.md']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /usage: node scripts\/harness\/run-metrics\.mjs/);
			assert.match(stderr, /approvals <file>/);
		}
	});

	test('should return 1 with the reason on stderr and print nothing when the approvals log cannot be read', () => {
		const directory = mkdtempSync(join(tmpdir(), 'run-metrics-approvals-unreadable-'));
		try {
			const { code, stdout, stderr } = runMain(['approvals', directory], unreachableFetch);

			assert.equal(code, 1);
			assert.equal(stdout, '');
			assert.match(stderr, /^run-metrics: could not read the approvals log: /);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	test('should print the approvals summary when the approvals subcommand runs from the command line', () => {
		const result = withApprovalsFile(tenMinuteWait, (file) =>
			spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.mjs'), 'approvals', file], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, '{"count":1,"waitMinutes":10}\n');
	});
});

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.mjs');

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

function bucket(input, output, cacheRead, cacheCreation, cacheRatio) {
	return { input, output, cacheRead, cacheCreation, cacheRatio };
}

function unmeasuredTokens(reason) {
	return { total: null, byRole: null, byPhase: null, byModel: null, unmeasuredReason: reason };
}

function metricsTextOf(milestones) {
	return ['issue FLUX-1234', 'change some-change', 'lane change', 'size M', 'environments harness', 'context interactive', ...milestones, ''].join(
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
		.filter((line) => line.startsWith('|') && !/^\|\s*-/.test(line))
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
		assert.deepEqual(result.byRole, { leader: bucket(100, 10, 0, 0, 0) });
		assert.equal(result.unmeasuredReason, null);
	});

	test('should count an event without agentId for the leader whether its query source is main or sdk, and an auxiliary one in its own row', () => {
		const result = summarizeRun({
			events: [
				tokenEvent('2026-11-05T08:01:00Z', { querySource: 'main', input: 100, output: 10, cacheRead: 300, cacheCreation: 100 }),
				tokenEvent('2026-11-05T08:02:00Z', { querySource: 'sdk', input: 50, output: 5, cacheCreation: 50 }),
				tokenEvent('2026-11-05T08:03:00Z', { querySource: 'auxiliary', input: 5, output: 1 }),
			],
		});

		assert.deepEqual(result.byRole, { leader: bucket(150, 15, 300, 150, 0.5), auxiliary: bucket(5, 1, 0, 0, 0) });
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

		assert.deepEqual(result.byRole, { implementer: bucket(200, 20, 600, 200, 0.6), desconocido: bucket(30, 3, 0, 0, 0) });
		assert.deepEqual(result.total, bucket(230, 23, 600, 200, 0.583));
	});

	test('should drop an event before the first milestone and put every other event in the phase whose start and end contain it, an open phase included', () => {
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

		assert.deepEqual(result.byPhase, {
			plan: bucket(100, 0, 100, 0, 0.5),
			implement: bucket(200, 20, 0, 0, 0),
			review: bucket(60, 6, 0, 0, 0),
		});
		assert.deepEqual(result.total, bucket(400, 26, 100, 0, 0.2));
		assert.deepEqual(result.byRole, { leader: bucket(200, 6, 100, 0, 0.333), implementer: bucket(200, 20, 0, 0, 0) });
		assert.deepEqual(result.byModel, { [opus]: bucket(200, 6, 100, 0, 0.333), [sonnet]: bucket(200, 20, 0, 0, 0) });
	});

	test('should keep an event after the last phase end in the total and the role rows but in no phase', () => {
		const result = summarizeRun({
			metricsText: metricsTextOf(['plan start 2026-11-05T08:00:00Z', 'plan end 2026-11-05T08:10:00Z']),
			events: [tokenEvent('2026-11-05T08:05:00Z', { input: 100 }), tokenEvent('2026-11-05T08:20:00Z', { input: 30 })],
		});

		assert.deepEqual(result.byPhase, { plan: bucket(100, 0, 0, 0, 0) });
		assert.deepEqual(result.total, bucket(130, 0, 0, 0, 0));
		assert.deepEqual(result.byRole, { leader: bucket(130, 0, 0, 0, 0) });
	});

	test('should give the cache ratio as cache read over input plus cache read plus cache creation, rounded to three decimals', () => {
		const result = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { input: 100, output: 999, cacheRead: 100, cacheCreation: 100 })] });

		assert.deepEqual(result.total, bucket(100, 999, 100, 100, 0.333));
	});

	test('should give a null cache ratio when input, cache read and cache creation are all zero, and zero when only one input token is spent', () => {
		const zero = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { output: 50 })] });
		const one = summarizeRun({ events: [tokenEvent('2026-11-05T08:05:00Z', { input: 1, output: 50 })] });

		assert.deepEqual(zero.total, bucket(0, 50, 0, 0, null));
		assert.deepEqual(zero.byRole, { leader: bucket(0, 50, 0, 0, null) });
		assert.deepEqual(one.total, bucket(1, 50, 0, 0, 0));
	});

	test('should sum the events of both sessions of a resumed run', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(['s1', 's2']),
			events: [tokenEvent('2026-11-05T08:05:00Z', { session: 's1', input: 100 }), tokenEvent('2026-11-05T08:20:00Z', { session: 's2', input: 50 })],
		});

		assert.deepEqual(result.total, bucket(150, 0, 0, 0, 0));
		assert.deepEqual(result.byPhase, { plan: bucket(100, 0, 0, 0, 0), implement: bucket(50, 0, 0, 0, 0) });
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
		import('./run-metrics.mjs'),
		import('./run-metrics-tokens.mjs'),
		import('./diff-size.mjs'),
	]);

	for (const name of ['summarizeTokens', 'renderTokensTable', 'diffSize', 'branchDiffSize', 'worktreeDiffSize']) {
		assert.equal(name in runMetricsModule, false, `run-metrics.mjs still exports ${name}`);
	}
	assert.equal(typeof tokensModule.summarizeTokens, 'function');
	assert.equal(typeof tokensModule.renderTokensTable, 'function');
	assert.equal(typeof diffSizeModule.branchDiffSize, 'function');
	assert.equal(typeof diffSizeModule.worktreeDiffSize, 'function');
	assert.equal('diffSize' in diffSizeModule, false, 'diff-size.mjs still exports diffSize');
});

describe('renderTokensTable', () => {
	const measured = {
		total: bucket(350, 40, 300, 150, 0.375),
		byRole: { leader: bucket(150, 15, 300, 150, 0.5), implementer: bucket(200, 20, 0, 0, 0), auxiliary: bucket(0, 5, 0, 0, null) },
		byPhase: { review: bucket(0, 5, 0, 0, null), implement: bucket(200, 20, 0, 0, 0), plan: bucket(150, 15, 300, 150, 0.5) },
		byModel: { [opus]: bucket(350, 40, 300, 150, 0.375) },
		unmeasuredReason: null,
	};

	test('should render one row per role and then one row per phase with the six token columns', () => {
		const rows = tableRows(renderTokensTable(measured));

		assert.deepEqual(rows[0]?.slice(1), tokenColumns);
		const rowOf = (label) => rows.find((cells) => cells[0] === label);
		assert.deepEqual(rowOf('leader'), ['leader', '150', '15', '300', '150', '50.0%', '615']);
		assert.deepEqual(rowOf('implementer'), ['implementer', '200', '20', '0', '0', '0.0%', '220']);
		assert.deepEqual(rowOf('auxiliary'), ['auxiliary', '0', '5', '0', '0', '—', '5']);
		assert.deepEqual(rowOf('plan'), ['plan', '150', '15', '300', '150', '50.0%', '615']);
		assert.deepEqual(rowOf('implement'), ['implement', '200', '20', '0', '0', '0.0%', '220']);
		assert.deepEqual(rowOf('review'), ['review', '0', '5', '0', '0', '—', '5']);
		assert.deepEqual(
			rows.slice(1).map(([label]) => label),
			['leader', 'implementer', 'auxiliary', 'plan', 'implement', 'review'],
			'the role rows do not come first or the phase rows are not in phase order',
		);
	});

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
	const leaderEvent = tokenEvent('2026-11-05T08:05:00Z', { input: 100, output: 10, cacheRead: 300, cacheCreation: 100 });
	const leaderBucket = bucket(100, 10, 300, 100, 0.6);

	test('should print the v3 tokens object of the run sessions read from the tokens.md next to the metrics file and exit 0', () => {
		const { code, stdout, stderr } = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(JSON.parse(stdout), {
			total: leaderBucket,
			byRole: { leader: leaderBucket },
			byPhase: { plan: leaderBucket },
			byModel: { [opus]: leaderBucket },
			unmeasuredReason: null,
		});
	});

	test('should print the Tokens markdown table when --table is passed', () => {
		const { code, stdout } = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
			runMain(['tokens', log, metricsFile, '--table'], unreachableFetch),
		);

		assert.equal(code, 0);
		const rows = tableRows(stdout);
		assert.deepEqual(
			rows.find((cells) => cells[0] === 'leader'),
			['leader', '100', '10', '300', '100', '60.0%', '510'],
		);
		assert.deepEqual(
			rows.find((cells) => cells[0] === 'plan'),
			['plan', '100', '10', '300', '100', '60.0%', '510'],
		);
	});

	test('should print all-null tokens with the reason Codex and exit 0 when --codex is passed', () => {
		const { code, stdout } = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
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
		const { code, stdout } = withTokensRun({ events: [leaderEvent], sessionLog: null }, ({ log, metricsFile }) =>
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
		const result = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
			spawnSync(process.execPath, [scriptPath, 'tokens', log, metricsFile], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout).total, leaderBucket);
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
		: { total, byRole: { leader: total }, byPhase: {}, byModel: { [opus]: total }, unmeasuredReason: null };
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

	test('should print a tokens table after the quality table of every section of the markdown output, with the measured and unmeasured runs, the tokens median and p90, the cache median and the tokens per changed line', () => {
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
			assert.ok(
				header > lines.indexOf('| signal | total | median per run |'),
				`the tokens table is missing or before the quality table:\n${section}`,
			);
			assert.equal(lines[header + 1], '|---|---|---|---|---|---|', section);
			return lines[header + 2];
		};
		const rowsByHeading = new Map(stdout.split(/\n(?=## )/).map((section) => [section.split('\n')[0], tokenRowOf(section)]));
		assert.deepEqual(Object.fromEntries(rowsByHeading), {
			'## total — 3 runs, 0 resumed': '| 2 | 1 | 2500 | 4000 | 62.5% | 15 |',
			'## lane change — 2 runs, 0 resumed': '| 1 | 1 | 1000 | 1000 | 50.0% | 10 |',
			'## lane small-product — 1 runs, 0 resumed': '| 1 | 0 | 4000 | 4000 | 75.0% | 20 |',
			'## size M — 2 runs, 0 resumed': '| 1 | 1 | 1000 | 1000 | 50.0% | 10 |',
			'## size S — 1 runs, 0 resumed': '| 1 | 0 | 4000 | 4000 | 75.0% | 20 |',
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

	test('should count the v3 rounds in the round-kind and quality stats and sum their refuted findings per round kind', () => {
		const result = aggregate([
			v3RunOf({
				rounds: [
					{ ...roundOf(1, 'first', 30, { critical: 1, warning: 2 }), refuted: 2, byLens: {} },
					{ ...roundOf(2, 'fix', 10), refuted: 1, byLens: {} },
				],
			}),
			v2RunOf({ rounds: [roundOf(1, 'first', 20)] }),
		]);

		assert.deepEqual(result.total.rounds.first, { count: 2, resumed: 0, median: 25 * minute, p90: 30 * minute, refuted: 2 });
		assert.deepEqual(result.total.rounds.fix, { count: 1, resumed: 0, median: 10 * minute, p90: 10 * minute, refuted: 1 });
		assert.deepEqual(result.total.quality.critical, { total: 1, median: 0.5 });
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
			{ number: 405, body: metricsBody({ ...v3Run, v: 4 }) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		const summary = JSON.parse(stdout);
		assert.equal(summary.total.runs, 3, stderr);
		assert.deepEqual(summary.total.phases.plan, { count: 3, median: 20 * minute, p90: 30 * minute });
		assert.equal(summary.total.tokens.measured, 1);
		assert.equal(summary.total.rounds.first.count, 2);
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
	test('should put every event from the start of a phase left open by a resumed run up to the next recorded start in that phase, ignoring the resumed, round, counter and unparsable milestone lines', () => {
		const result = summarizeRun({
			sessionLog: sessionLogOf(['s1', 's2']),
			metricsText: metricsTextOf([
				'plan start 2026-11-05T08:00:00Z',
				'plan end 2026-11-05T08:10:00Z',
				'implement start 2026-11-05T08:10:00Z',
				'round 1 first start 2026-11-05T08:12:00Z',
				'resumed',
				'round 1 resumed',
				'verify start not-a-time',
				'implementerBatches 2',
			]),
			events: [
				tokenEvent('2026-11-05T07:00:00Z', { session: 's2', input: 999 }),
				tokenEvent('2026-11-05T08:05:00Z', { session: 's1', input: 10 }),
				tokenEvent('2026-11-05T08:20:00Z', { session: 's1', input: 20 }),
				tokenEvent('2026-11-05T09:30:00Z', { session: 's2', input: 40 }),
			],
		});

		assert.deepEqual(result.byPhase, { plan: bucket(10, 0, 0, 0, 0), implement: bucket(60, 0, 0, 0, 0) });
		assert.deepEqual(result.total, bucket(70, 0, 0, 0, 0));
	});

	test('should put an event in the later phase whose recorded start and end contain it when an earlier phase was left open by a resumed run', () => {
		const result = summarizeRun({
			metricsText: metricsTextOf([
				'plan start 2026-11-05T08:00:00Z',
				'plan end 2026-11-05T08:10:00Z',
				'implement start 2026-11-05T08:10:00Z',
				'resumed',
				'verify start 2026-11-05T09:00:00Z',
				'verify end 2026-11-05T09:10:00Z',
			]),
			events: [tokenEvent('2026-11-05T09:05:00Z', { input: 100, output: 10, cacheRead: 100 })],
		});

		assert.deepEqual(result.byPhase, { verify: bucket(100, 10, 100, 0, 0.5) });
	});

	test('should put an event in the phase whose recorded start and end contain it when a resumed run wrote a second start for a phase it had left open', () => {
		const result = summarizeRun({
			metricsText: metricsTextOf([
				'implement start 2026-11-05T08:00:00Z',
				'resumed',
				'implement start 2026-11-05T09:00:00Z',
				'implement end 2026-11-05T09:30:00Z',
				'verify start 2026-11-05T09:30:00Z',
				'verify end 2026-11-05T09:40:00Z',
			]),
			events: [tokenEvent('2026-11-05T08:30:00Z', { input: 10 }), tokenEvent('2026-11-05T09:35:00Z', { input: 20 })],
		});

		assert.deepEqual(result.byPhase, { implement: bucket(10, 0, 0, 0, 0), verify: bucket(20, 0, 0, 0, 0) });
	});

	test('should keep every event in the total and put none in a phase when the metrics file has no milestone', () => {
		const result = summarizeRun({ metricsText: metricsTextOf([]), events: [tokenEvent('2020-01-01T00:00:00Z', { input: 5, output: 1 })] });

		assert.deepEqual(result.total, bucket(5, 1, 0, 0, 0));
		assert.deepEqual(result.byPhase, {});
	});

	test('should count an event whose timestamp does not parse in the total, the role and the model rows but in no phase', () => {
		const result = summarizeRun({
			events: [tokenEvent('not-a-date', { input: 30 }), tokenEvent('2026-11-05T08:05:00Z', { input: 10 })],
		});

		assert.deepEqual(result.total, bucket(40, 0, 0, 0, 0));
		assert.deepEqual(result.byRole, { leader: bucket(40, 0, 0, 0, 0) });
		assert.deepEqual(result.byModel, { [opus]: bucket(40, 0, 0, 0, 0) });
		assert.deepEqual(result.byPhase, { plan: bucket(10, 0, 0, 0, 0) });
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
