import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { METRICS, withNewline } from './record.ts';

export const metricsPath = (cwd: string) => join(cwd, METRICS);

export const readText = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

export const readMetrics = (cwd: string) => readText(metricsPath(cwd));

export function appendRecordLines(file: string, lines: string[]) {
	const text = readText(file);
	appendFileSync(file, `${withNewline(text).slice(text.length)}${lines.join('\n')}\n`);
}

export const repositoryPath = (root: string, path: string) => relative(root, resolve(root, path)).split(sep).join('/');
