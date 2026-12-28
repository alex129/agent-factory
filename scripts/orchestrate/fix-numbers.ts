import type { Run } from './types.ts';

export type FixFamily = 'fix' | 'fix after approval' | 'fix-tests';

export function keepFixStarts(_run: Run): void {
	throw new Error('not implemented: keepFixStarts');
}

export function fixNumber(_run: Run, _family: FixFamily, _number: number): number {
	throw new Error('not implemented: fixNumber');
}
