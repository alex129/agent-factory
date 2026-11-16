import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { approvalLogPath, recordAsk, recordDone } from '../hooks/lib/approval-log.mjs';
import { branchDiffSize, worktreeDiffSize } from './diff-size.mjs';
import { loadRepositoryBinding } from './project-binding.mjs';
import { aggregate, estimateCost, harnessCohorts, main, parseRunMetrics, RunMetricsError } from './run-metrics.mjs';
import * as approvalsModule from './run-metrics-approvals.mjs';
import * as blockModule from './run-metrics-block.mjs';
import { budgetThreshold, isOverBudget, repositoryCostBudget } from './run-metrics-budget.mjs';
import { postMergeBugsLine, renderMetricsSection } from './run-metrics-section.mjs';
import { collectRunEvents, costsOfRun, renderTokensTable, summarizeCollectedRun, summarizeTokens } from './run-metrics-tokens.mjs';

const { summarizeApprovals } = approvalsModule;

const { buildRunMetricsBlock, parseMetricsFile, renderRunMetricsComment } = blockModule;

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

function countAndWait(approvals) {
	return { count: approvals?.count, waitMinutes: approvals?.waitMinutes };
}

function withoutStalledCell(row) {
	return row === undefined ? undefined : [row[0], row[1], ...row.slice(-2)];
}

function withoutStallSignal(value) {
	return JSON.parse(JSON.stringify(value, (key, entry) => (key === 'preflightStalls' ? undefined : entry)));
}

function emptyPhases() {
	return Object.fromEntries(phaseNames.map((name) => [name, { count: 0, median: null, p90: null, excludedIdle: 0 }]));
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

	test('should throw a RunMetricsError when the schema version is neither 1, 2, 3 nor 4', () => {
		for (const v of [5, 0]) {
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
		assert.deepEqual(withoutStallSignal(aggregate([])), {
			total: { runs: 0, resumed: 0, phases: emptyPhases(), ...emptyV2() },
			byLane: {},
			bySize: {},
		});
	});

	test('should give count, median and p90 in milliseconds per phase, split by lane and by size', () => {
		const runs = [
			runOf({ lane: 'change', size: 'M', phases: { plan: span(10), implement: span(30) } }),
			runOf({ lane: 'small-product', size: null, phases: { plan: span(20) } }),
		];
		const plan = (minutes) => ({ count: 1, median: minutes * minute, p90: minutes * minute, excludedIdle: 0 });
		const changeGroup = { runs: 1, resumed: 0, phases: { ...emptyPhases(), plan: plan(10), implement: plan(30) }, ...emptyV2() };
		const smallProductGroup = { runs: 1, resumed: 0, phases: { ...emptyPhases(), plan: plan(20) }, ...emptyV2() };

		assert.deepEqual(withoutStallSignal(aggregate(runs)), {
			total: {
				runs: 2,
				resumed: 0,
				phases: { ...emptyPhases(), plan: { count: 2, median: 15 * minute, p90: 20 * minute, excludedIdle: 0 }, implement: plan(30) },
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

		assert.deepEqual(stats, { count: 10, median: 5.5 * minute, p90: 9 * minute, excludedIdle: 0 });
	});

	test('should take the p90 by nearest rank when there are 11 runs', () => {
		const stats = aggregate(planRuns([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])).total.phases.plan;

		assert.deepEqual(stats, { count: 11, median: 6 * minute, p90: 10 * minute, excludedIdle: 0 });
	});

	test('should split the stats of each lane and each size into their own groups', () => {
		const result = aggregate([
			...planRuns([10, 20], { lane: 'change', size: 'S' }),
			...planRuns([30, 50, 70], { lane: 'change', size: 'L' }),
			...planRuns([5], { lane: 'small-product', size: null }),
		]);

		assert.deepEqual(Object.keys(result.byLane).sort(), ['change', 'small-product']);
		assert.deepEqual(Object.keys(result.bySize).sort(), ['L', 'S', 'unknown']);
		assert.deepEqual(result.byLane.change.phases.plan, { count: 5, median: 30 * minute, p90: 70 * minute, excludedIdle: 0 });
		assert.deepEqual(result.byLane['small-product'].phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute, excludedIdle: 0 });
		assert.deepEqual(result.bySize.S.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute, excludedIdle: 0 });
		assert.deepEqual(result.bySize.L.phases.plan, { count: 3, median: 50 * minute, p90: 70 * minute, excludedIdle: 0 });
		assert.equal(result.bySize.unknown.runs, 1);
		assert.deepEqual(result.bySize.unknown.phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute, excludedIdle: 0 });
		assert.equal(result.total.runs, 6);
		assert.deepEqual(result.total.phases.plan, { count: 6, median: 25 * minute, p90: 70 * minute, excludedIdle: 0 });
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
		assert.deepEqual(result.total.phases.review, { count: 1, median: 20 * minute, p90: 20 * minute, excludedIdle: 0 });
		assert.deepEqual(result.total.phases.ci, { count: 0, median: null, p90: null, excludedIdle: 0 });
	});

	test('should ignore a half-open span in every lane and size group, whether the group keeps a complete span or none', () => {
		const { start, end } = span(40);
		const result = aggregate([
			runOf({ lane: 'change', size: 'M', phases: { review: span(20) } }),
			runOf({ lane: 'change', size: 'M', phases: { review: { start, end: null } } }),
			runOf({ lane: 'small-product', size: 'S', phases: { review: { start: null, end } } }),
			runOf({ lane: 'small-product', size: 'S', phases: { review: { start, end: null } } }),
		]);
		const complete = { count: 1, median: 20 * minute, p90: 20 * minute, excludedIdle: 0 };
		const none = { count: 0, median: null, p90: null, excludedIdle: 0 };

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

		assert.deepEqual(aggregate(runs).total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute, excludedIdle: 0 });
	});

	test('should skip a span whose start does not parse when it computes the stats', () => {
		const runs = [
			runOf({ phases: { plan: span(10) } }),
			runOf({ phases: { plan: span(20) } }),
			runOf({ phases: { plan: { start: 'not-a-date', end: span(30).end } } }),
		];

		assert.deepEqual(aggregate(runs).total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute, excludedIdle: 0 });
	});

	test('should keep a resumed run in the stats and count it as resumed in every group it belongs to', () => {
		const result = aggregate([
			runOf({ lane: 'change', size: 'M', resumed: true, phases: { verify: span(8) } }),
			runOf({ lane: 'change', size: 'S', resumed: false, phases: { verify: span(4) } }),
		]);

		assert.deepEqual(result.total.phases.verify, { count: 2, median: 6 * minute, p90: 8 * minute, excludedIdle: 0 });
		assert.equal(result.total.resumed, 1);
		assert.equal(result.byLane.change.resumed, 1);
		assert.deepEqual({ M: result.bySize.M.resumed, S: result.bySize.S.resumed }, { M: 1, S: 0 });
		assert.deepEqual(result.bySize.M.phases.verify, { count: 1, median: 8 * minute, p90: 8 * minute, excludedIdle: 0 });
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
		assert.deepEqual(total.phases.plan, { count: 2, median: 15 * minute, p90: 20 * minute, excludedIdle: 0 });
		assert.equal(total.v2Runs, 1);
		assert.deepEqual(total.rounds, { ...emptyRounds(), first: { count: 1, resumed: 0, median: 30 * minute, p90: 30 * minute, refuted: 0 } });
		assert.deepEqual(withoutStallSignal(total.quality), {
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
			assert.deepEqual(withoutStallSignal(group.quality), emptyQuality(), `${label} quality`);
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
		assert.deepEqual(result.total.phases.plan, { count: 1, median: 5 * minute, p90: 5 * minute, excludedIdle: 0 });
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
		assert.deepEqual(withoutStallSignal(result.total.quality), {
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

		assert.deepEqual(countAndWait(summarizeApprovals(`${text}\n`)), { count: 1, waitMinutes: 10 });
	});

	test('should count an ask with no done and add no wait for it', () => {
		const text = [
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('ask', 'toolu_2', '2026-11-01T11:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z'),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 2, waitMinutes: 10 });
	});

	test('should pair an ask and a done by session and command when they carry no id', () => {
		const text = [
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z', { session: 's-a', command: 'git clean -fd', rule: 'git-clean' }),
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z', { session: 's-b', command: 'git clean -fd', rule: 'git-clean' }),
			approvalLine('done', null, '2026-11-01T10:04:00.000Z', { session: 's-a', command: 'git clean -fd' }),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 2, waitMinutes: 4 });
	});

	test('should round the total wait to one decimal', () => {
		const text = [
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:01:20.000Z'),
			approvalLine('ask', 'toolu_2', '2026-11-01T10:05:00.000Z'),
			approvalLine('done', 'toolu_2', '2026-11-01T10:05:20.000Z'),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 2, waitMinutes: 1.7 });
	});

	test('should skip the lines that are not readable records', () => {
		const text = [
			'not json',
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			'{"event":"ask",',
			'',
			approvalLine('done', 'toolu_1', '2026-11-01T10:10:00.000Z'),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 1, waitMinutes: 10 });
	});

	test('should return no ask and no wait for an empty log', () => {
		assert.deepEqual(countAndWait(summarizeApprovals('')), { count: 0, waitMinutes: 0 });
	});

	test('should add no ask and no wait for a done that matches no ask', () => {
		const text = [
			approvalLine('done', 'toolu_9', '2026-11-01T10:10:00.000Z'),
			approvalLine('ask', 'toolu_1', '2026-11-01T10:00:00.000Z'),
			approvalLine('done', 'toolu_1', '2026-11-01T10:03:00.000Z'),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 1, waitMinutes: 3 });
	});

	test('should add no wait for a done whose time comes before its ask', () => {
		const text = [approvalLine('ask', 'toolu_1', '2026-11-01T10:10:00.000Z'), approvalLine('done', 'toolu_1', '2026-11-01T10:00:00.000Z')].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 1, waitMinutes: 0 });
	});

	test('should pair each done with one ask only when the same command is asked twice in a session with no id', () => {
		const text = [
			approvalLine('ask', null, '2026-11-01T10:00:00.000Z'),
			approvalLine('done', null, '2026-11-01T10:02:00.000Z'),
			approvalLine('ask', null, '2026-11-01T11:00:00.000Z'),
			approvalLine('done', null, '2026-11-01T11:05:00.000Z'),
		].join('\n');

		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 2, waitMinutes: 7 });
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
			assert.match(stdout.join(''), /^\{.*\}\n$/);
			assert.deepEqual(countAndWait(JSON.parse(stdout.join(''))), { count: 1, waitMinutes: 10 });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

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

function runMain(argv, fetchPullRequests, { fetchWorkflowRuns = noWorkflowRuns, harnessVersionAt, budget } = {}) {
	const stdout = [];
	const stderr = [];
	const code = main(argv, {
		fetchPullRequests,
		fetchWorkflowRuns,
		harnessVersionAt,
		budget,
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
			{ number: 201, body: metricsBody({ ...validRun, v: 5 }) },
			{ number: 202, body: metricsBody(validRun) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		assert.deepEqual(JSON.parse(stdout), aggregate([validRun]));
		assert.match(stderr, /^run-metrics: skipped PR #201: .*schema version 5/m);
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
		const sections = groupSectionsOf(stdout);
		assert.equal(sections.length, 3);
		for (const section of sections) {
			const lines = section.split('\n');
			const phaseHeader = lines.findIndex((line) => line.startsWith('| phase | count | median | p90 |'));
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
		const headings = stdout.split('\n').filter((line) => groupHeading.test(line));
		assert.deepEqual(headings, ['## total — 1 runs, 0 resumed', '## lane change — 1 runs, 0 resumed', '## size M — 1 runs, 0 resumed']);
		for (const section of groupSectionsOf(stdout)) {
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
			stdout.split('\n').filter((line) => groupHeading.test(line)),
			['## total — 0 runs, 0 resumed'],
		);
	});

	test('should return 2 with the usage on stderr and never read the PRs when an argument is unknown', () => {
		for (const argv of [['--csv'], ['--json', 'extra']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /^run-metrics: unknown argument /);
			assert.match(stderr, /usage: node \.agent-factory\/scripts\/run-metrics\.mjs \[--json\]/);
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

			const result = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.mjs'), ...argv], {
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

	test('should read the Preflight and CI runs of each PR branch and the first job start of each through gh api when no workflow reader is injected', () => {
		const runsEndpoint = 'repos/{owner}/{repo}/actions/runs?branch=feature%2Fx&per_page=100';
		const jobsEndpoint = (id) => `repos/{owner}/{repo}/actions/runs/${id}/jobs?per_page=100`;
		const { result, calls } = runWithFakeGh([pageOf([{ number: 1, head: 'feature/x', body: metricsBody(validRun) }])], {
			argv: [],
			routes: {
				[runsEndpoint]: [
					{ id: 7, name: 'Preflight', createdAt: '2026-11-05T10:00:00Z', updatedAt: '2026-11-05T10:20:00Z' },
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
		assert.equal(endpoints.includes(jobsEndpoint(8)), false, 'the jobs of a workflow other than Preflight and CI are read');
		assert.deepEqual(withoutStalledCell(tableRows(result.stdout).find((cells) => cells[0] === 'Preflight')), [
			'Preflight',
			'1',
			'4.0 min',
			'16.0 min',
		]);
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
		assert.match(stdout, /^\{.*\}\n$/);
		assert.deepEqual(countAndWait(JSON.parse(stdout)), { count: 1, waitMinutes: 10 });
		assert.equal(stderr, '');
	});

	test('should print zero asks and zero wait when the approvals file does not exist', () => {
		const { code, stdout } = withApprovalsFile(null, (file) => runMain(['approvals', file], unreachableFetch));

		assert.equal(code, 0);
		assert.match(stdout, /^\{.*\}\n$/);
		assert.deepEqual(countAndWait(JSON.parse(stdout)), { count: 0, waitMinutes: 0 });
	});

	test('should return 2 with the usage on stderr when the approvals subcommand has no file or more than one', () => {
		for (const argv of [['approvals'], ['approvals', 'a.md', 'b.md']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /usage: node \.agent-factory\/scripts\/run-metrics\.mjs/);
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
		assert.match(result.stdout, /^\{.*\}\n$/);
		assert.deepEqual(countAndWait(JSON.parse(result.stdout)), { count: 1, waitMinutes: 10 });
	});
});

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'run-metrics.mjs');
const SPANISH_SECTION_LABELS = [
	'| fase |',
	'duración (min)',
	'inactivo (min)',
	'| ronda |',
	'por lente',
	'- Contadores:',
	'- Reanudada:',
	'- Veredicto:',
	'- Aprobaciones:',
	'- Señales de calidad:',
	'Tokens por rol',
	'telemetría no activada',
];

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
	test('should list the phase rows in phase order, not in the key order of byPhase, and end the phase table with total', () => {
		const tokens = {
			total: bucket(350, 40, 300, 150, 0.375),
			byRole: { leader: bucket(150, 15, 300, 150, 0.5), implementer: bucket(200, 20, 0, 0, 0), auxiliary: bucket(0, 5, 0, 0, null) },
			byPhase: { review: bucket(0, 5, 0, 0, null), implement: bucket(200, 20, 0, 0, 0), plan: bucket(150, 15, 300, 150, 0.5) },
			byModel: { [opus]: bucket(350, 40, 300, 150, 0.375) },
			unmeasuredReason: null,
		};

		const { phaseCaption, phaseRows } = tokenTablesOf(renderTokensTable(tokens));

		assert.equal(phaseCaption, '**Tokens por fase**');
		assert.deepEqual(
			phaseRows.slice(1).map((cells) => cells.slice(0, 7)),
			[
				['plan', '150', '15', '300', '150', '50.0%', '615'],
				['implement', '200', '20', '0', '0', '0.0%', '220'],
				['review', '0', '5', '0', '0', '—', '5'],
				['total', '350', '40', '300', '150', '37.5%', '840'],
			],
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
		assert.deepEqual(rows.find((cells) => cells[0] === 'leader')?.slice(0, 7), ['leader', '100', '10', '300', '100', '60.0%', '510']);
		assert.deepEqual(rows.find((cells) => cells[0] === 'plan')?.slice(0, 7), ['plan', '100', '10', '300', '100', '60.0%', '510']);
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

const defaultPrices = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json'), 'utf8'));

const tokenTableColumns = [...tokenColumns, 'coste'];

const tokenCountColumns = [1, 2, 3, 4, 6];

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
	const [roleCaption, roleTable = '', phaseCaption, phaseTable = ''] = stdout.replace(/\n$/, '').split('\n\n');
	return { roleCaption, roleTable, phaseCaption, phaseTable, roleRows: tableRows(roleTable), phaseRows: tableRows(phaseTable) };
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

describe('main tokens tables by role and by phase', () => {
	const tableSessionLog = sessionLogOf(
		['s1'],
		[
			{ session: 's1', agentId: 'a1', agentType: 'implementer' },
			{ session: 's1', agentId: 'a2', agentType: 'reviewer-tests' },
		],
	);
	const planLeader = tokenEvent('2026-11-05T08:05:00Z', { input: 1_234_567, output: 123_457, cacheRead: 2_345_679, cacheCreation: 456_791 });
	const implementImplementer = tokenEvent('2026-11-05T08:20:00Z', {
		agentId: 'a1',
		model: sonnet,
		input: 512_345,
		output: 51_237,
		cacheRead: 1_012_347,
	});
	const gapLeader = tokenEvent('2026-11-05T08:35:00Z', { input: 203_457, output: 20_351 });
	const reviewImplementer = tokenEvent('2026-11-05T08:50:00Z', {
		agentId: 'a1',
		model: sonnet,
		input: 301_237,
		output: 30_129,
		cacheRead: 600_431,
		cacheCreation: 100_237,
	});
	const reviewLeader = tokenEvent('2026-11-05T08:55:00Z', { input: 100_391, output: 10_217, cacheCreation: 50_129 });
	const reviewUnpriced = tokenEvent('2026-11-05T08:57:00Z', { agentId: 'a2', model: 'acme-model-1', input: 10_000, output: 1_000 });
	const phasedEvents = [planLeader, implementImplementer, reviewImplementer, reviewLeader];
	const gappedEvents = [planLeader, implementImplementer, gapLeader, reviewImplementer, reviewLeader];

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
		assert.equal(roleTable.split('\n')[0], '| rol | entrada | salida | lectura caché | escritura caché | % caché | total | coste |');
		assert.deepEqual(roleRows[0], ['rol', ...tokenTableColumns]);
		assert.deepEqual(
			roleRows.slice(1).map(([label]) => label),
			['leader', 'implementer', 'total'],
		);
		const total = rowOf(roleRows, 'total');
		assert.deepEqual(countCells(total), columnSums(roleRows.slice(1, -1)));
		const [input, , cacheRead, cacheCreation] = countCells(total);
		const ratio = Math.round((cacheRead / (input + cacheRead + cacheCreation)) * 1000) / 1000;
		assert.equal(total?.[5], `${(ratio * 100).toFixed(1)}%`);
	});

	test('should keep the role and phase figures and the — cache cell of a role or phase with no input in the two tables', () => {
		const events = [
			tokenEvent('2026-11-05T08:05:00Z', { input: 150, output: 15, cacheRead: 300, cacheCreation: 150 }),
			tokenEvent('2026-11-05T08:20:00Z', { agentId: 'a1', input: 200, output: 20 }),
			tokenEvent('2026-11-05T08:50:00Z', { querySource: 'auxiliary', output: 5 }),
		];

		const { code, stdout, stderr } = runTokensTable(events);

		assert.equal(code, 0, stderr);
		const { roleRows, phaseRows } = tokenTablesOf(stdout);
		assert.deepEqual(
			roleRows.slice(1).map((cells) => cells.slice(0, 7)),
			[
				['leader', '150', '15', '300', '150', '50.0%', '615'],
				['implementer', '200', '20', '0', '0', '0.0%', '220'],
				['auxiliary', '0', '5', '0', '0', '—', '5'],
				['total', '350', '40', '300', '150', '37.5%', '840'],
			],
		);
		assert.deepEqual(
			phaseRows.slice(1).map((cells) => cells.slice(0, 7)),
			[
				['plan', '150', '15', '300', '150', '50.0%', '615'],
				['implement', '200', '20', '0', '0', '0.0%', '220'],
				['review', '0', '5', '0', '0', '—', '5'],
				['total', '350', '40', '300', '150', '37.5%', '840'],
			],
		);
	});

	test('should print a separate Tokens por fase caption and table with the phase rows in phase order and a total row identical to the role total', () => {
		const { code, stdout, stderr } = runTokensTable(phasedEvents);

		assert.equal(code, 0, stderr);
		const { phaseCaption, phaseTable, roleRows, phaseRows } = tokenTablesOf(stdout);
		assert.equal(phaseCaption, '**Tokens por fase**', stdout);
		assert.equal(phaseTable.split('\n')[0], '| fase | entrada | salida | lectura caché | escritura caché | % caché | total | coste |');
		assert.deepEqual(phaseRows[0], ['fase', ...tokenTableColumns]);
		assert.deepEqual(
			phaseRows.slice(1).map(([label]) => label),
			['plan', 'implement', 'review', 'total'],
		);
		const roleTotal = rowOf(roleRows, 'total');
		assert.ok(roleTotal !== undefined, stdout);
		assert.deepEqual(rowOf(phaseRows, 'total'), roleTotal);
		assert.deepEqual(countCells(roleTotal), columnSums(phaseRows.slice(1, -1)));
	});

	test('should add a sin fase row before total holding the events outside every phase, so the phase rows sum to the total', () => {
		const { code, stdout, stderr } = runTokensTable(gappedEvents);

		assert.equal(code, 0, stderr);
		const { phaseRows } = tokenTablesOf(stdout);
		assert.deepEqual(
			phaseRows.slice(1).map(([label]) => label),
			['plan', 'implement', 'review', 'sin fase', 'total'],
			stdout,
		);
		assert.deepEqual(rowOf(phaseRows, 'sin fase')?.slice(0, 7), ['sin fase', '203457', '20351', '0', '0', '0.0%', '223808']);
		assert.deepEqual(countCells(rowOf(phaseRows, 'total')), columnSums(phaseRows.slice(1, -1)));
	});

	test('should show the dollar cost of every row and of both totals when every model of the run has a price', () => {
		assert.ok(defaultPriceOf(opus) !== null && defaultPriceOf(sonnet) !== null, 'the fixture models must have a default price');

		const { code, stdout, stderr } = runTokensTable(gappedEvents);

		assert.equal(code, 0, stderr);
		const { roleRows, phaseRows } = tokenTablesOf(stdout);
		const costs = (rows) => Object.fromEntries(rows.slice(1).map((cells) => [cells[0], cells[7]]));
		assert.deepEqual(costs(roleRows), {
			leader: dollarCell([planLeader, gapLeader, reviewLeader]),
			implementer: dollarCell([implementImplementer, reviewImplementer]),
			total: dollarCell(gappedEvents),
		});
		assert.deepEqual(costs(phaseRows), {
			plan: dollarCell([planLeader]),
			implement: dollarCell([implementImplementer]),
			review: dollarCell([reviewImplementer, reviewLeader]),
			'sin fase': dollarCell([gapLeader]),
			total: dollarCell(gappedEvents),
		});
	});

	test('should read sin precio in the cost of a row with an unpriced model and a partial priced sum in both totals', () => {
		assert.equal(defaultPriceOf(reviewUnpriced.model), null, 'the unpriced fixture model must have no default price');

		const { code, stdout, stderr } = runTokensTable([...gappedEvents, reviewUnpriced]);

		assert.equal(code, 0, stderr);
		const { roleRows, phaseRows } = tokenTablesOf(stdout);
		const costs = (rows) => Object.fromEntries(rows.slice(1).map((cells) => [cells[0], cells[7]]));
		const partialTotal = `${dollarCell(gappedEvents)} (parcial)`;
		assert.deepEqual(costs(roleRows), {
			leader: dollarCell([planLeader, gapLeader, reviewLeader]),
			implementer: dollarCell([implementImplementer, reviewImplementer]),
			'reviewer-tests': 'sin precio',
			total: partialTotal,
		});
		assert.deepEqual(costs(phaseRows), {
			plan: dollarCell([planLeader]),
			implement: dollarCell([implementImplementer]),
			review: 'sin precio',
			'sin fase': dollarCell([gapLeader]),
			total: partialTotal,
		});
	});

	test('should read sin precio in every cost cell, both totals included, when no model of the run has a price', () => {
		const { code, stdout, stderr } = runTokensTable([reviewUnpriced]);

		assert.equal(code, 0, stderr);
		const { roleRows, phaseRows } = tokenTablesOf(stdout);
		assert.deepEqual(
			[...roleRows.slice(1), ...phaseRows.slice(1)].map((cells) => [cells[0], cells[7]]),
			[
				['reviewer-tests', 'sin precio'],
				['total', 'sin precio'],
				['review', 'sin precio'],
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
	const reviewUnpricedLeader = tokenEvent('2026-11-05T08:50:00Z', { model: 'acme-model-1', input: 10 });
	const pricedEvents = [planOpus, implementSonnet, gapOpus];
	const mixedEvents = [...pricedEvents, reviewUnpricedLeader];

	function collectedRun(events, codex = false) {
		return collectRunEvents({ events, sessionLog: costSessionLog, metricsText: runMetricsText, codex });
	}

	function costCellsOf(table) {
		const { roleRows, phaseRows } = tokenTablesOf(table);
		return [...roleRows.slice(1), ...phaseRows.slice(1)].map((cells) => [cells[0], cells[7]]);
	}

	test('should give the dollars of each role, phase and unphased row and a whole total when every model has a price', () => {
		assert.deepEqual(costsOfRun(collectedRun(pricedEvents), priceTable), {
			byRole: { leader: 6.25, implementer: 4.5 },
			byPhase: { plan: 5, implement: 4.5 },
			unphased: 1.25,
			total: { dollars: 10.75, partial: false },
		});
	});

	test('should give a null cost to a role and a phase mixing a priced and an unpriced model while their priced part still counts in a partial total', () => {
		const run = collectedRun(mixedEvents);

		assert.deepEqual(costsOfRun(run, priceTable), {
			byRole: { leader: null, implementer: 4.5 },
			byPhase: { plan: 5, implement: 4.5, review: null },
			unphased: 1.25,
			total: { dollars: 10.75, partial: true },
		});
		assert.deepEqual(costCellsOf(renderTokensTable(summarizeCollectedRun(run), costsOfRun(run, priceTable))), [
			['leader', 'sin precio'],
			['implementer', '$4.50'],
			['total', '$10.75 (parcial)'],
			['plan', '$5.00'],
			['implement', '$4.50'],
			['review', 'sin precio'],
			['sin fase', '$1.25'],
			['total', '$10.75 (parcial)'],
		]);
	});

	test('should give a null unphased cost when every event falls in a phase', () => {
		assert.equal(costsOfRun(collectedRun([planOpus, implementSonnet]), priceTable)?.unphased, null);
	});

	test('should read sin precio in every cost cell, both totals included, when the price table could not be read', () => {
		const run = collectedRun(pricedEvents);

		assert.deepEqual(costCellsOf(renderTokensTable(summarizeCollectedRun(run), costsOfRun(run, null))), [
			['leader', 'sin precio'],
			['implementer', 'sin precio'],
			['total', 'sin precio'],
			['plan', 'sin precio'],
			['implement', 'sin precio'],
			['sin fase', 'sin precio'],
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
		assert.ok(withCosts.includes('| total | 2000000 | 150000 | 0 | 0 | 0.0% | 2150000 | $10.75 |'), withCosts);
		assert.ok(withoutCosts.includes(renderTokensTable(block.tokens).replace(/\n$/, '')), withoutCosts);
		assert.equal(withCosts.split('\n\n').at(-1), withoutCosts.split('\n\n').at(-1));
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
		const rowsByHeading = new Map(groupSectionsOf(stdout).map((section) => [section.split('\n')[0], tokenRowOf(section)]));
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

	test('should name the cache column median % cache in the tokens table when the project binding sets no median_cache_percent label', () => {
		const englishBinding = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'second-project', 'harness', 'project.yaml'), 'utf8');
		assert.equal(parseYaml(englishBinding).reports?.texts?.metrics?.median_cache_percent, undefined);
		const project = mkdtempSync(join(tmpdir(), 'run-metrics-cache-label-'));
		try {
			mkdirSync(join(project, 'harness'));
			writeFileSync(join(project, 'harness', 'project.yaml'), englishBinding);
			writeFileSync(join(project, '.git'), `gitdir: ${join(project, 'zz-no-git-dir')}\n`);
			const aggregator = [
				`import { main } from ${JSON.stringify(pathToFileURL(scriptPath).href)};`,
				'const body = process.env.ZZ_PULL_REQUEST_BODY;',
				'process.exitCode = main([], { fetchPullRequests: () => [{ number: 1, body }], fetchWorkflowRuns: () => [], harnessVersionAt: () => null, stdout: process.stdout, stderr: process.stderr });',
			].join('\n');
			const result = spawnSync(process.execPath, ['--input-type=module', '-e', aggregator], {
				cwd: project,
				env: { ...process.env, CLAUDE_PROJECT_DIR: project, ZZ_PULL_REQUEST_BODY: metricsBody(v2RunOf({ phases: { plan: span(12) } })) },
				encoding: 'utf8',
			});

			assert.equal(result.status, 0, result.stderr);
			assert.ok(
				result.stdout.split('\n').includes('| tokens measured | unmeasured | median tokens | p90 tokens | median % cache | median tokens per changed line |'),
				result.stdout,
			);
		} finally {
			rmSync(project, { recursive: true, force: true });
		}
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
			{ number: 405, body: metricsBody({ ...v3Run, v: 5 }) },
		];

		const { code, stdout, stderr } = runMain(['--json'], () => pullRequests);

		assert.equal(code, 0);
		const summary = JSON.parse(stdout);
		assert.equal(summary.total.runs, 3, stderr);
		assert.deepEqual(summary.total.phases.plan, { count: 3, median: 20 * minute, p90: 30 * minute, excludedIdle: 0 });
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

function isoAt(time) {
	return `2026-11-05T${time.length === 5 ? `${time}:00` : time}.000Z`;
}

const countKeys = [
	'implementerBatches',
	'testWriterBatches',
	'reviewRounds',
	'fixRounds',
	'verificationFailures',
	'decisions',
	'doubts',
	'followUps',
];

const emptyCounts = { ...Object.fromEntries(countKeys.map((key) => [key, 0])), replan: false };

const blockKeys = [
	'v',
	'issue',
	'change',
	'lane',
	'size',
	'environments',
	'context',
	'harnessVersion',
	'resumed',
	'verdict',
	'phases',
	'counts',
	'rounds',
	'diff',
	'approvals',
	'quality',
	'tokens',
	'ctx',
	'nullReasons',
];

const fullMetricsText = [
	'issue FLUX-2709',
	'change none',
	'lane small-product',
	'size M',
	'environments harness,backend',
	'context unattended',
	'harnessVersion abc1234',
	`plan start ${isoAt('08:00')}`,
	`plan end ${isoAt('08:10')}`,
	`implement start ${isoAt('08:10')}`,
	'implementerBatches 1',
	'decisions 2',
	'replan true',
	'ciFixRounds 1',
	'preflightRounds 2',
	'implementerBatches 3',
	'resumed',
	'verdict APPROVED con 2 warnings',
	`round 1 first start ${isoAt('08:41')}`,
	`round 1 first end ${isoAt('08:55')}`,
	'round 1 findings critical=2 warning=3 confirmed=1 refuted=1',
	'round 1 lens correctness_harness critical=2 warning=1',
	'round 1 lens tests critical=0 warning=2',
	`round 2 fix start ${isoAt('09:10')}`,
	'round 2 resumed',
	'',
].join('\n');

const fullMetricsRounds = [
	{
		n: 1,
		kind: 'first',
		start: isoAt('08:41'),
		end: isoAt('08:55'),
		resumed: false,
		critical: 2,
		warning: 3,
		confirmedCritical: 1,
		refuted: 1,
		byLens: { correctness_harness: { critical: 2, warning: 1 }, tests: { critical: 0, warning: 2 } },
	},
	{ n: 2, kind: 'fix', start: isoAt('09:10'), end: null, resumed: true, critical: 0, warning: 0, confirmedCritical: 0, refuted: 0, byLens: {} },
];

const bareMetricsText = [
	'issue FLUX-2709',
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
	approvalsText = '',
	diff = null,
	diffError = null,
	codex = false,
} = {}) {
	return { metricsText, events, sessionLog, approvalsText, diff, diffError, codex, harnessVersionAt: () => null };
}

function unmeasuredBlockTokens(reason) {
	return {
		total: null,
		byRole: null,
		byPhase: null,
		byModel: null,
		byRolePhase: null,
		byRound: null,
		agents: null,
		agentsOmitted: null,
		unmeasuredReason: reason,
	};
}

describe('parseMetricsFile', () => {
	test('should read the identity, harness version, counters with the last value winning, replan, verdict, resumed, phases and rounds of the metrics file', async () => {
		const { phases, ...parsed } = parseMetricsFile(fullMetricsText);

		assert.deepEqual(withoutStallSignal(parsed), {
			issue: 'FLUX-2709',
			change: 'none',
			lane: 'small-product',
			size: 'M',
			environments: ['harness', 'backend'],
			context: 'unattended',
			harnessVersion: 'abc1234',
			resumed: true,
			verdict: 'APPROVED con 2 warnings',
			counts: { ...emptyCounts, implementerBatches: 3, decisions: 2, replan: true },
			quality: { ciFixRounds: 1, preflightRounds: 2 },
			rounds: fullMetricsRounds,
		});
		assert.deepEqual(Object.keys(phases).sort(), [...phaseNames].sort());
		assert.deepEqual(phases.plan, { start: isoAt('08:00'), end: isoAt('08:10') });
		assert.deepEqual(phases.implement, { start: isoAt('08:10'), end: null });
		for (const phase of ['verify', 'review', 'curate', 'deliver', 'ci']) {
			assert.equal(phases[phase]?.start ?? null, null, `${phase} start`);
			assert.equal(phases[phase]?.end ?? null, null, `${phase} end`);
		}
	});

	test('should give null identity values, zero counters, no replan, no verdict, no resume and no round when the file holds only a milestone', async () => {
		const { phases, ...parsed } = parseMetricsFile(`plan start ${isoAt('08:00')}\n`);

		assert.deepEqual(withoutStallSignal(parsed), {
			issue: null,
			change: null,
			lane: null,
			size: null,
			environments: null,
			context: null,
			harnessVersion: null,
			resumed: false,
			verdict: null,
			counts: emptyCounts,
			quality: { ciFixRounds: 0, preflightRounds: 0 },
			rounds: [],
		});
		assert.deepEqual(phases.plan, { start: isoAt('08:00'), end: null });
	});

	test('should split the environments line on spaces as well as on commas', async () => {
		assert.deepEqual(parseMetricsFile('environments web mobile\n').environments, ['web', 'mobile']);
	});
});

describe('buildRunMetricsBlock', () => {
	test('should build a v4 block with every key, all nine counts at zero, a null postMerge with its reason and a reason for each unrecorded size, harness version, verdict, diff and unobserved phase when the file holds no counter', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));

		assert.equal(block.v, 4);
		assert.deepEqual(Object.keys(block).sort(), [...blockKeys].sort());
		assert.deepEqual(block.counts, emptyCounts);
		assert.deepEqual(withoutStallSignal(block.quality), { ciFixRounds: 0, preflightRounds: 0, postMerge: null });
		assert.deepEqual(countAndWait(block.approvals), { count: 0, waitMinutes: 0 });
		assert.deepEqual(block.rounds, []);
		assert.equal(block.diff, null);
		assert.deepEqual(block.phases.plan, { start: isoAt('08:00'), end: isoAt('08:10'), idleMinutes: null });
		assert.equal(block.nullReasons['quality.postMerge'], 'reservado para una rutina posterior al merge');
		assert.equal(block.nullReasons.size, 'sin tamaño');
		assert.equal(block.nullReasons.harnessVersion, 'no registrado');
		assert.equal(block.nullReasons.verdict, 'sin veredicto');
		assert.equal(block.nullReasons.diff, 'no medido');
		assert.equal('phases.plan' in block.nullReasons, false, 'a closed phase is given a null reason');
		for (const phase of ['implement', 'verify', 'review', 'curate', 'deliver', 'ci']) {
			assert.equal(block.nullReasons[`phases.${phase}`], 'no observado', `phases.${phase}`);
			assert.equal(block.phases[phase]?.start ?? null, null, `${phase} start`);
		}
	});

	test('should record the harness version, size, verdict, counters, quality, rounds, diff and approvals of the run and give none of them a null reason', async () => {
		const block = buildRunMetricsBlock(
			blockArgsOf({ metricsText: fullMetricsText, events: null, approvalsText: tenMinuteApprovals, diff: { files: 2, added: 10, removed: 3 } }),
		);

		assert.equal(block.harnessVersion, 'abc1234');
		assert.equal(block.size, 'M');
		assert.equal(block.verdict, 'APPROVED con 2 warnings');
		assert.equal(block.resumed, true);
		assert.deepEqual(block.environments, ['harness', 'backend']);
		assert.deepEqual(block.counts, { ...emptyCounts, implementerBatches: 3, decisions: 2, replan: true });
		assert.deepEqual(withoutStallSignal(block.quality), { ciFixRounds: 1, preflightRounds: 2, postMerge: null });
		assert.deepEqual(block.rounds, fullMetricsRounds);
		assert.deepEqual(block.diff, { files: 2, added: 10, removed: 3 });
		assert.deepEqual(countAndWait(block.approvals), { count: 1, waitMinutes: 10 });
		for (const path of ['harnessVersion', 'size', 'verdict', 'diff', 'phases.plan']) {
			assert.equal(path in block.nullReasons, false, `${path} is given a null reason`);
		}
		assert.equal(block.nullReasons['phases.implement'], 'no observado');
	});

	test('should give the diff error as the null reason of the diff when the diff could not be measured', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ diff: null, diffError: 'error: fatal: bad revision' }));

		assert.equal(block.diff, null);
		assert.equal(block.nullReasons.diff, 'error: fatal: bad revision');
	});

	test('should give every token bucket null with the reason receptor no disponible and every idle time null when the receiver did not answer', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ events: null }));

		assert.deepEqual(block.tokens, unmeasuredBlockTokens('receptor no disponible'));
		for (const phase of ['plan', 'implement']) {
			assert.equal(block.phases[phase]?.idleMinutes, null, `${phase} idleMinutes`);
		}
	});

	test('should give every token bucket null with the reason Codex for a Codex run, whatever the events', async () => {
		const block = buildRunMetricsBlock(blockArgsOf({ codex: true, events: [tokenEvent(isoAt('08:05'), { input: 100 })] }));

		assert.deepEqual(block.tokens, unmeasuredBlockTokens('Codex'));
	});
});

describe('buildRunMetricsBlock per agent and per round', () => {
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

	test('should give one row per launched agent with its role, phase, round, requests, peak context and tokens, in the order of its first event', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(tokens.agents, [
			{ role: 'implementer', phase: 'plan', round: null, requests: 1, peakContext: 50, input: 50, output: 5, cacheRead: 0, cacheCreation: 0 },
			{
				role: 'reviewer-correctness',
				phase: 'review',
				round: 1,
				requests: 2,
				peakContext: 6200,
				input: 1200,
				output: 150,
				cacheRead: 10000,
				cacheCreation: 500,
			},
			{ role: 'finding-verifier', phase: 'review', round: 1, requests: 1, peakContext: 300, input: 300, output: 30, cacheRead: 0, cacheCreation: 0 },
			{ role: 'implementer', phase: 'review', round: 1, requests: 2, peakContext: 1400, input: 420, output: 42, cacheRead: 1000, cacheCreation: 0 },
			{ role: 'test-writer', phase: 'review', round: 1, requests: 1, peakContext: 100, input: 100, output: 10, cacheRead: 0, cacheCreation: 0 },
			{ role: 'reviewer-tests', phase: 'review', round: 2, requests: 1, peakContext: 500, input: 500, output: 50, cacheRead: 0, cacheCreation: 0 },
			{ role: 'implementer', phase: 'review', round: 2, requests: 1, peakContext: 600, input: 600, output: 60, cacheRead: 0, cacheCreation: 0 },
			{ role: 'reviewer-security', phase: 'review', round: 3, requests: 1, peakContext: 700, input: 700, output: 70, cacheRead: 0, cacheCreation: 0 },
		]);
		assert.equal(tokens.agentsOmitted, null);
		assert.equal(tokens.unmeasuredReason, null);
	});

	test('should split each review round into panel tokens and fix-batch tokens, a side with no agent being null', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(tokens.byRound, [
			{ n: 1, panel: bucket(1500, 180, 10000, 500, 0.833), fix: bucket(500, 50, 1000, 0, 0.667) },
			{ n: 2, panel: bucket(500, 50, 0, 0, 0), fix: bucket(620, 62, 0, 0, 0) },
			{ n: 3, panel: bucket(700, 70, 0, 0, 0), fix: null },
		]);
	});

	test('should bucket the tokens by role and phase, a test-writer of a fix batch inside review', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(tokens.byRolePhase['test-writer'], { review: bucket(100, 10, 0, 0, 0) });
		assert.deepEqual(tokens.byRolePhase.implementer, { plan: bucket(50, 5, 0, 0, 0), review: bucket(1020, 102, 1000, 0, 0.495) });
		assert.deepEqual(tokens.byRolePhase.leader, { plan: bucket(100, 0, 0, 0, 0), review: bucket(10, 0, 0, 0, 0) });
		assert.deepEqual(tokens.byRolePhase['reviewer-correctness'], { review: bucket(1200, 150, 10000, 500, 0.855) });
	});

	test('should keep the total, role, phase and model buckets exactly as summarizeTokens gives them', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));
		const summary = summarizeTokens({ events, sessionLog, metricsText, codex: false });

		assert.deepEqual(
			{ total: tokens.total, byRole: tokens.byRole, byPhase: tokens.byPhase, byModel: tokens.byModel },
			{ total: summary.total, byRole: summary.byRole, byPhase: summary.byPhase, byModel: summary.byModel },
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

	test('should report 40 idle minutes for a phase with one 40-minute gap and gaps of at most 10 minutes otherwise, ignoring another run session', async () => {
		const { phases } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(phases.implement, { start: isoAt('08:00'), end: isoAt('09:30'), idleMinutes: 40 });
	});

	test('should count a closed phase with no event as one gap of its whole duration rounded to one decimal, and a 10-minute one as no idle time', async () => {
		const { phases } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.equal(phases.verify?.idleMinutes, 12.5);
		assert.equal(phases.plan?.idleMinutes, 0);
	});

	test('should give a null idle time to a phase that is not closed', async () => {
		const { phases } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(phases.review, { start: isoAt('09:42:30'), end: null, idleMinutes: null });
	});
});

function agentsRunOf(implementerCount, panelCount) {
	const implementers = Array.from({ length: implementerCount }, (_, index) => ({
		session: 's1',
		agentId: `impl-${index}`,
		agentType: 'implementer',
	}));
	const panel = Array.from({ length: panelCount }, (_, index) => ({ session: 's1', agentId: `panel-${index}`, agentType: 'reviewer-correctness' }));
	const planStart = Date.parse(isoAt('08:00'));
	const roundStart = Date.parse(isoAt('09:10'));
	return {
		metricsText: metricsTextOf([
			`plan start ${isoAt('08:00')}`,
			`plan end ${isoAt('09:00')}`,
			`review start ${isoAt('09:00')}`,
			`round 1 first start ${isoAt('09:00')}`,
			`round 1 first end ${isoAt('09:30')}`,
			`review end ${isoAt('10:00')}`,
		]),
		sessionLog: sessionLogOf(['s1'], [...implementers, ...panel]),
		events: [
			...implementers.map(({ agentId }, index) =>
				tokenEvent(new Date(planStart + (index + 1) * 30_000).toISOString(), { agentId, input: 10, output: 1 }),
			),
			...panel.map(({ agentId }, index) => tokenEvent(new Date(roundStart + index * 1000).toISOString(), { agentId, input: 10, output: 1 })),
		],
	};
}

describe('buildRunMetricsBlock size bound', () => {
	test('should drop the agent rows and say how many were omitted when more than 60 agents ran, keeping the round and role by phase buckets', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf(agentsRunOf(60, 1)));

		assert.equal(tokens.agents, null);
		assert.deepEqual(tokens.agentsOmitted, { count: 61, limit: 60 });
		assert.deepEqual(tokens.byRound, [{ n: 1, panel: bucket(10, 1, 0, 0, 0), fix: null }]);
		assert.deepEqual(tokens.byRolePhase.implementer, { plan: bucket(600, 60, 0, 0, 0) });
		assert.deepEqual(tokens.byRolePhase['reviewer-correctness'], { review: bucket(10, 1, 0, 0, 0) });
	});

	test('should keep every agent row when exactly 60 agents ran', async () => {
		const { tokens } = buildRunMetricsBlock(blockArgsOf(agentsRunOf(59, 1)));

		assert.equal(tokens.agents?.length, 60);
		assert.equal(tokens.agentsOmitted, null);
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
	const leaderEvent = tokenEvent(isoAt('08:05'), { input: 100, output: 10, cacheRead: 300, cacheCreation: 100 });
	const leaderBucket = bucket(100, 10, 300, 100, 0.6);

	function runBlock(runOptions, extraArgs = []) {
		return withTokensRun(runOptions, ({ log, metricsFile }) => {
			writeFileSync(join(dirname(metricsFile), 'approvals.md'), tenMinuteApprovals);
			return runMain(['block', log, metricsFile, ...extraArgs], unreachableFetch);
		});
	}

	test('should print the v4 block as one run-metrics comment line with the tokens of tokens.md and the approvals of approvals.md, and exit 0', () => {
		const { code, stdout, stderr } = runBlock({ events: [leaderEvent] });

		assert.equal(code, 0, stderr);
		assert.match(stdout, /^<!-- run-metrics \{.*\} -->\n$/);
		const block = parseRunMetrics(stdout);
		assert.equal(block.v, 4);
		assert.deepEqual(block.tokens.total, leaderBucket);
		assert.deepEqual(countAndWait(block.approvals), { count: 1, waitMinutes: 10 });
		assert.equal(block.diff, null);
		assert.equal(block.nullReasons.diff, 'no medido');
	});

	test('should print a block whose tokens are unmeasured with the reason receptor no disponible and exit 0 when the events log is missing', () => {
		const { code, stdout, stderr } = runBlock({ events: null });

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout).tokens, unmeasuredBlockTokens('receptor no disponible'));
	});

	test('should print a block whose tokens are unmeasured with the reason Codex when --codex is passed', () => {
		const { code, stdout, stderr } = runBlock({ events: [leaderEvent] }, ['--codex']);

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout).tokens, unmeasuredBlockTokens('Codex'));
	});

	test('should measure the diff from the merge base when --base is passed, and give a null diff with an error reason and exit 0 when the base is unknown', () => {
		const results = withDiffRepo((cwd) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return {
					measured: runBlock({ events: [leaderEvent] }, ['--base', 'base']),
					failed: runBlock({ events: [leaderEvent] }, ['--base', 'no-such-ref']),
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

	test('should return 2 with the usage on stderr and print nothing when the block subcommand lacks an operand, has one too many or an unknown flag', () => {
		for (const argv of [['block'], ['block', 'log.jsonl'], ['block', 'a', 'b', 'c'], ['block', 'a', 'b', '--bogus'], ['block', 'a', 'b', '--base']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /block <events log> <metrics file>/);
		}
	});

	test('should print the run-metrics comment when the block subcommand runs from the command line', () => {
		const result = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
			spawnSync(process.execPath, [scriptPath, 'block', log, metricsFile], { encoding: 'utf8' }),
		);

		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /^<!-- run-metrics \{.*\} -->\n$/);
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
		'round 2 resumed',
		`review end ${isoAt('09:40:30')}`,
		`deliver start ${isoAt('09:40:30')}`,
		`deliver end ${isoAt('09:50:30')}`,
		`ci start ${isoAt('09:50:30')}`,
		'implementerBatches 2',
		'reviewRounds 2',
		'fixRounds 1',
		'ciFixRounds 1',
		'preflightRounds 2',
		'resumed',
		'verdict APPROVED',
	]);
	const sectionEvents = [
		tokenEvent(isoAt('08:05'), { input: 100, output: 10 }),
		...['08:25', '08:35', '08:45', '09:05', '09:15', '09:25', '09:35'].map((time) => tokenEvent(isoAt(time), { input: 10 })),
	];
	const openRunMetricsText = metricsTextOf([
		`plan start ${isoAt('08:00')}`,
		`plan end ${isoAt('08:20')}`,
		`deliver start ${isoAt('09:40:30')}`,
		`ci start ${isoAt('09:50:30')}`,
	]);
	const phasesHeader = ['| fase | inicio | fin | duración (min) | inactivo (min) |', '|---|---|---|---|---|'];
	const roundsHeader = [
		'| ronda | tipo | inicio | fin | duración (min) | critical | warning | confirmed | refuted | por lente |',
		'|---|---|---|---|---|---|---|---|---|---|',
	];

	function runSection(runOptions, extraArgs = []) {
		return withTokensRun({ metricsText: sectionMetricsText, ...runOptions }, ({ log, metricsFile }) => {
			writeFileSync(join(dirname(metricsFile), 'approvals.md'), tenMinuteApprovals);
			const codexArgs = extraArgs.filter((argument) => argument === '--codex');
			return {
				section: runMain(['section', log, metricsFile, ...extraArgs], unreachableFetch),
				block: runMain(['block', log, metricsFile, ...extraArgs], unreachableFetch),
				tokensTable: runMain(['tokens', log, metricsFile, '--table', ...codexArgs], unreachableFetch),
			};
		});
	}

	function phaseBlockOf(stdout) {
		return stdout
			.split('\n\n')
			.find((part) => part.startsWith(phasesHeader[0]))
			?.split('\n');
	}

	function bulletLinesOf(stdout) {
		return stdout.split('\n').filter((line) => line.startsWith('- '));
	}

	test('should print the heading, the phases and rounds tables, the bullet lines, the tokens table and the run-metrics comment last, and exit 0', () => {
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
			'| curate | — | — | — | — |',
			'| deliver | 09:40:30Z | 09:50:30Z | 10 | 0 |',
			'| ci | 09:50:30Z | — | — | — |',
			'',
			...roundsHeader,
			'| 1 | first | 09:01:00Z | 09:15:00Z | 14 | 2 | 3 | 1 | 1 | correctness_harness 2/1, tests 0/2 |',
			'| 2 | fix (reanudada) | 09:20:00Z | 09:30:30Z | 10.5 | 0 | 0 | 0 | 0 | — |',
			'',
			'- Contadores: implementerBatches=2, testWriterBatches=0, reviewRounds=2, fixRounds=1, verificationFailures=0, decisions=0, doubts=0, followUps=0, replan=false',
			'- Diff: — (no medido)',
			'- Reanudada: sí',
			'- Veredicto: APPROVED',
			'- Aprobaciones: 1 (espera 10 min)',
			'- Señales de calidad: ciFixRounds=1, preflightRounds=2, preflightStalls=0',
			'- Opciones de ctx: ninguna',
			'',
			tokensTable.stdout.slice(0, -1),
			'',
			block.stdout,
		].join('\n');
		assert.equal(section.stdout, expected);
	});

	test('should read — in every cell of an unobserved phase and show only the start of a phase that has no end, with — for its end, duration and idle minutes', () => {
		const { section } = runSection({ events: null, metricsText: openRunMetricsText });

		assert.equal(section.code, 0, section.stderr);
		assert.deepEqual(phaseBlockOf(section.stdout), [
			...phasesHeader,
			'| plan | 08:00:00Z | 08:20:00Z | 20 | — |',
			'| implement | — | — | — | — |',
			'| verify | — | — | — | — |',
			'| review | — | — | — | — |',
			'| curate | — | — | — | — |',
			'| deliver | 09:40:30Z | — | — | — |',
			'| ci | 09:50:30Z | — | — | — |',
		]);
	});

	test('should show the end, duration and idle minutes of the deliver and ci rows once the CI loop has closed them', () => {
		const metricsText = metricsTextOf([
			`plan start ${isoAt('08:00')}`,
			`plan end ${isoAt('08:20')}`,
			`deliver start ${isoAt('09:40:30')}`,
			`deliver end ${isoAt('09:50:30')}`,
			`ci start ${isoAt('09:50:30')}`,
			`ci end ${isoAt('10:20:30')}`,
		]);

		const { section } = runSection({ events: [tokenEvent(isoAt('08:05'), { input: 100 })], metricsText });

		assert.equal(section.code, 0, section.stderr);
		const phaseRows = phaseBlockOf(section.stdout) ?? [];
		assert.ok(phaseRows.includes('| deliver | 09:40:30Z | 09:50:30Z | 10 | 0 |'), phaseRows.join('\n'));
		assert.ok(phaseRows.includes('| ci | 09:50:30Z | 10:20:30Z | 30 | 30 |'), phaseRows.join('\n'));
	});

	test('should print no rounds table and the zero counters, no diff, no resume, no verdict with its reason and no approval when the run has none of them', () => {
		const { code, stdout, stderr } = withTokensRun({ events: null, metricsText: openRunMetricsText }, ({ log, metricsFile }) =>
			runMain(['section', log, metricsFile], unreachableFetch),
		);
		assert.equal(code, 0, stderr);
		assert.equal(
			stdout.split('\n').some((line) => line.startsWith('| ronda |')),
			false,
			'a run with no round prints a rounds table',
		);
		assert.deepEqual(bulletLinesOf(stdout), [
			'- Contadores: implementerBatches=0, testWriterBatches=0, reviewRounds=0, fixRounds=0, verificationFailures=0, decisions=0, doubts=0, followUps=0, replan=false',
			'- Diff: — (no medido)',
			'- Reanudada: no',
			'- Veredicto: — (sin veredicto)',
			'- Aprobaciones: 0 (espera 0 min)',
			'- Señales de calidad: ciFixRounds=0, preflightRounds=0, preflightStalls=0',
			'- Opciones de ctx: ninguna',
		]);
	});

	test('should print the diff measured with --worktree, and a null diff with its error reason and exit 0 when the --base ref is unknown', () => {
		const results = withDiffRepo((cwd) => {
			dirtyWorktree(cwd);
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return {
					measured: runSection({ events: sectionEvents }, ['--worktree']).section,
					failed: runSection({ events: sectionEvents }, ['--base', 'no-such-ref']).section,
				};
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(results.measured.code, 0, results.measured.stderr);
		assert.ok(bulletLinesOf(results.measured.stdout).includes('- Diff: 3 ficheros, +6 / -0'), results.measured.stdout);
		assert.equal(results.failed.code, 0, results.failed.stderr);
		const failedDiffLine = bulletLinesOf(results.failed.stdout).find((line) => line.startsWith('- Diff: '));
		assert.match(failedDiffLine ?? '', /^- Diff: — \(error: .+\)$/);
	});

	function tokenPartOf(stdout) {
		const parts = stdout.split('\n\n');
		const bullets = parts.findIndex((part) => part.startsWith('- Contadores: '));
		return `${parts.slice(bullets + 1, -1).join('\n\n')}\n`;
	}

	test('should print the same tokens table as tokens --table and the same last line as block for the same files, with ## Métricas first, also for a Codex run', () => {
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

	test('should print the role and phase token tables with their captions as its token part, the same as tokens --table', () => {
		const { section, tokensTable } = runSection({ events: sectionEvents });

		assert.equal(section.code, 0, section.stderr);
		const tokenPart = tokenPartOf(section.stdout);
		assert.equal(tokenPart, tokensTable.stdout);
		const { roleCaption, phaseCaption, roleRows, phaseRows } = tokenTablesOf(tokenPart);
		assert.equal(roleCaption, '**Tokens por rol**', tokenPart);
		assert.equal(phaseCaption, '**Tokens por fase**', tokenPart);
		assert.equal(roleRows.at(-1)?.[0], 'total');
		assert.deepEqual(phaseRows.at(-1), roleRows.at(-1));
	});

	test('should keep the run-metrics comment at schema 4 with no cost or money field, identical to the block output, when the tables show costs', () => {
		const { section, block } = runSection({ events: sectionEvents });

		assert.equal(block.code, 0, block.stderr);
		assert.equal(section.stdout.split('\n\n').at(-1), block.stdout);
		assert.match(block.stdout, /^<!-- run-metrics \{.*\} -->\n$/);
		const json = block.stdout.slice('<!-- run-metrics '.length, -' -->\n'.length);
		assert.equal(JSON.parse(json).v, 4);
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
		assert.match(result.stdout, /^## Métricas\n\n\| fase \|[\s\S]*\n<!-- run-metrics \{.*\} -->\n$/);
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
});

describe('renderMetricsSection', () => {
	const bareRound = {
		n: 3,
		kind: null,
		start: null,
		end: null,
		resumed: false,
		critical: null,
		warning: null,
		confirmedCritical: null,
		refuted: null,
		byLens: {},
	};

	function sectionBlockOf(overrides = {}, args = {}) {
		return { ...buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null, ...args })), ...overrides };
	}

	function linesOf(section) {
		return section.split('\n');
	}

	test('should collapse a multi-line diff or verdict null reason into one bullet line while the run-metrics comment keeps the reason unchanged', () => {
		const diffError = 'error: fatal: bad revision\n  no-such-ref\r\nusage: git diff';
		const built = sectionBlockOf({}, { diffError });
		const block = { ...built, nullReasons: { ...built.nullReasons, verdict: 'sin veredicto\n  todavía' } };

		const section = renderMetricsSection(block);

		const lines = linesOf(section);
		assert.ok(lines.includes('- Diff: — (error: fatal: bad revision no-such-ref usage: git diff)'), section);
		assert.ok(lines.includes('- Veredicto: — (sin veredicto todavía)'), section);
		const comment = lines.at(-2) ?? '';
		assert.equal(parseRunMetrics(comment).nullReasons.diff, diffError);
		assert.equal(parseRunMetrics(comment).nullReasons.verdict, 'sin veredicto\n  todavía');
	});

	test('should render — for an unparsable time and for the duration it makes uncomputable', () => {
		const built = sectionBlockOf();
		const block = { ...built, phases: { ...built.phases, plan: { start: 'not a time', end: isoAt('08:20'), idleMinutes: null } } };

		const lines = linesOf(renderMetricsSection(block));

		assert.ok(lines.includes('| plan | — | 08:20:00Z | — | — |'), lines.join('\n'));
	});

	test('should show the duration and — as idle minutes for a closed phase whose tokens were not measured', () => {
		const lines = linesOf(renderMetricsSection(sectionBlockOf()));

		assert.ok(lines.includes('| plan | 08:00:00Z | 08:10:00Z | 10 | — |'), lines.join('\n'));
	});

	test('should render — for the kind, times, duration and counts of a round that has none, and keep the resumed mark on a round with no kind', () => {
		const block = sectionBlockOf({ rounds: [bareRound, { ...bareRound, n: 4, resumed: true }] });

		const lines = linesOf(renderMetricsSection(block));

		assert.ok(lines.includes('| 3 | — | — | — | — | — | — | — | — | — |'), lines.join('\n'));
		assert.ok(lines.includes('| 4 | — (reanudada) | — | — | — | — | — | — | — | — |'), lines.join('\n'));
	});

	test('should list the lenses of a round in the key order of its byLens', () => {
		const round = {
			...bareRound,
			n: 1,
			kind: 'first',
			start: isoAt('09:00'),
			end: isoAt('09:12:30'),
			critical: 3,
			warning: 3,
			confirmedCritical: 2,
			refuted: 1,
			byLens: { tests: { critical: 0, warning: 2 }, correctness_harness: { critical: 2, warning: 1 }, security: { critical: 1, warning: 0 } },
		};

		const lines = linesOf(renderMetricsSection(sectionBlockOf({ rounds: [round] })));

		assert.ok(
			lines.includes('| 1 | first | 09:00:00Z | 09:12:30Z | 12.5 | 3 | 3 | 2 | 1 | tests 0/2, correctness_harness 2/1, security 1/0 |'),
			lines.join('\n'),
		);
	});

	test('should print the Tokens no medido line with its reason in place of the tokens table when the tokens are not measured', () => {
		const parts = renderMetricsSection(sectionBlockOf()).split('\n\n');

		assert.equal(parts.at(-2), 'Tokens: no medido (receptor no disponible)');
	});

	const costBudget = { S: 50, M: 125, L: 250 };

	function costsOfTotal(dollars, partial = false) {
		return { byRole: {}, byPhase: {}, unphased: null, total: { dollars, partial } };
	}

	function budgetLinesOf(section) {
		return linesOf(section).filter((line) => line.startsWith('- Presupuesto'));
	}

	function withPostMergeBugs(block, bugs) {
		return { ...block, quality: { ...block.quality, postMerge: { bugs } } };
	}

	test('should add the over-budget line with the cost and the threshold when a size-S run costs more than the size-S threshold', () => {
		const section = renderMetricsSection(sectionBlockOf({ size: 'S' }), costsOfTotal(60), costBudget);

		assert.deepEqual(budgetLinesOf(section), ['- Presupuesto: excedido — coste $60.00, umbral $50.00 (tamaño S)']);
	});

	test('should add the over-budget line with the cost rounded to cents when a size-L run costs more than the size-L threshold', () => {
		const section = renderMetricsSection(sectionBlockOf({ size: 'L' }), costsOfTotal(312.4), costBudget);

		assert.deepEqual(budgetLinesOf(section), ['- Presupuesto: excedido — coste $312.40, umbral $250.00 (tamaño L)']);
	});

	test('should mark the cost as partial in the over-budget line when the total cost is partial', () => {
		const section = renderMetricsSection(sectionBlockOf({ size: 'S' }), costsOfTotal(60, true), costBudget);

		assert.deepEqual(budgetLinesOf(section), ['- Presupuesto: excedido — coste $60.00 (parcial), umbral $50.00 (tamaño S)']);
	});

	test('should add no budget line when a size-M run costs less than the size-M threshold', () => {
		const section = renderMetricsSection(sectionBlockOf({ size: 'M' }), costsOfTotal(100), costBudget);

		assert.deepEqual(budgetLinesOf(section), []);
	});

	test('should add no budget line when the cost equals the threshold of the run size', () => {
		const section = renderMetricsSection(sectionBlockOf({ size: 'S' }), costsOfTotal(50), costBudget);

		assert.deepEqual(budgetLinesOf(section), []);
	});

	test('should add no budget line when the run has no size, its size has no threshold, the costs or their dollars are null or there is no budget', () => {
		const cases = [
			['no size', sectionBlockOf({ size: null }), costsOfTotal(500), costBudget],
			['size without threshold', sectionBlockOf({ size: 'XL' }), costsOfTotal(500), costBudget],
			['null costs', sectionBlockOf({ size: 'S' }), null, costBudget],
			['null dollars', sectionBlockOf({ size: 'S' }), costsOfTotal(null), costBudget],
			['null budget', sectionBlockOf({ size: 'S' }), costsOfTotal(500), null],
		];

		assert.deepEqual(
			cases.map(([label, block, costs, budget]) => [label, budgetLinesOf(renderMetricsSection(block, costs, budget))]),
			cases.map(([label]) => [label, []]),
		);
	});

	test('should add the post-merge bugs line with the count and the ids right after the quality signals line when bugs were linked after the merge', () => {
		const lines = linesOf(renderMetricsSection(withPostMergeBugs(sectionBlockOf(), ['FLUX-10', 'FLUX-12'])));

		const signals = lines.findIndex((line) => line.startsWith('- Señales de calidad:'));
		assert.equal(lines[signals + 1], '- Bugs tras el merge: 2 (FLUX-10, FLUX-12)', lines.join('\n'));
	});

	test('should add the post-merge bugs line with a zero count and no ids when no bug was linked after the merge', () => {
		const lines = linesOf(renderMetricsSection(withPostMergeBugs(sectionBlockOf(), [])));

		const signals = lines.findIndex((line) => line.startsWith('- Señales de calidad:'));
		assert.equal(lines[signals + 1], '- Bugs tras el merge: 0', lines.join('\n'));
	});

	test('should add no post-merge bugs line when the post-merge record is null', () => {
		const lines = linesOf(renderMetricsSection(sectionBlockOf({ size: 'S' }), costsOfTotal(10), costBudget));

		assert.deepEqual(
			lines.filter((line) => line.startsWith('- Bugs tras el merge')),
			[],
		);
	});

	test('should place the quality signals, post-merge bugs and budget lines in that order, one after the other', () => {
		const block = withPostMergeBugs(sectionBlockOf({ size: 'L' }), ['FLUX-7']);

		const lines = linesOf(renderMetricsSection(block, costsOfTotal(312.4), costBudget));

		const signals = lines.findIndex((line) => line.startsWith('- Señales de calidad:'));
		assert.deepEqual(lines.slice(signals + 1, signals + 3), [
			'- Bugs tras el merge: 1 (FLUX-7)',
			'- Presupuesto: excedido — coste $312.40, umbral $250.00 (tamaño L)',
		]);
	});

	test('should keep the run-metrics comment identical to the block comment and free of any budget field when the run is over budget', () => {
		const block = sectionBlockOf({ size: 'L' });

		const lines = linesOf(renderMetricsSection(block, costsOfTotal(312.4), costBudget));

		const comment = lines.at(-2) ?? '';
		assert.equal(comment, renderRunMetricsComment(block));
		assert.doesNotMatch(comment, /budget|umbral|Presupuesto|312/);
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

function harnessSectionOf(stdout) {
	const lines = stdout.split('\n');
	const heading = lines.findIndex((line) => /^#+ .*harness/i.test(line));
	assert.ok(heading >= 0, `no harness version comparison section:\n${stdout}`);
	const next = lines.findIndex((line, index) => index > heading && /^#+ /.test(line));
	return lines.slice(heading + 1, next === -1 ? lines.length : next);
}

function keyedRowsOf(sectionLines) {
	const [header = [], ...rows] = tableRows(sectionLines.join('\n'));
	return rows.map((cells) => Object.fromEntries(header.map((column, index) => [column, cells[index]])));
}

describe('schema version 4', () => {
	test('should return the v4 metrics object with its harness version', () => {
		const run = v4RunOf({ phases: { plan: { ...span(12), idleMinutes: 0 } } });
		const body = metricsBody(run);

		assert.doesNotThrow(() => parseRunMetrics(body), 'a v4 run is rejected');
		assert.deepEqual(parseRunMetrics(body), run);
	});

	test('should count the v4 runs in the round, quality and token stats', () => {
		const result = aggregate([v3RunOf({ rounds: [{ ...roundOf(1, 'first', 30), refuted: 0, byLens: {} }] }), v4RunOf({ rounds: [] })]);

		assert.equal(result.total.v2Runs, 2);
		assert.equal(result.total.tokens.measured, 2);
		assert.equal(result.total.rounds.first.count, 1);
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

		assert.ok(existsSync(file), 'scripts/harness/model-prices.json does not exist');
		const table = JSON.parse(readFileSync(file, 'utf8'));
		assert.equal(table.unit, 'USD per million tokens');
		assert.ok(Object.keys(table.models).length > 0);
		for (const [model, prices] of Object.entries(table.models)) {
			for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) {
				assert.ok(Number.isFinite(prices[field]), `${model} ${field}`);
			}
		}
	});

	test('should group the runs by harness version, a run without one under unknown', async () => {
		const first = v4RunOf({ harnessVersion: 'abc1234', size: 'S' });
		const second = v4RunOf({ harnessVersion: 'def5678' });
		const third = v4RunOf({ harnessVersion: 'abc1234', size: 'L' });
		const old = v3RunOf();

		assert.deepEqual(harnessCohorts([first, second, third, old]), { abc1234: [first, third], def5678: [second], unknown: [old] });
	});

	test('should leave a phase whose idle time exceeds half its duration out of the phase medians and count it as excluded', () => {
		const result = aggregate([
			v4RunOf({ phases: { implement: { ...span(60), idleMinutes: 40 } } }),
			v4RunOf({ phases: { implement: { ...span(20), idleMinutes: 0 } } }),
			v4RunOf({ phases: { implement: { ...span(40), idleMinutes: 20 } } }),
		]);

		assert.deepEqual(result.total.phases.implement, { count: 2, median: 30 * minute, p90: 40 * minute, excludedIdle: 1 });
	});

	test('should show the excluded idle count as the last cell of the phase row', () => {
		const runs = [
			v4RunOf({ phases: { implement: { ...span(60), idleMinutes: 40 } } }),
			v4RunOf({ phases: { implement: { ...span(20), idleMinutes: 0 } } }),
			v4RunOf({ phases: { implement: { ...span(40), idleMinutes: 20 } } }),
		];

		const { code, stdout, stderr } = runMain([], () =>
			runs.map((run, index) => ({ number: index + 1, head: `b-${index + 1}`, body: metricsBody(run) })),
		);

		assert.equal(code, 0, stderr);
		const [total] = groupSectionsOf(stdout);
		const row = total.split('\n').find((line) => line.startsWith('| implement |'));
		assert.ok(row?.startsWith('| implement | 2 | 30.0 min | 40.0 min |'), `the implement row is wrong:\n${total}`);
		assert.equal(row.split('|').slice(1, -1).at(-1)?.trim(), '1', `the implement row does not end with the excluded idle count:\n${total}`);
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
	const runOld = v3RunOf({ phases: { plan: span(9) } });
	const pullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));

	test('should print one per-run row with the PR, issue, harness version, lane, size, verdict, wall-clock, total tokens and estimated dollars', () => {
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
		for (const cell of ['FLUX-1234', 'abc1234', 'change', 'M', 'APPROVED', '42.0 min', '3500000']) {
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

	test('should print a comparison by harness version with every cohort, unknown included', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () =>
				pullRequestsOf([
					[501, runA],
					[502, runB],
					[503, runOld],
				]),
			),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		for (const version of ['abc1234', 'def5678', 'unknown']) {
			assert.ok(
				section.some((line) => line.includes(version)),
				`the comparison lacks ${version}:\n${section.join('\n')}`,
			);
		}
	});

	test('should compare only the two harness versions named by --compare', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file, '--compare', 'abc1234', 'def5678'], () =>
				pullRequestsOf([
					[501, runA],
					[502, runB],
					[503, runC],
				]),
			),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		assert.ok(section.some((line) => line.includes('abc1234')) && section.some((line) => line.includes('def5678')), section.join('\n'));
		assert.equal(
			section.some((line) => line.includes('ghi9012')),
			false,
			`the comparison shows a version --compare did not name:\n${section.join('\n')}`,
		);
	});

	test('should return 2 with the usage on stderr and never read the PRs when --compare lacks a version or --prices lacks a file', () => {
		for (const argv of [['--compare', 'abc1234'], ['--compare'], ['--prices']]) {
			const { code, stdout, stderr } = runMain(argv, unreachableFetch);

			assert.equal(code, 2, `${argv.join(' ')} is accepted`);
			assert.equal(stdout, '');
			assert.match(stderr, /--prices <file>/);
			assert.match(stderr, /--compare <versionA> <versionB>/);
		}
	});

	test('should report the Preflight and CI queue minutes apart from the run minutes, skip a PR whose runs cannot be read and exit 0', () => {
		const workflowRuns = {
			501: [
				{ name: 'Preflight', createdAt: isoAt('10:00'), firstJobStartedAt: isoAt('10:04'), updatedAt: isoAt('10:20') },
				{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: isoAt('11:02'), updatedAt: isoAt('11:32') },
				{ name: 'Lint', createdAt: isoAt('12:00'), firstJobStartedAt: isoAt('12:30'), updatedAt: isoAt('12:40') },
			],
			502: [
				{ name: 'Preflight', createdAt: isoAt('10:00'), firstJobStartedAt: isoAt('10:06'), updatedAt: isoAt('10:16') },
				{ name: 'Tests', createdAt: isoAt('11:00'), firstJobStartedAt: isoAt('11:04'), updatedAt: isoAt('11:24') },
			],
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
		for (const [name, queue, run] of [
			['Preflight', '5.0 min', '13.0 min'],
			['CI', '3.0 min', '25.0 min'],
		]) {
			const row = rows.find((cells) => cells[0] === name);
			assert.ok(row, `no ${name} row:\n${stdout}`);
			assert.ok(row.includes(queue) && row.includes(run), `the ${name} row is wrong: ${row.join(' | ')}`);
			assert.ok(row.indexOf(queue) < row.indexOf(run), `the ${name} queue minutes do not come before the run minutes: ${row.join(' | ')}`);
		}
		assert.equal(
			rows.some((cells) => cells[0] === 'Lint'),
			false,
			'a workflow other than Preflight and CI is reported',
		);
	});
});

describe('parseMetricsFile edge lines', () => {
	test('should skip an unparsable milestone, keep the first start and the last end of a resumed phase, ignore a non-integer counter and an unknown key, and sort the rounds by number', async () => {
		const parsed = parseMetricsFile(
			[
				'plan start not-a-time',
				`plan start ${isoAt('08:00')}`,
				`plan end ${isoAt('08:10')}`,
				'resumed',
				`plan start ${isoAt('09:00')}`,
				`plan end ${isoAt('09:20')}`,
				'implementerBatches two',
				'implementerBatches 2',
				'someUnknownKey 5',
				`round 2 fix start ${isoAt('09:30')}`,
				`round 1 first start ${isoAt('09:00')}`,
				`round 1 first end ${isoAt('09:20')}`,
				'',
			].join('\n'),
		);

		assert.deepEqual(parsed.phases.plan, { start: isoAt('08:00'), end: isoAt('09:20') });
		assert.equal(parsed.counts.implementerBatches, 2);
		assert.equal('someUnknownKey' in parsed, false);
		assert.deepEqual(
			parsed.rounds.map(({ n, kind }) => [n, kind]),
			[
				[1, 'first'],
				[2, 'fix'],
			],
		);
	});
});

describe('buildRunMetricsBlock null reasons and rounds edge cases', () => {
	test('should give every null identity field the reason no registrado when the metrics file is empty', async () => {
		const { nullReasons } = buildRunMetricsBlock(blockArgsOf({ metricsText: '', events: null }));

		for (const key of ['issue', 'change', 'lane', 'environments', 'context', 'harnessVersion']) {
			assert.equal(nullReasons[key], 'no registrado', key);
		}
	});

	test('should give the idle time of a closed phase the reason tokens no medidos only when the tokens are not measured', async () => {
		const unmeasured = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));
		const measured = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: [tokenEvent(isoAt('08:05'), { input: 10 })] }));

		assert.equal(unmeasured.nullReasons['phases.plan.idleMinutes'], 'tokens no medidos');
		assert.equal('phases.plan.idleMinutes' in measured.nullReasons, false);
		assert.equal(measured.phases.plan.idleMinutes, 0);
	});

	test('should leave an agent started before the first round out of every round, count an agent of unknown type as fix and an auxiliary query as no agent, and keep the last round open while review is open', async () => {
		const metricsText = metricsTextOf([
			`review start ${isoAt('09:00')}`,
			`round 1 first start ${isoAt('09:10')}`,
			`round 2 fix start ${isoAt('09:40')}`,
		]);
		const sessionLog = sessionLogOf(
			['s1'],
			[
				{ session: 's1', agentId: 'early', agentType: 'reviewer-correctness' },
				{ session: 's1', agentId: 'late', agentType: 'reviewer-tests' },
			],
		);
		const events = [
			tokenEvent(isoAt('09:05'), { agentId: 'early', input: 10 }),
			tokenEvent(isoAt('09:15'), { agentId: 'untyped', input: 20 }),
			tokenEvent(isoAt('09:20'), { agentId: 'aux', querySource: 'auxiliary', input: 5 }),
			tokenEvent(isoAt('11:00'), { agentId: 'late', input: 30 }),
		];

		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(
			tokens.agents.map(({ role, round }) => [role, round]),
			[
				['reviewer-correctness', null],
				['desconocido', 1],
				['reviewer-tests', 2],
			],
		);
		assert.deepEqual(tokens.byRound, [
			{ n: 1, panel: null, fix: bucket(20, 0, 0, 0, 0) },
			{ n: 2, panel: bucket(30, 0, 0, 0, 0), fix: null },
		]);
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
	const leaderEvent = tokenEvent(isoAt('08:05'), { input: 100 });

	test('should measure the worktree diff when --worktree is passed and keep a diff error off stderr', () => {
		const results = withDiffRepo((cwd) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return ['--worktree', '--base no-such-ref'].map((flags) =>
					withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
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

	test('should print a block with every phase not observed and exit 0 when the metrics file does not exist', () => {
		const { code, stdout, stderr } = withTokensRun({ events: [leaderEvent] }, ({ log, metricsFile }) =>
			runMain(['block', log, join(dirname(metricsFile), 'missing.md')], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		const block = parseRunMetrics(stdout);
		assert.equal(block.issue, null);
		for (const phase of phaseNames) {
			assert.equal(block.nullReasons[`phases.${phase}`], 'no observado', phase);
		}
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

	test('should show a compared harness version with no run as a cohort of zero runs', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file, '--compare', 'abc1234', 'zzz9999'], () => pullRequestsOf([[1, tokenRun]])),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		const row = keyedRowsOf(section).find((cells) => cells['harness version'] === 'zzz9999' && cells.size === 'S');
		assert.equal(row?.runs, '0', section.join('\n'));
	});

	test('should leave the tokens and estimated cost cells empty in the per-run row of a run without tokens', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf([[7, runOf()]])));

		assert.equal(code, 0, stderr);
		const row = tableRows(stdout).find((cells) => cells[0] === '#7');
		assert.deepEqual(row?.slice(-2), ['—', '—'], stdout);
	});

	test('should count a workflow run without a first job start in its runs and leave it out of the queue and run medians', () => {
		const fetchWorkflowRuns = () => [
			{ name: 'Preflight', createdAt: isoAt('10:00'), firstJobStartedAt: isoAt('10:04'), updatedAt: isoAt('10:20') },
			{ name: 'Preflight', createdAt: isoAt('11:00'), firstJobStartedAt: null, updatedAt: isoAt('11:30') },
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[1, tokenRun]]), { fetchWorkflowRuns }),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(withoutStalledCell(tableRows(stdout).find((cells) => cells[0] === 'Preflight')), ['Preflight', '2', '4.0 min', '16.0 min']);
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

	test('should give each harness version cohort its run count, median wall-clock, median tokens and median estimated dollars', () => {
		const runs = [
			v4RunOf({
				harnessVersion: 'abc1234',
				phases: { plan: span(12), implement: span(30) },
				tokensTotal: bucket(1_000_000, 100_000, 2_000_000, 400_000, 0.588),
			}),
			v4RunOf({ harnessVersion: 'def5678', phases: { plan: span(5) }, tokensTotal: bucket(10, 0, 0, 0, 0) }),
			v4RunOf({ harnessVersion: 'abc1234', phases: { plan: span(18) }, tokensTotal: bucket(1_000_000, 0, 0, 0, 0) }),
			runOf({ phases: { plan: span(9) } }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf(runs.map((run, index) => [index + 1, run]))),
		);

		assert.equal(code, 0, stderr);
		const columns = ['harness version', 'size', 'runs', 'median wall-clock', 'median tokens', 'median estimated $'];
		const rows = keyedRowsOf(harnessSectionOf(stdout)).map((cells) => columns.map((column) => cells[column]));
		assert.deepEqual(rows, [
			['abc1234', 'all', '2', '30.0 min', '2250000', '$8.00'],
			['def5678', 'all', '1', '5.0 min', '10', '$0.00'],
			['unknown', 'all', '1', '9.0 min', '—', '—'],
		]);
	});
});

describe('buildRunMetricsBlock round windows', () => {
	test('should bound the last first round by the review end, leaving an agent started after review in no round', () => {
		const metricsText = metricsTextOf([
			`review start ${isoAt('09:00')}`,
			`round 1 first start ${isoAt('09:10')}`,
			`review end ${isoAt('10:00')}`,
			`curate start ${isoAt('10:00')}`,
			`curate end ${isoAt('10:40')}`,
		]);
		const sessionLog = sessionLogOf(
			['s1'],
			[
				{ session: 's1', agentId: 'panel', agentType: 'reviewer-correctness' },
				{ session: 's1', agentId: 'curator', agentType: 'curator' },
			],
		);
		const events = [tokenEvent(isoAt('09:15'), { agentId: 'panel', input: 10 }), tokenEvent(isoAt('10:30'), { agentId: 'curator', input: 20 })];

		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(
			tokens.agents.map(({ role, round }) => [role, round]),
			[
				['reviewer-correctness', 1],
				['curator', null],
			],
		);
		assert.deepEqual(tokens.byRound, [{ n: 1, panel: bucket(10, 0, 0, 0, 0), fix: null }]);
	});

	test('should keep curate agents out of the round before a post-approval round and put the post-approval panel in its own round', () => {
		const metricsText = metricsTextOf([
			`review start ${isoAt('10:10')}`,
			`round 1 first start ${isoAt('10:10')}`,
			`review end ${isoAt('10:30')}`,
			`curate start ${isoAt('10:30')}`,
			`curate end ${isoAt('10:40')}`,
			`round 2 post-approval start ${isoAt('11:10')}`,
		]);
		const sessionLog = sessionLogOf(
			['s1'],
			[
				{ session: 's1', agentId: 'first-panel', agentType: 'reviewer-correctness' },
				{ session: 's1', agentId: 'curator', agentType: 'curator' },
				{ session: 's1', agentId: 'late-panel', agentType: 'reviewer-correctness' },
			],
		);
		const events = [
			tokenEvent(isoAt('10:11'), { agentId: 'first-panel', input: 10 }),
			tokenEvent(isoAt('10:35'), { agentId: 'curator', input: 20 }),
			tokenEvent(isoAt('11:12'), { agentId: 'late-panel', input: 30 }),
		];

		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(
			tokens.agents.map(({ round }) => round),
			[1, null, 2],
		);
		assert.equal(tokens.byRound[0]?.fix, null);
		assert.deepEqual(tokens.byRound[1]?.panel, bucket(30, 0, 0, 0, 0));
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

	test('should keep run-metrics-block.mjs free of any import of run-metrics.mjs', () => {
		const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'run-metrics-block.mjs'), 'utf8');

		assert.equal(source.includes("from './run-metrics.mjs'"), false, 'run-metrics-block.mjs imports run-metrics.mjs again');
	});
});

describe('buildRunMetricsBlock rounds of a continued agent', () => {
	test('should count the fix-batch events of an agent continued from implement in the round whose window contains them, keeping its row on its first event', () => {
		const metricsText = metricsTextOf([
			`implement start ${isoAt('10:00')}`,
			`implement end ${isoAt('10:30')}`,
			`review start ${isoAt('10:30')}`,
			`round 1 first start ${isoAt('10:30')}`,
			`round 1 first end ${isoAt('10:40')}`,
			`round 2 fix start ${isoAt('10:50')}`,
			`review end ${isoAt('11:30')}`,
		]);
		const sessionLog = sessionLogOf(['s1'], [{ session: 's1', agentId: 'impl', agentType: 'implementer' }]);
		const events = [
			tokenEvent(isoAt('10:05'), { agentId: 'impl', input: 50 }),
			tokenEvent(isoAt('10:45'), { agentId: 'impl', input: 70, output: 7 }),
		];

		const { tokens } = buildRunMetricsBlock(blockArgsOf({ metricsText, sessionLog, events }));

		assert.deepEqual(tokens.byRound[0], { n: 1, panel: null, fix: bucket(70, 7, 0, 0, 0) });
		assert.deepEqual(
			tokens.agents.map(({ role, phase, round, requests }) => ({ role, phase, round, requests })),
			[{ role: 'implementer', phase: 'implement', round: null, requests: 2 }],
		);
	});
});

describe('preflight stalls', () => {
	const tokenRun = v4RunOf({ harnessVersion: 'abc1234', phases: { plan: span(12) } });
	const pullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));
	const stalledRuns = () => [
		{ name: 'Preflight', createdAt: isoAt('10:00'), firstJobStartedAt: isoAt('10:04'), updatedAt: isoAt('10:20') },
		{ name: 'Preflight', createdAt: isoAt('11:00'), firstJobStartedAt: null, updatedAt: isoAt('11:30') },
		{ name: 'Preflight', createdAt: isoAt('12:00'), firstJobStartedAt: isoAt('12:06'), updatedAt: isoAt('12:16') },
		{ name: 'Tests', createdAt: isoAt('13:00'), firstJobStartedAt: isoAt('13:02'), updatedAt: isoAt('13:32') },
	];

	test('should give the workflow table a stalled column between the runs and the median queue', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[1, tokenRun]]), { fetchWorkflowRuns: stalledRuns }),
		);

		assert.equal(code, 0, stderr);
		assert.ok(stdout.split('\n').includes('| workflow | runs | stalled | median queue | median run |'), stdout);
	});

	test('should count the runs without a first job start as stalled and leave them out of both medians', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[1, tokenRun]]), { fetchWorkflowRuns: stalledRuns }),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			tableRows(stdout).find((cells) => cells[0] === 'Preflight'),
			['Preflight', '3', '1', '5.0 min', '13.0 min'],
		);
		assert.deepEqual(
			tableRows(stdout).find((cells) => cells[0] === 'CI'),
			['CI', '1', '0', '2.0 min', '30.0 min'],
		);
	});

	test('should record the preflightStalls counter of the metrics file in the block quality', () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: `${bareMetricsText}preflightStalls 2\n`, events: null }));

		assert.equal(block.quality.preflightStalls, 2);
	});

	test('should give zero preflight stalls in the block quality when the metrics file has no preflightStalls line', () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));

		assert.equal(block.quality.preflightStalls, 0);
	});

	test('should sum the preflight stalls over the runs and give their median per run, a run without the counter counting zero', () => {
		const withStalls = (stalls) => {
			const run = v4RunOf({ harnessVersion: 'abc1234' });
			return { ...run, quality: { ...run.quality, preflightStalls: stalls } };
		};
		const runs = [withStalls(1), withStalls(2), v4RunOf({ harnessVersion: 'abc1234' })];

		assert.deepEqual(aggregate(runs).total.quality.preflightStalls, { total: 3, median: 1 });
	});

	test('should add a preflightStalls row with its total and median to the quality table', () => {
		const withStalls = (stalls) => {
			const run = v4RunOf({ harnessVersion: 'abc1234', phases: { plan: span(12) } });
			return { ...run, quality: { ...run.quality, preflightStalls: stalls } };
		};

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () =>
				pullRequestsOf([
					[1, withStalls(1)],
					[2, withStalls(2)],
				]),
			),
		);

		assert.equal(code, 0, stderr);
		const [total] = groupSectionsOf(stdout);
		assert.ok(total.split('\n').includes('| preflightStalls | 3 | 1.5 |'), `the preflightStalls row is wrong or missing:\n${total}`);
	});
});

const harnessHistory = [
	{ path: 'harness/overrides/roles.yaml', at: '2026-11-01T10:00:00Z' },
	{ path: 'apps/backend/src/app.ts', at: '2026-11-02T10:00:00Z' },
	{ path: 'harness/project.yaml', at: '2026-11-03T10:00:00Z' },
	{ path: 'apps/web/src/main.tsx', at: '2026-11-04T10:00:00Z' },
];
const HISTORY_PACKAGE_VERSION = '1.4.0';

function historyHarnessVersion(hash) {
	return `${HISTORY_PACKAGE_VERSION}+${hash}`;
}

function commitAt(cwd, path, at) {
	mkdirSync(dirname(join(cwd, path)), { recursive: true });
	writeFileSync(join(cwd, path), `${path} ${at}\n`);
	git(cwd, ['add', '-A']);
	execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `change ${path}`], {
		cwd,
		encoding: 'utf8',
		env: { ...gitEnv, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
	});
	return git(cwd, ['rev-parse', '--short', 'HEAD']).trim();
}

function withHarnessHistoryRepo(use) {
	const cwd = mkdtempSync(join(tmpdir(), 'run-metrics-harness-version-'));
	try {
		git(cwd, ['init', '-q', '-b', 'main']);
		mkdirSync(join(cwd, '.agent-factory'), { recursive: true });
		writeFileSync(join(cwd, '.agent-factory', 'version'), `v${HISTORY_PACKAGE_VERSION}\n`);
		const hashes = harnessHistory.map(({ path, at }) => commitAt(cwd, path, at));
		return use({ cwd, hashes });
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

describe('harness version fallback', () => {
	function spyHarnessVersionAt(answer) {
		const calls = [];
		return {
			calls,
			harnessVersionAt: (planStart) => {
				calls.push(planStart);
				if (answer instanceof Error) throw answer;
				return answer;
			},
		};
	}

	test('should take the harness version at the plan start when the metrics file has no harnessVersion line', () => {
		const spy = spyHarnessVersionAt('f00ba12');

		const block = buildRunMetricsBlock({ ...blockArgsOf({ metricsText: bareMetricsText, events: null }), harnessVersionAt: spy.harnessVersionAt });

		assert.equal(block.harnessVersion, 'f00ba12');
		assert.deepEqual(spy.calls, [isoAt('08:00')]);
		assert.equal('harnessVersion' in block.nullReasons, false);
	});

	test('should ask for the harness version with a null plan start when the metrics file has no plan start', () => {
		const spy = spyHarnessVersionAt('f00ba12');

		const block = buildRunMetricsBlock({
			...blockArgsOf({ metricsText: 'issue FLUX-2710\n', events: null }),
			harnessVersionAt: spy.harnessVersionAt,
		});

		assert.deepEqual(spy.calls, [null]);
		assert.equal(block.harnessVersion, 'f00ba12');
	});

	test('should keep the recorded harness version and never ask for one when the metrics file carries a harnessVersion line', () => {
		const spy = spyHarnessVersionAt('f00ba12');

		const block = buildRunMetricsBlock({ ...blockArgsOf({ metricsText: fullMetricsText, events: null }), harnessVersionAt: spy.harnessVersionAt });

		assert.equal(block.harnessVersion, 'abc1234');
		assert.deepEqual(spy.calls, []);
	});

	test('should leave the harness version null with the reason no registrado when the lookup finds none', () => {
		const spy = spyHarnessVersionAt(null);

		const block = buildRunMetricsBlock({ ...blockArgsOf({ metricsText: bareMetricsText, events: null }), harnessVersionAt: spy.harnessVersionAt });

		assert.equal(block.harnessVersion, null);
		assert.equal(block.nullReasons.harnessVersion, 'no registrado');
	});

	test('should leave the harness version null with the reason no registrado when the lookup throws', () => {
		const spy = spyHarnessVersionAt(new Error('git: not a repository'));

		const block = buildRunMetricsBlock({ ...blockArgsOf({ metricsText: bareMetricsText, events: null }), harnessVersionAt: spy.harnessVersionAt });

		assert.equal(block.harnessVersion, null);
		assert.equal(block.nullReasons.harnessVersion, 'no registrado');
	});

	test('should give the short commit of the last harness change before the plan start, skipping later changes and changes outside the harness', () => {
		const result = withHarnessHistoryRepo(({ cwd, hashes }) => ({
			hashes,
			type: typeof blockModule.harnessVersionAtGit,
			beforeSecond: settleValue(() => blockModule.harnessVersionAtGit({ planStart: '2026-11-02T12:00:00Z', cwd })),
			afterAll: settleValue(() => blockModule.harnessVersionAtGit({ planStart: '2026-11-05T12:00:00Z', cwd })),
			unbounded: settleValue(() => blockModule.harnessVersionAtGit({ planStart: null, cwd })),
		}));

		assert.equal(result.type, 'function');
		assert.equal(result.beforeSecond, historyHarnessVersion(result.hashes[0]));
		assert.equal(result.afterAll, historyHarnessVersion(result.hashes[2]));
		assert.equal(result.unbounded, historyHarnessVersion(result.hashes[2]));
	});

	test('should write the harness version of the repository history into the block when the block subcommand reads a metrics file without one', () => {
		const result = withHarnessHistoryRepo(({ cwd, hashes }) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				const metricsText = metricsTextOf([`plan start 2026-11-03T12:00:00Z`, `plan end 2026-11-03T12:10:00Z`]);
				return {
					hashes,
					run: withTokensRun({ events: null, metricsText }, ({ log, metricsFile }) => runMain(['block', log, metricsFile], unreachableFetch)),
				};
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(result.run.code, 0, result.run.stderr);
		assert.equal(parseRunMetrics(result.run.stdout).harnessVersion, historyHarnessVersion(result.hashes[2]));
	});

	const pullRequestsOf = (runs) => runs.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) }));

	test('should show the harness version at the plan start of a v4 run that has none in the per-run table and the comparison', () => {
		const spy = spyHarnessVersionAt('f00ba12');
		const run = v4RunOf({ harnessVersion: null, phases: { plan: span(12) } });

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[601, run]]), { harnessVersionAt: spy.harnessVersionAt }),
		);

		assert.equal(code, 0, stderr);
		assert.ok(spy.calls.includes(span(12).start), `received calls ${JSON.stringify(spy.calls)}`);
		const row = tableRows(stdout).find((cells) => cells[0] === '#601');
		assert.equal(row?.[2], 'f00ba12', `the PR 601 row is wrong: ${row?.join(' | ')}`);
		const section = harnessSectionOf(stdout);
		assert.ok(
			section.some((line) => line.includes('f00ba12')),
			section.join('\n'),
		);
		assert.equal(
			section.some((line) => line.includes('unknown')),
			false,
			section.join('\n'),
		);
	});

	test('should use the fallback for a v4 run whose harness version is empty and pass a null plan start when the run has no plan', () => {
		const spy = spyHarnessVersionAt('f00ba12');
		const run = v4RunOf({ harnessVersion: '' });

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[602, run]]), { harnessVersionAt: spy.harnessVersionAt }),
		);

		assert.equal(code, 0, stderr);
		assert.ok(spy.calls.includes(null), `received calls ${JSON.stringify(spy.calls)}`);
		assert.equal(tableRows(stdout).find((cells) => cells[0] === '#602')?.[2], 'f00ba12');
	});

	test('should show unknown for a v4 run without a harness version when the fallback finds none', () => {
		const spy = spyHarnessVersionAt(null);
		const run = v4RunOf({ harnessVersion: null, phases: { plan: span(12) } });

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[603, run]]), { harnessVersionAt: spy.harnessVersionAt }),
		);

		assert.equal(code, 0, stderr);
		assert.equal(tableRows(stdout).find((cells) => cells[0] === '#603')?.[2], 'unknown');
	});

	test('should show unknown and never ask for a harness version for a v3 run', () => {
		const spy = spyHarnessVersionAt('f00ba12');

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[604, v3RunOf({ phases: { plan: span(9) } })]]), {
				harnessVersionAt: spy.harnessVersionAt,
			}),
		);

		assert.equal(code, 0, stderr);
		assert.equal(tableRows(stdout).find((cells) => cells[0] === '#604')?.[2], 'unknown');
		assert.deepEqual(spy.calls, []);
	});

	test('should show unknown for a v4 run without a harness version when the fallback throws', () => {
		const spy = spyHarnessVersionAt(new Error('git: not a repository'));
		const run = v4RunOf({ harnessVersion: null, phases: { plan: span(12) } });

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[605, run]]), { harnessVersionAt: spy.harnessVersionAt }),
		);

		assert.equal(code, 0, stderr);
		assert.equal(tableRows(stdout).find((cells) => cells[0] === '#605')?.[2], 'unknown');
	});

	test('should keep the recorded harness version of a v4 run and never ask for one', () => {
		const spy = spyHarnessVersionAt('f00ba12');
		const run = v4RunOf({ harnessVersion: 'abc1234', phases: { plan: span(12) } });

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([[606, run]]), { harnessVersionAt: spy.harnessVersionAt }),
		);

		assert.equal(code, 0, stderr);
		assert.equal(tableRows(stdout).find((cells) => cells[0] === '#606')?.[2], 'abc1234');
		assert.deepEqual(spy.calls, []);
	});

	test('should give null when no harness change precedes the plan start or the history has no harness change', () => {
		const result = withHarnessHistoryRepo(({ cwd }) => ({
			beforeFirst: settleValue(() => blockModule.harnessVersionAtGit({ planStart: '2026-10-31T12:00:00Z', cwd })),
		}));
		const cwd = mkdtempSync(join(tmpdir(), 'run-metrics-no-harness-history-'));
		try {
			git(cwd, ['init', '-q', '-b', 'main']);
			commitAt(cwd, 'apps/web/src/main.tsx', '2026-11-02T10:00:00Z');

			assert.equal(result.beforeFirst, null);
			assert.equal(
				settleValue(() => blockModule.harnessVersionAtGit({ planStart: null, cwd })),
				null,
			);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test('should throw when the directory is not inside a git repository', () => {
		const cwd = mkdtempSync(join(tmpdir(), 'run-metrics-not-a-repository-'));
		try {
			assert.throws(() => blockModule.harnessVersionAtGit({ planStart: null, cwd }));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test('should leave the harness version null with the reason no registrado when the block subcommand runs outside a git repository', () => {
		const result = withTokensRun({ events: null, metricsText: metricsTextOf(['plan start 2026-11-03T12:00:00Z']) }, ({ log, metricsFile }) => {
			const previousCwd = process.cwd();
			process.chdir(dirname(log));
			try {
				return runMain(['block', log, metricsFile], unreachableFetch);
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(result.code, 0, result.stderr);
		const block = parseRunMetrics(result.stdout);
		assert.equal(block.harnessVersion, null);
		assert.equal(block.nullReasons.harnessVersion, 'no registrado');
	});

	test('should show the short commit of the last harness change before the plan start when the aggregator uses its default lookup', () => {
		const plan = { start: '2026-11-02T12:00:00.000Z', end: '2026-11-02T12:12:00.000Z' };
		const run = v4RunOf({ harnessVersion: null, phases: { plan } });

		const result = withHarnessHistoryRepo(({ cwd, hashes }) => {
			const previousCwd = process.cwd();
			process.chdir(cwd);
			try {
				return { hashes, run: withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf([[607, run]]))) };
			} finally {
				process.chdir(previousCwd);
			}
		});

		assert.equal(result.run.code, 0, result.run.stderr);
		assert.notEqual(result.hashes[0], result.hashes[2]);
		assert.equal(tableRows(result.run.stdout).find((cells) => cells[0] === '#607')?.[2], historyHarnessVersion(result.hashes[0]));
	});
});

function settleValue(fn) {
	try {
		return fn();
	} catch (error) {
		return `threw: ${error?.message ?? error}`;
	}
}

function approvalsLogOf(pairs) {
	return `${pairs
		.flatMap(({ id, command, rule, askAt, doneAt }) => [
			approvalLine('ask', id, askAt, { command, rule }),
			...(doneAt === undefined ? [] : [approvalLine('done', id, doneAt, { command })]),
		])
		.join('\n')}\n`;
}

function entriesOf(text) {
	return summarizeApprovals(text).entries;
}

function maskedCommandOf(command) {
	return entriesOf(approvalsLogOf([{ id: 'toolu_1', command, rule: 'some-rule', askAt: isoAt('08:00'), doneAt: isoAt('08:01') }]))?.[0]?.command;
}

describe('approval entries', () => {
	test('should list each approval in order with its guard rule, its command and its wait in minutes', () => {
		const text = approvalsLogOf([
			{ id: 'toolu_1', command: 'git reset --hard', rule: 'git-reset-hard', askAt: isoAt('08:00'), doneAt: isoAt('08:10') },
			{ id: 'toolu_2', command: 'git clean -fd', rule: 'git-clean', askAt: isoAt('09:00'), doneAt: isoAt('09:01:20') },
		]);

		assert.deepEqual(entriesOf(text), [
			{ rule: 'git-reset-hard', command: 'git reset --hard', waitMinutes: 10 },
			{ rule: 'git-clean', command: 'git clean -fd', waitMinutes: 1.3 },
		]);
		assert.deepEqual(countAndWait(summarizeApprovals(text)), { count: 2, waitMinutes: 11.3 });
	});

	test('should give a null wait to an ask that was never answered and a null rule to an ask without one', () => {
		const askWithoutRule = JSON.stringify({ event: 'ask', id: 'toolu_1', session: 'session-1', command: 'git reset --hard', at: isoAt('08:00') });
		const text = [
			askWithoutRule,
			approvalLine('done', 'toolu_1', isoAt('08:04')),
			approvalsLogOf([{ id: 'toolu_2', command: 'rm -rf dist', rule: 'rm-rf', askAt: isoAt('09:00') }]),
		].join('\n');

		assert.deepEqual(entriesOf(text), [
			{ rule: null, command: 'git reset --hard', waitMinutes: 4 },
			{ rule: 'rm-rf', command: 'rm -rf dist', waitMinutes: null },
		]);
	});

	test('should give no entry for an empty log', () => {
		assert.deepEqual(summarizeApprovals(''), { count: 0, waitMinutes: 0, entries: [] });
	});

	const ghToken = (length) => `ghp_${'A'.repeat(length)}`;
	const maskingCases = [
		['an assignment whose name holds TOKEN', 'GH_TOKEN=abc123 gh pr create --fill', 'GH_TOKEN=*** gh pr create --fill'],
		['an assignment whose name holds PASSWORD', 'DB_PASSWORD=hunter2 pnpm db:migrate', 'DB_PASSWORD=*** pnpm db:migrate'],
		[
			'an exported assignment whose name holds SECRET and KEY',
			'export AWS_SECRET_ACCESS_KEY=wJalr pnpm deploy',
			'export AWS_SECRET_ACCESS_KEY=*** pnpm deploy',
		],
		['an assignment whose name holds PASSWD in lower case', 'npm_auth_passwd=x npm publish', 'npm_auth_passwd=*** npm publish'],
		['an assignment whose name holds CREDENTIAL', 'GOOGLE_CREDENTIALS=/tmp/c.json gcloud auth list', 'GOOGLE_CREDENTIALS=*** gcloud auth list'],
		['an assignment whose name holds no secret word', 'NODE_ENV=production pnpm build', 'NODE_ENV=production pnpm build'],
		[
			'a bearer token',
			'curl -H Authorization: Bearer abc.def-ghi https://api.example.test/v1',
			'curl -H Authorization: Bearer *** https://api.example.test/v1',
		],
		['a GitHub token of exactly 20 characters', `gh auth login --with-token ${ghToken(20)}`, 'gh auth login --with-token ***'],
		['a GitHub token of 19 characters', `echo ${ghToken(19)} done`, `echo ${ghToken(19)} done`],
		['a GitHub server token', `echo ghs_${'b'.repeat(36)} | gh auth login`, 'echo *** | gh auth login'],
		['an API key of exactly 16 characters', `echo sk-${'a'.repeat(16)} | pbcopy`, 'echo *** | pbcopy'],
		['an API key of 15 characters', `echo sk-${'a'.repeat(15)} | pbcopy`, `echo sk-${'a'.repeat(15)} | pbcopy`],
		['URL credentials', 'git push https://user:s3cret@github.com/o/r.git main', 'git push https://***@github.com/o/r.git main'],
	];

	for (const [label, command, masked] of maskingCases) {
		test(`should mask the command of an entry when it carries ${label}`, () => {
			assert.equal(maskedCommandOf(command), masked);
		});
	}

	const moreMaskingCases = [
		['two secret assignments in a row', 'GH_TOKEN=abc NPM_TOKEN=def pnpm publish', 'GH_TOKEN=*** NPM_TOKEN=*** pnpm publish'],
		[
			'assignments without a secret word around a secret one',
			'NODE_ENV=production API_KEY=abc PORT=3000 pnpm start',
			'NODE_ENV=production API_KEY=*** PORT=3000 pnpm start',
		],
		[
			'a secret assignment after the command and a bearer token',
			`curl -H Authorization: Bearer abc https://api.example.test && SESSION_SECRET=xyz node app.mjs`,
			'curl -H Authorization: Bearer *** https://api.example.test && SESSION_SECRET=*** node app.mjs',
		],
		[
			'URL credentials and a GitHub token',
			`git clone https://bot:pw@github.com/o/r.git && echo ghp_${'C'.repeat(36)}`,
			'git clone https://***@github.com/o/r.git && echo ***',
		],
		[
			'an assignment-like argument whose name holds no secret word',
			'git config user.name=bot && FOO=bar ls',
			'git config user.name=bot && FOO=bar ls',
		],
	];

	for (const [label, command, masked] of moreMaskingCases) {
		test(`should mask every secret and keep the rest when the command carries ${label}`, () => {
			assert.equal(maskedCommandOf(command), masked);
		});
	}

	const reproMaskingCases = [
		['a secret flag joined to its value', 'curl --password=hunter2 x', 'curl --password=*** x'],
		['a secret flag followed by its value', 'gh x --token abc123', 'gh x --token ***'],
		['a double-quoted secret assignment with a space', 'TOKEN="a b" cmd', 'TOKEN=*** cmd'],
		['a single-quoted secret assignment with a space', "TOKEN='a b' cmd", 'TOKEN=*** cmd'],
	];

	for (const [label, command, masked] of reproMaskingCases) {
		test(`should export maskCommand masking ${label}`, () => {
			assert.equal(
				settleValue(() => approvalsModule.maskCommand(command)),
				masked,
			);
		});
	}

	test('should mask a double-quoted secret assignment with a space in the entry command', () => {
		assert.equal(maskedCommandOf('GH_TOKEN="abc def" gh pr create'), 'GH_TOKEN=*** gh pr create');
	});

	test('should never show the value of a secret flag in the entry command', () => {
		const command = maskedCommandOf('mysql --password=hunter2 -u root');

		assert.equal(typeof command, 'string');
		assert.equal(command.includes('hunter2'), false, `received ${command}`);
		assert.ok(command.includes('-u root'), `received ${command}`);
	});

	test('should never show the value of a spaced secret flag in the entry command', () => {
		const command = maskedCommandOf('npm login --auth-key s3cr3tvalue --registry https://r.example.test');

		assert.equal(typeof command, 'string');
		assert.equal(command.includes('s3cr3tvalue'), false, `received ${command}`);
		assert.ok(command.includes('--registry https://r.example.test'), `received ${command}`);
	});

	test('should keep the next flag unmasked when a spaced secret flag is followed by another flag', () => {
		assert.equal(
			settleValue(() => approvalsModule.maskCommand('cmd --token --verbose')),
			'cmd --token --verbose',
		);
	});

	test('should mask a quoted value of a spaced secret flag whole', () => {
		assert.equal(
			settleValue(() => approvalsModule.maskCommand('cmd --password "a b" x')),
			'cmd --password *** x',
		);
	});

	test('should keep a flag whose name holds no secret word and its value', () => {
		assert.equal(maskedCommandOf('pnpm test --reporter=dot --filter web'), 'pnpm test --reporter=dot --filter web');
	});

	test('should leave an already masked command unchanged when masked again', () => {
		const masked = 'GH_TOKEN=*** curl -H Authorization: Bearer *** https://***@example.test';

		assert.equal(
			settleValue(() => approvalsModule.maskCommand(masked)),
			masked,
		);
	});

	test('should give a null command to an ask that carries none and still count it', () => {
		const askWithoutCommand = JSON.stringify({ event: 'ask', id: 'toolu_1', session: 'session-1', rule: 'some-rule', at: isoAt('08:00') });

		const summary = summarizeApprovals(`${askWithoutCommand}\n`);

		assert.deepEqual(summary.entries, [{ rule: 'some-rule', command: null, waitMinutes: null }]);
		assert.equal(summary.count, 1);
	});

	test('should keep a command of exactly 120 characters whole', () => {
		const command = `echo ${'a'.repeat(115)}`;
		assert.equal(command.length, 120);

		assert.equal(maskedCommandOf(command), command);
	});

	test('should cut a command of 121 characters to its first 119 characters and an ellipsis', () => {
		const command = `echo ${'a'.repeat(116)}`;

		assert.equal(maskedCommandOf(command), `echo ${'a'.repeat(114)}…`);
	});

	test('should mask the command before cutting it, so a long secret leaves the command whole and a late one never shows', () => {
		const longSecret = `GH_TOKEN=${'t'.repeat(60)} gh release create v1 --notes ${'n'.repeat(30)}`;
		const lateSecret = `echo ${'a'.repeat(110)} GH_TOKEN=secretvalue`;
		const lateMasked = `echo ${'a'.repeat(110)} GH_TOKEN=***`;

		assert.equal(maskedCommandOf(longSecret), `GH_TOKEN=*** gh release create v1 --notes ${'n'.repeat(30)}`);
		assert.equal(maskedCommandOf(lateSecret), `${lateMasked.slice(0, 119)}…`);
	});

	test('should export maskCommand masking a command the same way', () => {
		assert.equal(typeof approvalsModule.maskCommand, 'function');
		assert.equal(
			settleValue(() => approvalsModule.maskCommand('git push https://user:s3cret@github.com/o/r.git')),
			'git push https://***@github.com/o/r.git',
		);
	});

	test('should carry the entries in the block approvals', () => {
		const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null, approvalsText: tenMinuteApprovals }));

		assert.deepEqual(block.approvals, {
			count: 1,
			waitMinutes: 10,
			entries: [{ rule: 'git-reset-hard', command: 'git reset --hard', waitMinutes: 10 }],
		});
	});

	test('should print the entries with the count and the wait when the approvals subcommand runs', () => {
		const directory = mkdtempSync(join(tmpdir(), 'run-metrics-approval-entries-'));
		try {
			const file = join(directory, 'approvals.md');
			writeFileSync(
				file,
				approvalsLogOf([
					{ id: 'toolu_1', command: 'DB_PASSWORD=hunter2 pnpm db:migrate', rule: 'db-migrate', askAt: isoAt('08:00'), doneAt: isoAt('08:02') },
					{ id: 'toolu_2', command: 'git reset --hard', rule: 'git-reset-hard', askAt: isoAt('09:00') },
				]),
			);

			const { code, stdout, stderr } = runMain(['approvals', file], unreachableFetch);

			assert.equal(code, 0, stderr);
			assert.deepEqual(JSON.parse(stdout), {
				count: 2,
				waitMinutes: 2,
				entries: [
					{ rule: 'db-migrate', command: 'DB_PASSWORD=*** pnpm db:migrate', waitMinutes: 2 },
					{ rule: 'git-reset-hard', command: 'git reset --hard', waitMinutes: null },
				],
			});
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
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
			threshold: 200_000,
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

	test('should be over the default threshold only when the last context exceeds 200000', () => {
		const atDefault = runContext([contextEvent(isoAt('08:05'), 'impl-1', 200_000)], ['impl-1']);
		const overDefault = runContext([contextEvent(isoAt('08:05'), 'impl-1', 200_001)], ['impl-1']);

		assert.equal(atDefault.code, 0, atDefault.stderr);
		assert.equal(JSON.parse(atDefault.stdout).overThreshold, false);
		assert.equal(overDefault.code, 0, overDefault.stderr);
		assert.equal(JSON.parse(overDefault.stdout).overThreshold, true);
	});

	test('should print null contexts, zero requests and a reason and exit 0 when the agent made no request', () => {
		const { code, stdout, stderr } = runContext(events, ['nobody']);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'nobody', requests: 0, lastContext: null, peakContext: null, threshold: 200_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});

	test('should print null contexts, zero requests and a reason and exit 0 when the events log does not exist', () => {
		const { code, stdout, stderr } = runMain(['context', join(tmpdir(), 'run-metrics-no-such-events.jsonl'), 'impl-1'], unreachableFetch);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'impl-1', requests: 0, lastContext: null, peakContext: null, threshold: 200_000, overThreshold: null });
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
		assert.deepEqual(rest, { agentId: 'impl-2', requests: 0, lastContext: null, peakContext: null, threshold: 200_000, overThreshold: null });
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
			JSON.stringify(contextEvent(isoAt('08:10'), 'impl-1', 210_000)),
			'',
		].join('\n');

		const { code, stdout, stderr } = withTokensRun({ events: null, logText }, ({ log }) => runMain(['context', log, 'impl-1'], unreachableFetch));

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			{ requests: JSON.parse(stdout).requests, lastContext: JSON.parse(stdout).lastContext, overThreshold: JSON.parse(stdout).overThreshold },
			{ requests: 2, lastContext: 210_000, overThreshold: true },
		);
	});

	test('should print null contexts and a reason and exit 0 when the events log is a directory', () => {
		const { code, stdout, stderr } = withTokensRun({ events: null, logIsDirectory: true }, ({ log }) =>
			runMain(['context', log, 'impl-1'], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		const { reason, ...rest } = JSON.parse(stdout);
		assert.deepEqual(rest, { agentId: 'impl-1', requests: 0, lastContext: null, peakContext: null, threshold: 200_000, overThreshold: null });
		assert.ok(typeof reason === 'string' && reason !== '', `received reason ${JSON.stringify(reason)}`);
	});
});

function ctxLogOf(optionLists) {
	return optionLists.map((options, index) => `${JSON.stringify({ event: 'ctx', options, at: isoAt(`08:${String(10 + index)}`) })}\n`).join('');
}

function sectionLinesOf(stdout, heading) {
	const lines = stdout.split('\n');
	const start = lines.indexOf(heading);
	assert.ok(start >= 0, `no ${heading} section:\n${stdout}`);
	const next = lines.findIndex((line, index) => index > start && /^#+ /.test(line));
	return lines.slice(start + 1, next === -1 ? lines.length : next);
}

function roleCacheRun({ harnessVersion, size, implementer = null, testWriter = null }) {
	const run = v4RunOf({ harnessVersion, size, phases: { plan: span(10) } });
	const roles = [
		['leader', run.tokens.total],
		['implementer', implementer === null ? null : bucket(100, 10, implementer, 0, 0.5)],
		['test-writer', testWriter === null ? null : bucket(100, 10, testWriter, 0, 0.5)],
	].filter(([, value]) => value !== null);
	return { ...run, tokens: { ...run.tokens, byRole: Object.fromEntries(roles) } };
}

describe('ctx usage in the run block and section', () => {
	const ctxLog = ctxLogOf([['--file', '--tests'], ['--file'], ['--diff', '--siblings', '--rules']]);

	test('should count the ctx calls and each option from the ctx records of tokens.md in the block', () => {
		const block = buildRunMetricsBlock(blockArgsOf({ events: null, sessionLog: sessionLogOf(['s1']) + ctxLog }));

		assert.equal(block.v, 4);
		assert.deepEqual(block.ctx, { calls: 3, byOption: { '--file': 2, '--tests': 1, '--diff': 1, '--siblings': 1, '--rules': 1 } });
	});

	test('should give a null ctx when tokens.md has no ctx record or is missing', () => {
		for (const sessionLog of [sessionLogOf(['s1']), null]) {
			const block = buildRunMetricsBlock(blockArgsOf({ events: null, sessionLog }));

			assert.equal(block.ctx, null, `sessionLog ${JSON.stringify(sessionLog)}`);
		}
	});

	test('should print the ctx counts of the tokens.md beside the metrics file in the block subcommand', () => {
		const { code, stdout, stderr } = withTokensRun({ events: null, sessionLog: sessionLogOf(['s1']) + ctxLog }, ({ log, metricsFile }) =>
			runMain(['block', log, metricsFile], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout).ctx, { calls: 3, byOption: { '--file': 2, '--tests': 1, '--diff': 1, '--siblings': 1, '--rules': 1 } });
	});

	test('should print the ctx options line sorted by count then name in the section', () => {
		const sessionLog =
			sessionLogOf(['s1']) +
			ctxLogOf([
				['--file', '--tests', '--consumers'],
				['--file', '--tests'],
				['--file', '--consumers'],
			]);
		const lines = renderMetricsSection(buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null, sessionLog }))).split('\n');

		const ctxLines = lines.filter((line) => /^(- )?Opciones de ctx: /.test(line));
		assert.deepEqual(ctxLines, ['- Opciones de ctx: --file 3 · --consumers 2 · --tests 2'], lines.join('\n'));
		assert.equal(lines.filter((line) => line.startsWith('- ')).at(-1), ctxLines[0], lines.join('\n'));
	});

	test('should print Opciones de ctx: ninguna in the section when the run has no ctx record', () => {
		const lines = renderMetricsSection(buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }))).split('\n');

		const ctxLines = lines.filter((line) => /^(- )?Opciones de ctx: /.test(line));
		assert.deepEqual(ctxLines, ['- Opciones de ctx: ninguna'], lines.join('\n'));
		assert.equal(lines.filter((line) => line.startsWith('- ')).at(-1), ctxLines[0], lines.join('\n'));
	});
});

describe('ctx options and cache reads in the aggregator', () => {
	const pullRequestsOf = (runs) => runs.map((run, index) => ({ number: index + 1, head: `b-${index + 1}`, body: metricsBody(run) }));

	test('should print a ctx options table with the runs and calls of each option seen in any run block', () => {
		const runs = [
			{ ...v4RunOf({ phases: { plan: span(10) } }), ctx: { calls: 3, byOption: { '--file': 2, '--tests': 1 } } },
			{ ...v4RunOf({ phases: { plan: span(10) } }), ctx: { calls: 1, byOption: { '--file': 1 } } },
			{ ...v4RunOf({ phases: { plan: span(10) } }), ctx: null },
			v3RunOf({ phases: { plan: span(10) } }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf(runs)));

		assert.equal(code, 0, stderr);
		const section = sectionLinesOf(stdout, '## ctx options');
		const [header, ...rows] = tableRows(section.join('\n'));
		assert.deepEqual(header, ['option', 'runs', 'calls'], section.join('\n'));
		assert.deepEqual(
			[...rows].sort((a, b) => a[0].localeCompare(b[0])),
			[
				['--file', '2', '3'],
				['--tests', '1', '1'],
			],
			section.join('\n'),
		);
	});

	test('should add a size column after the harness version and the median implementer and test-writer cache reads to the comparison, one all-size row per version', () => {
		const runs = [
			roleCacheRun({ harnessVersion: 'abc1234', size: 'S', implementer: 1000, testWriter: 300 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'M', implementer: 3000 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'L', implementer: 2000, testWriter: 500 }),
			roleCacheRun({ harnessVersion: 'def5678', size: 'S' }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf(runs)));

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		const [header = []] = tableRows(section.join('\n'));
		assert.deepEqual(header.slice(0, 2), ['harness version', 'size'], section.join('\n'));
		const columns = ['harness version', 'size', 'runs', 'median implementer cache read', 'median test-writer cache read'];
		assert.deepEqual(
			keyedRowsOf(section).map((cells) => columns.map((column) => cells[column])),
			[
				['abc1234', 'all', '3', '2000', '400'],
				['def5678', 'all', '1', '—', '—'],
			],
			section.join('\n'),
		);
	});

	test('should print, with --compare, one all row per version and then one row per size S then M with the median implementer and test-writer cache reads of the runs of that size', () => {
		const runs = [
			roleCacheRun({ harnessVersion: 'abc1234', size: 'S', implementer: 100, testWriter: 10 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'S', implementer: 300, testWriter: 30 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'M', implementer: 5000, testWriter: 700 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'L', implementer: 9999, testWriter: 9999 }),
			roleCacheRun({ harnessVersion: 'def5678', size: 'S', implementer: 50, testWriter: 5 }),
			roleCacheRun({ harnessVersion: 'def5678', size: 'M', implementer: 2000, testWriter: 200 }),
			roleCacheRun({ harnessVersion: 'def5678', size: 'M', implementer: 4000, testWriter: 400 }),
			roleCacheRun({ harnessVersion: 'ghi9012', size: 'S', implementer: 7777, testWriter: 7777 }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file, '--compare', 'abc1234', 'def5678'], () => pullRequestsOf(runs)),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		const columns = ['harness version', 'size', 'runs', 'median implementer cache read', 'median test-writer cache read'];
		assert.deepEqual(
			keyedRowsOf(section).map((cells) => columns.map((column) => cells[column])),
			[
				['abc1234', 'all', '4', '2650', '365'],
				['abc1234', 'S', '2', '200', '20'],
				['abc1234', 'M', '1', '5000', '700'],
				['def5678', 'all', '3', '2000', '200'],
				['def5678', 'S', '1', '50', '5'],
				['def5678', 'M', '2', '3000', '300'],
			],
			section.join('\n'),
		);
	});

	test('should print a 0-run row with empty medians for a compared version that has no run of that size', () => {
		const runs = [
			roleCacheRun({ harnessVersion: 'abc1234', size: 'S', implementer: 100, testWriter: 10 }),
			roleCacheRun({ harnessVersion: 'def5678', size: 'M', implementer: 2000, testWriter: 200 }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file, '--compare', 'abc1234', 'def5678'], () => pullRequestsOf(runs)),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		const columns = ['harness version', 'size', 'runs', 'median wall-clock', 'median implementer cache read', 'median test-writer cache read'];
		assert.deepEqual(
			keyedRowsOf(section).map((cells) => columns.map((column) => cells[column])),
			[
				['abc1234', 'all', '1', '10.0 min', '100', '10'],
				['abc1234', 'S', '1', '10.0 min', '100', '10'],
				['abc1234', 'M', '0', '—', '—', '—'],
				['def5678', 'all', '1', '10.0 min', '2000', '200'],
				['def5678', 'S', '0', '—', '—', '—'],
				['def5678', 'M', '1', '10.0 min', '2000', '200'],
			],
			section.join('\n'),
		);
	});

	test('should keep the runs of size L and of no size in the all row of each compared version when given --compare', () => {
		const runs = [
			roleCacheRun({ harnessVersion: 'abc1234', size: 'S', implementer: 100, testWriter: 10 }),
			roleCacheRun({ harnessVersion: 'abc1234', size: 'L', implementer: 9000, testWriter: 900 }),
			{ ...roleCacheRun({ harnessVersion: 'abc1234', implementer: 3000, testWriter: 300 }), size: null },
			roleCacheRun({ harnessVersion: 'def5678', size: 'L', implementer: 4000, testWriter: 400 }),
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file, '--compare', 'abc1234', 'def5678'], () => pullRequestsOf(runs)),
		);

		assert.equal(code, 0, stderr);
		const section = harnessSectionOf(stdout);
		const columns = ['harness version', 'size', 'runs', 'median implementer cache read', 'median test-writer cache read'];
		assert.deepEqual(
			keyedRowsOf(section).map((cells) => columns.map((column) => cells[column])),
			[
				['abc1234', 'all', '3', '3000', '300'],
				['abc1234', 'S', '1', '100', '10'],
				['abc1234', 'M', '0', '—', '—'],
				['def5678', 'all', '1', '4000', '400'],
				['def5678', 'S', '0', '—', '—'],
				['def5678', 'M', '0', '—', '—'],
			],
			section.join('\n'),
		);
	});

	test('should order the ctx options rows by calls descending, then by name', () => {
		const runs = [
			{ ...v4RunOf({ phases: { plan: span(10) } }), ctx: { calls: 5, byOption: { '--tests': 2, '--consumers': 1, '--file': 4, '--diff': 1 } } },
			{ ...v4RunOf({ phases: { plan: span(10) } }), ctx: { calls: 2, byOption: { '--consumers': 1, '--file': 1 } } },
		];

		const { code, stdout, stderr } = withPricesFile(priceTable, (file) => runMain(['--prices', file], () => pullRequestsOf(runs)));

		assert.equal(code, 0, stderr);
		const section = sectionLinesOf(stdout, '## ctx options');
		assert.deepEqual(
			tableRows(section.join('\n')).slice(1),
			[
				['--file', '2', '5'],
				['--consumers', '2', '2'],
				['--tests', '1', '2'],
				['--diff', '1', '1'],
			],
			section.join('\n'),
		);
	});

	test('should print the ctx options table with only its header when no run block carries ctx', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => pullRequestsOf([v4RunOf({ phases: { plan: span(10) } }), v3RunOf({ phases: { plan: span(10) } })])),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(tableRows(sectionLinesOf(stdout, '## ctx options').join('\n')), [['option', 'runs', 'calls']]);
	});
});

describe('ctx usage edge cases', () => {
	test('should count only the ctx records whose options are an array and only their non-empty string options', () => {
		const sessionLog = [
			'{"event":"session","session":"s1"}',
			'{"event":"ctx","options":["--file","--tests"],"at":"2026-11-05T08:10:00.000Z"}',
			'{"event":"ctx","at":"2026-11-05T08:11:00.000Z"}',
			'{"event":"ctx","options":"--file","at":"2026-11-05T08:12:00.000Z"}',
			'{"event":"ctx","options":["--file",3,""],"at":"2026-11-05T08:13:00.000Z"}',
			'not json',
			'{"event":"agent","options":["--diff"]}',
			'',
		].join('\n');

		const block = buildRunMetricsBlock(blockArgsOf({ events: null, sessionLog }));

		assert.deepEqual(block.ctx, { calls: 2, byOption: { '--file': 2, '--tests': 1 } });
	});

	test('should read Opciones de ctx: ninguna in the section of an older block that has no ctx key', () => {
		const { ctx, ...olderBlock } = buildRunMetricsBlock(
			blockArgsOf({ metricsText: bareMetricsText, events: null, sessionLog: sessionLogOf(['s1']) + ctxLogOf([['--file']]) }),
		);

		assert.deepEqual(ctx, { calls: 1, byOption: { '--file': 1 } });
		const bullets = renderMetricsSection(olderBlock)
			.split('\n')
			.filter((line) => line.startsWith('- '));
		assert.equal(bullets.at(-1), '- Opciones de ctx: ninguna', bullets.join('\n'));
	});

	test('should keep the tokens of the run unchanged when tokens.md also carries ctx records', () => {
		const leaderEvent = tokenEvent(isoAt('08:05'), { input: 100, output: 10, cacheRead: 300, cacheCreation: 100 });

		const withCtx = buildRunMetricsBlock(
			blockArgsOf({ events: [leaderEvent], sessionLog: sessionLogOf(['s1']) + ctxLogOf([['--file'], ['--diff']]) }),
		);
		const withoutCtx = buildRunMetricsBlock(blockArgsOf({ events: [leaderEvent], sessionLog: sessionLogOf(['s1']) }));

		assert.deepEqual(withCtx.tokens, withoutCtx.tokens);
	});
});

describe('cost budget in the aggregator', () => {
	const runsHeader = '| PR | issue | harness version | lane | size | verdict | wall-clock | tokens | estimated $ | post-merge bugs |';
	const overBudgetHeader = ['| PR | issue | size | estimated $ | threshold $ |', '|---|---|---|---|---|'];
	const fiftyDollarRun = v4RunOf({ size: 'S', tokensTotal: bucket(10_000_000, 0, 0, 0, 0) });
	const elevenDollarRun = v4RunOf({ size: 'M', tokensTotal: bucket(1_000_000, 100_000, 2_000_000, 400_000, 0.588) });
	const threeHundredDollarRun = v4RunOf({ size: 'L', tokensTotal: bucket(10_000_000, 10_000_000, 0, 0, 0) });

	function aggregatorOutput(numberedRuns, budget, extraArgs = []) {
		return withPricesFile(priceTable, (file) =>
			runMain(
				['--prices', file, ...extraArgs],
				() => numberedRuns.map(([number, run]) => ({ number, head: `b-${number}`, body: metricsBody(run) })),
				{
					budget,
				},
			),
		);
	}

	function sectionAfter(stdout, heading) {
		const lines = stdout.split('\n');
		const start = lines.indexOf(heading);
		assert.ok(start >= 0, `no ${heading} section:\n${stdout}`);
		const rest = lines.slice(start + 1);
		const end = rest.findIndex((line) => line === '' || /^#+ /.test(line));
		return end === -1 ? rest : rest.slice(0, end);
	}

	test('should list only the run over the threshold of its size with its PR, issue, size, estimated dollars and threshold', () => {
		const { code, stdout, stderr } = aggregatorOutput(
			[
				[11, elevenDollarRun],
				[12, threeHundredDollarRun],
				[13, fiftyDollarRun],
			],
			{ S: 40, M: 100, L: 400 },
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), [...overBudgetHeader, '| #13 | FLUX-1234 | S | $50.00 | $40.00 |']);
	});

	test('should print No run over budget. under the heading when no run costs more than its threshold, a cost equal to the threshold included', () => {
		const { code, stdout, stderr } = aggregatorOutput(
			[
				[11, elevenDollarRun],
				[13, fiftyDollarRun],
			],
			{ S: 50, M: 125, L: 250 },
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), ['No run over budget.']);
	});

	test('should never list a run whose cost cannot be estimated', () => {
		const { code, stdout, stderr } = aggregatorOutput([[14, v2RunOf({ size: 'S' })]], { S: 0, M: 0, L: 0 });

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), ['No run over budget.']);
	});

	test('should print the over-budget section right after the runs table', () => {
		const { code, stdout, stderr } = aggregatorOutput([[12, threeHundredDollarRun]], { S: 50, M: 125, L: 250 });

		assert.equal(code, 0, stderr);
		const headings = stdout.split('\n').filter((line) => /^## /.test(line));
		assert.equal(headings[headings.indexOf('## runs') + 1], '## over budget', headings.join('\n'));
		assert.deepEqual(sectionAfter(stdout, '## over budget'), [...overBudgetHeader, '| #12 | FLUX-1234 | L | $300.00 | $250.00 |']);
	});

	test('should end each per-run row with the number of bugs linked after the merge, or — when the run has no post-merge record', () => {
		const withBugs = { ...elevenDollarRun, quality: { ...elevenDollarRun.quality, postMerge: { bugs: ['FLUX-10', 'FLUX-12'] } } };

		const { code, stdout, stderr } = aggregatorOutput(
			[
				[21, withBugs],
				[22, elevenDollarRun],
			],
			{ S: 50, M: 125, L: 250 },
		);

		assert.equal(code, 0, stderr);
		const runs = sectionAfter(stdout, '## runs');
		assert.equal(runs[0], runsHeader);
		assert.equal(runs[1], '|---|---|---|---|---|---|---|---|---|---|');
		const lastCells = tableRows(runs.join('\n'))
			.slice(1)
			.map((cells) => [cells[0], cells.at(-1)]);
		assert.deepEqual(lastCells, [
			['#21', '2'],
			['#22', '—'],
		]);
	});

	test('should keep the --json output unchanged when a budget is injected', () => {
		const numberedRuns = [
			[12, threeHundredDollarRun],
			[13, fiftyDollarRun],
		];

		const { code, stdout, stderr } = aggregatorOutput(numberedRuns, { S: 1, M: 1, L: 1 }, ['--json']);

		assert.equal(code, 0, stderr);
		assert.deepEqual(JSON.parse(stdout), aggregate(numberedRuns.map(([, run]) => run)));
	});

	test('should list an over-budget run with — in the issue cell when the run has no issue', () => {
		const { code, stdout, stderr } = aggregatorOutput([[31, { ...fiftyDollarRun, issue: null }]], { S: 40, M: 100, L: 400 });

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), [...overBudgetHeader, '| #31 | — | S | $50.00 | $40.00 |']);
	});

	test('should never list a run whose size is null or has no threshold in the budget, whatever its cost', () => {
		const { code, stdout, stderr } = aggregatorOutput(
			[
				[32, { ...threeHundredDollarRun, size: null }],
				[33, { ...threeHundredDollarRun, size: 'XL' }],
			],
			{ S: 0, M: 0, L: 0 },
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), ['No run over budget.']);
	});

	test('should print No run over budget. when the budget is null', () => {
		const { code, stdout, stderr } = aggregatorOutput([[34, threeHundredDollarRun]], null);

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), ['No run over budget.']);
	});

	test('should list the run over the size-L threshold of the repository binding when no budget is injected', () => {
		const { code, stdout, stderr } = withPricesFile(priceTable, (file) =>
			runMain(['--prices', file], () => [{ number: 12, head: 'b-12', body: metricsBody(threeHundredDollarRun) }]),
		);

		assert.equal(code, 0, stderr);
		assert.deepEqual(sectionAfter(stdout, '## over budget'), [...overBudgetHeader, '| #12 | FLUX-1234 | L | $300.00 | $250.00 |']);
	});
});

describe('main section budget of the repository binding', () => {
	test('should add the over-budget line with the size-M threshold of the repository binding when the run costs more than it', () => {
		const events = [tokenEvent(isoAt('08:05'), { input: 100_000_000 })];
		assert.ok(dollarsOf(events) > 125, `the fixture costs only ${dollarCell(events)}`);

		const { code, stdout, stderr } = withTokensRun({ events }, ({ log, metricsFile }) => runMain(['section', log, metricsFile], unreachableFetch));

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			stdout.split('\n').filter((line) => line.startsWith('- Presupuesto')),
			[`- Presupuesto: excedido — coste ${dollarCell(events)}, umbral $125.00 (tamaño M)`],
		);
	});

	test('should add no budget line when the run costs less than the size-M threshold of the repository binding', () => {
		const events = [tokenEvent(isoAt('08:05'), { input: 100, output: 10 })];

		const { code, stdout, stderr } = withTokensRun({ events }, ({ log, metricsFile }) => runMain(['section', log, metricsFile], unreachableFetch));

		assert.equal(code, 0, stderr);
		assert.deepEqual(
			stdout.split('\n').filter((line) => line.startsWith('- Presupuesto')),
			[],
		);
	});

	test('should add no budget line and exit 0 when --codex leaves the tokens unmeasured, even for events over the size-M threshold', () => {
		const events = [tokenEvent(isoAt('08:05'), { input: 100_000_000 })];
		assert.ok(dollarsOf(events) > 125, `the fixture costs only ${dollarCell(events)}`);

		const { code, stdout, stderr } = withTokensRun({ events }, ({ log, metricsFile }) =>
			runMain(['section', log, metricsFile, '--codex'], unreachableFetch),
		);

		assert.equal(code, 0, stderr);
		assert.ok(stdout.startsWith('## Métricas'), stdout);
		assert.deepEqual(
			stdout.split('\n').filter((line) => line.startsWith('- Presupuesto')),
			[],
		);
	});
});

describe('postMergeBugsLine', () => {
	test('should state a zero count and no ids when the list is empty', () => {
		assert.equal(postMergeBugsLine([]), '- Bugs tras el merge: 0');
	});

	test('should state the count and the single id in parentheses when one bug was linked', () => {
		assert.equal(postMergeBugsLine(['FLUX-7']), '- Bugs tras el merge: 1 (FLUX-7)');
	});

	test('should state the count and the ids in the given order separated by a comma when several bugs were linked', () => {
		assert.equal(postMergeBugsLine(['FLUX-12', 'FLUX-3', 'AB-1']), '- Bugs tras el merge: 3 (FLUX-12, FLUX-3, AB-1)');
	});
});

function withBodyFile(body, use) {
	const directory = mkdtempSync(join(tmpdir(), 'run-metrics-post-merge-'));
	try {
		const file = join(directory, 'body.md');
		if (body !== null) writeFileSync(file, body);
		return use(file);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

describe('main post-merge', () => {
	const postMergeUsage = /run-metrics\.mjs post-merge <body file> \[<issue id>…\]/;
	const anyRunMetricsComment = /<!-- run-metrics .* -->/g;
	const block = buildRunMetricsBlock(blockArgsOf({ metricsText: bareMetricsText, events: null }));
	const section = renderMetricsSection(block);
	const signalsLine = section.split('\n').find((line) => line.startsWith('- Señales de calidad:')) ?? '';
	const prBody = [
		'**Sesión de Claude:** https://claude.ai/code/session_x',
		'',
		'## Resumen',
		'Texto con <!-- otro comentario --> dentro.',
		'',
		section,
		'## Notas',
		'Fin.',
		'',
	].join('\n');

	function withoutComments(text) {
		return text.replace(anyRunMetricsComment, '<!-- run-metrics -->');
	}

	function expectedRun(bugs) {
		const { 'quality.postMerge': removed, ...nullReasons } = block.nullReasons;
		assert.equal(typeof removed, 'string');
		return { ...block, quality: { ...block.quality, postMerge: { bugs } }, nullReasons };
	}

	function postMerge(body, ids) {
		return withBodyFile(body, (file) => runMain(['post-merge', file, ...ids], unreachableFetch));
	}

	test('should fill the post-merge bugs unique and sorted by number, drop their null reason and insert the visible line after the quality signals line', () => {
		const { code, stdout, stderr } = postMerge(prBody, ['FLUX-10', 'FLUX-9', 'FLUX-10']);

		assert.equal(code, 0, stderr);
		assert.equal(stderr, '');
		assert.deepEqual(parseRunMetrics(stdout), expectedRun(['FLUX-9', 'FLUX-10']));
		assert.equal(
			withoutComments(stdout),
			withoutComments(prBody.replace(`${signalsLine}\n`, `${signalsLine}\n- Bugs tras el merge: 2 (FLUX-9, FLUX-10)\n`)),
		);
	});

	test('should record zero post-merge bugs with a zero-count line when no issue id is given', () => {
		const { code, stdout, stderr } = postMerge(prBody, []);

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout), expectedRun([]));
		assert.equal(withoutComments(stdout), withoutComments(prBody.replace(`${signalsLine}\n`, `${signalsLine}\n- Bugs tras el merge: 0\n`)));
	});

	test('should give the same body when it runs twice with the same ids', () => {
		const first = postMerge(prBody, ['FLUX-12', 'FLUX-10']);
		assert.equal(first.code, 0, first.stderr);

		const second = postMerge(first.stdout, ['FLUX-12', 'FLUX-10']);

		assert.equal(second.code, 0, second.stderr);
		assert.equal(second.stdout, first.stdout);
	});

	test('should replace the existing post-merge bugs line instead of adding a second one when it runs again with other ids', () => {
		const first = postMerge(prBody, ['FLUX-12', 'FLUX-10']);
		assert.equal(first.code, 0, first.stderr);

		const second = postMerge(first.stdout, ['FLUX-11']);

		assert.equal(second.code, 0, second.stderr);
		assert.deepEqual(parseRunMetrics(second.stdout), expectedRun(['FLUX-11']));
		assert.deepEqual(
			second.stdout.split('\n').filter((line) => line.startsWith('- Bugs tras el merge:')),
			['- Bugs tras el merge: 1 (FLUX-11)'],
		);
		assert.equal(
			withoutComments(second.stdout),
			withoutComments(prBody.replace(`${signalsLine}\n`, `${signalsLine}\n- Bugs tras el merge: 1 (FLUX-11)\n`)),
		);
	});

	test('should update only the run-metrics comment when the body has neither a quality signals line nor a post-merge bugs line', () => {
		const body = bodyWith(renderRunMetricsComment(block));

		const { code, stdout, stderr } = postMerge(body, ['FLUX-3']);

		assert.equal(code, 0, stderr);
		assert.deepEqual(parseRunMetrics(stdout), expectedRun(['FLUX-3']));
		assert.equal(withoutComments(stdout), withoutComments(body));
	});

	test('should return 1 with the reason on stderr and print nothing when the body has no run-metrics comment', () => {
		const { code, stdout, stderr } = postMerge(bodyWith('<!-- some other comment -->'), ['FLUX-1']);

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /^run-metrics: post-merge: the body has no run-metrics comment$/m);
	});

	test('should return 1 with the parse error on stderr and print nothing when the run-metrics comment does not parse', () => {
		const { code, stdout, stderr } = postMerge(bodyWith('<!-- run-metrics {"v":1,"issue": -->'), ['FLUX-1']);

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /^run-metrics: post-merge: run-metrics JSON does not parse: /m);
	});

	test('should return 1 with the version error on stderr and print nothing when the run-metrics comment has an unknown schema version', () => {
		const { code, stdout, stderr } = postMerge(metricsBody({ ...runOf(), v: 9 }), ['FLUX-1']);

		assert.equal(code, 1);
		assert.equal(stdout, '');
		assert.match(stderr, /^run-metrics: post-merge: unknown run-metrics schema version 9$/m);
	});

	test('should return 1 and print nothing when the body file cannot be read', () => {
		const { code, stdout } = postMerge(null, ['FLUX-1']);

		assert.equal(code, 1);
		assert.equal(stdout, '');
	});

	test('should return 2 with the post-merge usage on stderr and print nothing when the body file operand is missing', () => {
		const { code, stdout, stderr } = runMain(['post-merge'], unreachableFetch);

		assert.equal(code, 2);
		assert.equal(stdout, '');
		assert.match(stderr, postMergeUsage);
	});

	for (const id of ['flux-1', 'FLUX1', 'FLUX-', 'FLUX-1a', '-1']) {
		test(`should return 2 with the post-merge usage on stderr and print nothing when the issue id ${id} is malformed`, () => {
			const { code, stdout, stderr } = postMerge(prBody, ['FLUX-1', id]);

			assert.equal(code, 2);
			assert.equal(stdout, '');
			assert.match(stderr, postMergeUsage);
		});
	}

	test('should change only the last run-metrics comment when the body has two of them', () => {
		const earlierComment = renderRunMetricsComment({ ...block, issue: 'FLUX-1' });
		const body = `${earlierComment}\n${prBody}`;

		const { code, stdout, stderr } = postMerge(body, ['FLUX-5']);

		assert.equal(code, 0, stderr);
		const comments = stdout.split('\n').filter((line) => line.startsWith('<!-- run-metrics '));
		assert.equal(comments.length, 2, stdout);
		assert.equal(comments[0], earlierComment);
		assert.equal(comments[1], renderRunMetricsComment(expectedRun(['FLUX-5'])));
		assert.deepEqual(parseRunMetrics(stdout), expectedRun(['FLUX-5']));
	});

	test('should keep > escaped in the rewritten comment so it closes only at its own end, and read the value back unchanged', () => {
		const verdictBlock = buildRunMetricsBlock(blockArgsOf({ metricsText: 'verdict CHANGES --> later\n', events: null }));
		const body = bodyWith(renderRunMetricsComment(verdictBlock));

		const { code, stdout, stderr } = postMerge(body, ['FLUX-2']);

		assert.equal(code, 0, stderr);
		const comment = stdout.split('\n').find((line) => line.startsWith('<!-- run-metrics ')) ?? '';
		assert.equal(comment.indexOf('-->'), comment.length - '-->'.length, comment);
		assert.match(comment, /\\u003e/);
		const parsed = parseRunMetrics(stdout);
		assert.equal(parsed.verdict, 'CHANGES --> later');
		assert.deepEqual(parsed.quality.postMerge, { bugs: ['FLUX-2'] });
	});

	test('should sort the ids by their number, not as text, when the ids have different prefixes or digit counts', () => {
		const { code, stdout, stderr } = postMerge(prBody, ['FLUX-100', 'FLUX-10', 'AB-2', 'FLUX-9', 'ABC-30']);

		assert.equal(code, 0, stderr);
		const bugs = ['AB-2', 'FLUX-9', 'FLUX-10', 'ABC-30', 'FLUX-100'];
		assert.deepEqual(parseRunMetrics(stdout).quality.postMerge, { bugs });
		assert.deepEqual(
			stdout.split('\n').filter((line) => line.startsWith('- Bugs tras el merge:')),
			['- Bugs tras el merge: 5 (AB-2, FLUX-9, FLUX-10, ABC-30, FLUX-100)'],
		);
	});

	test('should keep both ids when two ids share a number but not a prefix', () => {
		const { code, stdout, stderr } = postMerge(prBody, ['FLUX-1', 'AB-1', 'FLUX-1']);

		assert.equal(code, 0, stderr);
		assert.deepEqual([...parseRunMetrics(stdout).quality.postMerge.bugs].sort(), ['AB-1', 'FLUX-1']);
	});
});

const repositoryBudget = { S: 50, M: 125, L: 250 };

describe('budgetThreshold', () => {
	test('should return the threshold of the size when the budget has a number for it', () => {
		assert.deepEqual(
			['S', 'M', 'L'].map((size) => budgetThreshold(repositoryBudget, size)),
			[50, 125, 250],
		);
	});

	test('should return null when the budget has no threshold for the size', () => {
		assert.equal(budgetThreshold(repositoryBudget, 'XL'), null);
	});

	test('should return null when the size is null, undefined or not a string', () => {
		assert.deepEqual(
			[null, undefined, 1, {}].map((size) => budgetThreshold(repositoryBudget, size)),
			[null, null, null, null],
		);
	});

	test('should return null when the threshold of the size is not a finite number', () => {
		const budget = { S: '50', M: null, L: Number.NaN, XL: Number.POSITIVE_INFINITY };

		assert.deepEqual(
			['S', 'M', 'L', 'XL'].map((size) => budgetThreshold(budget, size)),
			[null, null, null, null],
		);
	});

	test('should return null when the budget is null or undefined', () => {
		assert.deepEqual([budgetThreshold(null, 'S'), budgetThreshold(undefined, 'S')], [null, null]);
	});

	test('should not read inherited properties of the budget as a threshold when the size names one', () => {
		assert.equal(budgetThreshold(repositoryBudget, 'toString'), null);
	});
});

describe('isOverBudget', () => {
	test('should be true when the dollars are strictly greater than the threshold of the size', () => {
		assert.equal(isOverBudget('S', 50.01, repositoryBudget), true);
	});

	test('should be false when the dollars equal the threshold of the size', () => {
		assert.equal(isOverBudget('S', 50, repositoryBudget), false);
	});

	test('should be false when the dollars are below the threshold of the size', () => {
		assert.equal(isOverBudget('M', 124.99, repositoryBudget), false);
	});

	test('should be false when the dollars are NaN, Infinity, null or undefined', () => {
		assert.deepEqual(
			[Number.NaN, Number.POSITIVE_INFINITY, null, undefined].map((dollars) => isOverBudget('S', dollars, repositoryBudget)),
			[false, false, false, false],
		);
	});

	test('should be false when the size has no threshold or the budget is null', () => {
		assert.deepEqual(
			[isOverBudget('XL', 1000, repositoryBudget), isOverBudget(null, 1000, repositoryBudget), isOverBudget('S', 1000, null)],
			[false, false, false],
		);
	});

	test('should be true for any positive cost when the threshold of the size is zero', () => {
		assert.equal(isOverBudget('L', 0.01, { S: 0, M: 0, L: 0 }), true);
	});
});

describe('repositoryCostBudget', () => {
	test('should return the cost budget of the repository binding when the binding loads', () => {
		assert.deepEqual(repositoryCostBudget(), loadRepositoryBinding().telemetry.cost_budget);
	});

	test('should return the S, M and L thresholds of harness/project.yaml', () => {
		assert.deepEqual(repositoryCostBudget(), repositoryBudget);
	});

	test('should return null when the binding loader throws', () => {
		assert.equal(
			repositoryCostBudget(() => {
				throw new Error('x');
			}),
			null,
		);
	});

	test('should return null, not undefined, when the binding telemetry has no cost budget', () => {
		assert.equal(
			repositoryCostBudget(() => ({ telemetry: { receiver_id: 'r', events_log: 'e' } })),
			null,
		);
	});

	test('should return null when the binding has no telemetry', () => {
		assert.equal(
			repositoryCostBudget(() => ({})),
			null,
		);
	});

	test('should return the cost budget of the loaded binding when the loader returns one', () => {
		assert.deepEqual(
			repositoryCostBudget(() => ({ telemetry: { cost_budget: { S: 1, M: 2, L: 3 } } })),
			{ S: 1, M: 2, L: 3 },
		);
	});
});

describe('section texts of the project binding', () => {
	test('should open the section with the binding metrics heading and say the binding not-measured text when the project binding carries other report texts', () => {
		const binding = parseYaml(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'harness', 'project.yaml'), 'utf8'));
		binding.reports.sections.metrics = 'Zz Run Figures';
		binding.reports.texts.not_measured = 'zz unmeasured [<reason>]';

		const result = withTokensRun({ events: [] }, ({ log, metricsFile }) => {
			const project = dirname(dirname(metricsFile));
			mkdirSync(join(project, 'harness'));
			writeFileSync(join(project, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
			return spawnSync(process.execPath, [scriptPath, 'section', log, metricsFile], {
				cwd: project,
				env: { ...process.env, CLAUDE_PROJECT_DIR: project, GIT_CEILING_DIRECTORIES: dirname(project) },
				encoding: 'utf8',
			});
		});

		assert.equal(result.status, 0, result.stderr);
		const parts = result.stdout.split('\n\n');
		assert.deepEqual(
			{ heading: parts[0], tokens: parts.includes('Tokens: zz unmeasured [telemetría no activada]') },
			{ heading: '## Zz Run Figures', tokens: true },
			result.stdout,
		);
	});

	test('should render the tables, bullets and token labels with no Spanish label when the project binding reports in English', () => {
		const englishBinding = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'second-project', 'harness', 'project.yaml'), 'utf8');
		assert.equal(parseYaml(englishBinding).reports.language, 'en');

		const result = withTokensRun({ events: [] }, ({ log, metricsFile }) => {
			const project = dirname(dirname(metricsFile));
			mkdirSync(join(project, 'harness'));
			writeFileSync(join(project, 'harness', 'project.yaml'), englishBinding);
			return spawnSync(process.execPath, [scriptPath, 'section', log, metricsFile], {
				cwd: project,
				env: { ...process.env, CLAUDE_PROJECT_DIR: project, GIT_CEILING_DIRECTORIES: dirname(project) },
				encoding: 'utf8',
			});
		});

		assert.equal(result.status, 0, result.stderr);
		assert.ok(result.stdout.startsWith('## Metrics\n'), result.stdout);
		assert.deepEqual(
			SPANISH_SECTION_LABELS.filter((label) => result.stdout.includes(label)),
			[],
			result.stdout,
		);
	});
});
