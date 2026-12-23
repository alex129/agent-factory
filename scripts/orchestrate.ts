import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import * as commands from './orchestrate/commands.ts';

type Context = { cwd: string; now: () => Date };

const located = ({ cwd, now }: Context) => ({ cwd, now, entryUrl: import.meta.url });

export const next = (args: string[], context: Context) => commands.next(args, located(context));
export const panel = (args: string[], context: Context) => commands.panel(args, located(context));
export const red = (args: string[], context: Context) => commands.red(args, located(context));
export const main = (argv: string[], context: Context) => commands.main(argv, located(context));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: repositoryRoot(process.cwd()), now: () => new Date() });
	if (stdout) process.stdout.write(stdout);
	if (stderr) process.stderr.write(stderr);
	process.exitCode = code;
}
