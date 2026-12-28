import { gitOut, read, write } from './io.ts';
import { resumed } from './launches.ts';
import { FIX_NUMBERS } from './paths.ts';
import { blockStart, currentBranchName } from './repository.ts';
import type { Run } from './types.ts';

const FAMILIES = {
	fix: / — fix(?: (\d+)b?|(\d+)b?-tests) \([^()]*\)$/gm,
	'fix after approval': / — fix after approval (\d+) \([^()]*\)$/gm,
	'fix-tests': / — fix-tests(\d+) \([^()]*\)$/gm,
};

export type FixFamily = keyof typeof FAMILIES;

const highest = (text: string, pattern: RegExp) => Math.max(0, ...[...text.matchAll(pattern)].map((match) => Number(match[1] ?? match[2])));

function nextFree(run: Run, family: FixFamily, given: string[]): number {
	const subjects = gitOut(run, 'log', '--format=%s', `${blockStart(run)}..HEAD`);
	return Math.max(highest(subjects, FAMILIES[family]), highest(given.join('\n'), new RegExp(`^${family} \\d+ (\\d+)$`, 'gm'))) + 1;
}

export function fixNumber(run: Run, family: FixFamily, round: number): number {
	const branch = `branch ${currentBranchName(run)}`;
	const [header, ...lines] = read(run, FIX_NUMBERS).split('\n');
	const given = header === branch ? lines.filter(Boolean) : [];
	const key = `${family} ${round} `;
	const resume = resumed(run);
	const kept = resume ? given.find((line) => line.startsWith(key)) : undefined;
	if (kept !== undefined) return Number(kept.slice(key.length));
	const number = resume ? nextFree(run, family, given) : round;
	const others = given.filter((line) => !line.startsWith(key));
	write(run, FIX_NUMBERS, `${[branch, ...others, `${key}${number}`].join('\n')}\n`);
	return number;
}
