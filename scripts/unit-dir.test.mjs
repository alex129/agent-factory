import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { uncoveredTests } from './orchestrate/coverage.ts';
import { listedTests } from './orchestrate/listed-tests.ts';
import { unitFileCommand } from './probe-tests/command.ts';
import { Refusal } from './run-state/refusal.ts';
import { worktreeTree } from './run-state/tree.ts';
import { acceptedCommand } from './run-state/verification.ts';

const roots = [];
after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

const UNIT = { id: 'unit', files: ['pkg/**/*.test.js'], run_file: 'runner <file>', dir: 'pkg' };

function coveredRun(command) {
	const root = mkdtempSync(join(tmpdir(), 'coverage-'));
	roots.push(root);
	execFileSync('git', ['init', '-q'], { cwd: root });
	write(root, '.gitignore', '.agent-runs/\n');
	write(root, 'pkg/src/a.test.js', 'export const a = 1;\n');
	write(root, '.agent-runs/answer_blast.md', '## Tests\n\n- `pkg/src/a.test.js`\n');
	write(root, '.agent-runs/metrics_none.md', `issue EVAL-1\nverify gate PASS ${worktreeTree(root)} ${command}\n`);
	const environment = { id: 'a', paths: ['pkg/'], checks: [], tests: [UNIT] };
	return { cwd: root, change: 'none', now: () => new Date(0), binding: { environments: [environment], tests: { verification: {} } } };
}

const sharedRunFile = (id, checkedBy) => ({
	id,
	paths: [`packages/${id}/`],
	checks: [`pnpm --filter @x/${checkedBy} exec vitest run <file>`],
	tests: [{ id: 'unit', files: [`packages/${id}/**/*.test.ts`], run_file: 'pnpm --filter <pkg> exec vitest run <file>', dir: `packages/${id}` }],
});

function sharedRunFileRun(command, checkedBy = (id) => id) {
	const root = mkdtempSync(join(tmpdir(), 'coverage-'));
	roots.push(root);
	execFileSync('git', ['init', '-q'], { cwd: root });
	write(root, '.gitignore', '.agent-runs/\n');
	for (const id of ['a', 'b']) write(root, `packages/${id}/src/index.test.ts`, 'export const a = 1;\n');
	write(root, '.agent-runs/answer_blast.md', '## Tests\n\n- `packages/a/src/index.test.ts`\n');
	write(root, '.agent-runs/metrics_none.md', `issue EVAL-1\nverify gate PASS ${worktreeTree(root)} ${command}\n`);
	const binding = { environments: ['a', 'b'].map((id) => sharedRunFile(id, checkedBy(id))), tests: { verification: {} } };
	return { cwd: root, change: 'none', now: () => new Date(0), binding };
}

describe('the coverage of a listed test when two environments share a run_file', () => {
	test('should not count it as run when the recorded command is the check of the other environment', () => {
		const run = sharedRunFileRun('pnpm --filter @x/b exec vitest run src/index.test.ts');

		assert.deepEqual(uncoveredTests(run, 1, false), ['packages/a/src/index.test.ts']);
	});

	test('should count it as run when the recorded command is the check of its environment', () => {
		const run = sharedRunFileRun('pnpm --filter @x/a exec vitest run src/index.test.ts');

		assert.deepEqual(uncoveredTests(run, 1, false), []);
	});
});

describe('the coverage of a listed test when two environments share a check', () => {
	test('should count it as run when the recorded command is the check of both environments', () => {
		const run = sharedRunFileRun('pnpm --filter @x/a exec vitest run src/index.test.ts', () => 'a');

		assert.deepEqual(uncoveredTests(run, 1, false), []);
	});
});

function ownedByOtherRun(command, dirs = {}) {
	const root = mkdtempSync(join(tmpdir(), 'coverage-'));
	roots.push(root);
	execFileSync('git', ['init', '-q'], { cwd: root });
	write(root, '.gitignore', '.agent-runs/\n');
	write(root, 'a/x.test.ts', 'export const a = 1;\n');
	write(root, '.agent-runs/answer_blast.md', '## Tests\n\n- `a/x.test.ts`\n');
	write(root, '.agent-runs/metrics_none.md', `issue EVAL-1\nverify gate PASS ${worktreeTree(root)} ${command}\n`);
	const environments = ['a', 'b'].map((id) => ({
		id,
		paths: [`${id}/`],
		checks: id === 'b' ? ['vitest run <file>'] : [],
		tests: [{ id: 'unit', files: [`${id}/**/*.test.ts`], run_file: 'vitest run <file>', ...(dirs[id] && { dir: dirs[id] }) }],
	}));
	return { cwd: root, change: 'none', now: () => new Date(0), binding: { environments, tests: { verification: {} } } };
}

describe('the coverage of a listed test when only another environment holds a matching check', () => {
	test('should count it as run when neither environment declares dir', () => {
		assert.deepEqual(uncoveredTests(ownedByOtherRun('vitest run a/x.test.ts'), 1, false), []);
	});

	test('should not count it as run when only the check owner declares dir', () => {
		const run = ownedByOtherRun('vitest run a/x.test.ts', { b: 'b' });

		assert.deepEqual(uncoveredTests(run, 1, false), ['a/x.test.ts']);
	});

	test('should not count it as run when only the environment of the file declares dir', () => {
		const run = ownedByOtherRun('vitest run x.test.ts', { a: 'a' });

		assert.deepEqual(uncoveredTests(run, 1, false), ['a/x.test.ts']);
	});
});

describe('the coverage of a listed test with dir', () => {
	test('should count it as run when the recorded path is relative to dir', () => {
		assert.deepEqual(uncoveredTests(coveredRun('runner src/a.test.js'), 1, false), []);
	});

	test('should not count it as run when the recorded path is another file', () => {
		assert.deepEqual(uncoveredTests(coveredRun('runner src/b.test.js'), 1, false), ['pkg/src/a.test.js']);
	});
});

const commandFor = (unit, checks = []) =>
	unitFileCommand({ environment: { checks, tests: [{ id: 'unit', files: [], ...unit }] }, file: 'src/a.test.js' });

describe('the unit file command the probe runs', () => {
	test('should replace the file of a concrete check with the probed one', () => {
		assert.equal(commandFor({ run_file: 'runner <pkg> <file>' }, ['lint', 'runner one src/other.test.js']), 'runner one src/a.test.js');
	});

	test('should take the whole run with the file when it matches the run_file', () => {
		assert.equal(commandFor({ run_file: 'runner run <file>', run: 'runner run' }), 'runner run src/a.test.js');
	});

	test('should drop the optional groups of the run_file', () => {
		assert.equal(commandFor({ run_file: 'runner [--project <unit project>] <file>' }), 'runner src/a.test.js');
	});

	test('should give no command when the run_file holds another placeholder', () => {
		assert.equal(commandFor({ run_file: 'runner <pkg> <file>' }), undefined);
	});
});

describe('the command verify-accept records with dir', () => {
	test('should keep the command as given when its file no longer exists', () => {
		const root = mkdtempSync(join(tmpdir(), 'accepted-'));
		roots.push(root);
		write(root, '.agent-factory/binding.json', JSON.stringify({ environments: [{ id: 'a', checks: [], unit: UNIT }] }));

		assert.equal(acceptedCommand(root, 'runner pkg/src/gone.test.js'), 'runner pkg/src/gone.test.js');
	});
});

describe('an answer of the blast radius with no Tests section', () => {
	function answeredRun(record) {
		const run = coveredRun('runner src/a.test.js');
		write(run.cwd, '.agent-runs/answer_blast.md', 'Nothing else.\n');
		write(run.cwd, '.agent-runs/metrics_none.md', record);
		return run;
	}

	test('should be refused when the review has not started', () => {
		assert.throws(() => listedTests(answeredRun('issue EVAL-1\n')), Refusal);
	});

	test('should list no test when the review has started', () => {
		assert.deepEqual(listedTests(answeredRun('issue EVAL-1\nround 1 first start 2026-01-01T00:00:00Z\n')), []);
	});
});
