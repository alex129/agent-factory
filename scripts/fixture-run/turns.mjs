import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, statSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTempDir } from '../fixture-project.mjs';
import { main as runState } from '../run-state.ts';
import { appendMetrics, createRun, git, launchOf, metricsOf, NOW, okNext, PRODUCTION, read, write, writeSummary } from './project.mjs';

export const FIX_LIST = '.agent-runs/fixlist_r1.md';
export const OUT_OF_HAND = 'Out: F1 issue EVAL-2\n';
export const RED_FILE = 'apps/api/src/orders/total.test.ts';
export const LOCK = '.agent-runs/red-lock_backend.md';
export const DELIVER_ANSWER = '.agent-runs/answer_deliver.md';
export const RESULT_FILE = '.agent-runs/result_none.md';

export function reportOf(run, launch) {
	const path = read(run.root, launch.file).match(/^Report: (\S+)/m)?.[1];
	assert.ok(path, `${launch.file} names no report`);
	return path;
}

function declare(run, launch, word) {
	const report = reportOf(run, launch);
	const record = read(run.root, launch.file).match(/^Reply: .* reply \S+ <word> --record (\S+)$/m)?.[1];
	assert.ok(record, `${launch.file} has no Reply: line`);
	const result = runState(['reply', report, word, '--record', record], { cwd: run.root, now: NOW });
	assert.equal(result.code, 0, result.stderr);
}

export function writeReport(run, launch, text) {
	const report = reportOf(run, launch);
	const launched = statSync(join(run.root, launch.file)).mtimeMs;
	do write(run.root, report, text);
	while (statSync(join(run.root, report)).mtimeMs <= launched);
}

export function submit(run, launch, text) {
	writeReport(run, launch, text);
	const word = text.match(/^Status: (\S+)$/m)?.[1];
	if (word) declare(run, launch, word);
}

export function cycleReport({ status = 'done', created = [PRODUCTION], disputed = 'None', issues = 'None' } = {}) {
	return [
		`Status: ${status}`,
		'',
		'## Report: none cycle EVAL-1',
		'',
		'### Files',
		`- Created: ${created.join(', ')}`,
		'- Modified: None',
		'',
		'### Disputed tests',
		disputed,
		'',
		'### Issues',
		issues,
		'',
	].join('\n');
}

export const fixReport = (issues = 'None') => cycleReport({ created: ['None'], issues }).replace('- Modified: None', `- Modified: ${PRODUCTION}`);

export function commitRed(run, files = [RED_FILE]) {
	for (const file of files) write(run.root, file, 'export const red = 1;\n');
	git(run.root, 'add', '--', ...files);
	git(run.root, 'commit', '--quiet', '-m', 'test(orders): order total — red (EVAL-1)', '-m', 'Agent-Environment: backend');
	appendMetrics(run, `batch red ${git(run.root, 'rev-parse', 'HEAD')}`);
	write(run.root, LOCK, `${files.join('\n')}\n`);
}

export function startCycle(options) {
	const run = createRun(options);
	const launch = launchOf(okNext(run), 'developer');
	return { run, launch };
}

export function cycleDone({ arrange = () => {}, created = [], ...options } = {}) {
	const { run, launch } = startCycle(options);
	commitRed(run);
	write(run.root, PRODUCTION, 'export const total = 1;\n');
	arrange(run);
	submit(run, launch, cycleReport({ created: [PRODUCTION, ...created] }));
	return { run, result: okNext(run) };
}

export function worktreeTree(run) {
	const directory = createTempDir('af-index');
	const index = join(directory, 'index');
	const source = resolve(run.root, git(run.root, 'rev-parse', '--git-path', 'index'));
	const seconds = Number(statSync(source, { bigint: true }).mtimeMs / 1000n);
	copyFileSync(source, index);
	utimesSync(index, seconds, seconds);
	const env = { ...process.env, GIT_INDEX_FILE: index };
	const withIndex = (...args) => spawnSync('git', args, { cwd: run.root, env, encoding: 'utf8' }).stdout.trim();
	withIndex('add', '-A');
	withIndex('rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.agent-runs');
	return withIndex('write-tree');
}

export function verifyReport(run, launch, outcome) {
	const tests = outcome === 'PASS' ? '' : '\n```text\nFAIL apps/api/src/orders/total.test.ts > should total\n```\n';
	submit(
		run,
		launch,
		`Status: done\n\n## Verify-Runner Report: none run 1\n\n### Commands\n| Command | Result | Output tail |\n|---|---|---|\n| \`pnpm test\` | ${outcome} | see below |\n${tests}`,
	);
	appendMetrics(run, `verify gate ${outcome} ${worktreeTree(run)} pnpm test`);
}

export function reviewReport(findings = []) {
	return `Status: done\n\n## Review\n\n\`\`\`json findings\n${JSON.stringify(findings)}\n\`\`\`\n`;
}

export const answerOfTurn = (turn) => (turn === 1 ? DELIVER_ANSWER : `.agent-runs/answer_deliver-r${turn}.md`);

export function requestChange(run, file = PRODUCTION, turn = 1) {
	write(run.root, answerOfTurn(turn), '- apply the tax\n');
	const launch = launchOf(okNext(run), 'developer');
	write(run.root, file, `export const total = ${turn + 1};\n`);
	submit(run, launch, fixReport());
	return { launch, verification: okNext(run) };
}

export const failedLines = (run) => metricsOf(run).filter((line) => line.startsWith('failed '));

export const launchesRecorded = (run, pattern) => metricsOf(run).filter((line) => pattern.test(line));

export function verified(outcome, options) {
	const { run, result } = cycleDone(options);
	const launch = launchOf(result, 'verify-runner');
	verifyReport(run, launch, outcome);
	return { run, result: okNext(run) };
}

export function finding(severity, overrides = {}) {
	return {
		severity,
		category: 'Correctness',
		file: PRODUCTION,
		line: 1,
		claim: 'the total ignores the tax of the order',
		evidence: 'total.ts returns a constant',
		rule: null,
		repro: null,
		prior: null,
		reopens: null,
		...overrides,
	};
}

export function reviewed(findings, options) {
	const { run, result } = verified('PASS', options);
	const launch = launchOf(result, 'reviewer');
	submit(run, launch, reviewReport(findings));
	return { run, result: okNext(run) };
}

export function changesRequested(options) {
	const { run, result } = reviewed([finding('CRITICAL')], options);
	const verifier = launchOf(result, 'finding-verifier');
	submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
	return { run, result: okNext(run) };
}

export function delivering({ run }) {
	writeSummary(run);
	return { run, launch: launchOf(okNext(run), 'deliverer') };
}

export function delivered(word = 'done', options) {
	const { run, launch } = delivering(reviewed([], options));
	submit(run, launch, `Status: ${word}\n\n## Delivery\n`);
	return { run, result: okNext(run) };
}

export function assertApprovedResult(run) {
	assert.equal(launchesRecorded(run, /^end /).at(-1), 'end approved');
	assert.match(read(run.root, RESULT_FILE), /^Verdict: APPROVED$/m);
}
