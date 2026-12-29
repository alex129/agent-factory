import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNonEmptyString } from './project-root.ts';

export const METRICS_FILE = '.agent-runs/metrics_none.md';
const CONVENTIONS_LINE = /^conventions (.*)$/gm;
const ISSUE_LINE = /^issue (.*)$/m;

export const stripSlash = (path: string) => path.replace(/\/+$/, '');

export function recordedConventions(text: string) {
	const line = [...text.matchAll(CONVENTIONS_LINE)].at(-1)?.[1] ?? '';
	return line
		.split(',')
		.map((entry) => entry.trim())
		.filter(isNonEmptyString);
}

export function runRecord(root: string) {
	const file = join(root, METRICS_FILE);
	const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
	return {
		issue: ISSUE_LINE.exec(text)?.[1]?.trim(),
		allowed: recordedConventions(text).map(stripSlash),
	};
}
