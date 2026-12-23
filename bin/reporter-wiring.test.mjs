import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
	captureStream,
	createPackageCopy,
	createProject,
	createProjectWithoutCore,
	createTempDir,
	disposeFixtureProjects,
	gitInit,
	PACKAGE_DIR,
	runCli,
} from '../scripts/fixture-project.mjs';
import { main } from './agent-factory.ts';
import { check } from './generate.ts';
import { init } from './init.ts';
import { createReporter } from './reporter.ts';
import { update } from './update.ts';

after(disposeFixtureProjects);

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

	test('should show the banner once and no step when main relaunches through npx', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { calls, run } = relaunchRun();
		await main(['update', 'v9.9.9'], root, { env: {}, run, reporter });
		assert.equal(calls.length, 1);
		assert.deepEqual(
			events.map(([kind]) => kind),
			['intro'],
		);
	});

	test('should show the banner once when init relaunches through npx', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { run } = relaunchRun();
		await main(['init', 'v9.9.9'], root, { env: {}, run, reporter });
		assert.equal(events.filter(([kind]) => kind === 'intro').length, 1);
	});

	test('should call intro with no version when main runs update with no tag and no --from', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const run = () => ({ status: 0, stdout: 'abc\trefs/tags/v9.9.9\n' });
		await main(['update'], root, { env: {}, run, reporter });
		assert.deepEqual(events[0], ['intro', undefined]);
	});

	test('should call intro with the tag when main runs update with a positional tag', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { run } = relaunchRun();
		await main(['update', 'v9.9.9'], root, { env: {}, run, reporter });
		assert.deepEqual(events[0], ['intro', 'v9.9.9']);
	});

	test('should show the banner before reading the latest tag when main relaunches without a version', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const run = (command) => {
			events.push(['run', command]);
			return { status: 0, stdout: 'abc\trefs/tags/v9.9.9\n' };
		};
		await main(['update'], root, { env: {}, run, reporter });
		assert.equal(events[0][0], 'intro');
		assert.ok(events.findIndex(([kind]) => kind === 'run') > 0);
		assert.equal(events.filter(([kind]) => kind === 'intro').length, 1);
	});

	test('should show no banner when the relaunched child runs with the tag in the environment', async () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		const { calls, run } = relaunchRun();
		await main(['update', 'v9.9.9'], root, { env: { AGENT_FACTORY_TAG: 'v9.9.9' }, run, reporter });
		assert.equal(calls.length, 0);
		assert.equal(events.filter(([kind]) => kind === 'intro').length, 0);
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

describe('grouped warnings', () => {
	function lines(events, kind) {
		return events.filter(([event]) => event === kind).map(([, line]) => line);
	}

	test('should warn each set-aside file and no log line when init sets aside CLAUDE.md and .claude', async () => {
		const root = createTempDir('af-wiring-aside');
		gitInit(root);
		writeFileSync(join(root, 'CLAUDE.md'), 'old rules\n');
		mkdirSync(join(root, '.claude'));
		writeFileSync(join(root, '.claude', 'settings.json'), '{}\n');
		const { reporter, events } = recordingReporter();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const warnings = lines(events, 'warn');
		assert.ok(warnings.includes('CLAUDE.md -> .agent-factory/previous/CLAUDE.md'), warnings.join('\n'));
		assert.ok(warnings.includes('.claude -> .agent-factory/previous/.claude'), warnings.join('\n'));
		assert.ok(!lines(events, 'log').some((line) => line.includes('.agent-factory/previous/')));
	});

	test('should warn only the harness set aside and no validation warning when init finds an unreadable binding', async () => {
		const root = createTempDir('af-wiring-invalid');
		gitInit(root);
		mkdirSync(join(root, 'harness'));
		writeFileSync(join(root, 'harness', 'project.yaml'), 'product: [');
		const { reporter, events } = recordingReporter();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const warnings = lines(events, 'warn');
		assert.ok(!warnings.some((line) => line.startsWith('harness/project.yaml: ')), warnings.join('\n'));
		assert.ok(warnings.includes('harness -> .agent-factory/previous/harness'), warnings.join('\n'));
		assert.ok(!lines(events, 'log').some((line) => line.startsWith('harness -> ')));
	});

	test('should warn the set-aside core hook when update finds a project hook that the core also ships', async () => {
		const root = createProjectWithoutCore();
		mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
		writeFileSync(join(root, 'harness', 'hooks', 'danger-guard.sh'), '#!/usr/bin/env bash\nexit 0\n');
		const { reporter, events } = recordingReporter();
		await main(['update', '--from', PACKAGE_DIR], root, { env: {}, reporter });
		const expected = 'harness/hooks/danger-guard.sh -> .agent-factory/previous/harness/hooks/danger-guard.sh';
		assert.ok(lines(events, 'warn').includes(expected), lines(events, 'warn').join('\n'));
		assert.ok(!lines(events, 'log').includes(expected));
	});

	test('should warn the set-aside core skill when init finds a project skill that the core also ships', async () => {
		const root = createProjectWithoutCore();
		mkdirSync(join(root, '.agents', 'skills', 'code-review-pr'), { recursive: true });
		writeFileSync(join(root, '.agents', 'skills', 'code-review-pr', 'SKILL.md'), 'mine\n');
		const { reporter, events } = recordingReporter();
		await init({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const expected = '.agents/skills/code-review-pr -> .agent-factory/previous/.agents/skills/code-review-pr';
		assert.ok(lines(events, 'warn').includes(expected));
		assert.ok(!lines(events, 'log').includes(expected));
	});

	test('should warn each migrated key when update adds a default key to the binding', async () => {
		const from = createPackageCopy();
		appendFileSync(join(from, 'defaults.yaml'), 'zzz_new_key: value\n');
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		await update({ projectRoot: root, from, reporter });
		assert.ok(lines(events, 'warn').includes('harness/project.yaml: added zzz_new_key'));
		assert.ok(!lines(events, 'log').some((line) => line.startsWith('harness/project.yaml: ')));
	});

	test('should move the old slot file and warn the move when update runs with a non-interactive reporter', async () => {
		const root = createProjectWithoutCore();
		mkdirSync(join(root, 'harness', 'slots'), { recursive: true });
		writeFileSync(join(root, 'harness', 'slots', 'leader.md'), 'x');
		const { reporter, events } = recordingReporter();
		const changes = await update({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const expected = 'harness/slots/leader.md -> harness/slots/orchestrator.md';
		assert.equal(readFileSync(join(root, 'harness', 'slots', 'orchestrator.md'), 'utf8'), 'x');
		assert.equal(existsSync(join(root, 'harness', 'slots', 'leader.md')), false);
		assert.ok(lines(events, 'warn').includes(expected));
		assert.ok(changes.includes(expected));
	});

	test('should summarize the slot move as moved files when update runs with an interactive reporter', async () => {
		const root = createProjectWithoutCore();
		mkdirSync(join(root, 'harness', 'slots'), { recursive: true });
		writeFileSync(join(root, 'harness', 'slots', 'leader.md'), 'x');
		const { reporter, events } = recordingReporter();
		reporter.interactive = true;
		reporter.summary = (headline, summaryLines) => events.push(['summary', headline, summaryLines]);
		await update({ projectRoot: root, from: PACKAGE_DIR, reporter });
		const summary = events.find(([kind, headline]) => kind === 'summary' && headline.includes('slot file'));
		assert.deepEqual(summary.slice(1), ['1 slot file moved', ['harness/slots/leader.md -> harness/slots/orchestrator.md']]);
		assert.ok(!lines(events, 'warn').some((line) => line.includes('slots/leader.md')));
	});

	test('should warn the esbuild warnings after the scripts step when the bundle returns warnings', async () => {
		const from = createPackageCopy();
		appendFileSync(join(from, 'scripts', 'diff-size.mjs'), '\nexport const duplicated = { key: 1, key: 2 };\n');
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		reporter.interactive = true;
		await update({ projectRoot: root, from, reporter });
		const warnings = lines(events, 'warn');
		assert.ok(
			warnings.some((line) => /duplicate key/i.test(line)),
			warnings.join('\n'),
		);
		const stepIndex = events.findIndex(([kind, label]) => kind === 'step' && label === 'Preparing the scripts');
		const warnIndex = events.findIndex(([kind, line]) => kind === 'warn' && /duplicate key/i.test(line));
		assert.ok(warnIndex > stepIndex);
	});

	test('should print the esbuild warnings on stderr and not on stdout when update runs in plain mode', () => {
		const from = createPackageCopy();
		appendFileSync(join(from, 'scripts', 'diff-size.mjs'), '\nexport const duplicated = { key: 1, key: 2 };\n');
		const root = createProjectWithoutCore();
		const result = runCli(['update', '--from', from], root);
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stderr, /duplicate key/i);
		assert.doesNotMatch(result.stdout, /duplicate key/i);
	});

	test('should print the esbuild error block on stderr when update runs in plain mode with a syntax error entry point', () => {
		const from = createPackageCopy();
		appendFileSync(join(from, 'scripts', 'diff-size.mjs'), '\nexport const = ;\n');
		const root = createProjectWithoutCore();
		const result = runCli(['update', '--from', from], root);
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, /\[ERROR\]/);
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

	test('should print no error text and no success marker when update runs a failing check interactively', async () => {
		const from = createPackageCopy();
		appendFileSync(join(from, 'roles', 'orchestrator.md'), '\nStockroom\n');
		const root = createProjectWithoutCore();
		const { reporter, stream, errorStream } = ttySetup();
		await assert.rejects(main(['update', '--from', from], root, { env: {}, reporter }), /harness:check found/);
		assert.doesNotMatch(stream.text() + errorStream.text(), /harness:check found/);
		assert.doesNotMatch(stream.text(), /✔ Checking the installation/);
	});

	test('should print the collision error once with the fix on the second line when build fails in plain mode', async () => {
		const root = await createProject();
		mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
		writeFileSync(join(root, 'harness', 'hooks', 'danger-guard.sh'), '#!/usr/bin/env bash\nexit 0\n');
		const result = runCli(['build'], root);
		assert.equal(result.status, 1);
		assert.equal(result.stderr.match(/name collision/g)?.length, 1, result.stderr);
		assert.match(
			result.stderr,
			/^agent-factory: hook name collision: danger-guard exists in both the core and the project\nFix: rename the project hook$/m,
		);
	});

	test('should write a multi-line error as given to the error stream when a plain reporter reports it', () => {
		const { reporter, errorStream } = plainSetup();
		reporter.error('agent-factory: a collision\nFix: rename it');
		assert.equal(errorStream.text(), 'agent-factory: a collision\nFix: rename it\n');
	});

	test('should throw the check problems and write nothing to the reporter log when standalone check fails', () => {
		const root = createProjectWithoutCore();
		const { reporter, events } = recordingReporter();
		assert.throws(() => check({ projectRoot: root, reporter }), Error);
		assert.deepEqual(events, []);
	});

	test('should write the error text to the error stream when an interactive reporter reports an error', () => {
		const { reporter, errorStream } = ttySetup();
		reporter.error('agent-factory: boom');
		assert.match(errorStream.text(), /✖ .*agent-factory: boom/);
		assert.doesNotMatch(errorStream.text(), /\n\s+at /);
	});
});
