import { pathToFileURL } from 'node:url';

export class WatchUsageError extends Error {}

export function parseWatchArgs(_argv: string[]): never {
	throw new Error('not implemented: parseWatchArgs');
}

export function testsRunState(_runs: unknown[], _workflowName: string): never {
	throw new Error('not implemented: testsRunState');
}

export async function watchUntil(_options: unknown): Promise<never> {
	throw new Error('not implemented: watchUntil');
}

export async function ghApiWithRetry(_path: string, _options: unknown): Promise<never> {
	throw new Error('not implemented: ghApiWithRetry');
}

export async function main(_argv: string[], _dependencies?: unknown): Promise<never> {
	throw new Error('not implemented: main');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main(process.argv.slice(2));
}
