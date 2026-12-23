import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export function readIfExists(file: string) {
	return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

export function readJsonFile(file: string) {
	return JSON.parse(readFileSync(file, 'utf8'));
}

export function sha256Of(file: string) {
	return createHash('sha256').update(readFileSync(file)).digest('hex');
}
