import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BLOCK_STATUS = 2;

export function isEntry(moduleUrl: string): boolean {
	const script = process.argv[1];
	return script !== undefined && moduleUrl === pathToFileURL(realpathSync(script)).href;
}

export const readInput = () => readFileSync(0, 'utf8');

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function block(message: string) {
	process.stderr.write(`${message}\n`);
	process.exitCode = BLOCK_STATUS;
}

export function guard(name: string, decide: (input: string) => string | undefined) {
	try {
		const message = decide(readInput());
		if (message !== undefined) block(message);
	} catch (error) {
		block(`Blocked: ${name} could not inspect the call: ${errorMessage(error)}`);
	}
}
