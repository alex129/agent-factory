import type { Writable } from 'node:stream';
import { styleText } from 'node:util';
import { intro, log, note, outro, spinner } from '@clack/prompts';

const TAG_WIDTH = 7;
const CANCEL_EXIT_CODE = 130;
const FIRST_FRAME_MS = 90;

interface Tagged {
	tag?: string;
}

export interface Reporter {
	interactive: boolean;
	intro(version?: string, folder?: string): void;
	step<Result>(label: string, run: () => Promise<Result>, options?: Tagged): Promise<Result>;
	summary(headline: string, details?: string[], options?: Tagged): void;
	log(line: string, options?: Tagged): void;
	warn(line: string): void;
	error(line: string): void;
	outro(next?: string, details?: string[]): void;
}

export function isInteractive({ stream = process.stdout, env = process.env }: { stream?: { isTTY?: boolean }; env?: NodeJS.ProcessEnv } = {}) {
	return Boolean(stream.isTTY && !env.CI && !env.NO_COLOR);
}

function tagPrefix(tag: string | undefined) {
	return tag === undefined ? '' : `${styleText('cyan', tag.padStart(TAG_WIDTH))}  `;
}

function plainReporter(stream: Writable, errorStream: Writable): Reporter {
	return {
		interactive: false,
		intro() {},
		async step(_label, run, _options) {
			return run();
		},
		summary(_headline, _details) {},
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

function interactiveReporter(stream: Writable, errorStream: Writable): Reporter {
	const closingBox = (lines: string[]) => note(lines.join('\n'), undefined, { output: stream });
	return {
		interactive: true,
		intro(version, folder) {
			const badge = styleText(['bold', 'inverse'], version === undefined ? ' agent-factory ' : ` agent-factory ${version} `);
			const where = folder === undefined ? '' : `  ${styleText('dim', folder)}`;
			intro(`${badge}${where}`, { output: stream });
		},
		summary(headline, details = [], { tag } = {}) {
			const lines = [`${tagPrefix(tag)}${headline}`, ...details.map((detail) => styleText('dim', detail))];
			log.message(lines.join('\n'), { output: stream });
		},
		async step(label, run, { tag } = {}) {
			const indicator = spinner({ output: stream });
			const onCancelExit = (code: number) => {
				if (code === 0) process.exitCode = CANCEL_EXIT_CODE;
			};
			const prefix = tagPrefix(tag);
			const started = Date.now();
			process.on('exit', onCancelExit);
			indicator.start(label);
			try {
				await new Promise((resolve) => setTimeout(resolve, FIRST_FRAME_MS));
				const result = await run();
				indicator.stop(`${prefix}✔ ${label} ${styleText('dim', `[${Date.now() - started}ms]`)}`);
				return result;
			} catch (error) {
				indicator.clear();
				throw error;
			} finally {
				process.removeListener('exit', onCancelExit);
			}
		},
		log(line, { tag } = {}) {
			log.message(`${tagPrefix(tag)}${line}`, { output: stream });
		},
		warn(line) {
			log.warn(line, { output: stream });
		},
		error(line) {
			const [first, ...fix] = line.split('\n');
			const lines = [`${styleText('red', '✖')} ${first}`, ...fix.map((detail) => styleText('dim', detail))];
			errorStream.write(`${lines.join('\n')}\n`);
		},
		outro(next, details = []) {
			if (details.length === 0) return outro(next ?? 'Done', { output: stream });
			closingBox(next === undefined ? details : [...details, next]);
			outro('Done', { output: stream });
		},
	};
}

interface Streams {
	stream?: Writable & { isTTY?: boolean };
	errorStream?: Writable;
	env?: NodeJS.ProcessEnv;
}

export function createReporter({ stream = process.stdout, errorStream = process.stderr, env = process.env }: Streams = {}): Reporter {
	return isInteractive({ stream, env }) ? interactiveReporter(stream, errorStream) : plainReporter(stream, errorStream);
}
