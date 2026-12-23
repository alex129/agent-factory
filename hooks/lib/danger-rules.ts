import { isInfraDestroy, isPrismaReset, isPullRequestMerge, isSqlDrop } from './command-rules.ts';
import type { Context } from './danger-context.ts';
import { recursiveDeleteRule, TARGET_DANGEROUS, TARGET_UNPROVABLE } from './delete-rules.ts';
import {
	isGitBranchForceDelete,
	isGitClean,
	isGitCommitAmend,
	isGitDiscardAll,
	isGitPushDelete,
	isGitPushForce,
	isGitPushProtected,
	isGitResetHard,
	isGitStashDrop,
} from './git-rules.ts';
import { withoutHeredocs, baseName } from './shell-words.ts';

export type Rule = {
	id: string;
	why: string;
	alternative: string;
	match?: (context: Context) => (argv: string[]) => boolean;
	matchCommand?: (command: string, argvs: string[][]) => boolean;
	always?: string;
};

export const ALWAYS_DENY = 'deny';

function hasUnquotedOutputRedirection(command: string) {
	let quote: string | null = null;
	for (let i = 0; i < command.length; i++) {
		const c = command[i];
		if (c === '\\' && quote !== "'") i++;
		else if (quote !== null) quote = c === quote ? null : quote;
		else if (c === '"' || c === "'") quote = c;
		else if (c === '>' && command[i + 1] !== '(') return true;
	}
	return false;
}

const runsCd = (argvs: string[][]) => argvs.some((argv) => baseName(argv[0]) === 'cd');

const isCdWithRedirection = (command: string, argvs: string[][]) => runsCd(argvs) && hasUnquotedOutputRedirection(withoutHeredocs(command));

export const RULES: Rule[] = [
	{
		id: 'git-reset-hard',
		why: 'throws away uncommitted work and moves the branch with no undo',
		alternative: '`git stash`, a mixed `git reset <commit>`, or `git restore --staged --worktree -- <path>` on named paths',
		match: () => isGitResetHard,
	},
	{
		id: 'git-push-force',
		why: 'overwrites shared remote history',
		alternative: 'push to a new branch; `git push --force-with-lease` is guarded too, so report instead',
		match: () => isGitPushForce,
	},
	{
		id: 'git-push-delete',
		why: 'deletes a branch on the remote',
		alternative: 'leave the remote branch in place and report that it should be deleted',
		match: () => isGitPushDelete,
	},
	{
		id: 'git-clean',
		why: 'permanently deletes untracked files',
		alternative: '`git clean -n` to list them, then `rm` the named paths',
		match: () => isGitClean,
	},
	{
		id: 'git-discard-all',
		why: 'discards every uncommitted change in the working tree',
		alternative: '`git restore --staged --worktree -- <path>` on named paths',
		match: () => isGitDiscardAll,
	},
	{
		id: 'git-branch-force-delete',
		why: 'deletes a branch even when its work was never merged',
		alternative: '`git branch -d <branch>`, which refuses an unmerged branch',
		match: () => isGitBranchForceDelete,
	},
	{
		id: 'recursive-delete-dangerous',
		why: 'recursively deletes the home directory, the repository or an ancestor of it, a .git directory, or a glob that cannot be proven to stay inside the repository',
		alternative: 'delete named literal paths inside the repository, such as `rm -rf .agent-runs/<file>`',
		match: recursiveDeleteRule(TARGET_DANGEROUS),
	},
	{
		id: 'recursive-delete-unprovable',
		why: 'recursively deletes a target held in a variable or a command substitution, which cannot be proven safe before it runs',
		alternative: 'write the literal path; a literal path outside the home, the repository, its ancestors and `.git` is allowed',
		match: recursiveDeleteRule(TARGET_UNPROVABLE),
		always: ALWAYS_DENY,
	},
	{
		id: 'cd-with-redirection',
		why: 'runs `cd` and redirects output in the same command, a shape that triggers a manual approval prompt no setting can silence',
		alternative:
			'drop the `cd` and use absolute paths, `git -C <dir>`, `pnpm --dir <dir>` or `pnpm --filter <pkg>`, or `npm --prefix <dir>`; a `cd` with no redirection is allowed',
		matchCommand: isCdWithRedirection,
		always: ALWAYS_DENY,
	},
	{
		id: 'pr-merge',
		why: 'publishes the change to its base branch',
		alternative: 'leave the merge to a person and report the pull request as ready',
		match: () => isPullRequestMerge,
	},
	{
		id: 'git-push-protected',
		why: 'pushes to the base or main branch and bypasses the pull request',
		alternative: 'push the work branch and open a pull request',
		match: (context) => isGitPushProtected(context),
	},
	{
		id: 'git-commit-amend',
		why: 'rewrites a commit that may already be pushed',
		alternative: 'make a new commit',
		match: () => isGitCommitAmend,
	},
	{
		id: 'git-stash-drop',
		why: 'deletes stashed work with no undo',
		alternative: 'keep the stash and look at it with `git stash list`',
		match: () => isGitStashDrop,
	},
	{
		id: 'prisma-reset',
		why: 'drops and recreates the database, losing all its data',
		alternative: '`prisma migrate dev` or `prisma migrate deploy`',
		match: () => isPrismaReset,
	},
	{
		id: 'sql-drop',
		why: 'drops or empties a database, schema or table',
		alternative: 'a scoped `DELETE … WHERE …` after a backup',
		match: () => isSqlDrop,
	},
	{
		id: 'infra-destroy',
		why: 'destroys infrastructure or data volumes',
		alternative: '`terraform plan -destroy` to review, or `docker compose down` without `-v`',
		match: () => isInfraDestroy,
	},
];
