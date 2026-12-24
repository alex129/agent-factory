import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { finalCommandsPass, recordedRedCommits, redTestsPassAtFinal } from '../evals/run/red-commits.ts';

const roots = [];
after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir() {
	const root = mkdtempSync(join(tmpdir(), 'gate-'));
	roots.push(root);
	return root;
}

const PASS = 'node -e "process.exit(0)"';
const FAIL = 'node -e "process.exit(1)"';
const mark = (name) => `node -e "require('node:fs').appendFileSync('marks', '${name};')" --`;

const environment = (id, { checks, run, files = [] } = {}) => ({
	id,
	paths: [`${id}/`],
	checks,
	tests: run === undefined && files.length === 0 ? [] : [{ id: 'unit', files, run, run_file: 'one <file>' }],
});

describe('the eval gate commands', () => {
	test('should run every distinct gate command once when the environments share one', () => {
		const workdir = tempDir();
		const binding = {
			environments: [environment('api', { checks: [mark('shared')], run: mark('api') }), environment('web', { checks: [mark('shared')] })],
			test_commands: [],
		};

		assert.equal(finalCommandsPass(workdir, binding), true);
		assert.ok(existsSync(join(workdir, 'marks')), 'no gate command ran');
		assert.deepEqual(readFileSync(join(workdir, 'marks'), 'utf8').split(';').filter(Boolean).sort(), ['api', 'shared']);
	});

	test('should fail when the unit run of one environment fails', () => {
		const binding = { environments: [environment('api', { checks: [PASS], run: FAIL })], test_commands: [] };

		assert.equal(finalCommandsPass(tempDir(), binding), false);
	});

	test('should fail when no environment has a gate command', () => {
		const binding = { environments: [environment('api')], test_commands: [] };

		assert.equal(finalCommandsPass(tempDir(), binding), false);
	});

	test('should run the red files with the unit run of their environment', () => {
		const binding = { environments: [environment('api', { run: mark('api'), files: ['api/**/*.test.mjs'] })] };
		const workdir = tempDir();

		assert.equal(redTestsPassAtFinal(workdir, binding, [{ phase: 'red', sha: 'x', files: ['api/a.test.mjs'] }]), true);
		assert.equal(readFileSync(join(workdir, 'marks'), 'utf8'), 'api;');
	});

	test('should take as red files those of the unit globs of every environment', () => {
		const workdir = tempDir();
		const files = ['api/a.test.mjs', 'web/b.spec.mjs', 'web/c.mjs'];
		for (const file of files) {
			mkdirSync(dirname(join(workdir, file)), { recursive: true });
			writeFileSync(join(workdir, file), 'x\n');
		}
		const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: workdir, encoding: 'utf8' });
		git('init', '-q');
		git('add', '-A');
		git('commit', '-q', '-m', 'red');
		const binding = {
			environments: [
				environment('api', { files: ['api/**/*.test.mjs'], run: PASS }),
				environment('web', { files: ['web/**/*.spec.mjs'], run: PASS }),
			],
		};

		const [commit] = recordedRedCommits(workdir, binding, `batch red ${git('rev-parse', 'HEAD').trim()}\n`);

		assert.deepEqual(commit.files, ['api/a.test.mjs', 'web/b.spec.mjs']);
	});
});
