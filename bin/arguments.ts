import { parseArgs } from 'node:util';

export const COMMANDS = ['init', 'update', 'build', 'check'];

const USAGE = `usage: agent-factory <${COMMANDS.join('|')}> [--from <dir>] [<tag>]`;
const LOCAL_VERSION = 'local';

export function parseArguments(argv: string[]) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { from: { type: 'string' } },
	});
	const [command, tag] = positionals;
	if (command === undefined || !COMMANDS.includes(command)) throw new Error(`unknown command ${command ?? '(none)'}; ${USAGE}`);
	return { command, from: values.from, version: tag };
}

export function resolveVersion(from: string | undefined, version: string | undefined, packaged: () => string) {
	return version ?? (from === undefined ? packaged() : LOCAL_VERSION);
}
