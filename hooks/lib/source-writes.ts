import { type CodeRoots, codeRoots } from './code-roots.ts';
import { lenientText, type Payload } from './payload.ts';
import { SPACE } from './verification-patterns.ts';

const VERIFY_LOG = / > \.agent-runs\/verify_[A-Za-z0-9_-]+_final[0-9]+_[A-Za-z0-9_-]+\.log( 2>&1)?( |$)/g;
const TASK_FILE = / >>? tasks\/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.md( |$)/g;
const RUNS_PATH = '\\.agent-runs/[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*';
const RUNS_REDIRECTION = new RegExp(` >>? ${RUNS_PATH}( |$)`, 'g');
const CHANGES_DIRECTORY = new RegExp(`(^|[^A-Za-z0-9_])(cd|pushd)${SPACE}`);
const WRITE_SHAPE = new RegExp(`(${SPACE}>${SPACE}|${SPACE}>>${SPACE}|\\|${SPACE}*tee|sed${SPACE}+-i|^(cp|mv)${SPACE})`);
const PATCH_HEADER = `^\\*\\*\\*${SPACE}+(Add File:|Update File:|Delete File:|Move to:)${SPACE}*`;
const RUNS_PATCH_TARGET = new RegExp(`${PATCH_HEADER}${RUNS_PATH}${SPACE}*$`);
const WRITE_LINE = 'cat >>? (\\.agent-runs|tasks)/[A-Za-z0-9_.-]+\\.md';
const ENTRY_LINE = 'node \\.agent-factory/bin/run-state\\.mjs entry (decision|followup|doubt)';
const HEREDOC_LINE = new RegExp(`^(?:${WRITE_LINE}|${ENTRY_LINE}) <<(['"])([A-Za-z_][A-Za-z0-9_]*)\\3$`);
const ESCAPABLE = /[.^$*+?(){}|[\]\\]/g;
const REJECTION = 'Blocked: this agent must not write to source directories. Delegate to developer.';

function isProgressHeredoc(command: string) {
	const [first, ...rest] = command.split('\n');
	const word = HEREDOC_LINE.exec(first)?.[4];
	if (word === undefined || first.includes('..')) return false;
	return rest.at(-1) === word && !rest.slice(0, -1).includes(word);
}

function scanned(command: string, rootBinding: boolean) {
	const lines = command.split('\n');
	const changesDirectory = lines.some((line) => CHANGES_DIRECTORY.test(line));
	return lines.map((line) => {
		let text = line.replace(VERIFY_LOG, ' ');
		if (!changesDirectory) text = text.replace(TASK_FILE, ' ');
		return rootBinding ? text.replace(RUNS_REDIRECTION, ' ') : text;
	});
}

function writesFromCommand(command: string, { roots, rootBinding }: CodeRoots) {
	const namesCodeRoot = roots.length === 0 || roots.some((root) => command.includes(root));
	if (command === '' || !namesCodeRoot || isProgressHeredoc(command)) return false;
	return scanned(command, rootBinding).some((line) => WRITE_SHAPE.test(line));
}

function writesFromPatch(patch: string, { roots, rootBinding }: CodeRoots) {
	if (patch === '') return false;
	const alternatives = roots.map((root) => root.replace(ESCAPABLE, '\\$&')).join('|');
	const target = new RegExp(`${PATCH_HEADER}${alternatives === '' ? '' : `(${alternatives})`}`);
	return patch.split('\n').some((line) => !(rootBinding && RUNS_PATCH_TARGET.test(line)) && target.test(line));
}

export function decideSourceWrites(payload: Payload, env: NodeJS.ProcessEnv, role?: string): string | undefined {
	const agentType = lenientText(payload, 'agent_type');
	if (role && agentType !== '' && agentType !== role) return undefined;
	const command = lenientText(payload, 'tool_input', 'command');
	const patch = lenientText(payload, 'tool_input', 'patch');
	const available = codeRoots(payload, env);
	return writesFromCommand(command, available) || writesFromPatch(patch, available) ? REJECTION : undefined;
}
