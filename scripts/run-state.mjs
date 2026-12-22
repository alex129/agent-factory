import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { main } from './lib/run-state-ops.mjs';

export * from './lib/run-state-ops.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const args = process.argv.slice(2);
	const input = args[0] === 'entry' ? readFileSync(0, 'utf8') : '';
	const { code, stdout, stderr } = main(args, { cwd: repositoryRoot(process.cwd()), now: () => new Date(), input });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
