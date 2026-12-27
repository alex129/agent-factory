import { EXIT_OK } from '../run-metrics/cli.ts';
import { entriesResult } from '../run-metrics/entry-commands.ts';
import { METRICS, RUNS } from '../run-state/record.ts';
import { unique } from './environments.ts';
import { read, runFiles } from './io.ts';
import { digestOf, PLAN } from './paths.ts';
import { planEnvs } from './plan.ts';
import { failedRows } from './reports.ts';
import { list, pointers } from './text.ts';
import type { Run } from './types.ts';

export function latestVerifyReports(run: Run): string[] {
	const latest = new Map<string, { number: number; path: string }>();
	for (const path of runFiles(run, /^verify_none_run\d+_[a-z0-9-]+\.md$/)) {
		const [, number, env] = path.match(/run(\d+)_([a-z0-9-]+)\.md$/) as RegExpMatchArray;
		if ((latest.get(env)?.number ?? 0) < Number(number)) latest.set(env, { number: Number(number), path });
	}
	return [...[...latest.values()].map((item) => item.path), ...runFiles(run, /^verify_none_r\d+_final\d+\.md$/)];
}

export function entries(run: Run, kind: string): string {
	try {
		const { code, text } = entriesResult(run.cwd, run.binding, METRICS, kind);
		return code === EXIT_OK ? text.trim() : `${kind}: unavailable (${text.trim()})`;
	} catch (error) {
		return `${kind}: unavailable (${(error as Error).message})`;
	}
}

export function specBlock(run: Run, change: string): string[] {
	const spec = read(run, `${RUNS}/spec_${change}.md`).trim();
	const body = run.afterApproval
		? `No change spec: change after approval of ${change}; conformance was checked when the block was approved.`
		: spec || 'No change spec: none was recorded; the ## Intent of the digest is the reference.';
	return ['--- CHANGE SPEC ---', body, '--- END CHANGE SPEC ---'];
}

export function claimsBlock(run: Run): string[] {
	if (run.change !== 'none') return [];
	return ['--- ORCHESTRATOR CLAIMS ---', `Plan: ${PLAN}`, entries(run, 'decisions'), entries(run, 'doubts'), '--- END ORCHESTRATOR CLAIMS ---'];
}

export function resultsBlock(run: Run): string[] {
	if (run.change !== 'none') return [];
	return ['--- TEST RESULTS ---', 'Status: PASS', `Verify reports: ${latestVerifyReports(run).join(', ') || 'none'}`, '--- END TEST RESULTS ---'];
}

export const devReports = (run: Run) => (run.change === 'none' ? runFiles(run, /^dev_none_.+\.md$/) : []);

function digestSkills(run: Run, envs: string[]): string[] {
	const lines = envs.flatMap((id) =>
		(
			read(run, digestOf(run.change, id))
				.split(/^## Skills\s*$/m)[1]
				?.split(/^(?:## |--- )/m)[0] ?? ''
		)
			.trim()
			.split('\n'),
	);
	const listed = unique(lines.filter(Boolean));
	return ['## Skills', ...(listed.length === 0 ? ['None'] : listed)];
}

export const skillsOf = (run: Run, envs: string[]) =>
	run.change === 'none' ? pointers(envs.flatMap((id) => planEnvs(run, id))) : digestSkills(run, envs);

export function reviewContext(run: Run): string[] {
	const context = run.change === 'none' ? '' : read(run, `${RUNS}/context_${run.change}.md`).trim();
	return context === '' ? [] : [context];
}

export function stillRed(run: Run, round: number): string[] {
	if (run.change !== 'none' || round === 1) return [];
	const finals = new RegExp(`^verify_none_(r${round - 1}b?|handback\\d+)_final2\\.md$`);
	return runFiles(run, finals).flatMap((path) => failedRows(read(run, path)).map((command) => `Final run still red: ${command} (${path})`));
}

export const developerReports = (run: Run) => list('Developer reports', devReports(run));
