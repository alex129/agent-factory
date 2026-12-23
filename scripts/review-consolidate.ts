import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { checkReport, checkRound, finalizeRound } from './review-consolidate/commands.ts';
import { fail, type Round } from './review-consolidate/model.ts';

const CHANGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ROUND_NUMBER = /^[1-9]\d*$/;
const USAGE = 'usage: review-consolidate.mjs check <report> | check --change <c> --round <N> | finalize --change <c> --round <N>';

function parseRoundArguments(args: string[]): Round {
	const { change = '', round = '' } = parseArgs({ args, options: { change: { type: 'string' }, round: { type: 'string' } } }).values;
	if (!CHANGE_NAME.test(change)) fail(`--change <c> is required and must match ${CHANGE_NAME}; ${USAGE}`);
	if (!ROUND_NUMBER.test(round)) fail(`--round <N> is required and must be a positive integer; ${USAGE}`);
	return { change, round: Number(round) };
}

export function main(argv: string[], cwd: string): string {
	const [command, ...args] = argv;
	if (command === 'check' && args.length === 1 && !args[0].startsWith('--')) return checkReport(cwd, args[0]);
	if (command === 'check') return checkRound(cwd, parseRoundArguments(args));
	if (command === 'finalize') return finalizeRound(cwd, parseRoundArguments(args));
	return fail(`unknown command ${command ?? '(none)'}; ${USAGE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		process.stdout.write(main(process.argv.slice(2), repositoryRoot(process.cwd())));
	} catch (error) {
		process.stderr.write(`review-consolidate: ${(error as Error).message}\n`);
		process.exitCode = 1;
	}
}
