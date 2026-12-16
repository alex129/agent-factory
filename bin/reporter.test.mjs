import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createReporter, isInteractive } from './reporter.mjs';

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

	it('should print the label and a check mark when the step succeeds', async () => {
		const { reporter, stream } = ttyReporter();
		const result = await reporter.step('Copying the core', async () => 'ok');
		assert.equal(result, 'ok');
		assert.match(stream.text(), /Copying the core/);
		assert.match(stream.text(), /✔/);
	});

	it('should print a cross with the reason and rethrow when the step fails', async () => {
		const { reporter, stream, errorStream } = ttyReporter();
		await assert.rejects(
			reporter.step('Copying the core', async () => {
				throw new Error('disk is full');
			}),
			{ message: 'disk is full' },
		);
		const output = stream.text() + errorStream.text();
		assert.match(output, /✖/);
		assert.match(output, /disk is full/);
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
});
