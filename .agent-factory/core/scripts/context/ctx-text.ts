import { statSync } from 'node:fs';
import path from 'node:path';

export const NONE = 'none';
export const NUL_CHARACTER = '\0';

export const orNone = (lines: string[]) => (lines.length > 0 ? lines : [NONE]);

export interface Section {
	heading: string;
	lines: string[];
}

export const section = (heading: string, lines: string[]): Section => ({ heading, lines: orNone(lines) });

export const uniqueSorted = (values: string[]) => [...new Set(values)].sort();

export const withoutExtension = (file: string) => file.replace(/\.[^./]+$/, '');

export const fileStem = (file: string) => path.posix.basename(file).split('.')[0] as string;

export function isFile(absolutePath: string) {
	try {
		return statSync(absolutePath).isFile();
	} catch {
		return false;
	}
}

export function textLines(text: string) {
	const lines = text.split(/\r?\n/);
	return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

export function nulFields(output: string) {
	return output.split(NUL_CHARACTER).filter((field) => field !== '');
}

export function render(sections: Section[]) {
	return `${sections.map(({ heading, lines }) => [heading, ...lines].join('\n')).join('\n\n')}\n`;
}
