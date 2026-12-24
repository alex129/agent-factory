import { isEntry } from '../../hooks/lib/hook-entry.ts';
import { repositoryRoot } from '../../hooks/lib/project-root.ts';
import { diffContext } from './ctx-diff.ts';
import { fileContext } from './ctx-file.ts';
import { assertOneMode, FILE_OPTION, parseArguments, USAGE, UsageError } from './ctx-options.ts';
import { render } from './ctx-text.ts';

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_USAGE = 2;

function main(argv: string[]) {
	try {
		const values = parseArguments(argv);
		const mode = assertOneMode(values);
		const root = repositoryRoot(process.cwd());
		const sections = mode === FILE_OPTION ? fileContext(root, values) : diffContext(root, values);
		process.stdout.write(render(sections));
		return EXIT_OK;
	} catch (error) {
		const isUsage = error instanceof UsageError;
		process.stderr.write(`ctx: ${(error as Error).message}\n${isUsage ? `${USAGE}\n` : ''}`);
		return isUsage ? EXIT_USAGE : EXIT_ERROR;
	}
}

if (isEntry(import.meta.url)) {
	process.exitCode = main(process.argv.slice(2));
}
