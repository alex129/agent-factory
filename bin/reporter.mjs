import { intro, log, outro, spinner } from '@clack/prompts';

export function isInteractive({ stream = process.stdout, env = process.env } = {}) {
	return Boolean(stream.isTTY && !env.CI && !env.NO_COLOR);
}

function plainReporter(stream, errorStream) {
	return {
		interactive: false,
		intro() {},
		async step(_label, run) {
			return run();
		},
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
		intro(version) {
			intro(`agent-factory ${version}`, { output: stream });
		},
		async step(label, run) {
			const indicator = spinner({ output: stream });
			indicator.start(label);
			try {
				const result = await run();
				indicator.stop(`✔ ${label}`);
				return result;
			} catch (error) {
				indicator.stop(`✖ ${label}: ${error.message}`, 2);
				throw error;
			}
		},
		log(line) {
			log.message(line, { output: stream });
		},
		warn(line) {
			log.warn(line, { output: stream });
		},
		error(line) {
			log.error(line, { output: errorStream });
		},
		outro(next) {
			outro(next ?? 'Done', { output: stream });
		},
	};
}

export function createReporter({ stream = process.stdout, errorStream = process.stderr, env = process.env } = {}) {
	return isInteractive({ stream, env }) ? interactiveReporter(stream, errorStream) : plainReporter(stream, errorStream);
}
