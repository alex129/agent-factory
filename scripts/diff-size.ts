import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const NUMSTAT_BINARY = '-';
const NUMSTAT_SEPARATOR = '\t';
const NUL_BYTE = 0;
const LINE_FEED = 0x0a;
export const COMMAND_MAX_BUFFER = 256 * 1024 * 1024;

type DiffSize = { files: number; added: number; removed: number };

export function runGit(cwd: string, args: string[]) {
	return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
}

function numstatCount(cell: string) {
	return cell === NUMSTAT_BINARY ? 0 : Number(cell);
}

function numstatSize(output: string): DiffSize {
	const rows = output
		.split('\n')
		.filter((line) => line.trim() !== '')
		.map((line) => line.split(NUMSTAT_SEPARATOR));
	return {
		files: rows.length,
		added: rows.reduce((sum, [added]) => sum + numstatCount(added), 0),
		removed: rows.reduce((sum, [, removed]) => sum + numstatCount(removed), 0),
	};
}

function lineCount(content: Buffer) {
	if (content.length === 0 || content.includes(NUL_BYTE)) return 0;
	const feeds = content.filter((byte) => byte === LINE_FEED).length;
	return content.at(-1) === LINE_FEED ? feeds : feeds + 1;
}

function readableFileContent(path: string) {
	try {
		return statSync(path).isFile() ? readFileSync(path) : null;
	} catch {
		return null;
	}
}

function untrackedSize(cwd: string): DiffSize {
	const contents = runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])
		.split('\0')
		.filter((file) => file !== '')
		.map((file) => readableFileContent(join(cwd, file)))
		.filter((content) => content !== null);
	return { files: contents.length, added: contents.reduce((sum, content) => sum + lineCount(content), 0), removed: 0 };
}

function addSizes(left: DiffSize, right: DiffSize): DiffSize {
	return { files: left.files + right.files, added: left.added + right.added, removed: left.removed + right.removed };
}

export function branchDiffSize({ cwd, base }: { cwd: string; base: string }) {
	return numstatSize(runGit(cwd, ['diff', '--numstat', `${base}...HEAD`]));
}

export function worktreeDiffSize({ cwd }: { cwd: string }) {
	return addSizes(numstatSize(runGit(cwd, ['diff', '--numstat', 'HEAD'])), untrackedSize(cwd));
}
