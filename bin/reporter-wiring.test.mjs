import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
	createPackageCopy,
	createProject,
	createProjectWithoutCore,
	createTempDir,
	disposeFixtureProjects,
	gitInit,
	PACKAGE_DIR,
	runCli,
} from '../scripts/fixture-project.mjs';
import { check, init, main, update } from './agent-factory.mjs';
import { createReporter } from './reporter.mjs';

after(disposeFixtureProjects);

function captureStream(isTTY) {
	const chunks = [];
	return {
		isTTY,
		columns: 80,
		rows: 24,
		write(chunk) {
			chunks.push(String(chunk));
			return true;
		},
		on() {
			return this;
		},
		once() {
			return this;
		},
		off() {
			return this;
		},
		removeListener() {
			return this;
		},
		emit() {
			return true;
		},
		text() {
			return chunks.join('');
		},
	};
}

function recordingReporter() {
	const events = [];
	const reporter = {
		interactive: false,
		intro: (version) => events.push(['intro', version]),
		step: async (label, run) => {
			events.push(['step', label]);
			return run();
		},
		log: (line) => events.push(['log', line]),
		warn: (line) => events.push(['warn', line]),
		error: (line) => events.push(['error', line]),
		outro: (next) => events.push(['outro', next]),
	};
	return { reporter, events };
}

function relaunchRun() {
	const calls = [];
	const run = (command, args, options) => {
		calls.push({ command, args, options });
		return { status: 0, stdout: '' };
	};
	return { calls, run };
}

function plainSetup(env = {}) {
	const stream = captureStream(false);
	const errorStream = captureStream(false);
	return { stream, errorStream, reporter: createReporter({ stream, errorStream, env }) };
}

function ttySetup() {
	const stream = captureStream(true);
	const errorStream = captureStream(true);
	return { stream, errorStream, reporter: createReporter({ stream, errorStream, env: {} }) };
}

describe('main banner', () => {
	test('should show the banner with the local version when update --from runs in the working process', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		assert.deepEqual(events[0], ['intro', 'local']);
		assert.equal(events.filter(([kind]) => kind === 'intro').length, 1);
	});

	test('should show the banner with the tag when the working process runs after the relaunch', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { calls, run } = relaunchRun();
		await main(['update', 'v9.9.9'], root, { env: { AGENT_FACTORY_TAG: 'v9.9.9' }, run, reporter });
		assert.equal(calls.length, 0);
		assert.deepEqual(events[0], ['intro', 'v9.9.9']);
	});

	test('should show no banner and no step when main relaunches through npx', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { calls, run } = relaunchRun();
		await main(['update', 'v9.9.9'], root, { env: {}, run, reporter });
		assert.equal(calls.length, 1);
		assert.deepEqual(events, []);
	});

	test('should show no banner when init relaunches through npx', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { run } = relaunchRun();
		await main(['init', 'v9.9.9'], root, { env: {}, run, reporter });
		assert.deepEqual(events, []);
	});

	test('should show no banner when the command is build', async () => {
		const root = await createProject();
		const { reporter, events } = recordingReporter();
		await main(['build'], root, { env: {}, reporter });
		assert.equal(events.filter(([kind]) => kind === 'intro').length, 0);
		assert.equal(events.filter(([kind]) => kind === 'log').length, 1);
	});

	test('should write the banner to the TTY stream with the version when update runs interactively', async () => {
		const root = createProjectWithoutCore();
		const { reporter, stream } = ttySetup();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		assert.match(stream.text(), /agent-factory local/);
	});
});

describe('steps of update and init', () => {
	test('should run the update steps in order and end with an outro when update runs through main', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const steps = events.filter(([kind]) => kind === 'step').map(([, label]) => label);
		assert.deepEqual(steps.slice(0, 3), ['Downloading the core', 'Preparing the scripts', 'Writing the manifest and version']);
		assert.ok(steps.includes('Generating the files'));
		assert.ok(steps.includes('Checking the installation'));
		assert.equal(events.at(-1)[0], 'outro');
	});

	test('should run the init steps and finish with the setup hint when init writes the template', async () => {
		const root = createTempDir('af-wiring-init');
		gitInit(root);
		const { reporter, events } = recordingReporter();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const steps = events.filter(([kind]) => kind === 'step').map(([, label]) => label);
		assert.ok(steps.includes('Writing the template'));
		assert.ok(steps.includes('Generating the files'));
		const last = events.at(-1);
		assert.equal(last[0], 'outro');
		assert.match(last[1], /\/setup/);
	});

	test('should end init with the interactive next step when the reporter is interactive', async () => {
		const root = createTempDir('af-wiring-init-tty');
		gitInit(root);
		const { reporter, stream } = ttySetup();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		assert.match(stream.text(), /Next: open Claude and run \/setup/);
		assert.match(stream.text(), /✔/);
	});
});

describe('plain mode output', () => {
	test('should print the update and build lines with no spinner glyphs when CI is set', async () => {
		const root = createProjectWithoutCore();
		const { reporter, stream, errorStream } = plainSetup({ CI: 'true' });
		await main(['update', '--from', PACKAGE_DIR], root, { env: { CI: 'true' }, reporter });
		const lines = stream.text().split('\n').filter(Boolean);
		assert.ok(lines.includes('agent-factory update -> .agent-factory/core at local'), lines.join('\n'));
		assert.ok(lines.some((line) => /^agent-factory build -> \d+ files written$/.test(line)));
		assert.doesNotMatch(stream.text(), /[✔✖]/);
		assert.ok(!stream.text().includes('\u001b'));
		assert.equal(errorStream.text(), '');
	});

	test('should print only today lines when NO_COLOR is set on a TTY', async () => {
		const root = createProjectWithoutCore();
		const stream = captureStream(true);
		const errorStream = captureStream(true);
		const reporter = createReporter({ stream, errorStream, env: { NO_COLOR: '1' } });
		await main(['update', '--from', PACKAGE_DIR], root, { env: { NO_COLOR: '1' }, reporter });
		assert.doesNotMatch(stream.text(), /[✔✖]/);
		assert.ok(!stream.text().includes('\u001b'));
		assert.match(stream.text(), /^agent-factory update -> /m);
	});

	test('should print the build line only when build runs in plain mode', async () => {
		const root = await createProject();
		const { reporter, stream } = plainSetup();
		await main(['build'], root, { env: {}, reporter });
		assert.match(stream.text(), /^agent-factory build -> \d+ files written\n$/);
	});

	test('should print the setup hint as the last line when init writes the template in plain mode', async () => {
		const root = createTempDir('af-wiring-plain-init');
		gitInit(root);
		const { reporter, stream } = plainSetup();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const lines = stream.text().split('\n').filter(Boolean);
		assert.match(lines.at(-1), /setup/);
		assert.ok(lines.some((line) => line.startsWith('agent-factory update -> ')));
	});

	test('should print a build line from a plain update with an explicit package copy', async () => {
		const from = createPackageCopy();
		const root = createProjectWithoutCore();
		const { reporter, stream } = plainSetup();
		await update({ projectRoot: root, from, reporter });
		assert.match(stream.text(), /^agent-factory update -> \.agent-factory\/core at local$/m);
	});
});

describe('error output', () => {
	test('should exit 1 with an agent-factory prefixed line and no stack when the command fails', () => {
		const root = createTempDir('af-wiring-error');
		gitInit(root);
		const result = runCli(['check'], root);
		assert.equal(result.status, 1);
		assert.match(result.stderr, /^agent-factory: /m);
		assert.doesNotMatch(result.stderr, /\n\s+at .*\.mjs/);
	});

	test('should exit 1 with the usage message and no stack when the command is unknown', () => {
		const root = createProjectWithoutCore();
		const result = runCli(['bogus'], root);
		assert.equal(result.status, 1);
		assert.match(result.stderr, /^agent-factory: /m);
		assert.doesNotMatch(result.stderr, /\n\s+at .*\.mjs/);
	});

	test('should throw the check problems and write a cross with the reason when check fails in a step', async () => {
		const root = createProjectWithoutCore();
		const { reporter } = ttySetup();
		assert.throws(() => check({ projectRoot: root, reporter }), Error);
		assert.ok(!existsSync(join(root, '.agent-factory')));
	});

	test('should write the error text to the error stream when an interactive reporter reports an error', () => {
		const { reporter, errorStream } = ttySetup();
		reporter.error('agent-factory: boom');
		assert.match(errorStream.text(), /agent-factory: boom/);
		assert.doesNotMatch(errorStream.text(), /\n\s+at /);
	});
});
