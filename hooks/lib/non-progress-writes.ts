import { type Payload, textOf, valueAt } from './payload.ts';
import { projectRoot } from './project-root.ts';
import { SPACE } from './verification-patterns.ts';
import { realPath } from './write-targets.ts';

const PROGRESS_PATH = /^\.agent-runs\/[^/]/;
const PATCH_TARGET = new RegExp(`^\\*\\*\\*${SPACE}+(Add File:|Update File:|Delete File:|Move to:)${SPACE}*`);
const TRAILING_SPACE = new RegExp(`${SPACE}+$`);

function isProgressPath(path: string, roots: string[]) {
	const root = roots.find((candidate) => path.startsWith(`${candidate}/`));
	const fromRoot = (root === undefined ? path : path.slice(root.length + 1)).replace(/^\.\//, '');
	const wrapped = `/${fromRoot}/`;
	return PROGRESS_PATH.test(fromRoot) && !wrapped.includes('/../') && !wrapped.includes('/.git/');
}

function patchTargets(text: string) {
	return text.split('\n').flatMap((line) => {
		const header = PATCH_TARGET.exec(line);
		return header ? [line.slice(header[0].length).replace(TRAILING_SPACE, '')] : [];
	});
}

function writtenPaths(payload: Payload) {
	const filePath = textOf(valueAt(payload, 'tool_input', 'file_path') || valueAt(payload, 'tool_input', 'notebook_path'));
	const patch = textOf(valueAt(payload, 'tool_input', 'patch'));
	const command = textOf(valueAt(payload, 'tool_input', 'command'));
	return [...(filePath === '' ? [] : [filePath]), ...patchTargets(patch), ...(command.includes('apply_patch') ? patchTargets(command) : [])];
}

export function decideNonProgressWrites(payload: Payload, env: NodeJS.ProcessEnv): string | undefined {
	const paths = writtenPaths(payload);
	if (paths.length === 0) return undefined;
	const root = projectRoot(payload, env);
	const roots = [root, realPath(root)];
	const rejected = paths.find((path) => !isProgressPath(path, roots));
	if (rejected === undefined) return undefined;
	return `Blocked: this role may write only under .agent-runs/. Write reports there; delegate code changes to the developer.\nTarget rejected: ${rejected}`;
}
