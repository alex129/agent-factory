import { unique } from './environments.ts';
import { remove, write } from './io.ts';
import { PROTECTED_LOCK } from './paths.ts';
import { requiredPlan } from './plan.ts';
import type { Run } from './types.ts';

export function lockProtectedTests(run: Run) {
	const files = unique(requiredPlan(run).entries.flatMap((entry) => entry.envs.flatMap((env) => env.protectedTests ?? [])));
	if (files.length === 0) return remove(run, PROTECTED_LOCK);
	write(run, PROTECTED_LOCK, files.map((file) => `${file}\n`).join(''));
}
