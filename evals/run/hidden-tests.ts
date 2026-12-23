import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJsonFile } from './files.ts';
import { MAX_BUFFER } from './git.ts';

export function gradeHiddenTests({ workdir, command }: { workdir: string; command: string }) {
	const run = spawnSync(command, { cwd: workdir, shell: true, encoding: 'utf8', maxBuffer: MAX_BUFFER });
	return { pass: run.status === 0, output: `${run.stdout ?? ''}${run.stderr ?? ''}` };
}

export function hiddenTestCounts(workdir: string) {
	const dir = mkdtempSync(join(tmpdir(), 'hidden-counts-'));
	const file = join(dir, 'report.json');
	try {
		spawnSync('pnpm', ['exec', 'vitest', 'run', 'hidden-tests', '--reporter=json', `--outputFile=${file}`], {
			cwd: workdir,
			encoding: 'utf8',
			maxBuffer: MAX_BUFFER,
		});
		const report = readJsonFile(file);
		return Number.isInteger(report.numPassedTests) && Number.isInteger(report.numTotalTests)
			? { passed: report.numPassedTests as number, total: report.numTotalTests as number }
			: null;
	} catch {
		return null;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
