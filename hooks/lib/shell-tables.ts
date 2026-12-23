export const SHELL_RESERVED_PREFIXES = new Set(['{', '}', '!', 'if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'while', 'until', 'esac']);

export const SHELL_HEADER_WORDS = new Set(['for', 'select', 'case']);

export const PNPM_BUILTIN_COMMANDS = new Set(
	[
		'add audit bin c cache cat-file cat-index catalog completion config create dedupe deploy doctor dlx env exec fetch find-hash',
		'i ignored-builds import init install install-test it licenses link list ln ls outdated pack patch patch-commit patch-remove',
		'prune publish rb rebuild recursive remove rm root run self-update server setup start store t test tst un uninstall unlink',
		'up update upgrade why help approve-builds stage sbom version',
	]
		.join(' ')
		.split(' '),
);

export const PREFIXES: Record<string, Set<string>> = {
	env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
	command: new Set(),
	exec: new Set(['-a']),
	sudo: new Set(['-u', '-g', '-C', '-h', '-p', '-U', '-r', '-t', '-D']),
	doas: new Set(['-u', '-C']),
	nohup: new Set(),
	nice: new Set(['-n']),
	time: new Set(['-f', '-o']),
	xargs: new Set(['-I', '-n', '-L', '-P', '-d', '-E', '-s', '-a']),
};

export const PNPM_OPTIONS_WITH_VALUE = new Set([
	'--filter',
	'-F',
	'--filter-prod',
	'-C',
	'--dir',
	'--reporter',
	'--loglevel',
	'--package',
	'--workspace-concurrency',
	'--resume-from',
	'--test-pattern',
	'--changed-files-ignore-pattern',
]);
