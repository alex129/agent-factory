import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { disposeFixtureProjects } from './fixture-project.mjs';
import { createRun, git, metricsOf, NOW, write } from './fixture-run/project.mjs';
import { fixNumber, keepFixStarts } from './orchestrate/fix-numbers.ts';
import { createRun as createEngineRun } from './orchestrate/walk.ts';
import { main as runState } from './run-state.ts';

after(() => disposeFixtureProjects());

const FAMILIES = ['fix', 'fix after approval', 'fix-tests'];

function project(...batches) {
	const run = createRun();
	commit(run, ...batches);
	return run;
}

function commit(run, ...batches) {
	for (const batch of batches) git(run.root, 'commit', '--quiet', '--allow-empty', '-m', `feat(orders): order total — ${batch} (EVAL-1)`);
}

function init(run, ...flags) {
	const identity = metricsOf(run).filter((line) => /^(issue|size|environments|context|harnessVersion) /.test(line));
	const result = runState(['init', ...flags, ...identity.map((line) => line.replace(' ', '='))], { cwd: run.root, now: NOW });
	assert.equal(result.code, 0, result.stderr);
}

const engineRun = (run) => createEngineRun({ cwd: run.root, now: NOW }, { modes: run.modes });

function numbersOfFirstFix(run) {
	const engine = engineRun(run);
	keepFixStarts(engine);
	return FAMILIES.map((family) => fixNumber(engine, family, 1));
}

describe('the number of a fix', () => {
	const resumed = [
		['the branch has no fix', [], [1, 1, 1]],
		['the highest fix is not the last one committed', ['fix 3', 'fix 2'], [4, 1, 1]],
		['only the second fix of the highest round names it', ['fix 1', 'fix 4b'], [5, 1, 1]],
		['the highest number has two digits', ['fix 9', 'fix 10'], [11, 1, 1]],
		['each family has its own commits', ['fix 2', 'fix after approval 3', 'fix-tests4'], [3, 4, 5]],
		['the commits name a final run or another batch', ['green', 'fix1-tests', 'final1-tests'], [1, 1, 1]],
	];
	for (const [name, batches, expected] of resumed) {
		test(`should follow the highest number of each family when a run is resumed and ${name}`, () => {
			const run = project(...batches);
			init(run, '--resume');

			assert.deepEqual(numbersOfFirstFix(run), expected);
		});
	}

	test('should keep the number of the round when the run is not resumed and the branch already has fixes', () => {
		const run = project('fix 3', 'fix after approval 2', 'fix-tests5');

		assert.deepEqual(numbersOfFirstFix(run), [1, 1, 1]);
	});

	test('should not count a fix of the base branch when a run is resumed', () => {
		const run = project('fix 7');
		git(run.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		init(run, '--resume');

		assert.deepEqual(numbersOfFirstFix(run), [1, 1, 1]);
	});

	test('should read the branch again when a resume finds the numbers of another branch', () => {
		const run = project();
		numbersOfFirstFix(run);
		git(run.root, 'checkout', '--quiet', '-b', 'eval-2');
		commit(run, 'fix 2');
		write(run.root, '.agent-runs/metrics_none.md', '');
		const result = runState(['init', '--resume', 'issue=EVAL-2'], { cwd: run.root, now: NOW });
		assert.equal(result.code, 0, result.stderr);

		assert.deepEqual(numbersOfFirstFix(run), [3, 1, 1]);
	});

	test('should drop the numbers of an earlier run when a new run starts in the same worktree', () => {
		const run = project('fix 2');
		init(run, '--resume');
		numbersOfFirstFix(run);
		init(run);

		assert.deepEqual(numbersOfFirstFix(run), [1, 1, 1]);
	});

	test('should give the number of the run when no starting number was kept', () => {
		const run = project('fix 2');

		assert.equal(fixNumber(engineRun(run), 'fix', 2), 2);
	});
});
