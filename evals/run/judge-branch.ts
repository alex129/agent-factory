import { rmSync } from 'node:fs';
import { runJudge } from './judge-claude.ts';
import { judgeInput } from './judge-input.ts';
import { checkoutRep, evalBase } from './repo.ts';
import type { Judged } from './types.ts';

export interface JudgeTarget {
	repo: string;
	branch: string;
	caseId: string;
	model: string;
	claude: string;
}

export function judgeBranch({ repo, branch, caseId, model, claude }: JudgeTarget): Judged | undefined {
	const workdir = checkoutRep(repo, branch);
	if (workdir === null) return undefined;
	try {
		const { base, unchanged } = evalBase(workdir);
		if (unchanged) return undefined;
		try {
			return runJudge({ claude, model, input: judgeInput(workdir, base, caseId) });
		} catch (error) {
			return { judge: null, judgeError: (error as Error).message };
		}
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}
