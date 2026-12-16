import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { captureStream } from '../scripts/fixture-project.mjs';
import { createReporter, isInteractive } from './reporter.mjs';

const stripAnsi = stripVTControlCharacters;

function plainReporter() {
	const stream = captureStream(false);
	const errorStream = captureStream(false);
	const reporter = createReporter({ stream, errorStream, env: {} });
	return { reporter, stream, errorStream };
}

function ttyReporter() {
	const stream = captureStream(true);
	const errorStream = captureStream(true);
	const reporter = createReporter({ stream, errorStream, env: {} });
	return { reporter, stream, errorStream };
}

describe('isInteractive', () => {
	it('should return true when the stream is a TTY and neither CI nor NO_COLOR is set', () => {
		assert.equal(isInteractive({ stream: { isTTY: true }, env: {} }), true);
	});

	it('should return false when the stream is not a TTY', () => {
		assert.equal(isInteractive({ stream: { isTTY: false }, env: {} }), false);
		assert.equal(isInteractive({ stream: {}, env: {} }), false);
	});

	it('should return false when CI is set', () => {
		assert.equal(isInteractive({ stream: { isTTY: true }, env: { CI: 'true' } }), false);
	});

	it('should return false when NO_COLOR is set', () => {
		assert.equal(isInteractive({ stream: { isTTY: true }, env: { NO_COLOR: '1' } }), false);
	});
});

describe('createReporter in plain mode', () => {
	it('should not be interactive when the stream is not a TTY', () => {
		const { reporter } = plainReporter();
		assert.equal(reporter.interactive, false);
	});

	it('should be plain when the stream is a TTY but CI is set', () => {
		const stream = captureStream(true);
		const reporter = createReporter({ stream, errorStream: captureStream(true), env: { CI: '1' } });
		assert.equal(reporter.interactive, false);
	});

	it('should write the line and a newline to the stream when log is called', () => {
		const { reporter, stream, errorStream } = plainReporter();
		reporter.log('hello world');
		assert.equal(stream.text(), 'hello world\n');
		assert.equal(errorStream.text(), '');
	});

	it('should write the line and a newline to the stream when warn is called', () => {
		const { reporter, stream } = plainReporter();
		reporter.warn('careful');
		assert.equal(stream.text(), 'careful\n');
	});

	it('should write the line and a newline to the error stream when error is called', () => {
		const { reporter, stream, errorStream } = plainReporter();
		reporter.error('boom');
		assert.equal(errorStream.text(), 'boom\n');
		assert.equal(stream.text(), '');
	});

	it('should write a multi-line error as given when error is called', () => {
		const { reporter, errorStream } = plainReporter();
		reporter.error('boom\nFix: do this');
		assert.equal(errorStream.text(), 'boom\nFix: do this\n');
	});

	it('should run the step and return its result without output when step is called', async () => {
		const { reporter, stream, errorStream } = plainReporter();
		const result = await reporter.step('Doing work', async () => 42);
		assert.equal(result, 42);
		assert.equal(stream.text(), '');
		assert.equal(errorStream.text(), '');
	});

	it('should rethrow the error without output when the step fails', async () => {
		const { reporter, stream, errorStream } = plainReporter();
		await assert.rejects(
			reporter.step('Doing work', async () => {
				throw new Error('step failed');
			}),
			{ message: 'step failed' },
		);
		assert.equal(stream.text(), '');
		assert.equal(errorStream.text(), '');
	});

	it('should print nothing when intro is called', () => {
		const { reporter, stream, errorStream } = plainReporter();
		reporter.intro('1.2.3');
		assert.equal(stream.text(), '');
		assert.equal(errorStream.text(), '');
	});

	it('should print the next step as one line when outro receives it', () => {
		const { reporter, stream } = plainReporter();
		reporter.outro('run /setup');
		assert.equal(stream.text(), 'run /setup\n');
	});

	it('should print nothing when outro receives no next step', () => {
		const { reporter, stream, errorStream } = plainReporter();
		reporter.outro();
		assert.equal(stream.text(), '');
		assert.equal(errorStream.text(), '');
	});
});

describe('createReporter in TTY mode', () => {
	it('should be interactive when the stream is a TTY and the env has no CI or NO_COLOR', () => {
		const { reporter } = ttyReporter();
		assert.equal(reporter.interactive, true);
	});

	it('should include the version in the banner when intro is called', () => {
		const { reporter, stream } = ttyReporter();
		reporter.intro('9.8.7');
		assert.match(stream.text(), /9\.8\.7/);
	});

	it('should render the badge without a version when intro receives no version', () => {
		const { reporter, stream } = ttyReporter();
		reporter.intro(undefined, '/work/acme');
		assert.doesNotMatch(stream.text(), /undefined/);
		assert.match(stream.text(), /agent-factory/);
		assert.match(stream.text(), /\/work\/acme/);
	});

	it('should print the label and a check mark when the step succeeds', async () => {
		const { reporter, stream } = ttyReporter();
		const result = await reporter.step('Copying the core', async () => 'ok');
		assert.equal(result, 'ok');
		assert.match(stream.text(), /Copying the core/);
		assert.match(stream.text(), /✔/);
	});

	it('should rethrow and print no error text when the step fails', async () => {
		const { reporter, stream, errorStream } = ttyReporter();
		await assert.rejects(
			reporter.step('Copying the core', async () => {
				throw new Error('disk is full');
			}),
			{ message: 'disk is full' },
		);
		const output = stream.text() + errorStream.text();
		assert.doesNotMatch(output, /disk is full/);
		assert.equal(errorStream.text(), '');
	});

	it('should not end the failed step with the success marker when the step fails', async () => {
		const { reporter, stream } = ttyReporter();
		await assert.rejects(
			reporter.step('Copying the core', async () => {
				throw new Error('disk is full');
			}),
			{ message: 'disk is full' },
		);
		assert.doesNotMatch(stream.text(), /✔ Copying the core/);
		assert.doesNotMatch(stream.text(), /(◇|o) {2}✖/);
	});

	it('should end the successful step with the success marker when the step succeeds', async () => {
		const { reporter, stream } = ttyReporter();
		await reporter.step('Copying the core', async () => 'ok');
		assert.match(stream.text(), /(◇|o) {2}✔ Copying the core/);
		assert.doesNotMatch(stream.text(), /(▲|x) {2}✔/);
	});

	it('should set the exit code to 130 when the process exits with 0 during a step', async () => {
		const { reporter } = ttyReporter();
		const previous = process.exitCode;
		const before = process.listeners('exit');
		try {
			await reporter.step('Copying the core', async () => {
				const added = process.listeners('exit').filter((listener) => !before.includes(listener));
				assert.ok(added.length >= 1);
				for (const listener of added) listener(0);
			});
			assert.equal(process.exitCode, 130);
		} finally {
			process.exitCode = previous;
		}
	});

	it('should keep the exit code when the process exits with a non-zero code during a step', async () => {
		const { reporter } = ttyReporter();
		const previous = process.exitCode;
		const before = process.listeners('exit');
		try {
			await reporter.step('Copying the core', async () => {
				const added = process.listeners('exit').filter((listener) => !before.includes(listener));
				process.exitCode = undefined;
				for (const listener of added) listener(1);
			});
			assert.equal(process.exitCode, undefined);
		} finally {
			process.exitCode = previous;
		}
	});

	it('should remove the exit listener when the step ends, succeeded or failed', async () => {
		const { reporter } = ttyReporter();
		const before = process.listeners('exit').length;
		await reporter.step('Copying the core', async () => 'ok');
		assert.equal(process.listeners('exit').length, before);
		await assert.rejects(
			reporter.step('Copying the core', async () => {
				throw new Error('boom');
			}),
		);
		assert.equal(process.listeners('exit').length, before);
	});

	it('should start the error with the cross on its first line when error is called', () => {
		const { reporter, stream, errorStream } = ttyReporter();
		reporter.error('agent-factory: boom');
		assert.equal(stripAnsi(errorStream.text()), '✖ agent-factory: boom\n');
		assert.equal(stream.text(), '');
	});

	it('should put the fix on the next line when error receives a two-line message', () => {
		const { reporter, errorStream } = ttyReporter();
		reporter.error('agent-factory: hook name collision: a exists in both the core and the project\nFix: rename the project hook');
		assert.equal(
			stripAnsi(errorStream.text()),
			'✖ agent-factory: hook name collision: a exists in both the core and the project\nFix: rename the project hook\n',
		);
	});

	it('should include the text when warn is called', () => {
		const { reporter, stream, errorStream } = ttyReporter();
		reporter.warn('set aside CLAUDE.md');
		assert.match(stream.text() + errorStream.text(), /set aside CLAUDE\.md/);
	});

	it('should print the next step when outro receives it', () => {
		const { reporter, stream } = ttyReporter();
		reporter.outro('Next: run /setup');
		assert.match(stream.text(), /Next: run \/setup/);
	});

	it('should print the version and the folder when intro receives them', () => {
		const { reporter, stream } = ttyReporter();
		reporter.intro('9.8.7', '/work/acme');
		const output = stripAnsi(stream.text());
		assert.match(output, /agent-factory/);
		assert.match(output, /9\.8\.7/);
		assert.match(output, /\/work\/acme/);
	});

	it('should print the tag, a check mark and the duration in brackets when a step with a tag succeeds', async () => {
		const { reporter, stream } = ttyReporter();
		const result = await reporter.step('Doing the work', async () => 'ok', { tag: 'core' });
		assert.equal(result, 'ok');
		const output = stripAnsi(stream.text());
		assert.match(output, /\bcore\b/);
		assert.match(output, /✔/);
		assert.match(output, /\[\d+ms\]/);
	});

	it('should print the tag of each step when several steps run', async () => {
		const { reporter, stream } = ttyReporter();
		for (const tag of ['core', 'scripts', 'migrate', 'build']) {
			await reporter.step('Doing the work', async () => tag, { tag });
		}
		const output = stripAnsi(stream.text());
		for (const tag of ['core', 'scripts', 'migrate', 'build']) assert.match(output, new RegExp(`\\b${tag}\\b`));
	});

	it('should print the tag column, the headline and the details when summary is called with a tag', () => {
		const { reporter, stream } = ttyReporter();
		reporter.summary('3 changes · 1 renamed · 1 removed · 1 added', ['renamed a -> b', 'removed c', 'added d'], { tag: 'migrate' });
		const output = stripAnsi(stream.text());
		assert.match(output, /^\S*\s+migrate {2}3 changes · 1 renamed · 1 removed · 1 added$/m);
		for (const detail of ['renamed a -> b', 'removed c', 'added d']) assert.match(output, new RegExp(detail));
		assert.doesNotMatch(output, /▲/);
	});

	it('should print the headline with no tag column when summary is called without a tag', () => {
		const { reporter, stream } = ttyReporter();
		reporter.summary('2 files set aside', ['a', 'b']);
		assert.match(stripAnsi(stream.text()), /^\S*\s+2 files set aside$/m);
	});

	it('should print the tag in its column before the line when log is called with a tag', () => {
		const { reporter, stream } = ttyReporter();
		reporter.log('pnpm · node:test', { tag: 'detect' });
		assert.match(stripAnsi(stream.text()), /^\S*\s+detect {2}pnpm · node:test$/m);
	});

	it('should print the line with no tag column when log is called without a tag', () => {
		const { reporter, stream } = ttyReporter();
		reporter.log('built');
		assert.match(stripAnsi(stream.text()), /^\S*\s+built$/m);
	});

	it('should print the tag in its column before the check mark when a step with a tag succeeds', async () => {
		const { reporter, stream } = ttyReporter();
		await reporter.step('Doing the work', async () => 'ok', { tag: 'core' });
		assert.match(stripAnsi(stream.text()), /^\S*\s+core {2}✔ Doing the work/m);
	});

	it('should write nothing and keep the step result when a plain reporter receives summary and a tag', async () => {
		const { reporter, stream, errorStream } = plainReporter();
		reporter.summary('1 changes', ['added x'], { tag: 'migrate' });
		assert.equal(await reporter.step('Copying', async () => 'ok', { tag: 'core' }), 'ok');
		assert.equal(stream.text(), '');
		assert.equal(errorStream.text(), '');
	});
});
