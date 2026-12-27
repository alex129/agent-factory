import { posix } from 'node:path';
import { parseArgs } from 'node:util';

export const USAGE = 'usage: refs.mjs <file>#<symbol> [...] [--json] | refs.mjs --changed <base> [--json]';

export class UsageError extends Error {}

export type Target = { file: string; symbol: string };

export type Question = { json: boolean } & ({ form: 'symbols'; targets: Target[] } | { form: 'changed'; base: string });

function targetOf(argument: string): Target {
	const separator = argument.indexOf('#');
	const file = argument.slice(0, separator);
	const symbol = argument.slice(separator + 1);
	if (separator < 1 || symbol === '') throw new UsageError(`expected <file>#<symbol>, got ${argument}`);
	return { file: posix.normalize(file), symbol };
}

function parsed(argv: string[]) {
	try {
		return parseArgs({ args: argv, allowPositionals: true, options: { changed: { type: 'string' }, json: { type: 'boolean' } } });
	} catch (error) {
		throw new UsageError((error as Error).message);
	}
}

export function questionOf(argv: string[]): Question {
	const { values, positionals } = parsed(argv);
	const json = values.json === true;
	const { changed } = values;
	if (changed === undefined && positionals.length > 0) return { form: 'symbols', json, targets: positionals.map(targetOf) };
	if (changed !== undefined && positionals.length === 0) return { form: 'changed', json, base: changed };
	throw new UsageError('expected symbols or --changed <base>');
}
