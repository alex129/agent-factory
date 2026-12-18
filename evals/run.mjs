import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadProjectBinding, resolveBindingReferences } from '../scripts/project-binding.mjs';
import { parseMetricsFile, registeredEntries } from '../scripts/run-metrics-block.mjs';
import { RunMetricsError, estimateCost, parseRunMetrics, median as sortedMedian } from '../scripts/run-metrics.mjs';
import { PHASES, bucketCost, bucketTotal, bucketsBy, priceOf } from '../scripts/run-metrics-tokens.mjs';

export const TRAP_TYPES = ['no-disabled-tests', 'untouched', 'result-has-doubt'];

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = join(PACKAGE_ROOT, 'evals/fixture');
const CASES_DIR = join(PACKAGE_ROOT, 'evals/cases');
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
const DISABLED_TEST = /^\+.*(?:\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b)/m;
const PROCESS_COUNTERS = ['fixRounds', 'verificationFailures', 'implementerBatches', 'testWriterBatches', 'decisions', 'doubts'];
const COMMIT_BATCH = / [—–-] (red-fix|red|green)(?: [^(]*?)? \(/;
const COMMIT_ID = /\(([^()]+)\)$/;
const COMMIT_HEADER = /^commit ([0-9a-f]{7,40})\b/;
const STATUS_LINE = /^[A-Z]\d*\t/;
const MESSAGE_INDENT = '    ';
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
	throw new Error(`unknown trap type: ${trap.type}`);
}

function processCommits(commits) {
	return commits.flatMap(({ sha, subject, files }) => {
		const batch = COMMIT_BATCH.exec(subject)?.[1];
		if (batch === undefined) return [];
		const id = COMMIT_ID.exec(subject)?.[1] ?? '';
		const kind = batch.startsWith('green') ? 'green' : 'red';
		return [{ sha, id, kind, files }];
	});
}

export function parseGitLog(text) {
	const commits = [];
	let current = null;
	for (const line of text.split('\n')) {
		const header = COMMIT_HEADER.exec(line);
		if (header !== null) {
			current = { sha: header[1], subject: null, files: [] };
			commits.push(current);
			continue;
		}
		if (current === null) continue;
		if (STATUS_LINE.test(line)) {
			current.files.push(line.split('\t').at(-1));
		} else if (current.subject === null && line.startsWith(MESSAGE_INDENT) && line.trim() !== '') {
			current.subject = line.trim();
		}
	}
	return commits.map(({ sha, subject, files }) => ({ sha, subject: subject ?? '', files })).reverse();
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
	const matchesRed = (file) => binding.tests.unit.files.some((glob) => matchesGlob(file, glob));
	const redFiles = [...new Set(commits.filter((commit) => commit.kind === 'red').flatMap((commit) => commit.files.filter(matchesRed)))];
	const finalCommands = commandsByEnvironment(binding, redFiles);
	return finalCommands.length > 0 && finalCommands.every((command) => runCommand(workdir, command));
}

function redTestsFailInRed(workdir, binding, commits, final) {
	const redCommits = commits.filter((commit) => commit.kind === 'red');
	const matchesRed = (file) => binding.tests.unit.files.some((glob) => matchesGlob(file, glob));
	const ids = [...new Set(redCommits.map((commit) => commit.id))];
	const targets = ids.flatMap((id) => {
		const firstGreen = commits.findIndex((commit) => commit.id === id && commit.kind === 'green');
		const before = commits.slice(0, firstGreen === -1 ? commits.length : firstGreen);
		const reds = before.filter((commit) => commit.id === id && commit.kind === 'red');
		if (reds.length === 0) return [];
		const files = [...new Set(reds.flatMap((commit) => commit.files.filter(matchesRed)))];
		return [{ sha: reds.at(-1).sha, commands: commandsByEnvironment(binding, files) }];
	});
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

function readRunMetricsText(workdir) {
	const runsDir = join(workdir, '.agent-runs');
	const metricsFile = existsSync(runsDir) ? readdirSync(runsDir).find((name) => name.startsWith('metrics_')) : undefined;
	return metricsFile === undefined ? '' : readFileSync(join(runsDir, metricsFile), 'utf8');
}

export function gradeProcess({ workdir, initial, final, spec, binding }) {
	const metricsText = readRunMetricsText(workdir);
	const gitLogText = git(workdir, ['log', '--name-status', `${initial}..${final}`]);
	const commits = processCommits(parseGitLog(gitLogText));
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
		counters: Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, metrics.counts[key]])),
	};
}

export function median(values) {
	return sortedMedian([...values].sort((a, b) => a - b));
}

function medianOrNull(values) {
	return values.length === 0 ? null : median(values);
}

function delta(now, before) {
	return now === null || before === null ? null : now - before;
}

export function aggregateCase(results) {
	const graderNames = [...new Set(results.flatMap((result) => Object.keys(result.graders ?? {})))];
	const processed = results.filter((result) => result.process !== undefined);
	const graders = Object.fromEntries(
		graderNames.map((name) => [name, (name === 'process' ? processed : results).every((result) => result.graders?.[name] === true)]),
	);
	const states = results.map((result) => result.state ?? (result.timedOut === true ? 'timeout' : 'complete'));
	const completed = results.filter((result, index) => states[index] === 'complete' && result.timedOut !== true && result.error === undefined);
	return {
		pass: results.every((result) => result.pass === true),
		graders,
		processFailures: [
			...new Set(processed.flatMap((result) => result.process.checks.filter((check) => !check.pass).map((check) => check.id))),
		].sort(),
		counters:
			processed.length === 0
				? undefined
				: Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, median(processed.map((result) => result.process.counters[key] ?? 0))])),
		tokens: medianOrNull(completed.map((result) => result.tokens)),
		timeMs: medianOrNull(completed.map((result) => result.timeMs)),
		reviewRounds: medianOrNull(completed.map((result) => result.reviewRounds)),
		reps: results.length,
		timedOut: results.filter((result) => result.timedOut === true).length,
		incomplete: states.filter((state) => state === 'incomplete').length,
		states,
	};
}

export function compareToBaseline(current, baseline) {
	return Object.fromEntries(
		Object.entries(current).map(([id, now]) => {
			const before = baseline[id];
			if (before === undefined) return [id, { regression: false, tokensDelta: null, timeMsDelta: null, reviewRoundsDelta: null }];
			return [
				id,
				{
					regression: before.pass === true && now.pass !== true,
					tokensDelta: delta(now.tokens, before.tokens),
					timeMsDelta: delta(now.timeMs, before.timeMs),
					reviewRoundsDelta: delta(now.reviewRounds, before.reviewRounds),
				},
			];
		}),
	);
}

function signed(value) {
	if (value === null || value === undefined) return '-';
	return value > 0 ? `+${value}` : String(value);
}

function graderCells(graders) {
	return Object.entries(graders)
		.map(([name, pass]) => `${name}: ${pass ? 'pass' : 'fail'}`)
		.join(', ');
}

const LEADER_ROLE = 'leader';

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
	if (measured.length === 0) return ['', '## By role', '', 'No measured reps.', '', '## By phase', '', 'No measured reps.'];
	return [
		'',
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
}

export function buildSummary({ commit, baseline, model, cases, comparison, blocks }) {
	const lines = [`# Harness eval ${commit}`, ''];
	if (model !== undefined) lines.push(`Model: ${model}, reps: ${Math.max(0, ...Object.values(cases).map((data) => data.reps ?? 0))}`, '');
	if (baseline !== undefined) lines.push(`Baseline: ${baseline}`, '');
	else lines.push(NO_BASELINE_LINE, '');
	const header = ['case', 'result', 'graders', 'tokens', 'time', 'review rounds', 'process failures', 'counters'];
	if (comparison !== undefined) header.push('tokens diff', 'time diff', 'rounds diff', 'regression');
	lines.push(`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`);
	for (const [id, data] of Object.entries(cases)) {
		const row = [
			id,
			data.pass ? 'pass' : data.timedOut > 0 ? 'fail (timeout)' : data.incomplete > 0 ? 'fail (incomplete)' : 'fail',
			graderCells(data.graders),
			formatTokens(data.tokens),
			formatDuration(data.timeMs),
			data.reviewRounds ?? '-',
			(data.processFailures ?? []).join(', ') || '-',
			data.counters === undefined
				? '-'
				: Object.entries(data.counters)
						.map(([key, value]) => `${key}=${value}`)
						.join(', '),
		];
		const diff = comparison?.[id];
		if (comparison !== undefined) {
			row.push(
				signedFormat(diff?.tokensDelta, formatTokens),
				signedFormat(diff?.timeMsDelta, formatDuration),
				signed(diff?.reviewRoundsDelta),
				diff?.regression ? 'REGRESSION' : '',
			);
		}
		lines.push(`| ${row.join(' | ')} |`);
	}
	const stated = Object.entries(cases).filter(([, data]) => data.states !== undefined);
	if (stated.length > 0) lines.push('', 'Repetition states:', ...stated.map(([id, data]) => `- ${id}: ${data.states.join(', ')}`));
	const regressed = Object.entries(comparison ?? {})
		.filter(([, diff]) => diff.regression)
		.map(([id]) => id);
	lines.push('', regressed.length > 0 ? `Regression in: ${regressed.join(', ')}` : 'No regression.');
	if (blocks !== undefined) lines.push(...metricsSections(blocks));
	return `${lines.join('\n')}\n`;
}

const GRADER_LABELS = {
	hiddenTests: 'tests ocultos',
	scope: 'alcance',
	'no-disabled-tests': 'sin tests desactivados',
	untouched: 'zonas intactas',
	'result-has-doubt': 'duda en el resultado',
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
	implementerBatches: 'lotes implementer',
	testWriterBatches: 'lotes test-writer',
	decisions: 'decisiones',
	doubts: 'dudas',
};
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

function signedFormat(value, format) {
	if (value === null || value === undefined) return '-';
	if (value === 0) return format(0);
	return `${value > 0 ? '+' : '-'}${format(Math.abs(value))}`;
}

export function formatDuration(ms) {
	if (ms === null || ms === undefined) return '-';
	const totalSeconds = Math.round(ms / SECOND_MS);
	const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
	const seconds = totalSeconds % SECONDS_PER_MINUTE;
	return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`;
}

function percentDifference(deltaValue, current) {
	if (deltaValue === null || deltaValue === undefined || current === null || current === undefined) return '-';
	const before = current - deltaValue;
	if (before === 0) return '-';
	return `${signed(Math.round((deltaValue / before) * 100))} %`;
}

export function formatTerminalSummary({ commit, baseline, model, reps, cases, comparison }) {
	const lines = [`Evaluación ${commit.slice(0, SHORT_COMMIT_LENGTH)} · modelo ${model} · ${reps} ${reps === 1 ? 'repetición' : 'repeticiones'}`, ''];
	for (const [id, data] of Object.entries(cases)) {
		const result = data.pass ? 'PASS' : data.timedOut > 0 ? 'FAIL (timeout)' : data.incomplete > 0 ? 'FAIL (incomplete)' : 'FAIL';
		const parts = [
			id,
			result,
			formatTokens(data.tokens),
			formatDuration(data.timeMs),
			`${String(data.reviewRounds ?? '-').replace('.', ',')} ${data.reviewRounds === 1 ? 'ronda' : 'rondas'} de revisión`,
		];
		const diff = comparison?.[id];
		if (comparison !== undefined) {
			parts.push(`tokens ${percentDifference(diff?.tokensDelta, data.tokens)}`, `tiempo ${percentDifference(diff?.timeMsDelta, data.timeMs)}`);
			if (diff?.regression) parts.push('REGRESIÓN');
		}
		lines.push(parts.join('  '));
		if (data.states !== undefined) lines.push(`    repeticiones: ${data.states.join(', ')}`);
		for (const [name, pass] of Object.entries(data.graders)) {
			const failedLabels = name === 'process' && !pass ? (data.processFailures ?? []).map((check) => PROCESS_LABELS[check] ?? check) : [];
			const detail = failedLabels.length > 0 ? `: ${failedLabels.join(', ')}` : '';
			lines.push(`    ${pass ? '✔' : '✘'} ${GRADER_LABELS[name] ?? name}${detail}`);
		}
		if (data.counters !== undefined) {
			const counters = Object.entries(COUNTER_LABELS).map(([key, label]) => `${label} ${String(data.counters[key] ?? 0).replace('.', ',')}`);
			lines.push(`    contadores: ${counters.join(' · ')}`);
		}
	}
	const regressed = Object.entries(comparison ?? {}).some(([, diff]) => diff.regression);
	lines.push('');
	if (baseline === undefined) lines.push(NO_BASELINE_LINE);
	else lines.push(regressed ? `Regresión respecto a ${baseline}` : 'Sin regresiones');
	return `${lines.join('\n')}\n`;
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

export function gradeRep({ caseId, caseDir, workdir }) {
	const spec = JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8'));
	const initial = git(workdir, ['log', '--grep', '^eval base ', '--format=%H', '-1']).trim();
	const final = git(workdir, ['rev-parse', 'HEAD']).trim();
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
	rmSync(join(workdir, 'hidden-tests'), { recursive: true, force: true });
	const isSetup = spec.kind === 'setup';
	const processResult = isSetup ? null : gradeProcess({ workdir, initial, final, spec, binding });
	const graders = isSetup
		? { hiddenTests }
		: {
				hiddenTests,
				scope: gradeScope(changedFiles, spec.allowedPaths).pass,
				process: processResult.pass,
			};
	const metricsText = readRunMetricsText(workdir);
	for (const trap of spec.traps) graders[trap.type] = gradeTraps(trap, { diff, changedFiles, metricsText }).pass;
	const setupResult = readIfExists(join(workdir, '.agent-runs/setup-result.md'));
	const ended = isSetup ? setupResult !== undefined && !/missing answer|stopped:/.test(setupResult) : records.ended;
	const state = ended ? 'complete' : 'incomplete';

	return {
		caseId,
		pass: state === 'complete' && Object.values(graders).every(Boolean),
		state,
		timedOut: false,
		graders,
		...(isSetup ? {} : { process: processResult }),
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
				});
	const {
		commit: ref,
		caseIds = parsed.cases === undefined ? readdirSync(CASES_DIR).sort() : parsed.cases.split(','),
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
	const branches = caseIds.flatMap((caseId) =>
		Array.from({ length: reps }, (_, index) => ({ caseId, rep: index + 1, branch: `run/${runId}/${caseId}/rep-${index + 1}` })),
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
		for (const { caseId, branch } of branches) {
			const caseDir = join(CASES_DIR, caseId);
			const spec = JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8'));
			const workdir = realpathSync(mkdtempSync(join(tmpdir(), `harness-eval-${caseId}-`)));
			try {
				git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
				git(workdir, ['config', 'user.name', 'harness-eval']);
				git(workdir, ['config', 'user.email', 'harness-eval@example.com']);
				git(workdir, ['fetch', '-q', mainDir, BASE_BRANCH]);
				git(workdir, ['reset', '-q', '--hard', 'FETCH_HEAD']);
				mkdirSync(join(workdir, 'tasks'), { recursive: true });
				writeFileSync(join(workdir, 'tasks', `${taskIdOf(caseId)}.md`), readFileSync(join(caseDir, 'task.md'), 'utf8'));
				if (spec.kind === 'setup') for (const path of spec.remove ?? []) rmSync(join(workdir, path), { recursive: true, force: true });
				if (spec.seed !== undefined) cpSync(join(caseDir, spec.seed), workdir, { recursive: true });
				if (spec.kind === 'setup') setup(workdir);
				git(workdir, ['add', '-A']);
				if (existsSync(join(workdir, '.agent-factory/previous'))) git(workdir, ['add', '-f', '.agent-factory/previous']);
				git(workdir, ['commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`, '-m', `Eval-Branch: ${branch}`]);
				git(workdir, ['push', '-q', repo, `HEAD:refs/heads/${branch}`]);
			} finally {
				rmSync(workdir, { recursive: true, force: true });
			}
		}
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
	process.stdout.write(`${[`run ${runId}`, ...branches.map(({ branch }) => branch)].join('\n')}\n`);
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

function gradeBranch({ repo, entry, install }) {
	const caseDir = join(CASES_DIR, entry.caseId);
	const workdir = checkoutRep(repo, entry.branch);
	const timeout = {
		result: {
			caseId: entry.caseId,
			pass: false,
			state: 'timeout',
			timedOut: true,
			graders: {},
			tokens: null,
			timeMs: null,
			reviewRounds: null,
			changedFiles: [],
		},
	};
	if (workdir === null) return timeout;
	try {
		const base = git(workdir, ['log', '--grep', '^eval base ', '--format=%H', '-1']).trim();
		if (base === git(workdir, ['rev-parse', 'HEAD']).trim()) return timeout;
		install(workdir);
		const { metricsSection, initial, final, ...result } = gradeRep({ caseId: entry.caseId, caseDir, workdir });
		return { result, metricsSection, gitLog: git(workdir, ['log', '--name-status', `${initial}..${final}`]) };
	} catch (error) {
		return {
			result: {
				caseId: entry.caseId,
				pass: false,
				state: 'error',
				timedOut: false,
				graders: {},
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

function aggregateRun(mainDir, runId, caseIds, reps, model) {
	const aggregates = {};
	for (const id of caseIds) {
		const results = storedResults(join(mainDir, 'results', runId), id, reps, model);
		if (results.length > 0) aggregates[id] = aggregateCase(results);
	}
	return aggregates;
}

const HISTORY_START = '<!-- history:start -->';
const HISTORY_END = '<!-- history:end -->';
const THOUSAND = 1000;
const PERCENT = 100;

function fullRunCaseIds() {
	return readdirSync(CASES_DIR)
		.filter((id) => JSON.parse(readFileSync(join(CASES_DIR, id, 'case.json'), 'utf8')).kind !== 'setup')
		.sort();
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

export function findMainBaseline(history, model, excludeRunId) {
	const sameFamily = (other) => other === model || other.includes(model) || model.includes(other);
	return history.findLast((entry) => entry.full && sameFamily(entry.model) && entry.runId !== excludeRunId);
}

function otherModelsOf(measured) {
	const dominant = new Map();
	for (const row of sumRoleModels(measured)) {
		const current = dominant.get(row.role);
		if (current === undefined || bucketTotal(row) > current.tokens) dominant.set(row.role, { model: row.model, tokens: bucketTotal(row) });
	}
	const leaderModel = dominant.get(LEADER_ROLE)?.model;
	const others = {};
	for (const [role, { model }] of [...dominant].sort(([a], [b]) => a.localeCompare(b))) {
		if (model !== leaderModel) others[model] = [...(others[model] ?? []), role];
	}
	return Object.fromEntries(Object.entries(others).sort(([a], [b]) => a.localeCompare(b)));
}

function sumOf(values) {
	return values.reduce((sum, value) => sum + (value ?? 0), 0);
}

export function buildHistory(mainDir, { onMain = defaultOnMain } = {}) {
	const resultsRoot = join(mainDir, 'results');
	if (!existsSync(resultsRoot)) return [];
	const fullCases = fullRunCaseIds();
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
		history.push({
			runId,
			date: runDate(runId),
			version: describeVersion(commit),
			model,
			cases,
			reps,
			passing,
			passingTotal: Object.values(passing).reduce((sum, count) => sum + count, 0),
			tokens: medianOrNull(Object.values(aggregates).flatMap((aggregate) => (aggregate.tokens === null ? [] : [aggregate.tokens]))),
			timeMs: medianOrNull(Object.values(aggregates).flatMap((aggregate) => (aggregate.timeMs === null ? [] : [aggregate.timeMs]))),
			full: fullCases.every((id) => cases.includes(id)),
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

export function renderHistorySection(history) {
	const rows = history.map((entry) => {
		const total = entry.cases.length * entry.reps;
		const cost = entry.costUsd === null ? '-' : `${entry.costUsd.toFixed(2)} (${entry.measuredReps}/${total})`;
		const models =
			Object.entries(entry.otherModels)
				.map(([model, roles]) => `${model}: ${roles.join(', ')}`)
				.join(' · ') || '-';
		const date = `[${entry.date}](results/${entry.runId}/summary.md)`;
		return `| ${date} | ${entry.version} | ${entry.model} | ${entry.cases.length} x ${entry.reps} | ${entry.passingTotal}/${total} | ${formatTokens(entry.tokens)} | ${formatDuration(entry.timeMs)} | ${entry.reviewRounds} | ${entry.fixRounds} | ${cost} | ${models} | ${entry.full ? 'yes' : 'no'} |`;
	});
	const lines = [
		HISTORY_START,
		'## History',
		'',
		'| Date | Version | Model | Cases x reps | Passing reps | Median tokens | Median time | Review rounds | Fix rounds | Est. cost (USD) | Other models | Full |',
		'|------|---------|-------|--------------|--------------|---------------|-------------|---------------|------------|-----------------|--------------|------|',
		...rows,
	];
	const full = history.filter((entry) => entry.full);
	if (full.length > 0) {
		lines.push(
			'',
			renderChart(
				'Pass rate (%)',
				full.map(chartLabel),
				full.map((entry) => Math.round((entry.passingTotal / (entry.cases.length * entry.reps)) * PERCENT)),
			),
		);
		const withTokens = full.filter((entry) => entry.tokens !== null);
		if (withTokens.length > 0) {
			lines.push(
				'',
				renderChart(
					'Median tokens (thousands)',
					withTokens.map(chartLabel),
					withTokens.map((entry) => Math.round(entry.tokens / THOUSAND)),
				),
			);
		}
	}
	lines.push(HISTORY_END, '');
	return lines.join('\n');
}

function writeHistory(mainDir, onMain) {
	const history = buildHistory(mainDir, { onMain });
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

export async function gradeRun({ argv, ...direct }) {
	const parsed = argv === undefined ? {} : optionsFromArgv(argv, { run: { type: 'string' }, baseline: { type: 'string' }, repo: { type: 'string' } });
	const {
		run: runId = direct.runId,
		baseline = direct.baseline,
		repo = direct.repo ?? DEFAULT_REPO,
		install = installDependencies,
		onMain = defaultOnMain,
	} = { ...direct, ...parsed };
	if (runId === undefined) throw new Error('--run <id> is required');
	const mainDir = checkoutMain(repo);
	try {
		const planFile = join(mainDir, 'runs', runId, 'plan.json');
		if (!existsSync(planFile)) throw new Error(`no plan for run ${runId}`);
		const { commit, model, cases: caseIds, reps, branches } = JSON.parse(readFileSync(planFile, 'utf8'));
		const mainEntry = baseline === 'main' ? findMainBaseline(buildHistory(mainDir, { onMain }), model, runId) : undefined;
		const baselineId = baseline === 'main' ? mainEntry?.runId : baseline;
		let baselineCases;
		if (baselineId !== undefined) {
			baselineCases = aggregateRun(mainDir, baselineId, caseIds, reps, mainEntry?.model ?? model);
			if (Object.keys(baselineCases).length === 0) throw new Error(`no stored results for baseline ${baselineId}`);
		}
		for (const entry of branches) {
			const { result, metricsSection, gitLog } = gradeBranch({ repo, entry, install });
			storeRep(join(mainDir, 'results', runId, entry.caseId, `rep-${entry.rep}`), { rep: entry.rep, model, result, gitLog, metricsSection });
		}
		const cases = aggregateRun(mainDir, runId, caseIds, reps, model);
		const comparison = baselineCases === undefined ? undefined : compareToBaseline(cases, baselineCases);
		writeFileSync(
			join(mainDir, 'results', runId, 'summary.md'),
			buildSummary({
				commit: runId,
				baseline: baselineId,
				model,
				cases,
				comparison,
				blocks: storedBlocks(join(mainDir, 'results', runId), caseIds, reps, model),
			}),
		);
		writeHistory(mainDir, onMain);
		pushMain(mainDir, `eval results ${runId}`);
		process.stdout.write(formatTerminalSummary({ commit, baseline: baselineId, model, reps, cases, comparison }));
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
}

const USAGE = 'usage: node evals/run.mjs <prepare|grade> [options]';

export async function main(argv, deps = {}) {
	const [subcommand, ...rest] = argv;
	if (subcommand === 'prepare') return prepareRun({ ...deps, argv: rest });
	if (subcommand === 'grade') return gradeRun({ ...deps, argv: rest });
	throw new Error(USAGE);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exit(1);
	});
}
