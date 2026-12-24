import { currentBranch } from '../run-state/git.ts';
import { recordedBase, recordedHarnessVersion } from '../run-state/record.ts';
import { gitOut, metrics } from './io.ts';
import { outsideRuns } from './environments.ts';
import type { Run } from './types.ts';

export const projectBase = (run: Run) => run.binding.ci.base_branch ?? 'main';

export const baseBranch = (run: Run) => recordedBase(metrics(run)) ?? projectBase(run);

export const branchRef = (run: Run, branch: string) =>
	gitOut(run, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`) ? `origin/${branch}` : branch;

export function baseRef(run: Run): string {
	const recorded = recordedBase(metrics(run));
	return recorded === undefined ? `origin/${projectBase(run)}` : branchRef(run, recorded);
}

export const range = (run: Run, base: string) => (run.head ? `${base} ${run.head}` : base);

export const currentBranchName = (run: Run) => currentBranch(run.cwd) ?? '';

export function changedSince(run: Run, base: string): string[] {
	if (run.head) return outsideRuns(gitOut(run, 'diff', '--name-only', base, run.head).split('\n'));
	const tracked = gitOut(run, 'diff', '--name-only', base).split('\n');
	const untracked = gitOut(run, 'ls-files', '--others', '--exclude-standard').split('\n');
	return outsideRuns([...tracked, ...untracked]);
}

export function blockStart(run: Run): string {
	return (
		gitOut(run, 'merge-base', baseRef(run), 'HEAD') || recordedHarnessVersion(metrics(run)) || gitOut(run, 'rev-list', '--max-parents=0', 'HEAD')
	);
}
