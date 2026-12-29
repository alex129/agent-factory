import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROTECTED_LOCK_NAME } from '../hooks/lib/protected-lock.ts';
import { disposeFixtureProjects } from './fixture-project.mjs';
import {
	appendMetrics,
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
const REQUIRE_END = fileURLToPath(new URL('../hooks/require-end.ts', import.meta.url));
const RUN_STATE = new URL('./run-state/main.ts', import.meta.url).href;
const IMPLEMENT_START = 'implement start 2026-01-01T00:00:00Z';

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

function forgetAsOnAResumedRecord(run) {
	const file = join(run.root, '.agent-runs', 'metrics_none.md');
	const kept = metricsOf(run).filter((line) => !/^(accept ready|implement start )/.test(line));
	writeFileSync(file, `${kept.join('\n')}\n`);
}

function stopHook(run) {
	write(
		run.root,
		'.agent-factory/bin/run-state.mjs',
		`import { main } from '${RUN_STATE}';
const result = main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
process.stderr.write(result.stderr);
process.exit(result.code);
`,
	);
	write(run.root, '.agent-runs/transcript.jsonl', 'wrote .agent-runs/metrics_none.md\n');
	const input = { cwd: run.root, transcript_path: join(run.root, '.agent-runs', 'transcript.jsonl'), stop_hook_active: false };
	return spawnSync(process.execPath, [REQUIRE_END], { input: JSON.stringify(input), encoding: 'utf8' });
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
		forgetAsOnAResumedRecord(run);

		okNext(run);

		assert.equal(ranLines(run).length, 2);
		assert.equal(readyMarks(run).length, 1);
	});
});

describe('next: a run that goes on after a failed ready', () => {
	test('should block the end of the turn when the run reaches a review round after ready failed once', () => {
		const run = readyRun(PROVE);
		okNext(run);
		repair(run);
		okNext(run);
		appendMetrics(run, 'round 1 first end 2026-01-01T00:10:00Z');

		const stop = stopHook(run);

		assert.equal(stop.status, 2, stop.stderr);
	});

	test('should leave no end line and launch the developer when ready passes after a failure', () => {
		const run = readyRun(PROVE);
		okNext(run);
		repair(run);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.deepEqual(endLines(run), []);
	});

	test('should leave no end line when the failing ready is removed from the binding', () => {
		const run = readyRun(PROVE);
		okNext(run);
		write(run.root, 'harness/project.yaml', read(run.root, 'harness/project.yaml').replace(/^ *ready: .*\n/m, ''));

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.deepEqual(endLines(run), []);
		assert.deepEqual(readyMarks(run), []);
	});

	test('should not run ready when the record already has implement start and no ready mark', () => {
		const run = readyRun(PROVE);
		appendMetrics(run, IMPLEMENT_START);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.deepEqual(ranLines(run), []);
		assert.deepEqual(readyMarks(run), []);
		assert.deepEqual(endLines(run), []);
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
