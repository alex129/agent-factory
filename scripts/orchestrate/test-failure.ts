import { template } from './blocks.ts';
import { read } from './io.ts';
import { digestOf } from './paths.ts';
import { planEnvs } from './plan.ts';
import { failedRows } from './reports.ts';
import { list, owedList, pointers } from './text.ts';
import type { Run, Slot } from './types.ts';

type Failure = { name: string; stem: string; env: string; runNumber: number; reports: string[] };

export function testFailureSlot(run: Run, { name, stem, env, runNumber, reports }: Failure): Slot {
	return {
		name,
		stem,
		env,
		intents: [],
		text: ({ report, answers, owed }) =>
			[
				template(run, 'fix-tests', { report, digest: digestOf(run.change, env) }).trimEnd(),
				...owedList(owed),
				`Environment: ${env}`,
				'--- TEST FAILURE ---',
				`Verification run ${runNumber}`,
				...reports.flatMap((path) => [`Verify report: ${path}`, ...failedRows(read(run, path)).map((command) => `FAIL ${command}`)]),
				'--- END TEST FAILURE ---',
				...list('Decisions of the orchestrator', answers),
				...pointers(planEnvs(run, env)),
			].join('\n'),
	};
}
