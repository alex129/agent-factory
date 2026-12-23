import { writeFileSync } from 'node:fs';
import { type Labelled, scoreCriterion } from './calibration.ts';
import { readJsonFile, sha256Of } from './files.ts';
import { judgeBranch, type JudgeTarget } from './judge-branch.ts';
import { JUDGE_PROMPT_FILE, JUDGE_SCHEMA_FILE } from './paths.ts';
import type { Calibration } from './types.ts';

type Judging = Pick<JudgeTarget, 'repo' | 'model' | 'claude'>;

function judgeTwice(branch: string, judging: Judging) {
	const caseId = branch.split('/')[2] ?? '';
	const runs = [1, 2].map(() => judgeBranch({ ...judging, branch, caseId }));
	return runs.map((judged) => {
		if (!judged?.judge) throw new Error(`cannot judge ${branch}: ${judged?.judgeError ?? 'nothing to judge'}`);
		return judged.judge.criteria;
	});
}

export function calibrateJudge({ labelsFile, calibrationFile, ...judging }: Judging & { labelsFile: string; calibrationFile: string }) {
	const ids = Object.keys(readJsonFile(JUDGE_SCHEMA_FILE).properties);
	const labelled: Labelled[] = (readJsonFile(labelsFile) as Pick<Labelled, 'branch' | 'labels'>[]).map(({ branch, labels }) => ({
		branch,
		labels,
		runs: judgeTwice(branch, judging),
	}));
	const calibration: Calibration = { promptSha256: sha256Of(JUDGE_PROMPT_FILE), schemaSha256: sha256Of(JUDGE_SCHEMA_FILE) };
	const lines: string[] = [];
	for (const id of ids) {
		const { score, line } = scoreCriterion(id, labelled);
		calibration[id] = score;
		lines.push(line);
	}
	writeFileSync(calibrationFile, `${JSON.stringify(calibration, null, 2)}\n`);
	process.stdout.write(`${lines.join('\n')}\n`);
}
