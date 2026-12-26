import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.ts';
import type { CommandResult } from './run-state/types.ts';

export function main(_argv: string[], _context: { cwd: string }): CommandResult {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: repositoryRoot(process.cwd()) });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
