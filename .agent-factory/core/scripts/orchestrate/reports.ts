export const sectionOf = (text: string, heading: string) => text.split(new RegExp(`^### ${heading}\\s*$`, 'm'))[1]?.split(/^##/m)[0] ?? '';

const unbulleted = (line: string) => line.replace(/^\s*-\s*/, '').trim();

export const issuesIn = (text: string) =>
	sectionOf(text, 'Issues')
		.split('\n')
		.map(unbulleted)
		.filter((line) => line !== '' && !/^None\b/.test(line));

export const owedItems = (text: string) => issuesIn(text).filter((line) => /Needs UI evidence: |Criterion C\d+ uncovered/.test(line));

export const markedLines = (text: string, marker: string) =>
	text
		.split('\n')
		.filter((line) => line.includes(marker) && !/:\s*None\b/.test(line))
		.map(unbulleted);

export function commandRows(text: string, outcome: string): string[] {
	const rows = new RegExp(`^\\| *\`?(.+?)\`? *\\| *${outcome}\\b`, 'gm');
	return [...sectionOf(text, 'Commands').matchAll(rows)].map((match) => match[1]);
}

export const failedRows = (text: string) => commandRows(text, 'FAIL');

export function soloFiles(text: string) {
	return [...text.matchAll(/^- `([^`]+)`[^\n]*?: *(pasa solo|falla también solo)/gm)].map((match) => ({
		file: match[1],
		alone: match[2] === 'pasa solo',
	}));
}

function namesFile(file: string, files: string[]) {
	const parts = file.split('/');
	const suffixes = parts.map((_, index) => parts.slice(-(index + 1)).join('/'));
	const own = suffixes.find((suffix) => files.every((other) => other === file || !`/${other}`.endsWith(`/${suffix}`))) ?? file;
	const pattern = new RegExp(`(?<![\\w.-])${own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
	return (line: string) => pattern.test(line);
}

export function failedFiles(text: string, files: string[]): string[] {
	const failed = failedRows(text);
	const passed = commandRows(text, 'PASS');
	const output = failed.flatMap((command) => text.split(`#### \`${command}\``)[1]?.split(/^##/m)[0].split('\n') ?? []);
	const failures = output.filter((line) => /FAIL|failed|Error|✘|✗|×/.test(line));
	const passes = output.filter((line) => !failures.includes(line) && /✓|✔|\bPASS\b|\bpassed\b|^\s*ok\b/.test(line));
	const remaining = files.filter((file) => {
		const names = namesFile(file, files);
		if (passed.some(names) && !failed.some(names)) return false;
		return failures.some(names) || !passes.some(names);
	});
	return remaining.length > 0 ? remaining : files;
}
