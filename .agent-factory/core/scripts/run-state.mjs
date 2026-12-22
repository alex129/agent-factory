import { pathToFileURL } from 'node:url';
import { main } from './lib/run-state-ops.mjs';

export * from './lib/run-state-ops.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: process.cwd(), now: () => new Date() });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
