import { pathToFileURL } from 'node:url';

export function next(_args, _context) {
	throw new Error('not implemented: next');
}

export function red(_args, _context) {
	throw new Error('not implemented: red');
}

export function panel(_args, _context) {
	throw new Error('not implemented: panel');
}

export function main(_argv, _context) {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
