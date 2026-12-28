import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { disposeFixtureProjects } from './fixture-project.mjs';
import { createRun, git, metricsOf, NOW, write } from './fixture-run/project.mjs';
import { fixNumber } from './orchestrate/fix-numbers.ts';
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
	for (const batch of batches)
		git(run.root, 'commit', '--quiet', '--allow-empty', '-m', `feat(orders): order total — ${batch.includes('(') ? batch : `${batch} (EVAL-1)`}`);
}

function init(run, ...flags) {
	const identity = metricsOf(run).filter((line) => /^(issue|size|environments|context|harnessVersion) /.test(line));
	const result = runState(['init', ...flags, ...identity.map((line) => line.replace(' ', '='))], { cwd: run.root, now: NOW });
	assert.equal(result.code, 0, result.stderr);
}

function resumedProject(...batches) {
	const run = project(...batches);
	init(run, '--resume');
	return run;
}

const numberOf = (run, family, round) => fixNumber(createEngineRun({ cwd: run.root, now: NOW }, { modes: run.modes }), family, round);

const numbersOfFirstRound = (run) => FAMILIES.map((family) => numberOf(run, family, 1));

describe('the number of a fix', () => {
	const resumed = [
		['the branch has no fix', [], [1, 1, 1]],
		['the highest fix is not the last one committed', ['fix 3', 'fix 2'], [4, 1, 1]],
		['only the second fix of the highest round names it', ['fix 1', 'fix 4b'], [5, 1, 1]],
		['the highest number has two digits', ['fix 9', 'fix 10'], [11, 1, 1]],
		['each family has its own commits', ['fix 2', 'fix after approval 3', 'fix-tests4'], [3, 4, 5]],
		['only the test kind fix of a round names it', ['fix10-tests'], [11, 1, 1]],
		['only the test kind fix of a second fix names it', ['fix3b-tests'], [4, 1, 1]],
		['the fix after approval has two digits', ['fix after approval 10'], [1, 11, 1]],
		['the verification fix has two digits', ['fix-tests10'], [1, 1, 11]],
		['the commits name a final run or another batch', ['green', 'final1-tests'], [1, 1, 1]],
		['a subject only ends like a fix', ['quick fix 7', 'quick fix7-tests', 'quick fix after approval 7', 'quick fix-tests7'], [1, 1, 1]],
		['a subject only starts like a fix', ['fix 7 again', 'fix7-tests again', 'fix after approval 7b', 'fix-tests7b'], [1, 1, 1]],
		[
			'a subject goes on after the issue',
			['fix 7 (EVAL-1) again', 'fix7-tests (EVAL-1) again', 'fix after approval 7 (EVAL-1) again', 'fix-tests7 (EVAL-1) again'],
			[1, 1, 1],
		],
	];
	for (const [name, batches, expected] of resumed) {
		test(`should follow the highest number of each family when a run is resumed and ${name}`, () => {
			const run = resumedProject(...batches);

			assert.deepEqual(numbersOfFirstRound(run), expected);
		});
	}

	test('should give the number of the round when the run is not resumed and the branch already has fixes', () => {
		const run = project('fix 3', 'fix after approval 2', 'fix-tests5');

		assert.deepEqual(numbersOfFirstRound(run), [1, 1, 1]);
		assert.equal(numberOf(run, 'fix', 2), 2);
	});

	test('should give the number of the round when the run is not resumed and another number was kept for it', () => {
		const run = project();
		write(run.root, '.agent-runs/fix-numbers_none.md', `branch ${git(run.root, 'branch', '--show-current')}\nfix 1 9\n`);

		assert.equal(numberOf(run, 'fix', 1), 1);
	});

	test('should keep the number of a round when its commit and later ones are on the branch', () => {
		const run = resumedProject('fix 1');
		numberOf(run, 'fix', 1);
		commit(run, 'fix 2', 'fix 3');

		assert.equal(numberOf(run, 'fix', 1), 2);
	});

	test('should take the number above the branch when a later round starts after another commit', () => {
		const run = resumedProject('fix 1');
		numberOf(run, 'fix', 1);
		commit(run, 'fix 2', 'fix 3');

		assert.equal(numberOf(run, 'fix', 2), 4);
	});

	test('should not repeat a number when the earlier round made no commit', () => {
		const run = resumedProject('fix 1');
		numberOf(run, 'fix', 1);

		assert.equal(numberOf(run, 'fix', 2), 3);
	});

	test('should not count a fix of the base branch when a run is resumed', () => {
		const run = project('fix 7');
		git(run.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		init(run, '--resume');

		assert.deepEqual(numbersOfFirstRound(run), [1, 1, 1]);
	});

	test('should read the branch again when a resume finds the numbers of another branch', () => {
		const run = project();
		numbersOfFirstRound(run);
		git(run.root, 'checkout', '--quiet', '-b', 'eval-2');
		commit(run, 'fix 2');
		write(run.root, '.agent-runs/metrics_none.md', '');
		const result = runState(['init', '--resume', 'issue=EVAL-2'], { cwd: run.root, now: NOW });
		assert.equal(result.code, 0, result.stderr);

		assert.deepEqual(numbersOfFirstRound(run), [3, 1, 1]);
	});

	test('should drop the numbers of an earlier run when a new run starts in the same worktree', () => {
		const run = resumedProject('fix 2');
		numbersOfFirstRound(run);
		init(run);
		init(run, '--resume');
		commit(run, 'fix 5');

		assert.deepEqual(numbersOfFirstRound(run), [6, 1, 1]);
	});
});
