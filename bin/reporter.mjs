import { intro, log, outro, spinner } from '@clack/prompts';

const CANCEL_EXIT_CODE = 130;
const FIRST_FRAME_MS = 90;

export function isInteractive({ stream = process.stdout, env = process.env } = {}) {
	return Boolean(stream.isTTY && !env.CI && !env.NO_COLOR);
}

function plainReporter(stream, errorStream) {
	return {
		interactive: false,
		intro() {},
		async step(_label, run, _options) {
			return run();
		},
		summary(_headline, _details) {},
		note(_lines) {},
		log(line) {
			stream.write(`${line}\n`);
		},
		warn(line) {
			stream.write(`${line}\n`);
		},
		error(line) {
			errorStream.write(`${line}\n`);
		},
		outro(next) {
			if (next !== undefined) stream.write(`${next}\n`);
		},
	};
}

function interactiveReporter(stream, errorStream) {
	return {
		interactive: true,
		intro(version, _folder) {
			intro(`agent-factory ${version}`, { output: stream });
		},
		summary(_headline, _details) {
			throw new Error('not implemented');
		},
		note(_lines) {
			throw new Error('not implemented');
		},
		async step(label, run, _options) {
			const indicator = spinner({ output: stream });
			const onCancelExit = (code) => {
				if (code === 0) process.exitCode = CANCEL_EXIT_CODE;
			};
			process.on('exit', onCancelExit);
			indicator.start(label);
			try {
				await new Promise((resolve) => setTimeout(resolve, FIRST_FRAME_MS));
				const result = await run();
				indicator.stop(`✔ ${label}`);
				return result;
			} catch (error) {
				indicator.error(`✖ ${label}: ${error.message}`);
				throw error;
			} finally {
				process.removeListener('exit', onCancelExit);
			}
		},
		log(line) {
			log.message(line, { output: stream });
		},
		warn(line) {
			log.warn(line, { output: stream });
		},
		error(line) {
			errorStream.write(`${line}\n`);
		},
		outro(next) {
			outro(next ?? 'Done', { output: stream });
		},
	};
}

export function createReporter({ stream = process.stdout, errorStream = process.stderr, env = process.env } = {}) {
	return isInteractive({ stream, env }) ? interactiveReporter(stream, errorStream) : plainReporter(stream, errorStream);
}
