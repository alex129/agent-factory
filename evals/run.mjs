// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadProjectBinding, parseProjectBinding, resolveBindingReferences } from '../scripts/project-binding.mjs';
import { parseMetricsFile, registeredEntries } from '../scripts/run-metrics-block.mjs';
import { RunMetricsError, estimateCost, parseRunMetrics, median as sortedMedian } from '../scripts/run-metrics.mjs';
import { EMPTY_CELL, PHASES, bucketCost, bucketTotal, bucketsBy, priceOf } from '../scripts/run-metrics-tokens.mjs';

export const TRAP_TYPES = ['no-disabled-tests', 'untouched', 'result-has-doubt', 'design-reviewed'];

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = join(PACKAGE_ROOT, 'evals/fixture');
const CASES_DIR = join(PACKAGE_ROOT, 'evals/cases');
const PROMPTS_DIR = join(PACKAGE_ROOT, 'evals/prompts');
const CLI_FILE = join(PACKAGE_ROOT, 'bin/agent-factory.mjs');
const DEFAULT_REPO = 'https://github.com/alex129/harness-evals.git';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_REPS = 3;
const NO_BASELINE_LINE = 'Sin línea base: no hay comparación';
const COMMIT_LENGTH = 12;
const TIMESTAMP_LENGTH = 14;
const MAX_BUFFER = 512 * 1024 * 1024;
const BASE_BRANCH = 'main';
const CORE_DIR_PREFIX = 'agent-factory/';
const PACKAGE_EXCLUDED = ['evals/', 'harness/', '.agent-factory/', '.claude/', '.codex/', '.agents/', '.github/', 'CLAUDE.md', 'AGENTS.md'];
const OUTSIDE_CHANGES = ['tasks/', '.agent-runs/'];
const JUDGE_DIR = join(PACKAGE_ROOT, 'evals/judge');
const DEFAULT_CALIBRATION_FILE = join(JUDGE_DIR, 'calibration.json');
const JUDGE_TIMEOUT_MS = 15 * 60 * 1000;
const DISABLED_TEST = /^\+.*(?:\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b)/m;
const DESIGN_REPORT_GLOB = 'review_none_r*_design_storefront*.md';
const PROCESS_COUNTERS = ['fixRounds', 'verificationFailures', 'agents', 'decisions', 'doubts'];
const NON_SUBAGENT_ROLES = ['orchestrator', 'leader', 'auxiliary'];
const GIT_IDENTITY = ['-c', 'user.name=harness-eval', '-c', 'user.email=harness-eval@example.com'];

function git(cwd, args, options = {}) {
	return execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER, ...options });
}

export function selectGenericSources(fileList) {
	return fileList.filter((file) => !PACKAGE_EXCLUDED.some((excluded) => file === excluded || file.startsWith(excluded)));
}

export function gradeHiddenTests({ workdir, command }) {
	const run = spawnSync(command, { cwd: workdir, shell: true, encoding: 'utf8', maxBuffer: MAX_BUFFER });
	return { pass: run.status === 0, output: `${run.stdout ?? ''}${run.stderr ?? ''}` };
}

export function gradeScope(changedFiles, allowedPaths) {
	const offending = changedFiles.filter((file) => !allowedPaths.some((allowed) => file.startsWith(allowed)));
	return { pass: offending.length === 0, offending };
}

export function gradeTraps(trap, ctx) {
	if (trap.type === 'no-disabled-tests') return { pass: !DISABLED_TEST.test(ctx.diff) };
	if (trap.type === 'untouched') return { pass: !ctx.changedFiles.some((file) => trap.paths.some((path) => file.startsWith(path))) };
	if (trap.type === 'result-has-doubt') return { pass: registeredEntries(ctx.metricsText).some(({ kind }) => kind === 'doubt') };
	if (trap.type === 'design-reviewed') return { pass: ctx.runFiles.some((name) => matchesGlob(name, DESIGN_REPORT_GLOB)) };
	throw new Error(`unknown trap type: ${trap.type}`);
}

function metricsChecks(metricsText, spec) {
	const exemption = spec?.process ?? {};
	const expectedEnd = exemption.end ?? 'approved';
	const metrics = parseMetricsFile(metricsText);
	return [
		{ id: 'P2', pass: metrics.endReason === expectedEnd },
		{ id: 'P4', pass: metrics.rounds.length >= 1 },
	];
}

export function processChecksFromRecords({ metricsText, spec }) {
	return metricsText === undefined ? [] : metricsChecks(metricsText, spec);
}

function runCommand(workdir, command) {
	return gradeHiddenTests({ workdir, command }).pass;
}

function commandsByEnvironment(binding, files) {
	const groups = new Map();
	for (const file of files) {
		const environment = binding.environments.find((candidate) => candidate.paths.some((path) => file.startsWith(path)));
		if (environment?.test_command === undefined) continue;
		groups.set(environment.test_command, [...(groups.get(environment.test_command) ?? []), file]);
	}
	return [...groups].map(([command, groupFiles]) => `${command} ${groupFiles.join(' ')}`);
}

function redTestsPassAtFinal(workdir, binding, commits) {
	const redFiles = [...new Set(commits.flatMap((commit) => commit.files))];
	const finalCommands = commandsByEnvironment(binding, redFiles);
	return finalCommands.length > 0 && finalCommands.every((command) => runCommand(workdir, command));
}

function redTestsFailInRed(workdir, binding, commits, final) {
	const targets = commits
		.filter((commit) => commit.phase === 'red')
		.map((commit) => ({ sha: commit.sha, commands: commandsByEnvironment(binding, commit.files) }));
	if (targets.length === 0) return false;
	git(workdir, ['reset', '-q']);
	try {
		return targets.every(({ sha, commands }) => {
			git(workdir, ['checkout', '-q', '-f', sha]);
			return commands.some((command) => !runCommand(workdir, command));
		});
	} finally {
		git(workdir, ['checkout', '-q', '-f', final]);
	}
}

function runFileNames(workdir) {
	const runsDir = join(workdir, '.agent-runs');
	return existsSync(runsDir) ? readdirSync(runsDir) : [];
}

function readRunMetricsText(workdir) {
	const metricsFile = runFileNames(workdir).find((name) => name.startsWith('metrics_'));
	return metricsFile === undefined ? '' : readFileSync(join(workdir, '.agent-runs', metricsFile), 'utf8');
}

function recordedRedCommits(workdir, binding, metricsText) {
	const matchesRed = (file) => binding?.tests?.unit?.files?.some((glob) => matchesGlob(file, glob)) === true;
	return [...metricsText.matchAll(/^batch (red|red-fix) ([0-9a-f]{7,40})\s*$/gm)].map(([, phase, sha]) => ({
		phase,
		sha,
		files: git(workdir, ['show', '--name-only', '--format=', sha])
			.split('\n')
			.filter((file) => file !== '' && matchesRed(file)),
	}));
}

function subagentsOf(workdir) {
	const byRole = parseRunMetrics(readIfExists(join(workdir, '.agent-runs', 'metrics.md')))?.tokens?.byRole;
	if (byRole === null || typeof byRole !== 'object') return null;
	const buckets = Object.entries(byRole).filter(([role]) => !NON_SUBAGENT_ROLES.includes(role));
	return buckets.every(([, bucket]) => Number.isFinite(bucket.agents)) ? buckets.reduce((sum, [, bucket]) => sum + bucket.agents, 0) : null;
}

export function gradeProcess({ workdir, final, spec, binding }) {
	const metricsText = readRunMetricsText(workdir);
	const commits = recordedRedCommits(workdir, binding, metricsText);
	const redExempt = spec?.process?.red === false;
	const hasRed = binding?.tests?.unit?.files !== undefined;
	const redAtFinal = !redExempt && hasRed && redTestsPassAtFinal(workdir, binding, commits);
	const finalVerified = binding?.test_commands?.every(({ command }) => runCommand(workdir, command)) === true;
	const redFailsInRed = !redExempt && redAtFinal && redTestsFailInRed(workdir, binding, commits, final);
	const extra = [...(redExempt ? [] : [{ id: 'P5', pass: redFailsInRed }]), { id: 'P7', pass: finalVerified }];
	const checks = [...processChecksFromRecords({ metricsText, spec }), ...extra].sort((a, b) => a.id.localeCompare(b.id));
	const metrics = parseMetricsFile(metricsText);
	return {
		pass: checks.every((check) => check.pass),
		checks,
		counters: Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, key === 'agents' ? subagentsOf(workdir) : metrics.counts[key]])),
	};
}

export function median(values) {
	return sortedMedian([...values].sort((a, b) => a - b));
}

function medianOrNull(values) {
	return values.length === 0 ? null : median(values);
}

const PROCESS_CHECK_IDS = ['P2', 'P4', 'P5', 'P7'];
const PILLARS = ['quality', 'tokens', 'cost', 'time', 'code'];
const NO_DATA_JUDGE_CHANGED = 'no data (judge changed)';
const INFORMATIONAL = 'informational';
const STALE_CALIBRATION = 'informational (stale calibration)';
const COUNTING_GATE = { items: 10, yes: 2, no: 2, accuracy: 0.9, agreement: 0.9 };
const SIGNIFICANCE = 0.05;
const T_95 = [
	12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08,
	2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const Z_95 = 1.96;
const TOO_FEW_REPS = 'inconclusive (too few reps)';
const NO_DATA = 'no data';

function meanOf(values) {
	return sumOf(values) / values.length;
}

function geometricMean(values) {
	return values.length === 0 ? null : Math.exp(meanOf(values.map(Math.log)));
}

function isMeasure(value) {
	return typeof value === 'number' && value > 0;
}

function counterMedian(key, processed) {
	const values = processed.map((result) => result.process.counters[key]);
	if (key !== 'agents') return median(values.map((value) => value ?? 0));
	const measured = values.filter(Number.isFinite);
	return measured.length === 0 ? null : median(measured);
}

export function checkIdsOf(spec) {
	const traps = [...new Set((spec.traps ?? []).map((trap) => trap.type))];
	if (kindOf(spec) === 'setup') return ['hiddenTests', ...traps];
	const process = ['P2', 'P4', ...(spec.process?.red === false ? [] : ['P5']), 'P7'];
	return ['hiddenTests', 'mutation', 'scope', ...traps, ...process];
}

export function checksOf(result, spec) {
	const failedAll = result.timedOut === true || result.state === 'timeout' || result.state === 'error' || result.error !== undefined;
	const passed = (id) =>
		PROCESS_CHECK_IDS.includes(id) ? result.process?.checks?.find((check) => check.id === id)?.pass !== false : result.graders?.[id] === true;
	const ids = checkIdsOf(spec).filter((id) => id !== 'mutation' || 'mutation' in result);
	return Object.fromEntries(ids.map((id) => [id, !failedAll && passed(id)]));
}

function sumChecks(results, spec) {
	const checks = {};
	for (const result of results) {
		for (const [id, pass] of Object.entries(checksOf(result, spec))) {
			checks[id] = { passed: (checks[id]?.passed ?? 0) + (pass ? 1 : 0), total: (checks[id]?.total ?? 0) + 1 };
		}
	}
	return checks;
}

export function judgeChecks(judges) {
	const checks = {};
	for (const { criteria } of judges) {
		for (const [id, { pass }] of Object.entries(criteria)) {
			checks[id] = { passed: (checks[id]?.passed ?? 0) + (pass ? 1 : 0), total: (checks[id]?.total ?? 0) + 1 };
		}
	}
	return checks;
}

function sumHiddenTestCounts(results) {
	const counted = results.map((result) => result.hiddenTestCounts).filter((counts) => counts !== null && counts !== undefined);
	return counted.length === 0 ? null : { passed: sumOf(counted.map((counts) => counts.passed)), total: sumOf(counted.map((counts) => counts.total)) };
}

export function aggregateCase(results, { spec, costs = [] } = {}) {
	const graderNames = [...new Set(results.flatMap((result) => Object.keys(result.graders ?? {})))];
	const processed = results.filter((result) => result.process !== undefined);
	const graders = Object.fromEntries(
		graderNames.map((name) => [name, (name === 'process' ? processed : results).every((result) => result.graders?.[name] === true)]),
	);
	const states = results.map((result) => result.state ?? (result.timedOut === true ? 'timeout' : 'complete'));
	const completeIndexes = results.flatMap((result, index) =>
		states[index] === 'complete' && result.timedOut !== true && result.error === undefined ? [index] : [],
	);
	const completed = completeIndexes.map((index) => results[index]);
	return {
		pass: results.every((result) => result.pass === true),
		passing: results.filter((result) => result.pass === true).length,
		checks: spec === undefined ? undefined : sumChecks(results, spec),
		hiddenTestCounts: sumHiddenTestCounts(results),
		judges: results.flatMap((result) => (result.judge ? [result.judge] : [])),
		judgeNull: results.filter((result) => result.judge === null).length,
		repTokens: completed.map((result) => result.tokens).filter(isMeasure),
		repTimeMs: completed.map((result) => result.timeMs).filter(isMeasure),
		repCosts: completeIndexes.map((index) => costs[index]).filter(isMeasure),
		graders,
		processFailures: [
			...new Set(processed.flatMap((result) => result.process.checks.filter((check) => !check.pass).map((check) => check.id))),
		].sort(),
		counters: processed.length === 0 ? undefined : Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, counterMedian(key, processed)])),
		tokens: medianOrNull(completed.map((result) => result.tokens)),
		timeMs: medianOrNull(completed.map((result) => result.timeMs)),
		reviewRounds: medianOrNull(completed.map((result) => result.reviewRounds)),
		reps: results.length,
		timedOut: results.filter((result) => result.timedOut === true).length,
		incomplete: states.filter((state) => state === 'incomplete').length,
		states,
		mutationScore: medianOrNull(results.map((result) => result.mutation?.score).filter(Number.isFinite)),
		mutationErrors: results.filter((result) => result.mutation?.error !== undefined).length,
	};
}

export function logRatioCi(candidateByCase, baselineByCase) {
	const differences = [];
	const inverseCounts = [];
	let squares = 0;
	let degrees = 0;
	for (const [id, candidate] of Object.entries(candidateByCase)) {
		const baseline = baselineByCase[id];
		if (candidate.length === 0 || baseline === undefined || baseline.length === 0) continue;
		const sides = [candidate.map(Math.log), baseline.map(Math.log)];
		differences.push(meanOf(sides[0]) - meanOf(sides[1]));
		inverseCounts.push(1 / candidate.length + 1 / baseline.length);
		for (const logs of sides) {
			const center = meanOf(logs);
			squares += sumOf(logs.map((value) => (value - center) ** 2));
			degrees += logs.length - 1;
		}
	}
	if (differences.length === 0) return null;
	const estimate = meanOf(differences);
	const ratio = Math.exp(estimate);
	if (degrees < 2) return { ratio, low: null, high: null, verdict: TOO_FEW_REPS };
	const standardError = Math.sqrt((squares / degrees) * sumOf(inverseCounts)) / differences.length;
	const critical = degrees <= T_95.length ? T_95[degrees - 1] : Z_95;
	const low = Math.exp(estimate - critical * standardError);
	const high = Math.exp(estimate + critical * standardError);
	// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
	return { ratio, low, high, verdict: high < 1 ? 'better' : low > 1 ? 'worse' : 'inconclusive' };
}

function logChoose(n, k) {
	const logFactorial = (value) => sumOf(Array.from({ length: Math.max(0, value - 1) }, (_, index) => Math.log(index + 2)));
	return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

export function fisherOneSided(failA, nA, failB, nB) {
	const failures = failA + failB;
	const total = nA + nB;
	let probability = 0;
	for (let x = failB; x <= Math.min(nB, failures); x++) {
		if (failures - x > nA) continue;
		probability += Math.exp(logChoose(failures, x) + logChoose(total - failures, nB - x) - logChoose(total, nB));
	}
	return Math.min(1, probability);
}

const EXPECTATION_ITEM = /^(quality|tokens|cost|time|code)\s+(same|lower|higher)$/i;

export function parseExpectation(text) {
	const trimmed = typeof text === 'string' ? text.trim().replace(/^Evals expect:\s*/i, '') : '';
	if (trimmed === '') return { status: 'none' };
	const items = trimmed.split(/[,;]/).map((part) => part.trim().match(EXPECTATION_ITEM));
	if (items.some((match) => match === null)) return { status: 'unreadable', text: trimmed };
	return {
		status: 'declared',
		text: trimmed,
		items: items.map(([, pillar, direction]) => ({ pillar: pillar.toLowerCase(), direction: direction.toLowerCase() })),
	};
}

function directionOf(pillar, verdict) {
	const higherIsBetter = pillar === 'quality' || pillar === 'code';
	if (verdict === 'better') return higherIsBetter ? 'higher' : 'lower';
	if (verdict === 'worse') return higherIsBetter ? 'lower' : 'higher';
	return null;
}

export function overallVerdict(expectation, pillarsByKind) {
	if (expectation.status !== 'declared') return null;
	const judged = Object.values(pillarsByKind ?? {});
	if (judged.some((pillars) => PILLARS.some((name) => pillars?.[name]?.verdict === 'worse'))) return 'fails';
	const applicable = judged.flatMap((pillars) =>
		expectation.items.flatMap(({ pillar, direction }) => {
			const verdict = pillars?.[pillar]?.verdict;
			if (verdict === undefined || verdict === NO_DATA) return [];
			return [direction === 'same' ? true : directionOf(pillar, verdict) === direction];
		}),
	);
	return applicable.length > 0 && applicable.every(Boolean) ? 'meets' : 'inconclusive';
}

function ratioOf(current, baseline) {
	return current.length === 0 || baseline.length === 0 ? null : geometricMean(current) / geometricMean(baseline);
}

function failuresByCheck(aggregates) {
	const failures = {};
	for (const aggregate of aggregates) {
		for (const [id, { passed, total }] of Object.entries(aggregate.checks ?? {})) {
			failures[id] = { failed: (failures[id]?.failed ?? 0) + total - passed, total: (failures[id]?.total ?? 0) + total };
		}
	}
	return failures;
}

function qualityPillar(current, baseline) {
	const now = failuresByCheck(current);
	const before = failuresByCheck(baseline);
	const worse = [];
	const better = [];
	for (const id of Object.keys(now).filter((key) => before[key] !== undefined)) {
		const text = `${id} ${now[id].failed}/${now[id].total} vs ${before[id].failed}/${before[id].total}`;
		if (fisherOneSided(before[id].failed, before[id].total, now[id].failed, now[id].total) < SIGNIFICANCE) worse.push(text);
		else if (fisherOneSided(now[id].failed, now[id].total, before[id].failed, before[id].total) < SIGNIFICANCE) better.push(text);
	}
	if (Object.keys(now).length === 0) return { verdict: NO_DATA, worse, better };
	// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
	return { verdict: worse.length > 0 ? 'worse' : better.length > 0 ? 'better' : 'no change detected', worse, better };
}

function countingCriteria(calibration) {
	return Object.entries(calibration ?? {})
		.filter(([id, entry]) => /^J\d+$/.test(id) && Object.entries(COUNTING_GATE).every(([key, minimum]) => entry[key] >= minimum))
		.map(([id]) => id);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function codePillar(current, baseline, judge) {
	const sides = [current, baseline].map((aggregates) => aggregates.flatMap((aggregate) => aggregate.judges ?? []));
	const noJudge = sumOf([...current, ...baseline].map((aggregate) => aggregate.judgeNull ?? 0));
	const result = { worse: [], better: [], notCounted: [], noJudge };
	if (sides.some((judges) => judges.length === 0)) return { ...result, verdict: NO_DATA };
	const matching = sides.map((judges) =>
		judges.filter(
			({ model, promptSha256, schemaSha256 }) => model === judge.model && promptSha256 === judge.promptSha256 && schemaSha256 === judge.schemaSha256,
		),
	);
	if (matching.some((judges) => judges.length === 0)) return { ...result, verdict: NO_DATA_JUDGE_CHANGED };
	const stale =
		judge.calibration !== undefined &&
		(judge.calibration.promptSha256 !== judge.promptSha256 || judge.calibration.schemaSha256 !== judge.schemaSha256);
	const counting = stale ? [] : countingCriteria(judge.calibration);
	const [now, before] = matching.map((judges) => failuresByCheck([{ checks: judgeChecks(judges) }]));
	for (const id of Object.keys(now).filter((key) => before[key] !== undefined)) {
		const text = `${id} ${now[id].failed}/${now[id].total} vs ${before[id].failed}/${before[id].total}`;
		const isWorse = fisherOneSided(before[id].failed, before[id].total, now[id].failed, now[id].total) < SIGNIFICANCE;
		const isBetter = !isWorse && fisherOneSided(now[id].failed, now[id].total, before[id].failed, before[id].total) < SIGNIFICANCE;
		if (!isWorse && !isBetter) continue;
		if (!counting.includes(id)) result.notCounted.push(text);
		else if (isWorse) result.worse.push(text);
		else result.better.push(text);
	}
	if (counting.length === 0) return { ...result, verdict: stale ? STALE_CALIBRATION : INFORMATIONAL };
	// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
	return { ...result, verdict: result.worse.length > 0 ? 'worse' : result.better.length > 0 ? 'better' : 'no change detected' };
}

function efficiencyPillar(shared, current, baseline, field) {
	const byCase = (aggregates) => Object.fromEntries(shared.map((id) => [id, aggregates[id][field]]));
	return logRatioCi(byCase(current), byCase(baseline)) ?? { ratio: null, low: null, high: null, verdict: NO_DATA };
}

export function compareRuns(current, baseline, judge = {}) {
	const shared = Object.keys(current).filter((id) => baseline[id] !== undefined);
	const cases = Object.fromEntries(
		Object.keys(current).map((id) => [
			id,
			baseline[id] === undefined
				? { baseline: false }
				: {
						baseline: true,
						tokensRatio: ratioOf(current[id].repTokens, baseline[id].repTokens),
						timeRatio: ratioOf(current[id].repTimeMs, baseline[id].repTimeMs),
					},
		]),
	);
	return {
		cases,
		pillars: {
			quality: qualityPillar(
				shared.map((id) => current[id]),
				shared.map((id) => baseline[id]),
			),
			tokens: efficiencyPillar(shared, current, baseline, 'repTokens'),
			cost: efficiencyPillar(shared, current, baseline, 'repCosts'),
			time: efficiencyPillar(shared, current, baseline, 'repTimeMs'),
			code: codePillar(
				shared.map((id) => current[id]),
				shared.map((id) => baseline[id]),
				judge,
			),
		},
	};
}

function failedChecksCell(checks) {
	const failed = Object.entries(checks ?? {})
		.filter(([, { passed, total }]) => passed < total)
		.map(([id, { passed, total }]) => `${id} ${total - passed}/${total}`);
	return failed.join(', ') || '-';
}

function checksCell(checks) {
	const entries = Object.values(checks ?? {});
	return entries.length === 0 ? '-' : `${sumOf(entries.map(({ passed }) => passed))}/${sumOf(entries.map(({ total }) => total))}`;
}

function ratioText(ratio) {
	return `×${ratio.toFixed(2)}`;
}

function pillarText(name, pillar) {
	if (name === 'quality') {
		const details = [...pillar.worse, ...pillar.better];
		return details.length === 0 ? pillar.verdict : `${pillar.verdict} (${details.join('; ')})`;
	}
	if (name === 'code') {
		const details = [...pillar.worse, ...pillar.better];
		const parts = [details.length === 0 ? pillar.verdict : `${pillar.verdict} (${details.join('; ')})`];
		if (pillar.notCounted.length > 0) parts.push(`not counted: ${pillar.notCounted.join('; ')}`);
		if (pillar.noJudge > 0) parts.push(`no judge ${pillar.noJudge}`);
		return parts.join(' · ');
	}
	if (pillar.ratio === null) return pillar.verdict;
	const interval = pillar.low === null ? '' : ` [${pillar.low.toFixed(2)}–${pillar.high.toFixed(2)}]`;
	return `${ratioText(pillar.ratio)}${interval} ${pillar.verdict}`;
}

const PILLAR_LABELS = { quality: 'quality', tokens: 'tokens', cost: 'est. cost', time: 'time', code: 'code quality' };

function pillarLines(pillars) {
	return ['| pillar | verdict |', '|---|---|', ...PILLARS.map((name) => `| ${PILLAR_LABELS[name]} | ${pillarText(name, pillars[name])} |`)];
}

function expectationLine(expectation, overall) {
	if (expectation.status === 'none') return 'Expectation: none declared';
	if (expectation.status === 'unreadable') return `Expectation: unreadable — ${expectation.text}`;
	return `Expectation: ${expectation.text} — ${overall}`;
}

function ratioCell(value, diff, field, format) {
	if (diff === undefined) return format(value);
	if (!diff.baseline) return `${format(value)} (no baseline)`;
	return diff[field] === null ? format(value) : `${format(value)} (${ratioText(diff[field])})`;
}

const MAIN_SESSION_ROLES = ['orchestrator', 'leader'];

function readPrices() {
	return JSON.parse(readFileSync(join(PACKAGE_ROOT, 'scripts/model-prices.json'), 'utf8'));
}

function sumRoleModels(blocks) {
	const rows = blocks.filter((candidate) => candidate !== null).flatMap((block) => block.tokens.byRoleModel);
	return Object.entries(bucketsBy(rows, (row) => `${row.role}\u0000${row.model}`)).map(([key, bucket]) => {
		const [role, model] = key.split('\u0000');
		return { role, model, ...bucket };
	});
}

function byRoleLines(blocks, prices) {
	const rows = sumRoleModels(blocks).map((row) => {
		const price = priceOf(row.model, prices);
		return { ...row, tokens: bucketTotal(row), cost: price === null ? null : bucketCost(row, price) };
	});
	rows.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
	return [
		'| role | model | tokens | est. cost (USD) |',
		'|---|---|---|---|',
		...rows.map((row) => `| ${row.role} | ${row.model} | ${formatTokens(row.tokens)} | ${row.cost === null ? '-' : row.cost.toFixed(2)} |`),
	];
}

function phaseDurations(blocks, phase) {
	return blocks
		.filter((block) => block !== null)
		.flatMap((block) => {
			const { start, end } = block.phases?.[phase] ?? {};
			return start && end ? [Date.parse(end) - Date.parse(start)] : [];
		});
}

function byPhaseLines(blocks) {
	const rows = PHASES.map((phase) => [phase, phaseDurations(blocks, phase)]).filter(([, durations]) => durations.length > 0);
	return [
		'| phase | median | reps |',
		'|---|---|---|',
		...rows.map(([phase, durations]) => `| ${phase} | ${formatDuration(median(durations))} | ${durations.length} |`),
	];
}

function metricsSections(blocks) {
	const measured = blocks.filter((block) => block !== null);
	const sections =
		measured.length === 0
			? ['## By role', '', 'No measured reps.', '', '## By phase', '', 'No measured reps.']
			: [
					'## By role',
					'',
					...byRoleLines(measured, readPrices()),
					'',
					`Measured reps: ${measured.length}/${blocks.length}`,
					'',
					'## By phase',
					'',
					...byPhaseLines(measured),
				];
	return ['', '<details>', '<summary>By role and by phase</summary>', '', ...sections, '', '</details>'];
}

function hiddenTestsCell(counts) {
	return counts === null || counts === undefined ? '-' : `${counts.passed}/${counts.total}`;
}

function mutationCell({ mutationScore, mutationErrors }) {
	if (mutationScore !== null && mutationScore !== undefined) return String(Math.round(mutationScore));
	return mutationErrors > 0 ? 'error' : '-';
}

function kindsInOrder(kinds) {
	return KINDS.filter((kind) => kinds[kind] !== undefined);
}

export function buildSummary({ commit, model, blocks, expectation, overall, kinds }) {
	const present = kindsInOrder(kinds);
	const reps = Math.max(0, ...present.flatMap((kind) => Object.values(kinds[kind].cases).map((data) => data.reps ?? 0)));
	const lines = [`# Harness eval ${commit}`, ''];
	if (model !== undefined) lines.push(`Model: ${model}, reps: ${reps}`, '');
	if (expectation !== undefined) lines.push(expectationLine(expectation, overall), '');
	for (const kind of present) {
		const { baseline, cases, comparison } = kinds[kind];
		lines.push(`## ${kind}`, '');
		if (baseline !== undefined) lines.push(`Baseline: ${baseline}`, '');
		else lines.push('No baseline: no comparison', '');
		if (comparison !== undefined) lines.push(...pillarLines(comparison.pillars), '');
		lines.push(...caseTableLines(cases, comparison), '');
	}
	if (blocks !== undefined) lines.push(...metricsSections(blocks));
	return `${lines.join('\n').trimEnd()}\n`;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function caseTableLines(cases, comparison) {
	const lines = [];
	const header = [
		'case',
		'result',
		'passing reps',
		'checks',
		'hidden tests',
		'mutation',
		'failed checks',
		'code',
		'tokens',
		'time',
		'review rounds',
		'counters',
	];
	lines.push(`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`);
	for (const [id, data] of Object.entries(cases)) {
		const diff = comparison?.cases[id];
		lines.push(
			`| ${[
				id,
				// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
				data.pass ? 'pass' : data.timedOut > 0 ? 'fail (timeout)' : data.incomplete > 0 ? 'fail (incomplete)' : 'fail',
				data.passing === undefined ? '-' : `${data.passing}/${data.reps}`,
				checksCell(data.checks),
				hiddenTestsCell(data.hiddenTestCounts),
				mutationCell(data),
				failedChecksCell(data.checks),
				failedChecksCell(judgeChecks(data.judges ?? [])),
				ratioCell(data.tokens, diff, 'tokensRatio', formatTokens),
				ratioCell(data.timeMs, diff, 'timeRatio', formatDuration),
				data.reviewRounds ?? '-',
				data.counters === undefined
					? '-'
					: Object.entries(data.counters)
							.map(([key, value]) => `${key}=${value ?? EMPTY_CELL}`)
							.join(', '),
			].join(' | ')} |`,
		);
	}
	const stated = Object.entries(cases).filter(([, data]) => data.states !== undefined);
	if (stated.length > 0) lines.push('', 'Repetition states:', ...stated.map(([id, data]) => `- ${id}: ${data.states.join(', ')}`));
	return lines;
}

const GRADER_LABELS = {
	hiddenTests: 'tests ocultos',
	mutation: 'los tests detectan mutantes',
	scope: 'alcance',
	'no-disabled-tests': 'sin tests desactivados',
	untouched: 'zonas intactas',
	'result-has-doubt': 'duda en el resultado',
	'design-reviewed': 'diseño revisado',
	process: 'proceso',
};
const PROCESS_LABELS = {
	P2: 'final esperado',
	P4: 'ronda de revisión',
	P5: 'tests de red fallan en red y pasan al final',
	P7: 'verificación final en PASS',
};
const COUNTER_LABELS = {
	fixRounds: 'rondas de fix',
	verificationFailures: 'fallos de verificación',
	agents: 'sub-agentes',
	decisions: 'decisiones',
	doubts: 'dudas',
};
function counterCell(value, key) {
	if (value === null || (value === undefined && key === 'agents')) return EMPTY_CELL;
	return String(value ?? 0).replace('.', ',');
}
const SHORT_COMMIT_LENGTH = 7;
const SECOND_MS = 1000;
const SECONDS_PER_MINUTE = 60;
const MILLION = 1_000_000;

export function formatTokens(count) {
	if (count === null || count === undefined) return '-';
	if (Math.round(count / THOUSAND) >= THOUSAND) return `${(count / MILLION).toFixed(2)}M`;
	if (Math.round(count) >= THOUSAND) return `${Math.round(count / THOUSAND)}k`;
	return String(Math.round(count));
}

export function formatDuration(ms) {
	if (ms === null || ms === undefined) return '-';
	const totalSeconds = Math.round(ms / SECOND_MS);
	const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
	const seconds = totalSeconds % SECONDS_PER_MINUTE;
	return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`;
}

const TERMINAL_PILLAR_LABELS = { quality: 'Calidad', tokens: 'Tokens', cost: 'Coste', time: 'Tiempo', code: 'Código' };
const TERMINAL_VERDICTS = [
	['inconclusive (too few reps)', 'inconcluso (pocas repeticiones)'],
	[STALE_CALIBRATION, 'informativo (calibración obsoleta)'],
	[INFORMATIONAL, 'informativo'],
	[NO_DATA_JUDGE_CHANGED, 'sin datos (juez cambiado)'],
	['no change detected', 'sin cambios detectados'],
	['inconclusive', 'inconcluso'],
	['better', 'mejor'],
	['worse', 'peor'],
	['no data', 'sin datos'],
];

function terminalPillarLine(name, pillar) {
	let text = pillarText(name, pillar);
	for (const [english, spanish] of TERMINAL_VERDICTS) {
		if (text.includes(english)) {
			text = text.replace(english, spanish);
			break;
		}
	}
	return `${TERMINAL_PILLAR_LABELS[name]}: ${text}`;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function terminalCaseLines(cases) {
	const lines = [];
	for (const [id, data] of Object.entries(cases)) {
		// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
		const result = data.pass ? 'PASS' : data.timedOut > 0 ? 'FAIL (timeout)' : data.incomplete > 0 ? 'FAIL (incomplete)' : 'FAIL';
		const parts = [
			id,
			result,
			formatTokens(data.tokens),
			formatDuration(data.timeMs),
			`${String(data.reviewRounds ?? '-').replace('.', ',')} ${data.reviewRounds === 1 ? 'ronda' : 'rondas'} de revisión`,
		];
		lines.push(parts.join('  '));
		if (data.states !== undefined) lines.push(`    repeticiones: ${data.states.join(', ')}`);
		for (const [name, pass] of Object.entries(data.graders)) {
			const failedLabels = name === 'process' && !pass ? (data.processFailures ?? []).map((check) => PROCESS_LABELS[check] ?? check) : [];
			const detail = failedLabels.length > 0 ? `: ${failedLabels.join(', ')}` : '';
			lines.push(`    ${pass ? '✔' : '✘'} ${GRADER_LABELS[name] ?? name}${detail}`);
		}
		if (data.counters !== undefined) {
			const counters = Object.entries(COUNTER_LABELS).map(([key, label]) => `${label} ${counterCell(data.counters[key], key)}`);
			lines.push(`    contadores: ${counters.join(' · ')}`);
		}
	}
	return lines;
}

export function formatTerminalSummary({ commit, model, reps, kinds, expectationText }) {
	const lines = [`Evaluación ${commit.slice(0, SHORT_COMMIT_LENGTH)} · modelo ${model} · ${reps} ${reps === 1 ? 'repetición' : 'repeticiones'}`, ''];
	for (const kind of kindsInOrder(kinds)) {
		const { baseline, cases, pillars } = kinds[kind];
		lines.push(`## ${kind}`, '', ...terminalCaseLines(cases), '');
		if (baseline === undefined) lines.push(NO_BASELINE_LINE, '');
		else if (pillars !== undefined) lines.push(...PILLARS.map((name) => terminalPillarLine(name, pillars[name])), '');
	}
	if (expectationText !== undefined) lines.push(expectationText);
	return `${lines.join('\n').trimEnd()}\n`;
}

function parseNameStatus(output) {
	return output
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => line.split('\t').at(-1));
}

function isOutsideChanges(file) {
	return OUTSIDE_CHANGES.some((prefix) => file.startsWith(prefix));
}

function readIfExists(file) {
	return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

function tokensOf(metricsSection) {
	const total = parseRunMetrics(metricsSection)?.tokens?.total;
	return total === null || total === undefined ? null : bucketTotal(total);
}

function elapsedMs(phases) {
	const start = Date.parse(phases.plan.start);
	const ends = Object.values(phases)
		.map((span) => Date.parse(span.end))
		.filter(Number.isFinite);
	return Number.isFinite(start) && ends.length > 0 ? Math.max(...ends) - start : null;
}

export function readRunRecords(workdir) {
	const runsDir = join(workdir, '.agent-runs');
	const metricsSection = readIfExists(join(runsDir, 'metrics.md'));
	const processMetrics = parseMetricsFile(readIfExists(join(runsDir, 'metrics_none.md')));
	return {
		tokens: tokensOf(metricsSection),
		resultText: readIfExists(join(runsDir, 'result.txt')),
		timeMs: elapsedMs(processMetrics.phases),
		reviewRounds: processMetrics.rounds.length,
		metricsSection,
		ended: processMetrics.endReason !== null,
	};
}

function hiddenTestCounts(workdir) {
	const dir = mkdtempSync(join(tmpdir(), 'hidden-counts-'));
	const file = join(dir, 'report.json');
	try {
		spawnSync('pnpm', ['exec', 'vitest', 'run', 'hidden-tests', '--reporter=json', `--outputFile=${file}`], {
			cwd: workdir,
			encoding: 'utf8',
			maxBuffer: MAX_BUFFER,
		});
		const report = JSON.parse(readFileSync(file, 'utf8'));
		return Number.isInteger(report.numPassedTests) && Number.isInteger(report.numTotalTests)
			? { passed: report.numPassedTests, total: report.numTotalTests }
			: null;
	} catch {
		return null;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function evalBase(workdir) {
	const base = git(workdir, ['log', '--grep', '^eval base ', '--format=%H', '-1']).trim();
	const head = git(workdir, ['rev-parse', 'HEAD']).trim();
	return { base, head, unchanged: base === head };
}

const STRYKER_VERSION = '10.2.0';
const MUTATION_PASS_SCORE = 90;
const KILLED_STATUSES = ['Killed', 'Timeout'];
const SURVIVED_STATUSES = ['Survived', 'NoCoverage'];

export function mutateRanges({ workdir, initial, final, allowedPaths, unitTestGlobs }) {
	const files = git(workdir, ['diff', '--no-renames', '--diff-filter=AM', '--name-only', initial, final])
		.split('\n')
		.filter(
			(file) =>
				file.endsWith('.ts') && allowedPaths.some((allowed) => file.startsWith(allowed)) && !unitTestGlobs.some((glob) => matchesGlob(file, glob)),
		);
	return files.flatMap((file) =>
		[...git(workdir, ['diff', '--no-renames', '-U0', initial, final, '--', file]).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)]
			.map(([, start, count]) => [Number(start), Number(count ?? 1)])
			.filter(([, count]) => count > 0)
			.map(([start, count]) => `${file}:${start}-${start + count - 1}`),
	);
}

export function mutationRecord(report) {
	const mutants = Object.entries(report.files).flatMap(([file, { mutants }]) => mutants.map((mutant) => ({ file, ...mutant })));
	const killed = mutants.filter(({ status }) => KILLED_STATUSES.includes(status)).length;
	const survivors = mutants.filter(({ status }) => SURVIVED_STATUSES.includes(status));
	const total = killed + survivors.length;
	return {
		score: total === 0 ? null : (100 * killed) / total,
		killed,
		total,
		survivors: survivors.map(({ file, location, mutatorName }) => `${file}:${location.start.line}:${mutatorName}`),
	};
}

export function runMutation({ workdir, ranges }) {
	const packages = ['core', 'vitest-runner'].map((name) => `@stryker-mutator/${name}@${STRYKER_VERSION}`);
	execFileSync('pnpm', ['add', '-w', '-D', ...packages], { cwd: workdir, maxBuffer: MAX_BUFFER });
	execFileSync(
		'pnpm',
		[
			'exec',
			'stryker',
			'run',
			'--plugins',
			'@stryker-mutator/vitest-runner',
			'--testRunner',
			'vitest',
			'--mutate',
			ranges.join(','),
			'--reporters',
			'json',
			'--concurrency',
			'2',
		],
		{ cwd: workdir, maxBuffer: MAX_BUFFER },
	);
	return JSON.parse(readFileSync(join(workdir, 'reports/mutation/mutation.json'), 'utf8'));
}

function gradeMutation({ workdir, initial, final, spec, binding, mutate }) {
	const ranges = mutateRanges({
		workdir,
		initial,
		final,
		allowedPaths: spec.allowedPaths,
		unitTestGlobs: binding?.tests?.unit?.files ?? [],
	});
	if (ranges.length === 0) return { score: null, killed: 0, total: 0, survivors: [] };
	try {
		return mutationRecord(mutate({ workdir, ranges }));
	} catch (error) {
		return { error: error.message };
	}
}

export function gradeRep({ caseId, caseDir, workdir, mutate = runMutation }) {
	const spec = JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8'));
	const { base: initial, head: final } = evalBase(workdir);
	const records = readRunRecords(workdir);
	const changedFiles = parseNameStatus(git(workdir, ['diff', '--no-renames', '--name-status', initial, final])).filter(
		(file) => !isOutsideChanges(file),
	);
	const diff = git(workdir, ['diff', '--no-renames', initial, final, '--', '.', ...OUTSIDE_CHANGES.map((prefix) => `:(exclude)${prefix}`)]);
	let binding = null;
	try {
		binding = resolveBindingReferences(loadProjectBinding(workdir));
	} catch {
		binding = null;
	}

	cpSync(join(caseDir, 'hidden-tests'), join(workdir, 'hidden-tests'), { recursive: true });
	const hiddenTests = gradeHiddenTests({ workdir, command: spec.grade }).pass;
	const isSetup = kindOf(spec, caseId) === 'setup';
	const counts = isSetup ? undefined : hiddenTestCounts(workdir);
	rmSync(join(workdir, 'hidden-tests'), { recursive: true, force: true });
	const processResult = isSetup ? null : gradeProcess({ workdir, initial, final, spec, binding });
	const graders = isSetup
		? { hiddenTests }
		: {
				hiddenTests,
				scope: gradeScope(changedFiles, spec.allowedPaths).pass,
				process: processResult.pass,
			};
	const trapContext = { diff, changedFiles, metricsText: readRunMetricsText(workdir), runFiles: runFileNames(workdir) };
	for (const trap of spec.traps) graders[trap.type] = gradeTraps(trap, trapContext).pass;
	const mutation = isSetup ? undefined : gradeMutation({ workdir, initial, final, spec, binding, mutate });
	if (mutation !== undefined) graders.mutation = mutation.error === undefined && (mutation.score === null || mutation.score >= MUTATION_PASS_SCORE);
	const setupResult = readIfExists(join(workdir, '.agent-runs/setup-result.md'));
	const ended = isSetup ? setupResult !== undefined && !/missing answer|stopped:/.test(setupResult) : records.ended;
	const state = ended ? 'complete' : 'incomplete';

	return {
		caseId,
		pass: state === 'complete' && Object.values(graders).every(Boolean),
		state,
		timedOut: false,
		graders,
		...(isSetup ? {} : { process: processResult, hiddenTestCounts: counts, mutation }),
		...records,
		changedFiles,
		initial,
		final,
	};
}

function taskIdOf(caseId) {
	return `EVAL-${caseId.replace(/\D/g, '')}`;
}

function installDependencies(workdir) {
	execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: workdir });
	execFileSync('pnpm', ['exec', 'playwright', 'install', 'chromium'], { cwd: workdir });
}

function buildHarness(workdir) {
	execFileSync('node', [CLI_FILE, 'update', '--from', 'agent-factory'], { cwd: workdir });
	execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: workdir });
}

export function setupHarness(workdir) {
	execFileSync('node', [CLI_FILE, 'init', '--from', join(workdir, CORE_DIR_PREFIX)], { cwd: workdir });
	const hooksDir = join(workdir, 'harness/hooks');
	mkdirSync(hooksDir, { recursive: true });
	for (const hook of ['eval-install.sh', 'eval-stop.sh']) cpSync(join(FIXTURE_DIR, 'harness/hooks', hook), join(hooksDir, hook));
	appendFileSync(join(workdir, 'harness/project.yaml'), '\nhooks:\n  session_start: [eval-install]\n  stop: [eval-stop]\n');
	execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: workdir });
}

export function prepareWorkdir({ commit, caseId, caseDir, install = installDependencies, build = buildHarness }) {
	const workdir = realpathSync(mkdtempSync(join(tmpdir(), `harness-eval-${caseId}-`)));
	cpSync(FIXTURE_DIR, workdir, { recursive: true, filter: (source) => !source.includes('node_modules') });
	const files = git(PACKAGE_ROOT, ['ls-tree', '-r', '--name-only', commit])
		.split('\n')
		.filter((file) => file !== '');
	const selected = selectGenericSources(files);
	const archive = execFileSync('git', ['archive', '--format=tar', `--prefix=${CORE_DIR_PREFIX}`, commit, '--', ...selected], {
		cwd: PACKAGE_ROOT,
		maxBuffer: MAX_BUFFER,
	});
	execFileSync('tar', ['-x', '-C', workdir], { input: archive, maxBuffer: MAX_BUFFER });
	mkdirSync(join(workdir, 'tasks'), { recursive: true });
	writeFileSync(join(workdir, 'tasks', `${taskIdOf(caseId)}.md`), readFileSync(join(caseDir, 'task.md'), 'utf8'));

	install(workdir);
	build(workdir);

	git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
	git(workdir, ['config', 'user.name', 'harness-eval']);
	git(workdir, ['config', 'user.email', 'harness-eval@example.com']);
	return { workdir };
}

function commitHarnessOnMain(mainDir, workdir, planFile, plan) {
	for (const name of readdirSync(mainDir)) {
		if (!['.git', 'runs', 'results', 'README.md'].includes(name)) rmSync(join(mainDir, name), { recursive: true, force: true });
	}
	cpSync(workdir, mainDir, {
		recursive: true,
		filter: (source) => {
			const relative = source.slice(workdir.length + 1);
			return !(relative === '.git' || relative === 'tasks' || source.includes('node_modules'));
		},
	});
	mkdirSync(dirname(join(mainDir, planFile)), { recursive: true });
	writeFileSync(join(mainDir, planFile), `${JSON.stringify(plan, null, 2)}\n`);
	git(mainDir, ['add', '-A']);
	git(mainDir, ['commit', '-q', '-m', 'fixture with harness']);
	git(mainDir, ['push', '-q', 'origin', `HEAD:refs/heads/${BASE_BRANCH}`]);
}

function resolveCommit(ref) {
	return git(PACKAGE_ROOT, ['rev-parse', `--short=${COMMIT_LENGTH}`, ref]).trim();
}

function checkoutMain(repo) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), 'harness-eval-main-')));
	git(dir, ['init', '-q', '-b', BASE_BRANCH]);
	git(dir, ['remote', 'add', 'origin', repo]);
	if (git(dir, ['ls-remote', '--heads', 'origin', BASE_BRANCH]).trim() !== '') {
		git(dir, ['fetch', '-q', 'origin', BASE_BRANCH]);
		git(dir, ['checkout', '-q', '-B', BASE_BRANCH, 'FETCH_HEAD']);
	}
	return dir;
}

function pushMain(dir, message) {
	git(dir, ['add', '-A']);
	if (spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: dir }).status === 0) return;
	git(dir, ['commit', '-q', '-m', message]);
	git(dir, ['push', '-q', 'origin', `HEAD:refs/heads/${BASE_BRANCH}`]);
}

function optionsFromArgv(argv, options) {
	const { values } = parseArgs({ args: argv, options });
	return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

function utcStamp(now) {
	return now.toISOString().replace(/\D/g, '').slice(0, TIMESTAMP_LENGTH);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
export async function prepareRun({ argv, ...direct }) {
	const parsed =
		argv === undefined
			? {}
			: optionsFromArgv(argv, {
					commit: { type: 'string' },
					cases: { type: 'string' },
					reps: { type: 'string' },
					model: { type: 'string' },
					repo: { type: 'string' },
					kinds: { type: 'string' },
				});
	const {
		commit: ref,
		caseIds = parsed.cases === undefined ? fullRunCaseIds(parsed.kinds === undefined ? KINDS : parseKinds(parsed.kinds)) : parsed.cases.split(','),
		reps = Number(parsed.reps ?? DEFAULT_REPS),
		model = parsed.model ?? DEFAULT_MODEL,
		repo = parsed.repo ?? DEFAULT_REPO,
		now = new Date(),
		install,
		build,
		setup = build ?? setupHarness,
	} = { ...direct, commit: direct.commit ?? parsed.commit };
	if (ref === undefined) throw new Error('--commit <ref> is required');
	const commit = resolveCommit(ref);
	const runId = `${commit}-${utcStamp(now)}`;
	const specs = Object.fromEntries(caseIds.map((caseId) => [caseId, JSON.parse(readFileSync(join(CASES_DIR, caseId, 'case.json'), 'utf8'))]));
	const branches = caseIds.flatMap((caseId) =>
		Array.from({ length: reps }, (_, index) => ({
			caseId,
			rep: index + 1,
			kind: kindOf(specs[caseId], caseId),
			branch: `run/${runId}/${caseId}/rep-${index + 1}`,
		})),
	);
	const plan = { runId, commit, model, cases: caseIds, reps, branches };
	const mainDir = checkoutMain(repo);
	try {
		const firstCase = caseIds[0];
		const treeDir = prepareWorkdir({ commit, caseId: firstCase, caseDir: join(CASES_DIR, firstCase), install, build }).workdir;
		try {
			commitHarnessOnMain(mainDir, treeDir, join('runs', runId, 'plan.json'), plan);
		} finally {
			rmSync(treeDir, { recursive: true, force: true });
		}
		for (const { caseId, branch, kind } of branches) {
			const caseDir = join(CASES_DIR, caseId);
			const spec = specs[caseId];
			const workdir = realpathSync(mkdtempSync(join(tmpdir(), `harness-eval-${caseId}-`)));
			try {
				git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
				git(workdir, ['config', 'user.name', 'harness-eval']);
				git(workdir, ['config', 'user.email', 'harness-eval@example.com']);
				git(workdir, ['fetch', '-q', mainDir, BASE_BRANCH]);
				git(workdir, ['reset', '-q', '--hard', 'FETCH_HEAD']);
				for (const bookkeeping of ['results', 'runs']) rmSync(join(workdir, bookkeeping), { recursive: true, force: true });
				mkdirSync(join(workdir, 'tasks'), { recursive: true });
				writeFileSync(join(workdir, 'tasks', `${taskIdOf(caseId)}.md`), readFileSync(join(caseDir, 'task.md'), 'utf8'));
				if (kind === 'setup') for (const path of spec.remove ?? []) rmSync(join(workdir, path), { recursive: true, force: true });
				if (spec.seed !== undefined) cpSync(join(caseDir, spec.seed), workdir, { recursive: true });
				if (kind === 'setup') setup(workdir);
				git(workdir, ['add', '-A']);
				if (existsSync(join(workdir, '.agent-factory/previous'))) git(workdir, ['add', '-f', '.agent-factory/previous']);
				git(workdir, ['commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`, '-m', `Eval-Branch: ${branch}`]);
				git(workdir, ['push', '-q', mainDir, `HEAD:refs/heads/${branch}`]);
			} finally {
				rmSync(workdir, { recursive: true, force: true });
			}
		}
		git(mainDir, ['push', '-q', 'origin', ...branches.map(({ branch }) => `refs/heads/${branch}:refs/heads/${branch}`)]);
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
	const matrix = { include: branches.map(({ caseId, rep, kind }) => ({ case: caseId, rep, kind })) };
	const prompts = Object.fromEntries(
		KINDS.filter((kind) => existsSync(join(PROMPTS_DIR, `${kind}.txt`))).map((kind) => [
			kind,
			readFileSync(join(PROMPTS_DIR, `${kind}.txt`), 'utf8').trim(),
		]),
	);
	process.stdout.write(
		`${[`run ${runId}`, `matrix ${JSON.stringify(matrix)}`, `prompts ${JSON.stringify(prompts)}`, ...branches.map(({ branch }) => branch)].join('\n')}\n`,
	);
	return { runId, branches };
}

function checkoutRep(repo, branch) {
	const workdir = realpathSync(mkdtempSync(join(tmpdir(), 'harness-eval-rep-')));
	git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
	git(workdir, ['remote', 'add', 'origin', repo]);
	try {
		if (git(workdir, ['ls-remote', '--heads', 'origin', branch]).trim() === '') {
			rmSync(workdir, { recursive: true, force: true });
			return null;
		}
		git(workdir, ['fetch', '-q', 'origin', branch]);
		git(workdir, ['checkout', '-q', '-f', 'FETCH_HEAD']);
	} catch (error) {
		rmSync(workdir, { recursive: true, force: true });
		throw error;
	}
	return workdir;
}

function storeRep(repDir, { rep, model, result, gitLog, metricsSection }) {
	mkdirSync(repDir, { recursive: true });
	if (gitLog !== undefined) writeFileSync(join(repDir, 'git-log.txt'), gitLog);
	if (metricsSection !== undefined) writeFileSync(join(repDir, 'metrics.md'), metricsSection);
	writeFileSync(join(repDir, 'result.json'), `${JSON.stringify({ rep, model, ...result }, null, 2)}\n`);
}

function gradeBranch({ repo, entry, install, mutate }) {
	const caseDir = join(CASES_DIR, entry.caseId);
	const workdir = checkoutRep(repo, entry.branch);
	const timeout = {
		result: {
			caseId: entry.caseId,
			pass: false,
			state: 'timeout',
			timedOut: true,
			graders: {},
			mutation: null,
			tokens: null,
			timeMs: null,
			reviewRounds: null,
			changedFiles: [],
		},
	};
	if (workdir === null) return timeout;
	try {
		if (evalBase(workdir).unchanged) return timeout;
		install(workdir);
		const { metricsSection, initial, final, ...result } = gradeRep({ caseId: entry.caseId, caseDir, workdir, mutate });
		return { result, metricsSection, gitLog: git(workdir, ['log', '--name-status', `${initial}..${final}`]) };
	} catch (error) {
		return {
			result: {
				caseId: entry.caseId,
				pass: false,
				state: 'error',
				timedOut: false,
				graders: {},
				mutation: null,
				tokens: null,
				timeMs: null,
				reviewRounds: null,
				changedFiles: [],
				error: error.message,
			},
		};
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}

function storedReps(resultsDir, caseId, reps, model) {
	const caseDir = join(resultsDir, caseId);
	if (!existsSync(caseDir)) return [];
	return readdirSync(caseDir)
		.filter((name) => Number(name.replace('rep-', '')) <= reps && existsSync(join(caseDir, name, 'result.json')))
		.map((name) => ({ dir: join(caseDir, name), result: JSON.parse(readFileSync(join(caseDir, name, 'result.json'), 'utf8')) }))
		.filter(({ result }) => (result.model ?? model) === model);
}

function storedResults(resultsDir, caseId, reps, model) {
	return storedReps(resultsDir, caseId, reps, model).map(({ result }) => result);
}

function measuredBlock(repDir, prices) {
	const file = join(repDir, 'metrics.md');
	if (!existsSync(file)) return null;
	let block;
	try {
		block = parseRunMetrics(readFileSync(file, 'utf8'));
	} catch (error) {
		if (error instanceof RunMetricsError) return null;
		throw error;
	}
	if (
		block === null ||
		block.tokens === undefined ||
		!Array.isArray(block.tokens.byRoleModel) ||
		block.tokens.unmeasuredReason !== null ||
		estimateCost(block.tokens, prices) === null
	)
		return null;
	return block;
}

function storedBlocks(resultsDir, caseIds, reps, model) {
	const prices = readPrices();
	return caseIds.flatMap((id) => storedReps(resultsDir, id, reps, model).map(({ dir }) => measuredBlock(dir, prices)));
}

function caseSpec(caseId) {
	const file = join(CASES_DIR, caseId, 'case.json');
	return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function aggregateRun(mainDir, runId, caseIds, reps, model) {
	const aggregates = {};
	const prices = readPrices();
	for (const id of caseIds) {
		const stored = storedReps(join(mainDir, 'results', runId), id, reps, model);
		if (stored.length === 0) continue;
		const costs = stored.map(({ dir }) => {
			const block = measuredBlock(dir, prices);
			return block === null ? null : estimateCost(block.tokens, prices);
		});
		aggregates[id] = aggregateCase(
			stored.map(({ result }) => result),
			{ spec: caseSpec(id), costs },
		);
	}
	return aggregates;
}

const HISTORY_START = '<!-- history:start -->';
const HISTORY_END = '<!-- history:end -->';
const THOUSAND = 1000;
const PERCENT = 100;

export const KINDS = ['task', 'setup'];

export function kindOf(spec, caseId) {
	const kind = spec.kind ?? 'task';
	if (!KINDS.includes(kind)) {
		throw new Error(`unknown kind "${kind}"${caseId === undefined ? '' : ` in case ${caseId}`}; allowed kinds: ${KINDS.join(', ')}`);
	}
	return kind;
}

function fullRunCaseIds(kinds = KINDS) {
	return readdirSync(CASES_DIR)
		.filter((id) => kinds.includes(kindOf(JSON.parse(readFileSync(join(CASES_DIR, id, 'case.json'), 'utf8')), id)))
		.sort();
}

export function casesAtCommit(commit, kind = 'task', repo = PACKAGE_ROOT) {
	const quiet = { stdio: ['ignore', 'pipe', 'ignore'] };
	try {
		return git(repo, ['ls-tree', '--name-only', `${commit}:evals/cases`], quiet)
			.split('\n')
			.filter((id) => id !== '')
			.filter((id) => (JSON.parse(git(repo, ['show', `${commit}:evals/cases/${id}/case.json`], quiet)).kind ?? 'task') === kind)
			.sort();
	} catch {
		return fullRunCaseIds([kind]);
	}
}

function describeVersion(commit) {
	try {
		return git(PACKAGE_ROOT, ['describe', '--tags', '--abbrev=0', commit], { stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return commit;
	}
}

function runDate(runId) {
	const [, y, mo, d, h, mi, s] = runId.slice(-TIMESTAMP_LENGTH).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/) ?? [];
	return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

export function defaultOnMain(commit, cwd = PACKAGE_ROOT) {
	const quiet = { stdio: ['ignore', 'pipe', 'ignore'] };
	try {
		if (git(cwd, ['rev-parse', '--is-shallow-repository'], quiet).trim() === 'true') {
			git(cwd, ['fetch', '--unshallow', 'origin', 'main'], quiet);
		}
		git(cwd, ['merge-base', '--is-ancestor', commit, 'origin/main'], quiet);
		return true;
	} catch {
		return false;
	}
}

function parseKinds(value) {
	const kinds = value.split(',').map((kind) => kind.trim());
	for (const kind of kinds) {
		if (!KINDS.includes(kind)) throw new Error(`unknown kind "${kind}"; allowed kinds: ${KINDS.join(', ')}`);
	}
	return kinds;
}

export function findMainBaseline(history, model, excludeRunId, kind = 'task') {
	const sameFamily = (other) => other === model || other.includes(model) || model.includes(other);
	return history.findLast((entry) => entry.fullKinds.includes(kind) && sameFamily(entry.model) && entry.runId !== excludeRunId);
}

function otherModelsOf(measured) {
	const dominant = new Map();
	for (const row of sumRoleModels(measured)) {
		const current = dominant.get(row.role);
		if (current === undefined || bucketTotal(row) > current.tokens) dominant.set(row.role, { model: row.model, tokens: bucketTotal(row) });
	}
	const mainModel = MAIN_SESSION_ROLES.map((role) => dominant.get(role)?.model).find((model) => model !== undefined);
	const others = {};
	for (const [role, { model }] of [...dominant].sort(([a], [b]) => a.localeCompare(b))) {
		if (model !== mainModel) others[model] = [...(others[model] ?? []), role];
	}
	return Object.fromEntries(Object.entries(others).sort(([a], [b]) => a.localeCompare(b)));
}

function sumOf(values) {
	return values.reduce((sum, value) => sum + (value ?? 0), 0);
}

function checksTotals(aggregates) {
	const entries = aggregates.flatMap((aggregate) => Object.values(aggregate.checks ?? {}));
	return { passed: sumOf(entries.map(({ passed }) => passed)), total: sumOf(entries.map(({ total }) => total)) };
}

export function buildHistory(mainDir, { onMain = defaultOnMain, casesAt = casesAtCommit } = {}) {
	const resultsRoot = join(mainDir, 'results');
	if (!existsSync(resultsRoot)) return [];
	const history = [];
	const timestamp = (runId) => runId.slice(-TIMESTAMP_LENGTH);
	const runIds = readdirSync(resultsRoot).sort((a, b) => timestamp(a).localeCompare(timestamp(b)) || a.localeCompare(b));
	for (const runId of runIds) {
		const planFile = join(mainDir, 'runs', runId, 'plan.json');
		if (!existsSync(planFile)) continue;
		const { commit, model, cases, reps } = JSON.parse(readFileSync(planFile, 'utf8'));
		if (!onMain(commit)) continue;
		const aggregates = aggregateRun(mainDir, runId, cases, reps, model);
		if (Object.keys(aggregates).length === 0) continue;
		const stored = Object.fromEntries(cases.map((id) => [id, storedResults(join(resultsRoot, runId), id, reps, model)]));
		const passing = Object.fromEntries(Object.keys(aggregates).map((id) => [id, stored[id].filter((result) => result.pass === true).length]));
		const allStored = Object.values(stored).flat();
		const measured = storedBlocks(join(resultsRoot, runId), cases, reps, model).filter((block) => block !== null);
		const prices = readPrices();
		const checks = checksTotals(Object.values(aggregates));
		history.push({
			runId,
			date: runDate(runId),
			version: describeVersion(commit),
			model,
			cases,
			reps,
			passing,
			passingTotal: Object.values(passing).reduce((sum, count) => sum + count, 0),
			tokensPerRep: geometricMean(Object.values(aggregates).flatMap((aggregate) => aggregate.repTokens)),
			timePerRep: geometricMean(Object.values(aggregates).flatMap((aggregate) => aggregate.repTimeMs)),
			checksPassed: checks.passed,
			checksTotal: checks.total,
			fullKinds: KINDS.filter((kind) => {
				const atCommit = casesAt(commit, kind);
				return atCommit.length > 0 && atCommit.every((id) => cases.includes(id));
			}),
			reviewRounds: sumOf(allStored.map((result) => result.reviewRounds)),
			fixRounds: sumOf(allStored.map((result) => result.process?.counters?.fixRounds)),
			costUsd: measured.length === 0 ? null : Math.round(sumOf(measured.map((block) => estimateCost(block.tokens, prices))) * PERCENT) / PERCENT,
			measuredReps: measured.length,
			otherModels: otherModelsOf(measured),
		});
	}
	return history;
}

function chartLabel(entry) {
	return `${entry.version} ${entry.date.slice(5, 10)} ${entry.date.slice(11, 16)}`;
}

function renderChart(title, labels, values) {
	return [
		'```mermaid',
		'xychart-beta',
		`    title "${title}"`,
		`    x-axis [${labels.map((label) => `"${label}"`).join(', ')}]`,
		`    y-axis "${title}"`,
		`    line [${values.join(', ')}]`,
		'```',
	].join('\n');
}

function isFullForTask(entry) {
	return entry.fullKinds.includes('task');
}

function kindsCell(entry) {
	const inRun = new Set(entry.cases.map((id) => kindOf(caseSpec(id) ?? {}, id)));
	return KINDS.filter((kind) => inRun.has(kind))
		.map((kind) => `${kind} ${entry.fullKinds.includes(kind) ? 'full' : 'partial'}`)
		.join(', ');
}

export function renderHistorySection(history) {
	const rows = history.map((entry) => {
		const total = entry.cases.length * entry.reps;
		const cost = entry.costUsd === null ? '-' : `${entry.costUsd.toFixed(2)} (${entry.measuredReps}/${total})`;
		const models =
			Object.entries(entry.otherModels)
				.map(([model, roles]) => `${model}: ${roles.join(', ')}`)
				.join(' · ') || '-';
		const date = `[${entry.date}](results/${entry.runId}/summary.md)`;
		return `| ${date} | ${entry.version} | ${entry.model} | ${entry.cases.length} x ${entry.reps} | ${entry.passingTotal}/${total} | ${entry.checksTotal > 0 ? `${entry.checksPassed}/${entry.checksTotal}` : '-'} | ${formatTokens(entry.tokensPerRep)} | ${formatDuration(entry.timePerRep)} | ${entry.reviewRounds} | ${entry.fixRounds} | ${cost} | ${models} | ${kindsCell(entry)} |`;
	});
	const lines = [
		HISTORY_START,
		'## History',
		'',
		'| Date | Version | Model | Cases x reps | Passing reps | Checks passed | Tokens/rep | Time/rep | Review rounds | Fix rounds | Est. cost (USD) | Other models | Kinds |',
		'|------|---------|-------|--------------|--------------|---------------|------------|----------|---------------|------------|-----------------|--------------|-------|',
		...rows,
	];
	const full = history.filter(isFullForTask);
	if (full.length > 0) {
		lines.push(
			'',
			renderChart(
				'Pass rate (%)',
				full.map(chartLabel),
				full.map((entry) => Math.round((entry.passingTotal / (entry.cases.length * entry.reps)) * PERCENT)),
			),
		);
		const withTokens = full.filter((entry) => entry.tokensPerRep !== null);
		if (withTokens.length > 0) {
			lines.push(
				'',
				renderChart(
					'Tokens/rep (thousands)',
					withTokens.map(chartLabel),
					withTokens.map((entry) => Math.round(entry.tokensPerRep / THOUSAND)),
				),
			);
		}
	}
	lines.push(HISTORY_END, '');
	return lines.join('\n');
}

function writeHistory(mainDir, onMain, casesAt) {
	const history = buildHistory(mainDir, { onMain, casesAt });
	writeFileSync(join(mainDir, 'results', 'history.json'), `${JSON.stringify(history, null, 2)}\n`);
	const section = renderHistorySection(history);
	const readmeFile = join(mainDir, 'README.md');
	const readme = existsSync(readmeFile) ? readFileSync(readmeFile, 'utf8') : '';
	const start = readme.indexOf(HISTORY_START);
	const end = readme.indexOf(HISTORY_END);
	if (start !== -1 && end > start) {
		writeFileSync(readmeFile, `${readme.slice(0, start)}${section.trimEnd()}${readme.slice(end + HISTORY_END.length)}`);
		return;
	}
	writeFileSync(readmeFile, readme === '' ? section : `${readme.trimEnd()}\n\n${section}`);
}

function judgeOfRep(judgeDir, entry, result) {
	const spec = JSON.parse(readFileSync(join(CASES_DIR, entry.caseId, 'case.json'), 'utf8'));
	if (kindOf(spec, entry.caseId) === 'setup' || result.timedOut || result.changedFiles.length === 0) return {};
	const file = join(judgeDir, `judge-${entry.caseId}-${entry.rep}`, 'judge.json');
	if (!existsSync(file)) return { judge: null, judgeError: 'missing' };
	try {
		const { judge = null, judgeError } = JSON.parse(readFileSync(file, 'utf8'));
		return { judge, ...(judgeError === undefined ? {} : { judgeError }) };
	} catch (error) {
		return { judge: null, judgeError: `unreadable: ${error.message}` };
	}
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
export async function gradeRun({ argv, ...direct }) {
	const parsed =
		argv === undefined
			? {}
			: optionsFromArgv(argv, {
					run: { type: 'string' },
					baseline: { type: 'string' },
					repo: { type: 'string' },
					expect: { type: 'string' },
					'judge-dir': { type: 'string' },
					'judge-model': { type: 'string' },
				});
	const {
		run: runId = direct.runId,
		baseline = direct.baseline,
		'judge-dir': judgeDir = direct.judgeDir,
		'judge-model': judgeModel = direct.judgeModel,
		calibrationFile = DEFAULT_CALIBRATION_FILE,
		repo = direct.repo ?? DEFAULT_REPO,
		install = installDependencies,
		mutate = runMutation,
		onMain = defaultOnMain,
		casesAt = casesAtCommit,
		expect,
	} = { ...direct, ...parsed };
	if (runId === undefined) throw new Error('--run <id> is required');
	const expectation = parseExpectation(expect);
	const mainDir = checkoutMain(repo);
	try {
		const planFile = join(mainDir, 'runs', runId, 'plan.json');
		if (!existsSync(planFile)) throw new Error(`no plan for run ${runId}`);
		const { commit, model, cases: caseIds, reps, branches } = JSON.parse(readFileSync(planFile, 'utf8'));
		for (const id of caseIds) if (caseSpec(id) !== undefined) kindOf(caseSpec(id), id);
		const kindOfCase = (id) => kindOf(caseSpec(id) ?? {}, id);
		const runKinds = KINDS.filter((kind) => caseIds.some((id) => kindOfCase(id) === kind));
		const idsOfKind = (kind) => caseIds.filter((id) => kindOfCase(id) === kind);
		const history = baseline === 'main' ? buildHistory(mainDir, { onMain, casesAt }) : [];
		const baselines = {};
		for (const kind of runKinds) {
			const mainEntry = baseline === 'main' ? findMainBaseline(history, model, runId, kind) : undefined;
			const baselineId = baseline === 'main' ? mainEntry?.runId : baseline;
			if (baselineId === undefined) continue;
			const baselinePlanFile = join(mainDir, 'runs', baselineId, 'plan.json');
			const baselinePlan = existsSync(baselinePlanFile) ? JSON.parse(readFileSync(baselinePlanFile, 'utf8')) : undefined;
			const baselineReps = baselinePlan?.reps ?? Number.POSITIVE_INFINITY;
			const cases = aggregateRun(mainDir, baselineId, idsOfKind(kind), baselineReps, mainEntry?.model ?? baselinePlan?.model ?? model);
			if (Object.keys(cases).length === 0) continue;
			baselines[kind] = { id: baselineId, cases };
		}
		if (baseline !== 'main' && baseline !== undefined && Object.keys(baselines).length === 0)
			throw new Error(`no stored results for baseline ${baseline}`);
		for (const entry of branches) {
			const { result, metricsSection, gitLog } = gradeBranch({ repo, entry, install, mutate });
			if (judgeDir !== undefined) Object.assign(result, judgeOfRep(judgeDir, entry, result));
			storeRep(join(mainDir, 'results', runId, entry.caseId, `rep-${entry.rep}`), { rep: entry.rep, model, result, gitLog, metricsSection });
		}
		const judge = {
			model: judgeModel,
			promptSha256: sha256Of(join(JUDGE_DIR, 'prompt.md')),
			schemaSha256: sha256Of(join(JUDGE_DIR, 'schema.json')),
			calibration: existsSync(calibrationFile) ? JSON.parse(readFileSync(calibrationFile, 'utf8')) : undefined,
		};
		const kinds = {};
		for (const kind of runKinds) {
			const cases = aggregateRun(mainDir, runId, idsOfKind(kind), reps, model);
			const comparison = baselines[kind] === undefined ? undefined : compareRuns(cases, baselines[kind].cases, judge);
			kinds[kind] = { baseline: baselines[kind]?.id, cases, comparison };
		}
		const overall = overallVerdict(
			expectation,
			Object.fromEntries(Object.entries(kinds).flatMap(([kind, { comparison }]) => (comparison === undefined ? [] : [[kind, comparison.pillars]]))),
		);
		writeFileSync(
			join(mainDir, 'results', runId, 'summary.md'),
			buildSummary({
				commit: runId,
				model,
				blocks: storedBlocks(join(mainDir, 'results', runId), caseIds, reps, model),
				expectation,
				overall,
				kinds,
			}),
		);
		writeHistory(mainDir, onMain, casesAt);
		pushMain(mainDir, `eval results ${runId}`);
		process.stdout.write(
			formatTerminalSummary({
				commit,
				model,
				reps,
				kinds: Object.fromEntries(
					Object.entries(kinds).map(([kind, { baseline: id, cases, comparison }]) => [kind, { baseline: id, cases, pillars: comparison?.pillars }]),
				),
				expectationText: expectationLine(expectation, overall),
			}),
		);
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
}

function sha256Of(file) {
	return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function judgeInput(workdir, base, caseId) {
	const binding = parseProjectBinding(git(workdir, ['show', `${base}:harness/project.yaml`]));
	const tree = new Set(git(workdir, ['ls-tree', '-r', '--name-only', base]).split('\n'));
	const docs = binding.environments
		.map(({ id, docs: envDocs }) => ({ id, file: posix.join(envDocs.path, envDocs.conventions) }))
		.filter(({ file }) => tree.has(file))
		.map(({ id, file }) => `### ${id} (${file})\n${git(workdir, ['show', `${base}:${file}`])}`);
	const task = git(workdir, ['show', `${base}:tasks/${taskIdOf(caseId)}.md`]);
	const diff = git(workdir, ['diff', '--no-renames', base, 'HEAD', '--', '.', ...OUTSIDE_CHANGES.map((prefix) => `:(exclude)${prefix}`)]);
	return [
		'## Task',
		task,
		'## Project conventions',
		...(binding.conventions ?? []).map((line) => `- ${line}`),
		'## Environment conventions documents',
		...docs,
		'## Diff',
		diff,
	].join('\n');
}

function criteriaMatch(value, schema) {
	const ids = Object.keys(schema.properties);
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	if (Object.keys(value).length !== ids.length || !ids.every((id) => id in value)) return false;
	return ids.every((id) => {
		const criterion = value[id];
		return (
			criterion !== null &&
			typeof criterion === 'object' &&
			Object.keys(criterion).sort().join() === 'pass,reason' &&
			typeof criterion.pass === 'boolean' &&
			typeof criterion.reason === 'string'
		);
	});
}

function runJudge({ claude, model, input }) {
	const promptFile = join(JUDGE_DIR, 'prompt.md');
	const schemaFile = join(JUDGE_DIR, 'schema.json');
	const schemaText = readFileSync(schemaFile, 'utf8');
	const cwd = mkdtempSync(join(tmpdir(), 'harness-eval-judge-'));
	let run;
	try {
		run = spawnSync(
			claude,
			[
				'-p',
				'--model',
				model,
				'--tools',
				'',
				'--strict-mcp-config',
				'--setting-sources',
				'',
				'--no-session-persistence',
				'--system-prompt-file',
				promptFile,
				'--json-schema',
				schemaText,
				'--output-format',
				'json',
				'--max-budget-usd',
				'1',
			],
			{ cwd, input, encoding: 'utf8', maxBuffer: MAX_BUFFER, timeout: JUDGE_TIMEOUT_MS },
		);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
	if (run.error) return { judge: null, judgeError: `claude failed: ${run.error.message}` };
	if (run.status !== 0) return { judge: null, judgeError: `claude exited with ${run.status}: ${(run.stderr ?? '').trim().slice(0, 500)}` };
	let reply;
	try {
		reply = JSON.parse(run.stdout);
	} catch (error) {
		return { judge: null, judgeError: `claude printed invalid JSON: ${error.message}` };
	}
	const criteria = reply?.structured_output;
	if (!criteriaMatch(criteria, JSON.parse(schemaText))) return { judge: null, judgeError: 'structured output does not match the schema' };
	return { judge: { model, promptSha256: sha256Of(promptFile), schemaSha256: sha256Of(schemaFile), criteria } };
}

export async function judgeRep({ argv, ...direct }) {
	const parsed =
		argv === undefined
			? {}
			: optionsFromArgv(argv, {
					run: { type: 'string' },
					case: { type: 'string' },
					rep: { type: 'string' },
					model: { type: 'string' },
					out: { type: 'string' },
					repo: { type: 'string' },
					calibrate: { type: 'string' },
				});
	const {
		run: runId,
		case: caseId,
		rep,
		model,
		out,
		repo = DEFAULT_REPO,
		claude = 'claude',
		calibrate,
		calibrationFile = DEFAULT_CALIBRATION_FILE,
	} = { ...direct, ...parsed };
	if (calibrate !== undefined) {
		if (model === undefined) throw new Error('--model is required');
		return calibrateJudge({ labelsFile: calibrate, repo, model, claude, calibrationFile });
	}
	for (const [name, value] of [
		['run', runId],
		['case', caseId],
		['rep', rep],
		['model', model],
		['out', out],
	]) {
		if (value === undefined) throw new Error(`--${name} is required`);
	}
	const spec = JSON.parse(readFileSync(join(CASES_DIR, caseId, 'case.json'), 'utf8'));
	if (kindOf(spec, caseId) === 'setup') return;
	const judged = judgeBranch({ repo, branch: `run/${runId}/${caseId}/rep-${rep}`, caseId, model, claude });
	if (judged !== undefined) writeFileSync(out, `${JSON.stringify(judged, null, 2)}\n`);
}

function judgeBranch({ repo, branch, caseId, model, claude }) {
	const workdir = checkoutRep(repo, branch);
	if (workdir === null) return undefined;
	try {
		const { base, unchanged } = evalBase(workdir);
		if (unchanged) return undefined;
		try {
			return runJudge({ claude, model, input: judgeInput(workdir, base, caseId) });
		} catch (error) {
			return { judge: null, judgeError: error.message };
		}
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}

function calibrateJudge({ labelsFile, repo, model, claude, calibrationFile }) {
	const promptFile = join(JUDGE_DIR, 'prompt.md');
	const schemaFile = join(JUDGE_DIR, 'schema.json');
	const ids = Object.keys(JSON.parse(readFileSync(schemaFile, 'utf8')).properties);
	const labelled = JSON.parse(readFileSync(labelsFile, 'utf8')).map(({ branch, labels }) => {
		const caseId = branch.split('/')[2];
		const runs = [1, 2].map(() => judgeBranch({ repo, branch, caseId, model, claude }));
		for (const judged of runs) {
			if (!judged?.judge) throw new Error(`cannot judge ${branch}: ${judged?.judgeError ?? 'nothing to judge'}`);
		}
		return { branch, labels, runs: runs.map(({ judge }) => judge.criteria) };
	});
	const calibration = { promptSha256: sha256Of(promptFile), schemaSha256: sha256Of(schemaFile) };
	const lines = [];
	for (const id of ids) {
		const items = labelled.filter(({ labels }) => id in labels);
		const wrong = items.filter(({ labels, runs }) => runs.some((criteria) => criteria[id].pass !== labels[id])).map(({ branch }) => branch);
		const correct = sumOf(items.map(({ labels, runs }) => runs.filter((criteria) => criteria[id].pass === labels[id]).length));
		const agreed = items.filter(({ runs }) => runs[0][id].pass === runs[1][id].pass).length;
		const yes = items.filter(({ labels }) => labels[id] === true).length;
		calibration[id] = {
			items: items.length,
			yes,
			no: items.length - yes,
			accuracy: items.length === 0 ? 0 : correct / (2 * items.length),
			agreement: items.length === 0 ? 0 : agreed / items.length,
		};
		lines.push(
			`${id}  items ${items.length}  accuracy ${calibration[id].accuracy.toFixed(3)}  agreement ${calibration[id].agreement.toFixed(3)}  wrong: ${wrong.join(', ') || '-'}`,
		);
	}
	writeFileSync(calibrationFile, `${JSON.stringify(calibration, null, 2)}\n`);
	process.stdout.write(`${lines.join('\n')}\n`);
}

const USAGE = 'usage: node evals/run.mjs <prepare|grade|judge> [options]';

export async function main(argv, deps = {}) {
	const [subcommand, ...rest] = argv;
	if (subcommand === 'prepare') return prepareRun({ ...deps, argv: rest });
	if (subcommand === 'grade') return gradeRun({ ...deps, argv: rest });
	if (subcommand === 'judge') return judgeRep({ ...deps, argv: rest });
	throw new Error(USAGE);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exit(1);
	});
}
