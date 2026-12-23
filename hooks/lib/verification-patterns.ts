export const SPACE = '[ \\t\\n\\v\\f\\r]';
const WORD = '[^ \\t\\n\\v\\f\\r]';
const LEADING_CD = new RegExp(`^${SPACE}*cd${SPACE}+[^&]+${SPACE}*&&${SPACE}*`);
const LEADING_ASSIGNMENTS = new RegExp(`^([A-Z_][A-Z0-9_]*=${WORD}+${SPACE}+)+`);
const FILTER_EQUALS = new RegExp(`--filter=(${WORD}+)`, 'g');
const FILTER_SHORT = new RegExp(`(^|${SPACE})-F${SPACE}+(${WORD}+)`, 'g');
const NOT_SINGLE = /[&|;<>`\n\r]|\$\(/;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const BIOME_COMMANDS = new Set(['biome', 'node_modules/.bin/biome', './node_modules/.bin/biome']);

const PACKAGE_SCRIPT_PREFIX = `(pnpm|npm|yarn)(${SPACE}+(-${WORD}*(${SPACE}+[^- \\t\\n\\v\\f\\r]${WORD}*)?|run|run-script))*${SPACE}+`;
const VERIFICATION_SCRIPT = `(test${WORD}*|tst([^A-Za-z0-9_:-]|$)|t([^A-Za-z0-9_:-]|$)|e2e${WORD}*|ts-check)`;
const WORKSPACE_NAME = '[^ \\t\\n\\v\\f\\r|;&]+';
const YARN_WORKSPACE_PREFIX = `yarn(${SPACE}+-${WORD}*)*${SPACE}+(workspace${SPACE}+${WORKSPACE_NAME}|workspaces${SPACE}+(foreach|run)(${SPACE}+${WORKSPACE_NAME})*)${SPACE}+(run${SPACE}+)?`;
const RUNNERS = '(vitest|tsc|jest|eslint|biome|prettier|playwright)';
const ALTERNATIVES = [
	`tsc(${SPACE}|$)`,
	`${PACKAGE_SCRIPT_PREFIX}${VERIFICATION_SCRIPT}`,
	`${YARN_WORKSPACE_PREFIX}${VERIFICATION_SCRIPT}`,
	`npx${SPACE}+(jest|vitest|tsc|eslint|biome|prettier|playwright)`,
	`(\\./)?node_modules/\\.bin/${RUNNERS}`,
	`playwright${SPACE}+test`,
	`bun${SPACE}+test`,
	`jest(${SPACE}|$)`,
	`vitest(${SPACE}|$)`,
	`biome${SPACE}+(check|ci|lint)`,
	`eslint(${SPACE}|$)`,
	`prettier${SPACE}+--(check|write)`,
	`pytest(${SPACE}|$)`,
	`cargo${SPACE}+test`,
	`go${SPACE}+test`,
	`mypy(${SPACE}|$)`,
	`ruff${SPACE}+check`,
];
const BLOCKED = new RegExp(`(^|[|;&(\` \\t\\n\\v\\f\\r])(${ALTERNATIVES.join('|')})`);

export function normalizeCommand(command: string): string {
	return command
		.replace(/['"\\]/g, '')
		.split('\n')
		.map((line) =>
			line.replace(LEADING_CD, '').replace(LEADING_ASSIGNMENTS, '').replace(FILTER_EQUALS, '--filter $1').replace(FILTER_SHORT, '$1--filter $2'),
		)
		.join('\n');
}

function biomeArguments(words: string[]): string[] | undefined {
	const [command, ...args] = words;
	if (command === 'pnpm') {
		const rest = args[0] === 'exec' ? args.slice(1) : args;
		return rest[0] === 'biome' ? rest : undefined;
	}
	if (command === 'npx') return args[0] === 'biome' ? args : undefined;
	return BIOME_COMMANDS.has(command) ? words : undefined;
}

export function isBiomeWrite(command: string): boolean {
	if (NOT_SINGLE.test(command)) return false;
	const words = command.split(/[ \t]+/).filter((word) => word !== '');
	while (words.length > 0 && ASSIGNMENT.test(words[0])) words.shift();
	return biomeArguments(words)?.slice(1).includes('--write') ?? false;
}

export const isBlockedVerification = (text: string): boolean => text.split('\n').some((line) => BLOCKED.test(line));
