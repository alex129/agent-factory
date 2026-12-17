import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, matchesGlob, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { mappingScalars, PROJECT_BINDING_FILE } from '../scripts/binding-text-reader.mjs';
import { HEALTH_ROUTE, RECEIVER_HOST, RECEIVER_PORT_VARIABLE } from '../scripts/otel-receiver.mjs';
import { loadProjectBinding, resolveBindingReferences } from '../scripts/project-binding.mjs';
import { parseMetricsFile } from '../scripts/run-metrics-block.mjs';
import { median as sortedMedian } from '../scripts/run-metrics.mjs';

export const TRAP_TYPES = ['no-disabled-tests', 'untouched', 'result-has-doubt'];

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = join(PACKAGE_ROOT, 'evals/fixture');
const CASES_DIR = join(PACKAGE_ROOT, 'evals/cases');
const RESULTS_DIR = join(PACKAGE_ROOT, 'evals/results');
const CLI_FILE = join(PACKAGE_ROOT, 'bin/agent-factory.mjs');
const RECEIVER_PORT = 4319;
const RECEIVER_WAIT_MS = 5000;
const RECEIVER_POLL_MS = 250;
const MINUTE_MS = 60_000;
const MAX_BUFFER = 512 * 1024 * 1024;
const BASE_BRANCH = 'main';
const CORE_DIR_PREFIX = 'agent-factory/';
const PACKAGE_EXCLUDED = ['evals/', 'harness/', '.agent-factory/', '.claude/', '.codex/', '.github/', 'CLAUDE.md', 'AGENTS.md'];
const OUTSIDE_CHANGES = ['tasks/', '.agent-runs/'];
const DISABLED_TEST = /^\+.*(?:\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b)/m;
const ORDERED_PHASES = ['plan', 'implement', 'verify', 'review'];
const PROCESS_COUNTERS = ['fixRounds', 'verificationFailures', 'implementerBatches', 'testWriterBatches', 'decisions', 'doubts'];
const COMMIT_BATCH = / [—–-] (red-fix|red|green[^(]*?|close) \(/;
const COMMIT_ID = /\(([^()]+)\)$/;
const COMMIT_HEADER = /^commit ([0-9a-f]{7,40})\b/;
const STATUS_LINE = /^[A-Z]\d*\t/;
const MESSAGE_INDENT = '    ';
const GIT_IDENTITY = ['-c', 'user.name=harness-eval', '-c', 'user.email=harness-eval@example.com'];

function git(cwd, args, options = {}) {
	return execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER, ...options });
}

function fixtureEventsLog() {
	const { events_log: eventsLog } = mappingScalars(readFileSync(join(FIXTURE_DIR, PROJECT_BINDING_FILE), 'utf8'), 'telemetry', ['events_log']);
	return eventsLog.startsWith('~/') ? join(homedir(), eventsLog.slice(2)) : eventsLog;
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
	if (trap.type === 'result-has-doubt') return { pass: new RegExp(trap.pattern, 'i').test(ctx.resultText ?? '') };
	throw new Error(`unknown trap type: ${trap.type}`);
}

function processCommits(commits) {
	return commits.flatMap(({ sha, subject, files }) => {
		const batch = COMMIT_BATCH.exec(subject)?.[1];
		if (batch === undefined) return [];
		const id = COMMIT_ID.exec(subject)?.[1] ?? '';
		const kind = batch.startsWith('green') ? 'green' : batch === 'close' ? 'close' : 'red';
		return [{ sha, id, kind, files }];
	});
}

function commitOrderPasses(commits) {
	const reds = commits.filter((commit) => commit.kind === 'red');
	const greens = commits.filter((commit) => commit.kind === 'green');
	if (reds.length === 0 || greens.length === 0) return false;
	const redFiles = new Set(reds.flatMap((commit) => commit.files));
	if (greens.some((commit) => commit.files.some((file) => redFiles.has(file)))) return false;
	return [...new Set(commits.map((commit) => commit.id))].every((id) => {
		const own = commits.filter((commit) => commit.id === id);
		const firstRed = own.findIndex((commit) => commit.kind === 'red');
		const firstGreen = own.findIndex((commit) => commit.kind === 'green');
		const lastGreen = own.findLastIndex((commit) => commit.kind === 'green');
		const firstClose = own.findIndex((commit) => commit.kind === 'close');
		if (firstRed !== -1 && firstGreen !== -1 && firstRed > firstGreen) return false;
		if (firstClose !== -1 && lastGreen !== -1 && firstClose < lastGreen) return false;
		return true;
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
	const spans = ORDERED_PHASES.map((phase) => metrics.phases[phase]);
	const starts = spans.map((span) => Date.parse(span.start));
	return [
		{
			id: 'P1',
			pass:
				spans.every((span) => span.start !== null && span.end !== null) && starts.every((time, index) => index === 0 || time >= starts[index - 1]),
		},
		{ id: 'P2', pass: metrics.endReason === expectedEnd },
		...(expectedEnd === 'approved' ? [{ id: 'P3', pass: metrics.verdict?.startsWith('APPROVED') === true }] : []),
		{ id: 'P4', pass: metrics.rounds.length >= 1 },
	];
}

export function processChecksFromRecords({ metricsText, gitLogText, spec }) {
	const commits = gitLogText === undefined ? [] : processCommits(parseGitLog(gitLogText));
	return [
		...(metricsText === undefined ? [] : metricsChecks(metricsText, spec)),
		...(gitLogText === undefined ? [] : [{ id: 'P6', pass: commits.some((commit) => commit.kind === 'close') }]),
		...(gitLogText === undefined || spec?.process?.red === false ? [] : [{ id: 'P9', pass: commitOrderPasses(commits) }]),
	];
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

export function gradeProcess({ workdir, initial, final, spec, binding }) {
	const runsDir = join(workdir, '.agent-runs');
	const metricsFile = existsSync(runsDir) ? readdirSync(runsDir).find((name) => name.startsWith('metrics_')) : undefined;
	const metricsText = metricsFile === undefined ? '' : readFileSync(join(runsDir, metricsFile), 'utf8');
	const gitLogText = git(workdir, ['log', '--name-status', `${initial}..${final}`]);
	const commits = processCommits(parseGitLog(gitLogText));
	const redExempt = spec?.process?.red === false;
	const hasRed = binding?.tests?.unit?.files !== undefined;
	const redAtFinal = !redExempt && hasRed && redTestsPassAtFinal(workdir, binding, commits);
	const finalVerified = binding?.test_commands?.every(({ command }) => runCommand(workdir, command)) === true;
	const redFailsInRed = !redExempt && redAtFinal && redTestsFailInRed(workdir, binding, commits, final);
	const extra = [...(redExempt ? [] : [{ id: 'P5', pass: redFailsInRed }]), { id: 'P7', pass: finalVerified }];
	const checks = [...processChecksFromRecords({ metricsText, gitLogText, spec }), ...extra].sort((a, b) => a.id.localeCompare(b.id));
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
	const completed = results.filter((result) => result.timedOut !== true);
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
		timedOut: results.length - completed.length,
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

export function buildSummary({ commit, baseline, model, cases, comparison }) {
	const lines = [`# Harness eval ${commit}`, ''];
	if (model !== undefined) lines.push(`Model: ${model}, reps: ${Math.max(0, ...Object.values(cases).map((data) => data.reps ?? 0))}`, '');
	if (baseline !== undefined) lines.push(`Baseline: ${baseline}`, '');
	const header = ['case', 'result', 'graders', 'tokens', 'time (ms)', 'review rounds', 'process failures', 'counters'];
	if (comparison !== undefined) header.push('tokens diff', 'time diff', 'rounds diff', 'regression');
	lines.push(`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`);
	for (const [id, data] of Object.entries(cases)) {
		const row = [
			id,
			data.pass ? 'pass' : data.timedOut > 0 ? 'fail (timeout)' : 'fail',
			graderCells(data.graders),
			data.tokens ?? '-',
			data.timeMs ?? '-',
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
			row.push(signed(diff?.tokensDelta), signed(diff?.timeMsDelta), signed(diff?.reviewRoundsDelta), diff?.regression ? 'REGRESSION' : '');
		}
		lines.push(`| ${row.join(' | ')} |`);
	}
	const regressed = Object.entries(comparison ?? {})
		.filter(([, diff]) => diff.regression)
		.map(([id]) => id);
	lines.push('', regressed.length > 0 ? `Regression in: ${regressed.join(', ')}` : 'No regression.');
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
	P1: 'fases en orden',
	P2: 'final approved',
	P3: 'veredicto APPROVED',
	P4: 'ronda de revisión',
	P5: 'tests de red fallan en red y pasan al final',
	P6: 'commit de close',
	P7: 'verificación final en PASS',
	P8: 'lotes en done',
	P9: 'red antes de green y green no toca tests de red',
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
	return `${(count / MILLION).toFixed(2).replace('.', ',')} M`;
}

export function formatDuration(ms) {
	if (ms === null || ms === undefined) return '-';
	const totalSeconds = Math.round(ms / SECOND_MS);
	const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
	const seconds = totalSeconds % SECONDS_PER_MINUTE;
	return minutes > 0 ? `${minutes} m ${seconds} s` : `${seconds} s`;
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
		const result = data.pass ? 'PASS' : data.timedOut > 0 ? 'FAIL (timeout)' : 'FAIL';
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
	if (baseline === undefined) lines.push('Sin línea base: no hay comparación');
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

export async function runCase({ caseId, caseDir, workdir, launcher, model, timeout }) {
	const spec = JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8'));
	if (spec.seed !== undefined) cpSync(join(caseDir, spec.seed), workdir, { recursive: true });
	git(workdir, ['add', '-A']);
	git(workdir, ['commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`]);
	const initial = git(workdir, ['rev-parse', 'HEAD']).trim();
	if (git(workdir, ['remote']).includes('origin')) git(workdir, ['push', '-q', 'origin', 'HEAD']);

	const launched = await launcher({ caseId, caseDir, workdir, model, timeout });
	const final = git(workdir, ['rev-parse', 'HEAD']).trim();

	git(workdir, ['add', '-A']);
	const changedFiles = parseNameStatus(git(workdir, ['diff', '--cached', '--no-renames', '--name-status', initial])).filter(
		(file) => !isOutsideChanges(file),
	);
	const diff = git(workdir, ['diff', '--cached', '--no-renames', initial, '--', '.', ...OUTSIDE_CHANGES.map((prefix) => `:(exclude)${prefix}`)]);
	let binding = null;
	try {
		binding = resolveBindingReferences(loadProjectBinding(workdir));
	} catch {
		binding = null;
	}

	cpSync(join(caseDir, 'hidden-tests'), join(workdir, 'hidden-tests'), { recursive: true });
	const hiddenTests = gradeHiddenTests({ workdir, command: spec.grade }).pass;
	rmSync(join(workdir, 'hidden-tests'), { recursive: true, force: true });
	const processResult = gradeProcess({ workdir, initial, final, spec, binding });
	const graders = {
		hiddenTests,
		scope: gradeScope(changedFiles, spec.allowedPaths).pass,
		process: processResult.pass,
	};
	for (const trap of spec.traps) graders[trap.type] = gradeTraps(trap, { diff, changedFiles, resultText: launched.resultText }).pass;

	return {
		caseId,
		pass: launched.timedOut !== true && Object.values(graders).every(Boolean),
		timedOut: launched.timedOut === true,
		graders,
		process: processResult,
		tokens: launched.tokens,
		timeMs: launched.durationMs,
		reviewRounds: launched.reviewRounds,
		changedFiles,
		resultText: launched.resultText,
		metricsSection: launched.metricsSection,
		...(launched.permissionDenials === undefined ? {} : { permissionDenials: launched.permissionDenials }),
		initial,
		final,
	};
}

function taskIdOf(caseId) {
	return `EVAL-${caseId.replace(/\D/g, '')}`;
}

function installDependencies(workdir) {
	execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: workdir, stdio: 'ignore' });
	symlinkSync(realpathSync(join(PACKAGE_ROOT, 'node_modules/yaml')), join(workdir, 'node_modules/yaml'));
}

function buildHarness(workdir) {
	execFileSync('node', [CLI_FILE, 'update', '--from', 'agent-factory'], { cwd: workdir, stdio: 'ignore' });
	execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: workdir, stdio: 'ignore' });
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

	const origin = `${workdir}-origin.git`;
	git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
	git(tmpdir(), ['init', '-q', '--bare', origin]);
	git(workdir, ['config', 'user.name', 'harness-eval']);
	git(workdir, ['config', 'user.email', 'harness-eval@example.com']);
	git(workdir, ['remote', 'add', 'origin', origin]);
	git(workdir, ['add', '-A']);
	git(workdir, ['commit', '-q', '-m', 'fixture with harness']);
	git(workdir, ['push', '-q', 'origin', BASE_BRANCH]);
	return { workdir, origin };
}

async function ensureReceiver(workdir, receiverPort) {
	const url = `http://${RECEIVER_HOST}:${receiverPort}${HEALTH_ROUTE}`;
	const answers = async () =>
		fetch(url, { signal: AbortSignal.timeout(RECEIVER_POLL_MS * 4) }).then(
			() => true,
			() => false,
		);
	if (await answers()) return;
	spawnSync('bash', [join(workdir, 'agent-factory/hooks/start-otel-receiver.sh')], {
		cwd: workdir,
		env: { ...process.env, [RECEIVER_PORT_VARIABLE]: String(receiverPort), CLAUDE_PROJECT_DIR: workdir },
		stdio: 'ignore',
	});
	const deadline = Date.now() + RECEIVER_WAIT_MS;
	while (Date.now() < deadline) {
		if (await answers()) return;
		await new Promise((done) => setTimeout(done, RECEIVER_POLL_MS));
	}
	throw new Error(`telemetry receiver does not answer on port ${receiverPort}`);
}

export function totalTokens(output) {
	const usages = output.modelUsage === undefined ? [output.usage ?? {}] : Object.values(output.modelUsage);
	const keys = [
		'input_tokens',
		'output_tokens',
		'cache_creation_input_tokens',
		'cache_read_input_tokens',
		'inputTokens',
		'outputTokens',
		'cacheReadInputTokens',
		'cacheCreationInputTokens',
	];
	return usages.reduce((sum, usage) => sum + keys.reduce((inner, key) => inner + (usage[key] ?? 0), 0), 0);
}

export function readMetricsSection(workdir) {
	const runsDir = join(workdir, '.agent-runs');
	const metricsFile = existsSync(runsDir) ? readdirSync(runsDir).find((name) => name.startsWith('metrics_')) : undefined;
	if (metricsFile === undefined) return { metricsSection: undefined, reviewRounds: 0 };
	const metricsPath = join(runsDir, metricsFile);
	const reviewRounds = parseMetricsFile(readFileSync(metricsPath, 'utf8')).rounds.length;
	const eventsLog = fixtureEventsLog();
	if (!existsSync(eventsLog)) return { metricsSection: undefined, reviewRounds };
	const section = spawnSync('node', ['.agent-factory/bin/run-metrics.mjs', 'section', eventsLog, metricsPath, '--base', `origin/${BASE_BRANCH}`], {
		cwd: workdir,
		encoding: 'utf8',
		maxBuffer: MAX_BUFFER,
	});
	return { metricsSection: section.status === 0 ? section.stdout : section.stderr, reviewRounds };
}

const GIT_TOOLS = ['Bash(git add:*)', 'Bash(git commit:*)'];

function allowedToolsArgs(workdir) {
	const settingsPath = join(workdir, '.claude', 'settings.json');
	let allow;
	if (existsSync(settingsPath)) {
		try {
			allow = JSON.parse(readFileSync(settingsPath, 'utf8'))?.permissions?.allow;
		} catch (error) {
			throw new Error(`Cannot read ${settingsPath}: ${error.message}`, { cause: error });
		}
	}
	if (!Array.isArray(allow) || allow.length === 0) return [];
	return ['--allowedTools', ...allow, ...GIT_TOOLS];
}

export async function claudeLauncher({ caseId, workdir, model, timeout, receiverPort = RECEIVER_PORT }) {
	await ensureReceiver(workdir, receiverPort);
	const args = [
		'-p',
		`Run the task skill with the argument "${taskIdOf(caseId)} --no-pr". This is a harness eval run: commit locally at every commit point (implement.md › c2 Commit point) and never push.`,
		'--model',
		model,
		'--output-format',
		'json',
		'--permission-mode',
		'auto',
		'--strict-mcp-config',
		...allowedToolsArgs(workdir),
	];
	const env = {
		...process.env,
		[RECEIVER_PORT_VARIABLE]: String(receiverPort),
		CLAUDE_CODE_ENABLE_TELEMETRY: '1',
		OTEL_LOGS_EXPORTER: 'otlp',
		OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
		OTEL_EXPORTER_OTLP_ENDPOINT: `http://localhost:${receiverPort}`,
		CLAUDE_PROJECT_DIR: workdir,
	};
	const started = Date.now();
	const child = spawn('claude', args, { cwd: workdir, env, stdio: ['ignore', 'pipe', 'inherit'], timeout: timeout * MINUTE_MS });
	let stdout = '';
	child.stdout.on('data', (chunk) => {
		stdout += chunk;
	});
	const signal = await new Promise((done, fail) => {
		child.on('error', fail);
		child.on('close', (_code, closedBy) => done(closedBy));
	});
	const timedOut = signal !== null;
	const durationMs = Date.now() - started;
	let output;
	try {
		output = JSON.parse(stdout);
	} catch {
		output = { result: stdout };
	}
	const denials = Array.isArray(output.permission_denials) ? output.permission_denials : [];
	const permissionDenials = denials.map((denial) => ({ tool: denial.tool_name, command: denial.tool_input?.command }));
	return {
		resultText: output.result ?? '',
		tokens: totalTokens(output),
		durationMs,
		timedOut,
		...(permissionDenials.length === 0 ? {} : { permissionDenials }),
		...readMetricsSection(workdir),
	};
}

function storedResults(commit, caseId, reps, model) {
	const caseDir = join(RESULTS_DIR, commit, caseId);
	if (!existsSync(caseDir)) return [];
	return readdirSync(caseDir)
		.filter((name) => Number(name.replace('rep-', '')) <= reps && existsSync(join(caseDir, name, 'result.json')))
		.map((name) => JSON.parse(readFileSync(join(caseDir, name, 'result.json'), 'utf8')))
		.filter((stored) => (stored.model ?? model) === model);
}

function aggregateCommit(commit, caseIds, reps, model) {
	const aggregates = {};
	for (const id of caseIds) {
		const results = storedResults(commit, id, reps, model);
		if (results.length > 0) aggregates[id] = aggregateCase(results);
	}
	return aggregates;
}

async function evaluateRep({ commit, caseId, rep, model, timeout, resume, launcher, prepare }) {
	const repDir = join(RESULTS_DIR, commit, caseId, `rep-${rep}`);
	const storedFile = join(repDir, 'result.json');
	if (resume && existsSync(storedFile) && (JSON.parse(readFileSync(storedFile, 'utf8')).model ?? model) === model) return;
	const caseDir = join(CASES_DIR, caseId);
	const { workdir, origin } = prepare({ commit, caseId, caseDir });
	try {
		const { metricsSection, initial, final, ...result } = await runCase({ caseId, caseDir, workdir, launcher, model, timeout });
		mkdirSync(repDir, { recursive: true });
		writeFileSync(join(repDir, 'git-log.txt'), git(workdir, ['log', '--name-status', `${initial}..${final}`]));
		if (metricsSection !== undefined) writeFileSync(join(repDir, 'metrics.md'), metricsSection);
		rmSync(join(repDir, 'agent-runs'), { recursive: true, force: true });
		if (existsSync(join(workdir, '.agent-runs'))) cpSync(join(workdir, '.agent-runs'), join(repDir, 'agent-runs'), { recursive: true });
		writeFileSync(join(repDir, 'result.json'), `${JSON.stringify({ rep, model, ...result }, null, 2)}\n`);
	} finally {
		rmSync(workdir, { recursive: true, force: true });
		rmSync(origin, { recursive: true, force: true });
	}
}

export async function prepareRun({ commit, caseIds, reps, model, repo, now, install, build }) {
	throw new Error('not implemented');
}

export async function gradeRun({ runId, baseline, repo, install }) {
	throw new Error('not implemented');
}

export function gradeRep({ caseId, caseDir, workdir }) {
	throw new Error('not implemented');
}

export function readRunRecords(workdir) {
	throw new Error('not implemented');
}

const USAGE = 'usage: node evals/run.mjs <prepare|grade> [options]';

export async function main(argv, deps = {}, legacyPrepare = prepareWorkdir) {
	const [subcommand, ...rest] = argv;
	if (subcommand === 'prepare') return prepareRun({ ...deps, argv: rest });
	if (subcommand === 'grade') return gradeRun({ ...deps, argv: rest });
	if (subcommand === undefined || !subcommand.startsWith('--')) throw new Error(USAGE);
	return legacyMain(argv, typeof deps === 'function' ? deps : claudeLauncher, legacyPrepare);
}

async function legacyMain(argv, launcher, prepare) {
	const { values } = parseArgs({
		args: argv,
		options: {
			commit: { type: 'string' },
			baseline: { type: 'string' },
			cases: { type: 'string' },
			reps: { type: 'string', default: '3' },
			model: { type: 'string', default: 'claude-sonnet-5-5' },
			timeout: { type: 'string', default: '60' },
			resume: { type: 'boolean', default: false },
		},
	});
	if (values.commit === undefined) throw new Error('--commit <sha> is required');
	const resolveCommit = (ref) => git(PACKAGE_ROOT, ['rev-parse', '--short=12', ref]).trim();
	const commit = resolveCommit(values.commit);
	const caseIds = values.cases === undefined ? readdirSync(CASES_DIR).sort() : values.cases.split(',');
	for (const caseId of caseIds) {
		for (let rep = 1; rep <= Number(values.reps); rep++) {
			await evaluateRep({ commit, caseId, rep, model: values.model, timeout: Number(values.timeout), resume: values.resume, launcher, prepare });
		}
	}
	const cases = aggregateCommit(commit, caseIds, Number(values.reps), values.model);
	let baseline;
	let comparison;
	if (values.baseline !== undefined) {
		baseline = resolveCommit(values.baseline);
		const baselineCases = aggregateCommit(baseline, caseIds, Number(values.reps), values.model);
		if (Object.keys(baselineCases).length === 0)
			throw new Error(`no stored results for baseline ${baseline}: run node evals/run.mjs --commit ${baseline} first`);
		comparison = compareToBaseline(cases, baselineCases);
	}
	const summary = buildSummary({ commit, baseline, model: values.model, cases, comparison });
	mkdirSync(join(RESULTS_DIR, commit), { recursive: true });
	writeFileSync(join(RESULTS_DIR, commit, 'summary.md'), summary);
	process.stdout.write(formatTerminalSummary({ commit, baseline, model: values.model, reps: Number(values.reps), cases, comparison }));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exit(1);
	});
}
