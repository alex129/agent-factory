import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BASE_BRANCH, git } from './git.ts';
import { CORE_DIR_PREFIX } from './harness.ts';
import { CASES_DIR, FIXTURE_DIR } from './paths.ts';
import { tempDirectory } from './repo.ts';
import type { Branch, CaseSpec, Plan } from './types.ts';
import { identify, writeTask } from './workdir.ts';

export function commitHarnessOnMain(mainDir: string, workdir: string, plan: Plan) {
	for (const name of readdirSync(mainDir)) {
		if (!['.git', 'runs', 'results', 'README.md'].includes(name)) rmSync(join(mainDir, name), { recursive: true, force: true });
	}
	cpSync(workdir, mainDir, {
		recursive: true,
		filter: (source) => {
			const relative = source.slice(workdir.length + 1);
			return !(relative === '.git' || relative === 'tasks' || source.includes('node_modules'));
		},
	});
	const planFile = join('runs', plan.runId, 'plan.json');
	mkdirSync(dirname(join(mainDir, planFile)), { recursive: true });
	writeFileSync(join(mainDir, planFile), `${JSON.stringify(plan, null, 2)}\n`);
	git(mainDir, ['add', '-A']);
	git(mainDir, ['commit', '-q', '-m', 'fixture with harness']);
	git(mainDir, ['push', '-q', 'origin', `HEAD:refs/heads/${BASE_BRANCH}`]);
}

const HARNESS_PATHS = ['harness', '.claude', '.codex', 'CLAUDE.md', 'AGENTS.md', '.agent-factory', '.agents', CORE_DIR_PREFIX, 'README.md'];

function dropHarness(workdir: string) {
	const appInstructions = readdirSync(join(workdir, 'apps')).map((app) => join('apps', app, 'AGENTS.md'));
	for (const path of [...HARNESS_PATHS, ...appInstructions]) rmSync(join(workdir, path), { recursive: true, force: true });
	for (const file of ['.gitignore', '.gitattributes']) cpSync(join(FIXTURE_DIR, file), join(workdir, file));
}

interface Seed {
	plain: boolean;
	mainDir: string;
	spec: CaseSpec;
	setup: (workdir: string, spec: CaseSpec) => void;
}

function seedWorkdir(workdir: string, { caseId, kind }: Branch, { spec, setup, plain }: Seed) {
	const caseDir = join(CASES_DIR, caseId);
	for (const bookkeeping of ['results', 'runs']) rmSync(join(workdir, bookkeeping), { recursive: true, force: true });
	if (plain) dropHarness(workdir);
	writeTask(workdir, caseId, caseDir);
	if (kind === 'setup') for (const path of spec.remove ?? []) rmSync(join(workdir, path), { recursive: true, force: true });
	if (spec.seed !== undefined) cpSync(join(caseDir, spec.seed), workdir, { recursive: true });
	if (kind === 'setup') setup(workdir, spec);
}

export function createRepBranch(entry: Branch, seed: Seed) {
	const { caseId, branch } = entry;
	const workdir = tempDirectory(`harness-eval-${caseId}-`);
	try {
		git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
		identify(workdir);
		git(workdir, ['fetch', '-q', seed.mainDir, BASE_BRANCH]);
		git(workdir, ['reset', '-q', '--hard', 'FETCH_HEAD']);
		seedWorkdir(workdir, entry, seed);
		if (seed.plain) git(workdir, ['checkout', '-q', '--orphan', 'plain']);
		git(workdir, ['add', '-A']);
		if (existsSync(join(workdir, '.agent-factory/previous'))) git(workdir, ['add', '-f', '.agent-factory/previous']);
		git(workdir, ['commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`, '-m', `Eval-Branch: ${branch}`]);
		git(workdir, ['push', '-q', seed.mainDir, `HEAD:refs/heads/${branch}`]);
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}
