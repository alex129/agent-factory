import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { repositoryRoot } from '../../hooks/lib/project-root.ts';
import { createProjectWithoutCore, createTempDir } from '../fixture-project.mjs';
import { main as runEngine } from '../orchestrate.ts';
import { main as runState } from '../run-state.ts';

export const NOW = () => new Date('2026-03-04T05:06:07Z');
export const STEP_FRAGMENTS = [
	'plan',
	'decide-developer',
	'verify-fail',
	'decide-findings',
	'blast-radius',
	'summary',
	'deliver',
	'design',
	'migrations',
	'epic',
	'pr-events',
];
export const LAUNCH_TEMPLATES = [
	'cycle',
	'fix',
	'fix-tests',
	'verify-runner',
	'reviewer',
	'reviewer-security',
	'design-reviewer',
	'finding-verifier',
	'revert-planner',
	'deliverer',
	'final-run',
];
export const EXISTING = 'apps/api/src/orders/legacy.ts';
export const PRODUCTION = 'apps/api/src/orders/total.ts';
export const ANSWER_BLAST = '.agent-runs/answer_blast.md';
export const NO_AFFECTED_TEST = '## Tests\n\nNone — the block affects no test\n';
export const SUMMARY_FILE = '.agent-runs/summary_none.md';

export function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

export function read(root, path) {
	return existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '';
}

export function git(root, ...args) {
	const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function createModes() {
	const modes = createTempDir('af-modes');
	for (const name of STEP_FRAGMENTS) write(modes, `orchestrator/steps/${name}.md`, `FRAGMENT ${name}\n`);
	for (const name of LAUNCH_TEMPLATES) {
		const start = name === 'cycle' ? 'Start: <<start>>\n' : '';
		write(modes, `orchestrator/launch/${name}.md`, `TEMPLATE ${name}\nReport: <<report>>\nDigest: <<digest>>\n${start}`);
	}
	return modes;
}

function editBinding(root, edit) {
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	edit(binding);
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
}

export function backendEntry(overrides = {}) {
	return {
		env: 'backend',
		exempt: false,
		red: ['total test'],
		green: [{ tasks: ['total'], risk: 'normal' }],
		close: [],
		ui: false,
		skills: [],
		docSections: [],
		...overrides,
	};
}

export function planOf({ envs = [backendEntry()], environments } = {}) {
	return {
		issue: 'EVAL-1',
		size: 'S',
		environments: environments ?? envs.map((entry) => entry.env),
		entries: [{ id: 'EVAL-1', title: 'Order total', type: 'feat', scope: 'orders', summary: 'order total', envs }],
	};
}

function writePlan(root, plan) {
	const text = typeof plan === 'string' ? plan : JSON.stringify(plan, null, 2);
	write(root, '.agent-runs/plan_none.md', `# Plan\n\n\`\`\`json plan\n${text}\n\`\`\`\n`);
}

export function createRun({ plan = planOf(), binding, environments = ['backend'], script, baseFiles = {}, manualBlast = false } = {}) {
	const root = createProjectWithoutCore();
	if (binding) editBinding(root, binding);
	git(root, 'config', 'user.email', 'test@example.com');
	git(root, 'config', 'user.name', 'Test');
	git(root, 'config', 'commit.gpgsign', 'false');
	write(root, '.gitignore', `${read(root, '.gitignore')}\n.agent-runs/\n`);
	write(root, EXISTING, 'export function legacyTotal() {\n\treturn 0;\n}\n');
	for (const [path, text] of Object.entries(baseFiles)) write(root, path, text);
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '-m', 'base');
	git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
	git(root, 'checkout', '--quiet', '-b', 'eval-1');
	const result = runState(
		[
			'init',
			'issue=EVAL-1',
			'size=S',
			`environments=${environments.join(',')}`,
			'context=unattended',
			`harnessVersion=${git(root, 'rev-parse', '--short', 'HEAD')}`,
		],
		{ cwd: root, now: NOW },
	);
	assert.equal(result.code, 0, result.stderr);
	for (const environment of environments) write(root, `.agent-runs/digest_none_${environment}.md`, `## Intent\n${environment}\n`);
	if (plan !== null) writePlan(root, plan);
	return { root, modes: createModes(), script, manualBlast };
}

function spawnEngine(script, cwd, args) {
	const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
	return { code: status, stdout, stderr };
}

export function orchestrate(run, ...args) {
	const cwd = run.cwd ?? run.root;
	const result = run.script ? spawnEngine(run.script, cwd, args) : runEngine(args, { cwd: repositoryRoot(cwd), now: () => new Date() });
	return { ...result, all: `${result.stdout}\n${result.stderr}` };
}

const engineNext = (run) => orchestrate(run, 'next', '--modes', run.modes, ...(run.flags ?? []));

export function next(run) {
	const result = engineNext(run);
	const halted = /^Step: blast-radius /m.test(result.stdout) && !existsSync(join(run.root, ANSWER_BLAST));
	if (run.manualBlast || !halted) return result;
	write(run.root, ANSWER_BLAST, NO_AFFECTED_TEST);
	return engineNext(run);
}

export function okNext(run) {
	const result = next(run);
	assert.equal(result.code, 0, result.stderr);
	return result;
}

export function launchesOf(stdout) {
	return [...stdout.matchAll(/^Launch: (\S+) (\S+)/gm)].map(([, role, file]) => ({
		role,
		file,
		name: file.replace(/^.*launch_(.*)\.md$/, '$1'),
	}));
}

export const rolesOf = (stdout) => launchesOf(stdout).map((launch) => launch.role);

export const launchNamesOf = (result) => launchesOf(result.stdout).map((launch) => launch.name);

export function launchOf(result, role) {
	const launch = launchesOf(result.stdout).find((entry) => entry.role === role);
	assert.ok(launch, `no Launch line for ${role}: ${result.all}`);
	return launch;
}

export function launchText(run, result, role = 'developer') {
	return read(run.root, launchOf(result, role).file);
}

export const metricsOf = (run) => read(run.root, '.agent-runs/metrics_none.md').split('\n').filter(Boolean);

export function appendMetrics(run, ...lines) {
	const file = join(run.root, '.agent-runs', 'metrics_none.md');
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\n*$/, '')}\n${lines.join('\n')}\n`);
}

export function onlyUnitKinds(binding) {
	for (const entry of binding.environments) entry.tests = [entry.tests].flat().filter((kind) => kind?.id === 'unit');
}

export function integration(binding) {
	onlyUnitKinds(binding);
	binding.environments
		.find((entry) => entry.id === 'backend')
		.tests.push({
			id: 'integration',
			files: ['apps/api/integration/**/*.test.ts'],
			skill: 'api-handlers',
			run_file: 'pnpm vitest run <file>',
			captures: false,
			in_session: false,
		});
}

export const writeSummary = (run) => write(run.root, SUMMARY_FILE, '## Summary\n**What:** order total\n');
