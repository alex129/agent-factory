export function isInteractive({ stream = process.stdout, env = process.env } = {}) {
	return Boolean(stream.isTTY && !env.CI && !env.NO_COLOR);
}

export function createReporter({ stream = process.stdout, errorStream = process.stderr, env = process.env } = {}) {
	void errorStream;
	return {
		interactive: isInteractive({ stream, env }),
		intro(_version) {
			throw new Error('not implemented');
		},
		async step(_label, _run) {
			throw new Error('not implemented');
		},
		log(_line) {
			throw new Error('not implemented');
		},
		warn(_line) {
			throw new Error('not implemented');
		},
		error(_line) {
			throw new Error('not implemented');
		},
		outro(_next) {
			throw new Error('not implemented');
		},
	};
}
