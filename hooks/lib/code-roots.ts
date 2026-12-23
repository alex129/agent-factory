import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lenientText, type Payload } from './payload.ts';
import { gitTopLevel, isNonEmptyString } from './project-root.ts';

export type CodeRoots = { roots: string[]; rootBinding: boolean };

const UNAVAILABLE: CodeRoots = { roots: [], rootBinding: false };

export function codeRoots(payload: Payload, env: NodeJS.ProcessEnv): CodeRoots {
	const directory = isNonEmptyString(env.CLAUDE_PROJECT_DIR) ? env.CLAUDE_PROJECT_DIR : gitTopLevel(lenientText(payload, 'cwd') || '.');
	if (directory === '') return UNAVAILABLE;
	try {
		const roots: unknown = JSON.parse(readFileSync(join(directory, '.agent-factory', 'binding.json'), 'utf8')).code_roots;
		if (!Array.isArray(roots) || !roots.every((root) => typeof root === 'string')) return UNAVAILABLE;
		if (roots.some((root) => root === '.' || root === './')) return { roots: [], rootBinding: true };
		return roots.join('|') === '' ? UNAVAILABLE : { roots, rootBinding: false };
	} catch {
		return UNAVAILABLE;
	}
}
