import { gitOut, read, write } from './io.ts';
import { resumed } from './launches.ts';
import { FIX_STARTS } from './paths.ts';
import { blockStart, currentBranchName } from './repository.ts';
import type { Run } from './types.ts';

const FAMILIES = {
	fix: / — fix (\d+)b? \([^()]*\)$/gm,
	'fix after approval': / — fix after approval (\d+) \([^()]*\)$/gm,
	'fix-tests': / — fix-tests(\d+) \([^()]*\)$/gm,
};

export type FixFamily = keyof typeof FAMILIES;

const highest = (subjects: string, pattern: RegExp) => Math.max(0, ...[...subjects.matchAll(pattern)].map((match) => Number(match[1])));

export function keepFixStarts(run: Run): void {
	const branch = `branch ${currentBranchName(run)}`;
	const resume = resumed(run);
	if (resume && read(run, FIX_STARTS).split('\n')[0] === branch) return;
	const subjects = resume ? gitOut(run, 'log', '--format=%s', `${blockStart(run)}..HEAD`) : '';
	const starts = Object.entries(FAMILIES).map(([family, pattern]) => `${family} ${highest(subjects, pattern)}`);
	write(run, FIX_STARTS, `${[branch, ...starts].join('\n')}\n`);
}

export function fixNumber(run: Run, family: FixFamily, number: number): number {
	const start = read(run, FIX_STARTS).match(new RegExp(`^${family} (\\d+)$`, 'm'))?.[1];
	return Number(start ?? 0) + number;
}
