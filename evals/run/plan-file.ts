import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile } from './files.ts';
import type { Plan } from './types.ts';

export function readPlan(mainDir: string, runId: string): Plan | undefined {
	const file = join(mainDir, 'runs', runId, 'plan.json');
	return existsSync(file) ? readJsonFile(file) : undefined;
}
