import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const COMPARE = join(PACKAGE_ROOT, 'acceptance', 'fluxput', 'compare.mjs');
const BINDING_FILE = 'harness/project.yaml';
const REVIEWED_OUTPUT = 'CLAUDE.md';
const REVIEWED_LINE = 'ZZ reviewed committed-only line';
const UNREVIEWED_OUTPUT = '.claude/agents/leader.md';
const UNREVIEWED_LINE = 'ZZ unreviewed committed-only line';
const CHANGED_LINE = 'ZZ changed reviewed line';
const MISSING_MODULE = /ERR_MODULE_NOT_FOUND|Cannot find module/;
const GIT_ENV = {
	...process.env,
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_AUTHOR_NAME: 'Acceptance Test',
	GIT_AUTHOR_EMAIL: 'acceptance@test.invalid',
	GIT_COMMITTER_NAME: 'Acceptance Test',
	GIT_COMMITTER_EMAIL: 'acceptance@test.invalid',
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function git(repo, ...args) {
	const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, env: GIT_ENV, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
	return result.stdout;
}

function commitAll(repo, message) {
	git(repo, 'add', '-A');
	git(repo, 'commit', '-q', '-m', message);
}

function syntheticCheckout() {
	const checkout = tempDir('acceptance-checkout-');
	mkdirSync(join(checkout, 'harness'), { recursive: true });
	copyFileSync(join(PACKAGE_ROOT, BINDING_FILE), join(checkout, BINDING_FILE));
	const build = spawnSync(process.execPath, [CLI, 'build', '--project', checkout], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
	assert.equal(build.status, 0, build.stderr);
	git(checkout, 'init', '-q', '-b', 'main');
	commitAll(checkout, 'outputs as the package builds them');
	appendFileSync(join(checkout, REVIEWED_OUTPUT), `\n${REVIEWED_LINE}\n`);
	commitAll(checkout, 'committed outputs with a reviewed difference');
	const golden = join(tempDir('acceptance-golden-'), 'golden.diff');
	writeFileSync(golden, git(checkout, 'diff', '--no-color', 'HEAD', 'HEAD~1'));
	return { checkout, golden };
}

function runCompare({ checkout, golden }) {
	const result = spawnSync(process.execPath, [COMPARE, '--checkout', checkout, '--golden', golden], { cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 120_000 });
	return { status: result.status, stdout: result.stdout, stderr: result.stderr, output: `${result.stdout}\n${result.stderr}` };
}

function replaceInOutput(checkout, relativePath, from, to) {
	const file = join(checkout, relativePath);
	const text = readFileSync(file, 'utf8');
	assert.ok(text.includes(from), `${relativePath} does not hold ${from}`);
	writeFileSync(file, text.replace(from, to));
}

function assertFailedWith(run, counts) {
	assert.notEqual(run.status, 0, run.output);
	assert.doesNotMatch(run.output, MISSING_MODULE);
	assert.ok(
		run.stderr.includes(`acceptance comparison failed: ${counts.unreviewed} unreviewed hunk(s), ${counts.stale} stale golden hunk(s)`),
		`the failure does not count ${counts.unreviewed} unreviewed and ${counts.stale} stale hunks: ${run.output}`,
	);
}

function hunkMessages(run, kind) {
	const prefix = kind === 'unreviewed' ? 'unreviewed difference in ' : 'golden diff hunk no longer produced in ';
	return run.stderr.split('\n\n').filter((message) => message.startsWith(prefix));
}

describe('Fluxput acceptance comparison', () => {
	test("should exit zero when the build's difference from the committed outputs equals the golden diff", () => {
		const run = runCompare(syntheticCheckout());
		assert.equal(run.status, 0, run.output);
		assert.ok(
			run.stdout.includes('acceptance comparison ok: the build differs from the committed outputs exactly by the 1 hunk(s) of the golden diff'),
			`the comparison does not report the one reviewed hunk: ${run.output}`,
		);
		assert.equal(run.stderr, '', run.output);
	});

	test('should fail naming the output file and the hunk when the build gains a difference the golden diff does not hold', () => {
		const project = syntheticCheckout();
		appendFileSync(join(project.checkout, UNREVIEWED_OUTPUT), `\n${UNREVIEWED_LINE}\n`);
		commitAll(project.checkout, 'committed outputs with an unreviewed difference');
		const run = runCompare(project);
		assertFailedWith(run, { unreviewed: 1, stale: 0 });
		const [unreviewed] = hunkMessages(run, 'unreviewed');
		assert.ok(unreviewed?.startsWith(`unreviewed difference in ${UNREVIEWED_OUTPUT} `), `no unreviewed hunk named ${UNREVIEWED_OUTPUT}: ${run.output}`);
		assert.ok(unreviewed.includes(`-${UNREVIEWED_LINE}`), `the unreviewed hunk does not show the removed line: ${run.output}`);
		assert.ok(!unreviewed.includes(REVIEWED_LINE), `the reviewed hunk is reported as unreviewed: ${run.output}`);
	});

	test('should fail naming the output file and the golden hunk when the golden diff holds a hunk the build no longer produces', () => {
		const project = syntheticCheckout();
		replaceInOutput(project.checkout, REVIEWED_OUTPUT, `\n${REVIEWED_LINE}\n`, '');
		commitAll(project.checkout, 'committed outputs back to what the package builds');
		const run = runCompare(project);
		assertFailedWith(run, { unreviewed: 0, stale: 1 });
		const [stale] = hunkMessages(run, 'stale');
		assert.ok(stale?.startsWith(`golden diff hunk no longer produced in ${REVIEWED_OUTPUT} `), `no stale hunk named ${REVIEWED_OUTPUT}: ${run.output}`);
		assert.ok(stale.includes(`-${REVIEWED_LINE}`), `the stale hunk does not show the golden line: ${run.output}`);
	});

	test('should fail reporting the build hunk as unreviewed and the golden hunk as stale when a reviewed hunk changes', () => {
		const project = syntheticCheckout();
		replaceInOutput(project.checkout, REVIEWED_OUTPUT, REVIEWED_LINE, CHANGED_LINE);
		commitAll(project.checkout, 'committed outputs with a changed reviewed difference');
		const run = runCompare(project);
		assertFailedWith(run, { unreviewed: 1, stale: 1 });
		const [unreviewed] = hunkMessages(run, 'unreviewed');
		const [stale] = hunkMessages(run, 'stale');
		assert.deepEqual(
			{
				unreviewed: unreviewed?.startsWith(`unreviewed difference in ${REVIEWED_OUTPUT} `) && unreviewed.includes(`-${CHANGED_LINE}`),
				stale: stale?.startsWith(`golden diff hunk no longer produced in ${REVIEWED_OUTPUT} `) && stale.includes(`-${REVIEWED_LINE}`),
			},
			{ unreviewed: true, stale: true },
			run.output,
		);
	});
});
