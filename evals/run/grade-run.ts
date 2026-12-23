import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadBaselines } from './baselines.ts';
import { caseSpec, casesAtCommit } from './cases.ts';
import { readJsonFile, sha256Of } from './files.ts';
import { gradeBranch, judgeOfRep, storeRep } from './grade-branch.ts';
import { installDependencies } from './harness.ts';
import { writeHistory } from './history.ts';
import { runMutation } from './mutation.ts';
import { parseExpectation } from './expectation.ts';
import { optionsFromArgv } from './options.ts';
import { DEFAULT_CALIBRATION_FILE, DEFAULT_REPO, JUDGE_PROMPT_FILE, JUDGE_SCHEMA_FILE } from './paths.ts';
import { checkoutMain, defaultOnMain, pushMain } from './repo.ts';
import { terminalReport, writeSummary } from './report.ts';
import { KINDS, kindOf } from './spec.ts';
import type { Kind, Mutate, Plan } from './types.ts';

export interface GradeRequest {
	argv?: string[];
	runId?: string;
	baseline?: string;
	judgeDir?: string;
	judgeModel?: string;
	calibrationFile?: string;
	repo?: string;
	install?: (workdir: string) => void;
	mutate?: Mutate;
	onMain?: (commit: string) => boolean;
	casesAt?: (commit: string, kind: Kind) => string[];
	expect?: string;
}

interface Parsed {
	run?: string;
	baseline?: string;
	'judge-dir'?: string;
	'judge-model'?: string;
}

function gradeOptions({ argv, ...direct }: GradeRequest) {
	const parsed: Parsed = optionsFromArgv(argv, ['run', 'baseline', 'repo', 'expect', 'judge-dir', 'judge-model']);
	const {
		run: runId = direct.runId,
		baseline = direct.baseline,
		'judge-dir': judgeDir = direct.judgeDir,
		'judge-model': judgeModel = direct.judgeModel,
		calibrationFile = DEFAULT_CALIBRATION_FILE,
		repo = direct.repo ?? DEFAULT_REPO,
		install = installDependencies,
		mutate = runMutation,
		onMain = defaultOnMain,
		casesAt = casesAtCommit,
		expect,
	} = { ...direct, ...parsed };
	if (runId === undefined) throw new Error('--run <id> is required');
	return { runId, baseline, judgeDir, judgeModel, calibrationFile, repo, install, mutate, sources: { onMain, casesAt }, expect };
}

type Options = ReturnType<typeof gradeOptions>;

function readPlan(mainDir: string, runId: string): Plan {
	const file = join(mainDir, 'runs', runId, 'plan.json');
	if (!existsSync(file)) throw new Error(`no plan for run ${runId}`);
	return readJsonFile(file);
}

function kindsOfRun(caseIds: string[]) {
	for (const id of caseIds) {
		const spec = caseSpec(id);
		if (spec !== undefined) kindOf(spec, id);
	}
	const kindOfCase = (id: string) => kindOf(caseSpec(id) ?? {}, id);
	const runKinds = KINDS.filter((kind) => caseIds.some((id) => kindOfCase(id) === kind));
	const idsOfKind = (kind: Kind) => caseIds.filter((id) => kindOfCase(id) === kind);
	return { runKinds, idsOfKind };
}

function gradeBranches(runDir: string, plan: Plan, { repo, install, mutate, judgeDir }: Options) {
	for (const entry of plan.branches) {
		const { result, metricsSection, gitLog } = gradeBranch({ repo, entry, install, mutate });
		if (judgeDir !== undefined) Object.assign(result, judgeOfRep(judgeDir, entry, result));
		const repDir = join(runDir, entry.caseId, `rep-${entry.rep}`);
		storeRep(repDir, { rep: entry.rep, model: plan.model, result, gitLog, metricsSection });
	}
}

function judgeReference({ judgeModel, calibrationFile }: Options) {
	return {
		model: judgeModel,
		promptSha256: sha256Of(JUDGE_PROMPT_FILE),
		schemaSha256: sha256Of(JUDGE_SCHEMA_FILE),
		calibration: existsSync(calibrationFile) ? readJsonFile(calibrationFile) : undefined,
	};
}

export async function gradeRun(request: GradeRequest) {
	const options = gradeOptions(request);
	const { runId, baseline, repo, sources } = options;
	const expectation = parseExpectation(options.expect);
	const mainDir = checkoutMain(repo);
	try {
		const plan = readPlan(mainDir, runId);
		const { runKinds, idsOfKind } = kindsOfRun(plan.cases);
		const baselines = loadBaselines({ mainDir, baseline, runId, model: plan.model, runKinds, idsOfKind, sources });
		const runDir = join(mainDir, 'results', runId);
		gradeBranches(runDir, plan, options);
		const report = { runDir, runId, plan, runKinds, idsOfKind, baselines, judge: judgeReference(options), expectation };
		const summary = writeSummary(report);
		writeHistory(mainDir, sources);
		pushMain(mainDir, `eval results ${runId}`);
		process.stdout.write(terminalReport(report, summary));
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
}
