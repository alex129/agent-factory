import { parseArgs } from 'node:util';

const TIMESTAMP_LENGTH = 14;

export function optionsFromArgv(argv: string[] | undefined, names: string[], flags: string[] = []): Record<string, string> {
	if (argv === undefined) return {};
	const options = Object.fromEntries([
		...names.map((name) => [name, { type: 'string' as const }] as const),
		...flags.map((flag) => [flag, { type: 'boolean' as const }] as const),
	]);
	const { values } = parseArgs({ args: argv, options });
	return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]])));
}

export function utcStamp(now: Date) {
	return now.toISOString().replace(/\D/g, '').slice(0, TIMESTAMP_LENGTH);
}

export function stampOf(runId: string) {
	return runId.slice(-TIMESTAMP_LENGTH);
}
