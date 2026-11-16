import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { mappingSequenceItemScalarsWithOptional, PROJECT_BINDING_FILE } from '../../scripts/binding-text-reader.mjs';
import { resolveProjectRoot } from '../../scripts/project-root.mjs';
import { projectRoot, recordAsk, repositoryRoot } from './approval-log.mjs';
import { baseName, expand, findStartPaths, isOption, positionals, skipOptions, withoutHeredocs } from './shell-unwrap.mjs';

const GIT_GLOBAL_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);
const GIT_PUSH_OPTIONS_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
const GIT_PATHSPEC_OPTIONS_WITH_VALUE = new Set(['-s', '--source', '-b', '-B', '--orphan', '--conflict', '--pathspec-from-file']);
const DISCARD_ALL_PATHSPECS = new Set(['.', './', ':/', ':/.', '*', ':/*']);
const DOCKER_GLOBAL_OPTIONS_WITH_VALUE = new Set(['--context', '-c', '--host', '-H', '--config', '--log-level', '-l']);
const GUARD_SECTION = 'guard';
const GUARD_RULES_FIELD = 'rules';
const GUARD_RULE_FIELDS = ['id', 'pattern', 'reason'];
const GUARD_RULE_OPTIONAL_FIELDS = ['alternative'];
const BINDING_RULE_ALTERNATIVE = 'leave this command to a person and report what it was for';
const HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;
const UNPROVABLE = /[$`]|^~/;
const GLOB = /[*?[]/;
const LITERAL_DANGEROUS = new Set(['/', '.', '..', '*']);
const CODEX_EXIT_STATUS = 2;
const TARGET_DANGEROUS = 'dangerous';
const TARGET_UNPROVABLE = 'unprovable';
const TARGET_SAFE = 'safe';
const CD = 'cd';
const ALWAYS_DENY = 'deny';

const isShortCluster = (word) => /^-[A-Za-z]+$/.test(word);
const hasShortFlag = (args, letter) => args.some((word) => isShortCluster(word) && word.includes(letter));
const hasLongFlag = (args, flag) => args.some((word) => word === flag || word.startsWith(`${flag}=`));

function gitInvocation(argv) {
	if (baseName(argv[0]) !== 'git') return null;
	const i = skipOptions(argv, 1, GIT_GLOBAL_OPTIONS_WITH_VALUE).next;
	if (i >= argv.length) return null;
	return { subcommand: argv[i], args: argv.slice(i + 1) };
}

const gitRule = (subcommands, test) => (argv) => {
	const git = gitInvocation(argv);
	return git !== null && subcommands.includes(git.subcommand) && test(git.args);
};

const isGitResetHard = gitRule(['reset'], (args) => args.includes('--hard'));

const isGitPushForce = gitRule(['push'], (args) => {
	if (hasLongFlag(args, '--force') || hasLongFlag(args, '--force-with-lease') || hasShortFlag(args, 'f')) return true;
	return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith('+') && word.length > 1);
});

const isGitPushDelete = gitRule(['push'], (args) => {
	if (hasLongFlag(args, '--delete') || hasShortFlag(args, 'd')) return true;
	return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith(':') && word.length > 1);
});

const isGitClean = gitRule(['clean'], (args) => {
	const forced = hasLongFlag(args, '--force') || hasShortFlag(args, 'f');
	const dryRun = hasLongFlag(args, '--dry-run') || hasShortFlag(args, 'n');
	return forced && !dryRun;
});

const namesEveryPath = (args) => positionals(args, GIT_PATHSPEC_OPTIONS_WITH_VALUE).some((word) => DISCARD_ALL_PATHSPECS.has(word));

const restoresWorktree = (args) => {
	if (hasLongFlag(args, '--worktree') || hasShortFlag(args, 'W')) return true;
	return !(hasLongFlag(args, '--staged') || hasShortFlag(args, 'S'));
};

const isGitCheckoutDiscardAll = gitRule(['checkout'], namesEveryPath);

const isGitRestoreDiscardAll = gitRule(['restore'], (args) => restoresWorktree(args) && namesEveryPath(args));

const isGitDiscardAll = (argv) => isGitCheckoutDiscardAll(argv) || isGitRestoreDiscardAll(argv);

const isGitBranchForceDelete = gitRule(['branch'], (args) => {
	if (hasShortFlag(args, 'D')) return true;
	const deletes = hasLongFlag(args, '--delete') || hasShortFlag(args, 'd');
	const forced = hasLongFlag(args, '--force') || hasShortFlag(args, 'f');
	return deletes && forced;
});

function isTerraformDestroy(argv) {
	if (baseName(argv[0]) !== 'terraform') return false;
	const [subcommand] = positionals(argv.slice(1), new Set());
	if (subcommand === 'destroy') return true;
	return subcommand === 'apply' && hasLongFlag(argv, '-destroy');
}

function composeDownArgs(argv) {
	const program = baseName(argv[0]);
	if (program === 'docker-compose') {
		const down = argv.indexOf('down');
		return down < 0 ? null : argv.slice(down + 1);
	}
	if (program !== 'docker') return null;
	const compose = argv.indexOf('compose');
	if (compose < 0) return null;
	const down = argv.indexOf('down', compose + 1);
	return down < 0 ? null : argv.slice(down + 1);
}

function isDockerVolumeRemove(argv) {
	if (baseName(argv[0]) !== 'docker') return false;
	const [group, action] = positionals(argv.slice(1), DOCKER_GLOBAL_OPTIONS_WITH_VALUE);
	return group === 'volume' && (action === 'rm' || action === 'remove');
}

function isInfraDestroy(argv) {
	if (isTerraformDestroy(argv) || isDockerVolumeRemove(argv)) return true;
	const downArgs = composeDownArgs(argv);
	return downArgs !== null && (hasLongFlag(downArgs, '--volumes') || hasShortFlag(downArgs, 'v'));
}

function rmTargets(argv) {
	if (baseName(argv[0]) !== 'rm') return [];
	const args = argv.slice(1);
	const options = [];
	const operands = [];
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--') {
			operands.push(...args.slice(i + 1));
			break;
		}
		(isOption(args[i]) ? options : operands).push(args[i]);
	}
	const recursive = options.includes('--recursive') || hasShortFlag(options, 'r') || hasShortFlag(options, 'R');
	return recursive ? operands : [];
}

function findDeleteTargets(argv) {
	if (baseName(argv[0]) !== 'find' || !argv.includes('-delete')) return [];
	const starts = findStartPaths(argv);
	return starts.length > 0 ? starts : ['.'];
}

const withoutTrailingSlashes = (word) => (word.length > 1 ? word.replace(/\/+$/, '') || '/' : word);

const expandHome = (word, home) => word.replace(HOME_PREFIX, home);

function canonical(path) {
	try {
		return [path, realpathSync.native(path)];
	} catch {
		return [path];
	}
}

const isAncestorOrSelf = (candidate, path) => candidate === path || candidate === sep || path.startsWith(`${candidate}${sep}`);

const isStrictlyInside = (path, container) => path.startsWith(`${container}${sep}`);

function targetContext(cwd) {
	let root = null;
	const home = homedir();
	return {
		cwd,
		home,
		homes: canonical(home),
		cwds: canonical(cwd),
		roots: () => {
			root = root ?? canonical(repositoryRoot(cwd));
			return root;
		},
	};
}

function isDangerousPath(resolved, context) {
	const paths = canonical(resolved);
	return paths.some(
		(path) =>
			basename(path) === '.git' ||
			context.homes.includes(path) ||
			context.cwds.includes(path) ||
			context.roots().some((root) => isAncestorOrSelf(path, root)),
	);
}

function isDangerousGlob(pattern, context) {
	const components = pattern.split('/');
	const firstGlob = components.findIndex((component) => GLOB.test(component));
	if (components.slice(firstGlob).includes('..')) return true;
	const prefix = components.slice(0, firstGlob).join('/');
	const directory = resolve(context.cwd, prefix || '.');
	if (isDangerousPath(directory, context)) return true;
	return !canonical(directory).some((path) => context.roots().some((root) => isStrictlyInside(path, root)));
}

function targetVerdict(operand, context) {
	const word = withoutTrailingSlashes(operand);
	if (LITERAL_DANGEROUS.has(word)) return TARGET_DANGEROUS;
	const expanded = expandHome(word, context.home);
	if (UNPROVABLE.test(expanded)) return TARGET_UNPROVABLE;
	const dangerous = GLOB.test(expanded) ? isDangerousGlob(expanded, context) : isDangerousPath(resolve(context.cwd, expanded), context);
	return dangerous ? TARGET_DANGEROUS : TARGET_SAFE;
}

const recursiveDeleteRule = (verdict) => (context) => (argv) =>
	[...rmTargets(argv), ...findDeleteTargets(argv)].some((target) => targetVerdict(target, context) === verdict);

function hasUnquotedOutputRedirection(command) {
	let quote = null;
	for (let i = 0; i < command.length; i++) {
		const c = command[i];
		if (quote === "'") {
			if (c === quote) quote = null;
			continue;
		}
		if (c === '\\') {
			i++;
			continue;
		}
		if (quote === '"') {
			if (c === quote) quote = null;
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			continue;
		}
		if (c === '>' && command[i + 1] !== '(') return true;
	}
	return false;
}

const runsCd = (argvs) => argvs.some((argv) => baseName(argv[0]) === CD);

const isCdWithRedirection = (command, argvs) => runsCd(argvs) && hasUnquotedOutputRedirection(withoutHeredocs(command));

const RULES = [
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
		alternative: 'delete named literal paths inside the repository, such as `rm -rf openspec/progress/<file>`',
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
		id: 'infra-destroy',
		why: 'destroys infrastructure or data volumes',
		alternative: '`terraform plan -destroy` to review, or `docker compose down` without `-v`',
		match: () => isInfraDestroy,
	},
];

const deniesAlways = (rule) => rule.always === ALWAYS_DENY;

function firstSegmentRule(rules, argvs, context) {
	const matchers = rules.filter((rule) => rule.match !== undefined).map((rule) => ({ rule, test: rule.match(context) }));
	for (const argv of argvs) {
		const hit = matchers.find(({ test }) => test(argv));
		if (hit) return hit.rule;
	}
	return null;
}

const firstCommandRule = (rules, command, argvs) => rules.find((rule) => rule.matchCommand?.(command, argvs) === true) ?? null;

const IGNORED_RULES_NOTICE = 'danger-guard: guard.rules of';

function noticeIgnored(subject, reason) {
	process.stderr.write(`${IGNORED_RULES_NOTICE} ${subject} ignored: ${reason}\n`);
}

function bindingRule(file, { id, pattern, reason, alternative = BINDING_RULE_ALTERNATIVE }) {
	let regex;
	try {
		regex = new RegExp(pattern);
	} catch (error) {
		noticeIgnored(`${file}, rule ${id},`, error.message);
		return null;
	}
	return { id, why: reason, alternative, match: () => (argv) => regex.test(argv.join(' ')) };
}

function bindingFile(cwd, env) {
	try {
		return join(resolveProjectRoot({ cwd, env }), PROJECT_BINDING_FILE);
	} catch {
		return null;
	}
}

function bindingRules(cwd, env) {
	const file = bindingFile(cwd, env);
	if (file === null || !existsSync(file)) return [];
	try {
		return mappingSequenceItemScalarsWithOptional(readFileSync(file, 'utf8'), GUARD_SECTION, GUARD_RULES_FIELD, GUARD_RULE_FIELDS, GUARD_RULE_OPTIONAL_FIELDS)
			.map((rule) => bindingRule(file, rule))
			.filter((rule) => rule !== null);
	} catch (error) {
		noticeIgnored(file, error.message);
		return [];
	}
}

function matchingRule(command, cwd, env) {
	const context = targetContext(cwd);
	const argvs = expand(command).filter((argv) => argv.length > 0);
	const confirmable = [...RULES.filter((rule) => !deniesAlways(rule)), ...bindingRules(cwd, env)];
	const retryable = RULES.filter(deniesAlways);
	return firstSegmentRule(confirmable, argvs, context) ?? firstSegmentRule(retryable, argvs, context) ?? firstCommandRule(retryable, command, argvs);
}

function isAttended(env) {
	if (env.CLAUDE_CODE_REMOTE === undefined) return true;
	return env.CLAUDE_CODE_REMOTE === 'true' && env.CLAUDE_CODE_SESSION_ATTENDED === '1';
}

const claudeDecision = (permissionDecision, permissionDecisionReason) =>
	JSON.stringify({
		hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason },
	});

const askReason = (rule) => `${rule.id}: this command ${rule.why}. It cannot be undone, so the person confirms it.`;

const denyReason = (rule) =>
	`${rule.id}: this command ${rule.why}, and this session is unattended. Do not run it and do not reach the same result another way. Safe alternative: ${rule.alternative}. Report this denial as an incident in your report instead of retrying.`;

const retryReason = (rule) =>
	`${rule.id}: this command ${rule.why}. Do not ask the person; rewrite the command and run it again: ${rule.alternative}.`;

const codexReason = (rule) => (deniesAlways(rule) ? retryReason(rule) : `${rule.id}: irreversible; ask the person in chat — they run it`);

function claudeRuleDecision(rule, env) {
	if (deniesAlways(rule)) return claudeDecision('deny', retryReason(rule));
	return isAttended(env) ? claudeDecision('ask', askReason(rule)) : claudeDecision('deny', denyReason(rule));
}

const isCodex = (env) => env.HARNESS_PROVIDER === 'codex';

const asksPerson = (rule, env) => !deniesAlways(rule) && (isCodex(env) || isAttended(env));

function recordAskedPerson(rule, payload, env) {
	try {
		recordAsk(payload, { root: projectRoot(payload, env), now: new Date(), rule: rule.id });
	} catch {
		return;
	}
}

function render(rule, env) {
	if (isCodex(env)) {
		process.stderr.write(`${codexReason(rule)}\n`);
		process.exitCode = CODEX_EXIT_STATUS;
		return;
	}
	process.stdout.write(claudeRuleDecision(rule, env));
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const command = payload?.tool_input?.command;
	if (typeof command !== 'string' || command.trim() === '') return;
	const cwd = resolve(typeof payload.cwd === 'string' && payload.cwd !== '' ? payload.cwd : process.cwd());
	const rule = matchingRule(command, cwd, process.env);
	if (rule === null) return;
	render(rule, process.env);
	if (asksPerson(rule, process.env)) recordAskedPerson(rule, payload, process.env);
}

try {
	run();
} catch {
	process.exitCode = 0;
}
