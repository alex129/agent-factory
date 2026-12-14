import { repositoryRoot } from '../../../hooks/lib/project-root.mjs';
import { diffContext } from './ctx-diff.mjs';
import { fileContext } from './ctx-file.mjs';
import { assertOneMode, FILE_OPTION, parseArguments, USAGE, UsageError } from './ctx-options.mjs';
import { render } from './ctx-text.mjs';

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_USAGE = 2;

function main(argv) {
	try {
		const values = parseArguments(argv);
		const mode = assertOneMode(values);
		const root = repositoryRoot(process.cwd());
		const sections = mode === FILE_OPTION ? fileContext(root, values) : diffContext(root, values);
		process.stdout.write(render(sections));
		return EXIT_OK;
	} catch (error) {
		const isUsage = error instanceof UsageError;
		process.stderr.write(`ctx: ${error.message}\n${isUsage ? `${USAGE}\n` : ''}`);
		return isUsage ? EXIT_USAGE : EXIT_ERROR;
	}
}

process.exitCode = main(process.argv.slice(2));
