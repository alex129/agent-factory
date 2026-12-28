import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { PROTECTED_LOCK_NAME } from '../hooks/lib/protected-lock.ts';
import { disposeFixtureProjects } from './fixture-project.mjs';
import {
	backendEntry,
	createRun,
	git,
	launchNamesOf,
	metricsOf,
	okNext,
	onlyUnitKinds,
	planOf,
	read,
	rolesOf,
	write,
} from './fixture-run/project.mjs';

const RAN = '.agent-runs/ran.txt';
const USABLE = '.agent-runs/browser-usable';
const PROTECTED = 'apps/api/src/orders/legacy.test.ts';
const PROVE = `echo proved >> ${RAN}; test -f ${USABLE}`;

after(() => disposeFixtureProjects());

const kind = (id, ready) => ({
	id,
	files: [`apps/api/${id}/**/*.test.ts`],
	skill: 'api-handlers',
	run_file: 'pnpm vitest run <file>',
	captures: false,
	in_session: false,
	ready,
});

const withKinds = (kindsByEnvironment) => (binding) => {
	onlyUnitKinds(binding);
	for (const [id, kinds] of Object.entries(kindsByEnvironment)) {
		binding.environments.find((entry) => entry.id === id).tests.push(...kinds);
	}
};

const readyRun = (command, options = {}) => createRun({ binding: withKinds({ backend: [kind('browser', command)] }), ...options });

const ranLines = (run) => read(run.root, RAN).split('\n').filter(Boolean);

const readyMarks = (run) => metricsOf(run).filter((line) => line.startsWith('accept ready'));

const launchLines = (run) => metricsOf(run).filter((line) => line.startsWith('launch '));

const endLines = (run) => metricsOf(run).filter((line) => line.startsWith('end '));

const repair = (run) => write(run.root, USABLE, 'yes\n');

function forgetReadyMark(run) {
	const file = join(run.root, '.agent-runs', 'metrics_none.md');
	const kept = metricsOf(run).filter((line) => !line.startsWith('accept ready'));
	writeFileSync(file, `${kept.join('\n')}\n`);
}

describe('next: the ready command of a test kind that fails', () => {
	const noisy = 'for i in $(seq 1 50); do echo line-$i; done; echo boom-stderr >&2; exit 3';

	test('should print the command and the last 40 lines of its stdout and stderr when ready fails', () => {
		const run = readyRun(noisy);

		const { stdout } = okNext(run);

		assert.ok(stdout.includes(noisy), stdout);
		assert.match(stdout, /^line-12$/m);
		assert.match(stdout, /^line-50$/m);
		assert.match(stdout, /^boom-stderr$/m);
		assert.doesNotMatch(stdout, /^line-11$/m);
	});

	test('should name a log holding the whole output and say to run next again when ready fails', () => {
		const run = readyRun(noisy);

		const { stdout } = okNext(run);

		const log = stdout.match(/\.agent-runs\/[\w.-]+\.log/)?.[0];
		assert.ok(log, stdout);
		assert.match(read(run.root, log), /^line-1$/m);
		assert.match(read(run.root, log), /^boom-stderr$/m);
		assert.match(stdout, /\bnext\b.*\bagain\b/i);
	});

	test('should record no developer launch, commit nothing and write no protected lock when ready fails', () => {
		const run = readyRun('exit 1', {
			plan: planOf({ envs: [backendEntry({ protectedTests: [PROTECTED] })] }),
			baseFiles: { [PROTECTED]: 'export const kept = true;\n' },
		});
		const head = git(run.root, 'rev-parse', 'HEAD');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), []);
		assert.deepEqual(launchLines(run), []);
		assert.equal(git(run.root, 'rev-parse', 'HEAD'), head);
		assert.equal(existsSync(join(run.root, '.agent-runs', PROTECTED_LOCK_NAME)), false);
	});

	test('should print a final step with no Then, Launch or Run line and ask for no summary when ready fails', () => {
		const run = readyRun('exit 1');

		const { stdout } = okNext(run);

		assert.match(stdout, /^Step: /);
		assert.doesNotMatch(stdout, /^(Then|Launch|Run):/m);
		assert.doesNotMatch(stdout, /summary/i);
	});

	test('should leave end early recorded once as the last end line when ready fails on several nexts', () => {
		const run = readyRun(PROVE);

		okNext(run);
		okNext(run);
		okNext(run);

		assert.deepEqual(endLines(run), ['end early']);
		assert.deepEqual(readyMarks(run), []);
		assert.equal(ranLines(run).length, 3);
	});
});

describe('next: the ready command of a test kind that passes', () => {
	test('should go on to the developer launch in the same next when ready passes after a failure', () => {
		const run = readyRun(PROVE);
		okNext(run);
		repair(run);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.equal(readyMarks(run).length, 1);
		assert.equal(ranLines(run).length, 2);
	});

	test('should record the success once and not run the command again when next is repeated', () => {
		const run = readyRun(PROVE);
		repair(run);

		okNext(run);
		okNext(run);
		okNext(run);

		assert.deepEqual(readyMarks(run), ['accept ready']);
		assert.equal(ranLines(run).length, 1);
	});

	test('should prove it again when the run record lacks the ready mark', () => {
		const run = readyRun(PROVE);
		repair(run);
		okNext(run);
		forgetReadyMark(run);

		okNext(run);

		assert.equal(ranLines(run).length, 2);
		assert.equal(readyMarks(run).length, 1);
	});
});

describe('next: which ready commands run', () => {
	test('should run nothing and write no mark when no kind declares ready', () => {
		const run = createRun({ binding: withKinds({ backend: [kind('browser', undefined)] }) });

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.deepEqual(readyMarks(run), []);
	});

	test('should not run the ready of an environment the plan does not touch', () => {
		const run = createRun({ binding: withKinds({ web: [kind('browser', `echo web >> ${RAN}; exit 1`)] }) });

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.deepEqual(ranLines(run), []);
	});

	test('should run a command once when two kinds declare the same one', () => {
		const command = `echo shared >> ${RAN}`;
		const run = createRun({ binding: withKinds({ backend: [kind('browser', command), kind('visual', command)] }) });

		okNext(run);

		assert.deepEqual(ranLines(run), ['shared']);
	});

	test('should run each command and stop before the developer launch when the second of two fails', () => {
		const run = createRun({
			binding: withKinds({
				backend: [kind('browser', `echo first >> ${RAN}`), kind('visual', `echo second >> ${RAN}; exit 1`)],
			}),
		});

		const result = okNext(run);

		assert.deepEqual(ranLines(run), ['first', 'second']);
		assert.deepEqual(rolesOf(result.stdout), []);
		assert.deepEqual(readyMarks(run), []);
	});
});
