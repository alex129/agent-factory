import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fullRunCaseIds, readCaseSpec } from './cases.ts';
import { git } from './git.ts';
import { setupHarness } from './harness.ts';
import { optionsFromArgv, utcStamp } from './options.ts';
import { CASES_DIR, DEFAULT_REPO, PROMPTS_DIR } from './paths.ts';
import { planOutput, planRun } from './plan.ts';
import { commitHarnessOnMain, createRepBranch } from './publish.ts';
import { checkoutMain, resolveCommit } from './repo.ts';
import { KINDS, parseKinds } from './spec.ts';
import type { CaseSpec, Plan } from './types.ts';
import { prepareWorkdir } from './workdir.ts';

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_REPS = 3;

export interface PrepareRequest {
	argv?: string[];
	commit?: string;
	caseIds?: string[];
	reps?: number;
	model?: string;
	repo?: string;
	now?: Date;
	plain?: boolean;
	install?: (workdir: string) => void;
	build?: (workdir: string) => void;
	setup?: (workdir: string, spec: CaseSpec) => void;
}

function runOptions({ argv, ...direct }: PrepareRequest) {
	const parsed = optionsFromArgv(argv, ['commit', 'cases', 'reps', 'model', 'repo', 'kinds'], ['plain']);
	const {
		commit: ref,
		caseIds = parsed.cases === undefined ? fullRunCaseIds(parsed.kinds === undefined ? KINDS : parseKinds(parsed.kinds)) : parsed.cases.split(','),
		reps = Number(parsed.reps ?? DEFAULT_REPS),
		model = parsed.model ?? DEFAULT_MODEL,
		repo = parsed.repo ?? DEFAULT_REPO,
		now = new Date(),
		install,
		build,
		setup = build ?? setupHarness,
	} = { ...direct, commit: direct.commit ?? parsed.commit };
	if (ref === undefined) throw new Error('--commit <ref> is required');
	return { ref, caseIds, reps, model, repo, now, install, build, setup };
}

interface Publication {
	plan: Plan;
	specs: Record<string, CaseSpec>;
	repo: string;
	install: PrepareRequest['install'];
	build: PrepareRequest['build'];
	setup: (workdir: string, spec: CaseSpec) => void;
}

function publishRun({ plan, specs, repo, install, build, setup }: Publication) {
	const mainDir = checkoutMain(repo);
	try {
		const [firstCase = ''] = plan.cases;
		const caseDir = join(CASES_DIR, firstCase);
		const treeDir = prepareWorkdir({ commit: plan.commit, caseId: firstCase, caseDir, install, build }).workdir;
		try {
			commitHarnessOnMain(mainDir, treeDir, plan);
		} finally {
			rmSync(treeDir, { recursive: true, force: true });
		}
		for (const entry of plan.branches) createRepBranch(entry, { mainDir, spec: specs[entry.caseId] ?? readCaseSpec(entry.caseId), setup });
		git(mainDir, ['push', '-q', 'origin', ...plan.branches.map(({ branch }) => `refs/heads/${branch}:refs/heads/${branch}`)]);
	} finally {
		rmSync(mainDir, { recursive: true, force: true });
	}
}

function prompts() {
	return Object.fromEntries(
		KINDS.filter((kind) => existsSync(join(PROMPTS_DIR, `${kind}.txt`))).map((kind) => [
			kind,
			readFileSync(join(PROMPTS_DIR, `${kind}.txt`), 'utf8').trim(),
		]),
	);
}

export async function prepareRun(request: PrepareRequest) {
	const { ref, caseIds, reps, model, repo, now, install, build, setup } = runOptions(request);
	const commit = resolveCommit(ref);
	const runId = `${commit}-${utcStamp(now)}`;
	const specs = Object.fromEntries(caseIds.map((caseId) => [caseId, readCaseSpec(caseId)]));
	const plan = planRun({ runId, commit, model, caseIds, reps, specs });
	publishRun({ plan, specs, repo, install, build, setup });
	process.stdout.write(planOutput(runId, plan.branches, prompts()));
	return { runId, branches: plan.branches };
}
