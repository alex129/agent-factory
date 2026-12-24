import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CLI_FILE, FIXTURE_DIR } from './paths.ts';

export const CORE_DIR_PREFIX = 'agent-factory/';

export function installDependencies(workdir: string) {
	execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: workdir });
	execFileSync('pnpm', ['exec', 'playwright', 'install', 'chromium'], { cwd: workdir });
}

export function buildHarness(workdir: string) {
	execFileSync('node', [CLI_FILE, 'update', '--from', 'agent-factory'], { cwd: workdir });
	execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: workdir });
}

function initHarness(workdir: string) {
	execFileSync('node', [CLI_FILE, 'init', '--from', join(workdir, CORE_DIR_PREFIX)], { cwd: workdir });
	const hooksDir = join(workdir, 'harness/hooks');
	mkdirSync(hooksDir, { recursive: true });
	for (const hook of ['eval-install.sh', 'eval-stop.sh']) cpSync(join(FIXTURE_DIR, 'harness/hooks', hook), join(hooksDir, hook));
	appendFileSync(join(workdir, 'harness/project.yaml'), '\nhooks:\n  session_start: [eval-install]\n  stop: [eval-stop]\n');
}

export function setupHarness(workdir: string, { init = true }: { init?: boolean | undefined } = {}) {
	if (init) initHarness(workdir);
	execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: workdir });
}
