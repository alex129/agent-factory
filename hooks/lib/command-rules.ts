import { hasLongFlag, hasShortFlag } from './git-rules.ts';
import { baseName, positionals } from './shell-words.ts';

const PRISMA_OPTIONS_WITH_VALUE = new Set(['--schema', '--url', '--file', '--name']);
const DOCKER_GLOBAL_OPTIONS_WITH_VALUE = new Set(['--context', '-c', '--host', '-H', '--config', '--log-level', '-l']);
const SQL_CLIENTS = new Set(['psql', 'mysql']);
const DESTRUCTIVE_SQL = /\bdrop\s+(database|schema|table)\b|\btruncate\b/i;
const GH_OPTIONS_WITH_VALUE = new Set(
	'-R --repo -X --method -f --raw-field -F --field -H --header -q --jq -t --template --input --hostname --cache -p --preview'.split(' '),
);
const MERGE_MUTATIONS = /\b(mergePullRequest|enablePullRequestAutoMerge)\b/;
const MERGE_PATH = /\/(auto_)?merge$/;

function ghMethod(args: string[]) {
	for (let i = 0; i < args.length; i++) {
		const word = args[i];
		if (word === '-X' || word === '--method') return args[i + 1]?.toUpperCase();
		if (word.startsWith('--method=')) return word.slice('--method='.length).toUpperCase();
		if (/^-X./.test(word)) return word.slice(2).toUpperCase();
	}
	return undefined;
}

function isGhApiMerge(args: string[]) {
	if (MERGE_MUTATIONS.test(args.join(' '))) return true;
	const [, path] = positionals(args, GH_OPTIONS_WITH_VALUE);
	return path !== undefined && MERGE_PATH.test(path.replace(/\?.*$/, '')) && ghMethod(args) === 'PUT';
}

export function isPullRequestMerge(argv: string[]) {
	const program = baseName(argv[0]);
	if (program !== 'gh' && program !== 'glab') return false;
	const args = argv.slice(1);
	const [group, action] = positionals(args, GH_OPTIONS_WITH_VALUE);
	if (program === 'glab') return group === 'mr' && action === 'merge';
	if (group === 'pr') return action === 'merge';
	return group === 'api' && isGhApiMerge(args);
}

function prismaCommand(argv: string[]) {
	if (baseName(argv[0]) !== 'prisma') return null;
	const args = argv.slice(1);
	return { words: positionals(args, PRISMA_OPTIONS_WITH_VALUE), args };
}

export function isPrismaReset(argv: string[]) {
	const prisma = prismaCommand(argv);
	if (prisma === null) return false;
	const [group, action] = prisma.words;
	if (group === 'migrate' && action === 'reset') return true;
	return group === 'db' && action === 'push' && (hasLongFlag(prisma.args, '--force-reset') || hasLongFlag(prisma.args, '--accept-data-loss'));
}

function isPrismaDbExecute(argv: string[]) {
	const prisma = prismaCommand(argv);
	return prisma !== null && prisma.words[0] === 'db' && prisma.words[1] === 'execute';
}

export function isSqlDrop(argv: string[]) {
	const program = baseName(argv[0]);
	if (program === 'dropdb') return true;
	if (!SQL_CLIENTS.has(program) && !isPrismaDbExecute(argv)) return false;
	return DESTRUCTIVE_SQL.test(argv.slice(1).join(' '));
}

function isTerraformDestroy(argv: string[]) {
	if (baseName(argv[0]) !== 'terraform') return false;
	const [subcommand] = positionals(argv.slice(1), new Set());
	if (subcommand === 'destroy') return true;
	return subcommand === 'apply' && hasLongFlag(argv, '-destroy');
}

function composeDownArgs(argv: string[]) {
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

function isDockerVolumeRemove(argv: string[]) {
	if (baseName(argv[0]) !== 'docker') return false;
	const [group, action] = positionals(argv.slice(1), DOCKER_GLOBAL_OPTIONS_WITH_VALUE);
	return group === 'volume' && (action === 'rm' || action === 'remove');
}

export function isInfraDestroy(argv: string[]) {
	if (isTerraformDestroy(argv) || isDockerVolumeRemove(argv)) return true;
	const downArgs = composeDownArgs(argv);
	return downArgs !== null && (hasLongFlag(downArgs, '--volumes') || hasShortFlag(downArgs, 'v'));
}
