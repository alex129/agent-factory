import { writeFileSync } from 'node:fs';
import { calibrateJudge } from './calibrate.ts';
import { readCaseSpec } from './cases.ts';
import { judgeBranch } from './judge-branch.ts';
import { optionsFromArgv } from './options.ts';
import { DEFAULT_CALIBRATION_FILE, DEFAULT_REPO } from './paths.ts';
import { kindOf, UNJUDGED_KINDS } from './spec.ts';

export interface JudgeRequest {
	argv?: string[];
	run?: string;
	case?: string;
	rep?: string | number;
	model?: string;
	out?: string;
	repo?: string;
	claude?: string;
	calibrate?: string;
	calibrationFile?: string;
}

function required(value: string | number | undefined, name: string) {
	if (value === undefined) throw new Error(`--${name} is required`);
	return String(value);
}

export async function judgeRep({ argv, ...direct }: JudgeRequest) {
	const parsed = optionsFromArgv(argv, ['run', 'case', 'rep', 'model', 'out', 'repo', 'calibrate']);
	const options: JudgeRequest = { ...direct, ...parsed };
	const { repo = DEFAULT_REPO, claude = 'claude', calibrate, calibrationFile = DEFAULT_CALIBRATION_FILE } = options;
	if (calibrate !== undefined) {
		return calibrateJudge({ labelsFile: calibrate, repo, model: required(options.model, 'model'), claude, calibrationFile });
	}
	const runId = required(options.run, 'run');
	const caseId = required(options.case, 'case');
	const rep = required(options.rep, 'rep');
	const model = required(options.model, 'model');
	const out = required(options.out, 'out');
	if (UNJUDGED_KINDS.includes(kindOf(readCaseSpec(caseId), caseId))) return;
	const judged = judgeBranch({ repo, branch: `run/${runId}/${caseId}/rep-${rep}`, caseId, model, claude });
	if (judged !== undefined) writeFileSync(out, `${JSON.stringify(judged, null, 2)}\n`);
}
