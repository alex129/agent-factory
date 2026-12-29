import type { Branch, CaseSpec, Plan } from './types.ts';
import { kindOf } from './spec.ts';

interface Planned {
	runId: string;
	commit: string;
	model: string;
	caseIds: string[];
	reps: number;
	specs: Record<string, CaseSpec>;
	plain: boolean;
}

export function planRun({ runId, commit, model, caseIds, reps, specs, plain }: Planned): Plan {
	const branches = caseIds.flatMap((caseId) =>
		Array.from({ length: reps }, (_, index) => ({
			caseId,
			rep: index + 1,
			kind: kindOf(specs[caseId] ?? {}, caseId),
			branch: `run/${runId}/${caseId}/rep-${index + 1}`,
		})),
	);
	return { runId, commit, model, cases: caseIds, reps, branches, ...(plain ? { plain } : {}) };
}

export function planOutput(runId: string, branches: Branch[], prompts: Record<string, string>) {
	const matrix = { include: branches.map(({ caseId, rep, kind }) => ({ case: caseId, rep, kind })) };
	const lines = [`run ${runId}`, `matrix ${JSON.stringify(matrix)}`, `prompts ${JSON.stringify(prompts)}`, ...branches.map(({ branch }) => branch)];
	return `${lines.join('\n')}\n`;
}
