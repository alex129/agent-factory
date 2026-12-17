import { pathToFileURL } from 'node:url';

export function init(args, { cwd, now }) {
	throw new Error('not implemented');
}

export function applyOps(metricsText, ops, { now }) {
	throw new Error('not implemented');
}

export function endRule(metricsText, reason) {
	throw new Error('not implemented');
}

export function checkEnd(metricsText) {
	throw new Error('not implemented');
}

export function main(argv, { cwd, now }) {
	throw new Error('not implemented');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
