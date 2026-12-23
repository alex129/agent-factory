import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNonEmptyString } from './project-root.ts';

export const METRICS_FILE = '.agent-runs/metrics_none.md';
const CONVENTIONS_LINE = /^conventions (.*)$/m;
const ISSUE_LINE = /^issue (.*)$/m;

export const stripSlash = (path: string) => path.replace(/\/+$/, '');

export function runRecord(root: string) {
	const file = join(root, METRICS_FILE);
	const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
	const line = CONVENTIONS_LINE.exec(text)?.[1] ?? '';
	return {
		issue: ISSUE_LINE.exec(text)?.[1]?.trim(),
		allowed: line
			.split(',')
			.map((entry) => stripSlash(entry.trim()))
			.filter(isNonEmptyString),
	};
}
