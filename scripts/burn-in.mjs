import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { projectRoot } from './project-root.mjs';

const FILES_PLACEHOLDER = '<file>…';
const RUN_COUNT = 3;
const TAIL_LINES = 80;
const LOG_DIRECTORY = join(tmpdir(), 'agent-factory-burn-in');
const MS_PER_SECOND = 1000;
const SPAWN_FAILURE_CODE = 127;
const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_USAGE = 2;
const USAGE = 'Usage: burn-in.mjs <environment id> <package-relative test file>…';

export class BurnInUsageError extends Error {}

export function parseBurnInArgs(argv, environmentIds) {
	const [env, ...files] = argv;
	if (!environmentIds.includes(env)) {
		throw new BurnInUsageError(`unknown env: ${env ?? '(none)'} (the binding declares: ${environmentIds.join(', ')})`);
	}
	if (files.length === 0) throw new BurnInUsageError(`${env} needs at least one test file`);
	return { env, files };
}

function burnInKey(env) {
	return `environments.${env}.verification.burn_in`;
}

export function burnInCommand(binding, env, files) {
	const template = resolveProjectKey(binding, burnInKey(env));
	const words = template.split(/\s+/).filter((word) => word !== '');
	if (!words.includes(FILES_PLACEHOLDER)) throw new Error(`${burnInKey(env)} has no ${FILES_PLACEHOLDER} placeholder`);
	return words.flatMap((word) => (word === FILES_PLACEHOLDER ? files : [word]));
}

function ignoreRun() {}

export async function runBurnIn({ command, runs, execute, writeLog, now, onRun = ignoreRun }) {
	const results = [];
	for (let n = 1; n <= runs; n += 1) {
		const startedAt = now();
		const { code, output } = await execute(command);
		const seconds = Math.round((now() - startedAt) / MS_PER_SECOND);
		const logPath = writeLog(n, output);
		const passed = code === 0;
		const run = { n, passed, seconds, logPath, output };
		results.push(run);
		onRun(run, runs);
		if (!passed) return { passed: false, total: runs, runs: results };
	}
	return { passed: true, total: runs, runs: results };
}

function runLine(run, total) {
	const verdict = run.passed ? 'pass' : 'fail';
	const line = `run ${run.n}/${total} ${verdict} ${run.seconds}s`;
	return run.passed ? line : `${line} — log ${run.logPath}`;
}

function tailOf(output, tailLines) {
	return output.replace(/\n+$/, '').split('\n').slice(-tailLines);
}

function filesLabel(files) {
	return files.length === 1 ? '1 file' : `${files.length} files`;
}

function runLines(summary) {
	return summary.runs.map((run, index) => runLine({ n: index + 1, ...run }, summary.total));
}

function closingLines(summary, { env, files, tailLines }) {
	if (summary.passed) {
		const seconds = summary.runs.map((run) => `${run.seconds}s`).join(', ');
		return [`burn-in ${env}: ${summary.runs.length}/${summary.total} pass (${seconds}) — ${filesLabel(files)}`];
	}
	const failed = summary.runs.at(-1);
	return [...tailOf(failed.output, tailLines), `burn-in ${env}: FAIL at run ${summary.runs.length}/${summary.total}`];
}

function linesText(lines) {
	return `${lines.join('\n')}\n`;
}

export function formatBurnInReport(summary, options) {
	return linesText([...runLines(summary), ...closingLines(summary, options)]);
}

function runLineWriter(stdout) {
	return (run, total) => stdout.write(linesText([runLine(run, total)]));
}

function executeInRepository(argv) {
	return new Promise((resolveRun) => {
		const [program, ...args] = argv;
		const chunks = [];
		const child = spawn(program, args, { cwd: projectRoot() });
		child.stdout.on('data', (chunk) => chunks.push(chunk));
		child.stderr.on('data', (chunk) => chunks.push(chunk));
		child.on('error', (error) => resolveRun({ code: SPAWN_FAILURE_CODE, output: `${Buffer.concat(chunks).toString('utf8')}${error.message}\n` }));
		child.on('close', (code) => resolveRun({ code: code ?? EXIT_FAIL, output: Buffer.concat(chunks).toString('utf8') }));
	});
}

function logWriterFor(env, startedAt) {
	return (n, output) => {
		mkdirSync(LOG_DIRECTORY, { recursive: true });
		const logPath = join(LOG_DIRECTORY, `${env}-${startedAt}-${process.pid}-run-${n}.log`);
		writeFileSync(logPath, output);
		return logPath;
	};
}

export async function main(
	argv,
	{
		execute = executeInRepository,
		writeLog,
		now = Date.now,
		loadBinding = loadRepositoryBinding,
		stdout = process.stdout,
		stderr = process.stderr,
	} = {},
) {
	const binding = loadBinding();
	let options;
	try {
		options = parseBurnInArgs(argv, binding.environments.map(({ id }) => id));
	} catch (error) {
		if (!(error instanceof BurnInUsageError)) throw error;
		stderr.write(`burn-in: ${error.message}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const command = burnInCommand(binding, options.env, options.files);
	const summary = await runBurnIn({
		command,
		runs: RUN_COUNT,
		execute,
		writeLog: writeLog ?? logWriterFor(options.env, now()),
		now,
		onRun: runLineWriter(stdout),
	});
	stdout.write(linesText(closingLines(summary, { env: options.env, files: options.files, tailLines: TAIL_LINES })));
	return summary.passed ? EXIT_PASS : EXIT_FAIL;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		process.exitCode = await main(process.argv.slice(2));
	} catch (error) {
		process.stderr.write(`burn-in: ${error?.message ?? error}\n`);
		process.exitCode = EXIT_USAGE;
	}
}
