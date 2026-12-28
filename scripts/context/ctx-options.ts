export const USAGE =
	'usage: node .agent-factory/bin/ctx.mjs --file <path> [--lines a-b] [--tests] [--consumers] [--conventions <env>] | --diff <base> [--siblings] [--rules]';
export const FILE_OPTION = '--file';
export const LINES_OPTION = '--lines';
export const TESTS_OPTION = '--tests';
export const CONSUMERS_OPTION = '--consumers';
export const CONVENTIONS_OPTION = '--conventions';
export const DIFF_OPTION = '--diff';
export const SIBLINGS_OPTION = '--siblings';
export const RULES_OPTION = '--rules';
const VALUE_OPTIONS = [FILE_OPTION, LINES_OPTION, CONVENTIONS_OPTION, DIFF_OPTION];
const FLAG_OPTIONS = [TESTS_OPTION, CONSUMERS_OPTION, SIBLINGS_OPTION, RULES_OPTION];
const FILE_ONLY_OPTIONS = [LINES_OPTION, TESTS_OPTION, CONSUMERS_OPTION, CONVENTIONS_OPTION];
const DIFF_ONLY_OPTIONS = [SIBLINGS_OPTION, RULES_OPTION];

export class UsageError extends Error {}

export const failureText = (error: unknown) => `ctx: ${(error as Error).message}\n${error instanceof UsageError ? `${USAGE}\n` : ''}`;

export type Arguments = Map<string, string | true>;

export function parseArguments(argv: string[]): Arguments {
	const values: Arguments = new Map();
	for (let index = 0; index < argv.length; index += 1) {
		const option = argv[index] as string;
		if (!VALUE_OPTIONS.includes(option) && !FLAG_OPTIONS.includes(option)) throw new UsageError(`unknown argument ${option}`);
		if (values.has(option)) throw new UsageError(`${option} is given twice`);
		if (FLAG_OPTIONS.includes(option)) {
			values.set(option, true);
		} else {
			const value = argv[index + 1];
			if (value === undefined || value.startsWith('--')) throw new UsageError(`${option} needs a value`);
			values.set(option, value);
			index += 1;
		}
	}
	return values;
}

export function assertOneMode(values: Arguments) {
	const hasFile = values.has(FILE_OPTION);
	const hasDiff = values.has(DIFF_OPTION);
	if (hasFile && hasDiff) throw new UsageError(`${FILE_OPTION} and ${DIFF_OPTION} cannot be combined`);
	if (!hasFile && !hasDiff) throw new UsageError(`give ${FILE_OPTION} <path> or ${DIFF_OPTION} <base>`);
	const mode = hasFile ? FILE_OPTION : DIFF_OPTION;
	const misplaced = (hasFile ? DIFF_ONLY_OPTIONS : FILE_ONLY_OPTIONS).filter((option) => values.has(option));
	if (misplaced.length > 0) throw new UsageError(`${misplaced.join(', ')} cannot be used with ${mode}`);
	return mode;
}
