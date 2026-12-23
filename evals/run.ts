import { pathToFileURL } from 'node:url';
import { gradeRun } from './run/grade-run.ts';
import { judgeRep } from './run/judge.ts';
import { prepareRun } from './run/prepare.ts';

const USAGE = 'usage: node evals/run.ts <prepare|grade|judge> [options]';

export async function main(argv: string[], deps: object = {}) {
	const [subcommand, ...rest] = argv;
	if (subcommand === 'prepare') return prepareRun({ ...deps, argv: rest });
	if (subcommand === 'grade') return gradeRun({ ...deps, argv: rest });
	if (subcommand === 'judge') return judgeRep({ ...deps, argv: rest });
	throw new Error(USAGE);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exit(1);
	});
}
