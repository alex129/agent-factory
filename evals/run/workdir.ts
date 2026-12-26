import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_BRANCH, git, MAX_BUFFER } from './git.ts';
import { buildHarness, CORE_DIR_PREFIX, installDependencies } from './harness.ts';
import { FIXTURE_DIR, PACKAGE_ROOT } from './paths.ts';
import { tempDirectory } from './repo.ts';
import { selectGenericSources } from './sources.ts';
import { taskIdOf } from './spec.ts';

export function identify(workdir: string) {
	git(workdir, ['config', 'user.name', 'harness-eval']);
	git(workdir, ['config', 'user.email', 'harness-eval@example.com']);
}

export function writeTask(workdir: string, caseId: string, caseDir: string) {
	mkdirSync(join(workdir, 'tasks'), { recursive: true });
	writeFileSync(join(workdir, 'tasks', `${taskIdOf(caseId)}.md`), readFileSync(join(caseDir, 'task.md'), 'utf8'));
}

function extractCore(commit: string, workdir: string) {
	const files = git(PACKAGE_ROOT, ['ls-tree', '-r', '--name-only', commit])
		.split('\n')
		.filter((file) => file !== '');
	const { files: published } = JSON.parse(git(PACKAGE_ROOT, ['show', `${commit}:package.json`]));
	const selected = selectGenericSources(files, published);
	const archive = execFileSync('git', ['archive', '--format=tar', `--prefix=${CORE_DIR_PREFIX}`, commit, '--', ...selected], {
		cwd: PACKAGE_ROOT,
		maxBuffer: MAX_BUFFER,
	});
	execFileSync('tar', ['-x', '-C', workdir], { input: archive, maxBuffer: MAX_BUFFER });
}

export interface Preparation {
	commit: string;
	caseId: string;
	caseDir: string;
	install?: ((workdir: string) => void) | undefined;
	build?: ((workdir: string) => void) | undefined;
}

export function prepareWorkdir({ commit, caseId, caseDir, install = installDependencies, build = buildHarness }: Preparation) {
	const workdir = tempDirectory(`harness-eval-${caseId}-`);
	cpSync(FIXTURE_DIR, workdir, { recursive: true, filter: (source) => !source.includes('node_modules') });
	extractCore(commit, workdir);
	writeTask(workdir, caseId, caseDir);

	install(workdir);
	build(workdir);

	git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
	identify(workdir);
	return { workdir };
}
