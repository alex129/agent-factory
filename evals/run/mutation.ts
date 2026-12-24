import { execFileSync } from 'node:child_process';
import { matchesGlob, join } from 'node:path';
import { readJsonFile } from './files.ts';
import { git, MAX_BUFFER } from './git.ts';
import { mutationRecord } from './mutation-report.ts';
import type { Binding, CaseSpec, Mutate, MutationReport, MutationResult } from './types.ts';
import { unitGlobs } from './red-commits.ts';

const STRYKER_VERSION = '10.2.0';

interface Diffed {
	workdir: string;
	initial: string;
	final: string;
}

export function mutateRanges({ workdir, initial, final, allowedPaths, unitTestGlobs }: Diffed & { allowedPaths: string[]; unitTestGlobs: string[] }) {
	const files = git(workdir, ['diff', '--no-renames', '--diff-filter=AM', '--name-only', initial, final])
		.split('\n')
		.filter(
			(file) =>
				file.endsWith('.ts') && allowedPaths.some((allowed) => file.startsWith(allowed)) && !unitTestGlobs.some((glob) => matchesGlob(file, glob)),
		);
	return files.flatMap((file) =>
		[...git(workdir, ['diff', '--no-renames', '-U0', initial, final, '--', file]).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)]
			.map(([, start, count]): [number, number] => [Number(start), Number(count ?? 1)])
			.filter(([, count]) => count > 0)
			.map(([start, count]) => `${file}:${start}-${start + count - 1}`),
	);
}

export function runMutation({ workdir, ranges }: { workdir: string; ranges: string[] }): MutationReport {
	const packages = ['core', 'vitest-runner'].map((name) => `@stryker-mutator/${name}@${STRYKER_VERSION}`);
	execFileSync('pnpm', ['add', '-w', '-D', ...packages], { cwd: workdir, maxBuffer: MAX_BUFFER });
	execFileSync(
		'pnpm',
		[
			'exec',
			'stryker',
			'run',
			'--plugins',
			'@stryker-mutator/vitest-runner',
			'--testRunner',
			'vitest',
			'--mutate',
			ranges.join(','),
			'--reporters',
			'json',
			'--concurrency',
			'2',
		],
		{ cwd: workdir, maxBuffer: MAX_BUFFER },
	);
	return readJsonFile(join(workdir, 'reports/mutation/mutation.json'));
}

interface MutationTarget extends Diffed {
	spec: CaseSpec;
	binding: Binding | null;
	mutate: Mutate;
}

export function gradeMutation({ workdir, initial, final, spec, binding, mutate }: MutationTarget): MutationResult {
	const ranges = mutateRanges({
		workdir,
		initial,
		final,
		allowedPaths: spec.allowedPaths,
		unitTestGlobs: unitGlobs(binding),
	});
	if (ranges.length === 0) return { score: null, killed: 0, total: 0, survivors: [] };
	try {
		return mutationRecord(mutate({ workdir, ranges }));
	} catch (error) {
		return { error: (error as Error).message };
	}
}
