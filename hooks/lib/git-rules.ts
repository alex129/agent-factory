import type { Context } from './danger-context.ts';
import { baseName, positionals, skipOptions } from './shell-words.ts';

const GIT_GLOBAL_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);
const GIT_PUSH_OPTIONS_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
const GIT_PATHSPEC_OPTIONS_WITH_VALUE = new Set(['-s', '--source', '-b', '-B', '--orphan', '--conflict', '--pathspec-from-file']);
const DISCARD_ALL_PATHSPECS = new Set(['.', './', ':/', ':/.', '*', ':/*']);
const REFS_HEADS = 'refs/heads/';

const isShortCluster = (word: string) => /^-[A-Za-z]+$/.test(word);

export const hasShortFlag = (args: string[], letter: string) => args.some((word) => isShortCluster(word) && word.includes(letter));

export const hasLongFlag = (args: string[], flag: string) => args.some((word) => word === flag || word.startsWith(`${flag}=`));

function gitInvocation(argv: string[]) {
	if (baseName(argv[0]) !== 'git') return null;
	const i = skipOptions(argv, 1, GIT_GLOBAL_OPTIONS_WITH_VALUE).next;
	if (i >= argv.length) return null;
	return { subcommand: argv[i], args: argv.slice(i + 1) };
}

const gitRule = (subcommands: string[], test: (args: string[]) => boolean) => (argv: string[]) => {
	const git = gitInvocation(argv);
	return git !== null && subcommands.includes(git.subcommand) && test(git.args);
};

export const isGitResetHard = gitRule(['reset'], (args) => args.includes('--hard'));

export const isGitPushForce = gitRule(['push'], (args) => {
	if (hasLongFlag(args, '--force') || hasLongFlag(args, '--force-with-lease') || hasShortFlag(args, 'f')) return true;
	return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith('+') && word.length > 1);
});

export const isGitPushDelete = gitRule(['push'], (args) => {
	if (hasLongFlag(args, '--delete') || hasShortFlag(args, 'd')) return true;
	return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith(':') && word.length > 1);
});

export const isGitClean = gitRule(['clean'], (args) => {
	const forced = hasLongFlag(args, '--force') || hasShortFlag(args, 'f');
	const dryRun = hasLongFlag(args, '--dry-run') || hasShortFlag(args, 'n');
	return forced && !dryRun;
});

const namesEveryPath = (args: string[]) => positionals(args, GIT_PATHSPEC_OPTIONS_WITH_VALUE).some((word) => DISCARD_ALL_PATHSPECS.has(word));

const restoresWorktree = (args: string[]) => {
	if (hasLongFlag(args, '--worktree') || hasShortFlag(args, 'W')) return true;
	return !(hasLongFlag(args, '--staged') || hasShortFlag(args, 'S'));
};

const isGitCheckoutDiscardAll = gitRule(['checkout'], namesEveryPath);

const isGitRestoreDiscardAll = gitRule(['restore'], (args) => restoresWorktree(args) && namesEveryPath(args));

export const isGitDiscardAll = (argv: string[]) => isGitCheckoutDiscardAll(argv) || isGitRestoreDiscardAll(argv);

export const isGitCommitAmend = gitRule(['commit'], (args) => hasLongFlag(args, '--amend'));

export const isGitStashDrop = gitRule(['stash'], (args) => ['drop', 'clear'].includes(positionals(args, new Set())[0]));

export const isGitBranchForceDelete = gitRule(['branch'], (args) => {
	if (hasShortFlag(args, 'D')) return true;
	const deletes = hasLongFlag(args, '--delete') || hasShortFlag(args, 'd');
	const forced = hasLongFlag(args, '--force') || hasShortFlag(args, 'f');
	return deletes && forced;
});

function destinationBranch(refspec: string) {
	const unforced = refspec.replace(/^\+/, '');
	const separator = unforced.indexOf(':');
	const destination = separator < 0 ? unforced : unforced.slice(separator + 1);
	return destination.startsWith(REFS_HEADS) ? destination.slice(REFS_HEADS.length) : destination;
}

export const isGitPushProtected = (context: Context) =>
	gitRule(['push'], (args) => {
		const protectedBranches = context.protectedBranches();
		if (protectedBranches.length === 0) return false;
		if (hasLongFlag(args, '--all') || hasLongFlag(args, '--mirror')) return true;
		const [, ...refspecs] = positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE);
		const current = () => context.currentBranch();
		const destinations =
			refspecs.length === 0
				? [current()]
				: refspecs.map(destinationBranch).map((branch) => (branch === 'HEAD' || branch === '@' ? current() : branch));
		return destinations.some((branch) => protectedBranches.includes(branch));
	});
