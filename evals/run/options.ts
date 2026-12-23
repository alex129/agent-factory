import { parseArgs } from 'node:util';

const TIMESTAMP_LENGTH = 14;

export function optionsFromArgv(argv: string[] | undefined, names: string[]): Record<string, string> {
	if (argv === undefined) return {};
	const options = Object.fromEntries(names.map((name) => [name, { type: 'string' as const }]));
	const { values } = parseArgs({ args: argv, options });
	return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Record<string, string>;
}

export function utcStamp(now: Date) {
	return now.toISOString().replace(/\D/g, '').slice(0, TIMESTAMP_LENGTH);
}

export function stampOf(runId: string) {
	return runId.slice(-TIMESTAMP_LENGTH);
}
