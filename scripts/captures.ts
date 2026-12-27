import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { git } from './run-state/git.ts';

export const configured = (value: string | undefined) => (value === undefined || value === 'none' || value === '' ? undefined : value);

type CaptureFolders = { dir: string; issues: string[] };

export function issuesOf({ issue, entries }: { issue?: string; entries: { id: string }[] }): string[] {
	const named = [issue, ...entries.map((entry) => entry.id)].filter((id) => id !== undefined && id !== '');
	return [...new Set(named as string[])];
}

export function listCaptures(cwd: string, { dir, issues }: CaptureFolders, selection: string[]): string[] {
	const patterns = issues.map((issue) => `:(glob)**/${posix.join(dir, issue)}/**/*.png`);
	if (patterns.length === 0) return [];
	const listed = git(cwd, ['ls-files', '-z', ...selection, '--', ...patterns]);
	if (listed.status !== 0) throw new Error(`cannot list the captures: ${listed.stderr.trim()}`);
	const files = listed.stdout.split('\0').filter((file) => file !== '' && existsSync(join(cwd, file)));
	return [...new Set(files)].sort();
}
