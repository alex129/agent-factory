import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText } from '../run-state/files.ts';
import { gitText, OUTPUT_MAX_BUFFER } from '../run-state/git.ts';
import { METRICS, RUNS } from '../run-state/record.ts';
import { digestOf } from './paths.ts';
import type { Run } from './types.ts';

export const read = (run: Run, path: string) => readText(join(run.cwd, path));

export const has = (run: Run, path: string) => existsSync(join(run.cwd, path));

export function write(run: Run, path: string, text: string) {
	mkdirSync(dirname(join(run.cwd, path)), { recursive: true });
	writeFileSync(join(run.cwd, path), text);
}

export function append(run: Run, path: string, text: string) {
	appendFileSync(join(run.cwd, path), text);
}

export function remove(run: Run, path: string) {
	rmSync(join(run.cwd, path), { recursive: true, force: true });
}

export function runFiles(run: Run, pattern: RegExp): string[] {
	const directory = join(run.cwd, RUNS);
	return existsSync(directory)
		? readdirSync(directory)
				.filter((name) => pattern.test(name))
				.sort()
				.map((name) => `${RUNS}/${name}`)
		: [];
}

export const metrics = (run: Run) => read(run, METRICS);

export const gitOut = (run: Run, ...args: string[]) => gitText(run.cwd, args);

export function tool(run: Run, names: string[], args: string[]) {
	const script = names.map((name) => fileURLToPath(new URL(name, run.entryUrl))).find((file) => existsSync(file));
	if (script === undefined) return { status: 1, stdout: '', stderr: `${names[0]} not found` };
	return spawnSync(process.execPath, [script, ...args], { cwd: run.cwd, encoding: 'utf8', maxBuffer: OUTPUT_MAX_BUFFER });
}

export const designReference = (run: Run, env: string) => /^## Design reference\r?$/m.test(read(run, `${RUNS}/digest_none_${env}.md`));

export const digested = (run: Run, ids: (string | undefined)[]) =>
	ids.filter((id): id is string => Boolean(id) && has(run, digestOf(run.change, id as string)));
