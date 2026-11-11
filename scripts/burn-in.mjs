import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';

const ENVIRONMENTS = ['backend', 'web', 'mobile'];
const VERIFICATION_KEY_PREFIX = 'tests.verification.burn_in_';
const FILES_PLACEHOLDER = '<file>…';
const RUN_COUNT = 3;
const TAIL_LINES = 80;
const LOG_DIRECTORY = join(tmpdir(), 'fluxput-burn-in');
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MS_PER_SECOND = 1000;
const SPAWN_FAILURE_CODE = 127;
const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_USAGE = 2;
const USAGE = 'Usage: burn-in.mjs <backend|web|mobile> <package-relative test file>…';

export class BurnInUsageError extends Error {}

export function parseBurnInArgs(argv) {
	const [env, ...files] = argv;
	if (!ENVIRONMENTS.includes(env)) throw new BurnInUsageError(`unknown env: ${env ?? '(none)'}`);
	if (files.length === 0) throw new BurnInUsageError(`${env} needs at least one test file`);
	return { env, files };
}

export function burnInCommand(binding, env, files) {
	const template = resolveProjectKey(binding, `${VERIFICATION_KEY_PREFIX}${env}`);
	const words = template.split(/\s+/).filter((word) => word !== '');
	if (!words.includes(FILES_PLACEHOLDER)) throw new Error(`${VERIFICATION_KEY_PREFIX}${env} has no ${FILES_PLACEHOLDER} placeholder`);
	return words.flatMap((word) => (word === FILES_PLACEHOLDER ? files : [word]));
}

export async function runBurnIn({ command, runs, execute, writeLog, now }) {
	const results = [];
	for (let n = 1; n <= runs; n += 1) {
		const startedAt = now();
		const { code, output } = await execute(command);
		const seconds = Math.round((now() - startedAt) / MS_PER_SECOND);
		const logPath = writeLog(n, output);
		const passed = code === 0;
		results.push({ n, passed, seconds, logPath, output });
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

function streamingRun({ execute, writeLog, now, total, stdout }) {
	const measuredSeconds = [];
	let code = 0;
	return {
		execute: async (argv) => {
			const startedAt = now();
			const result = await execute(argv);
			measuredSeconds.push(Math.round((now() - startedAt) / MS_PER_SECOND));
			code = result.code;
			return result;
		},
		writeLog: (n, output) => {
			const logPath = writeLog(n, output);
			stdout.write(linesText([runLine({ n, passed: code === 0, seconds: measuredSeconds.at(-1), logPath }, total)]));
			return logPath;
		},
		withMeasuredSeconds: (summary) => ({
			...summary,
			runs: summary.runs.map((run, index) => ({ ...run, seconds: measuredSeconds[index] })),
		}),
	};
}

function executeInRepository(argv) {
	return new Promise((resolveRun) => {
		const [program, ...args] = argv;
		const chunks = [];
		const child = spawn(program, args, { cwd: REPOSITORY_ROOT });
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
	let options;
	try {
		options = parseBurnInArgs(argv);
	} catch (error) {
		if (!(error instanceof BurnInUsageError)) throw error;
		stderr.write(`burn-in: ${error.message}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const command = burnInCommand(loadBinding(), options.env, options.files);
	const streaming = streamingRun({
		execute,
		writeLog: writeLog ?? logWriterFor(options.env, now()),
		now,
		total: RUN_COUNT,
		stdout,
	});
	const measured = await runBurnIn({ command, runs: RUN_COUNT, execute: streaming.execute, writeLog: streaming.writeLog, now });
	const summary = streaming.withMeasuredSeconds(measured);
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
