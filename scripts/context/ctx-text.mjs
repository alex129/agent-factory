import { statSync } from 'node:fs';
import path from 'node:path';

export const NONE = 'none';
export const NUL_CHARACTER = '\0';

export const orNone = (lines) => (lines.length > 0 ? lines : [NONE]);

export const section = (heading, lines) => ({ heading, lines: orNone(lines) });

export const uniqueSorted = (values) => [...new Set(values)].sort();

export const withoutExtension = (file) => file.replace(/\.[^./]+$/, '');

export const fileStem = (file) => path.posix.basename(file).split('.')[0];

export function isFile(absolutePath) {
	try {
		return statSync(absolutePath).isFile();
	} catch {
		return false;
	}
}

export function textLines(text) {
	const lines = text.split(/\r?\n/);
	return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

export function nulFields(output) {
	return output.split(NUL_CHARACTER).filter((field) => field !== '');
}

export function render(sections) {
	return `${sections.map(({ heading, lines }) => [heading, ...lines].join('\n')).join('\n\n')}\n`;
}
