import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
	chmodSync,
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { repositoryRoot } from '../hooks/lib/project-root.ts';
import { bundleEntryPoints } from './bundle.ts';
import { createProjectWithoutCore, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';
import { main as runEngine } from './orchestrate.ts';
import { main as runState } from './run-state.ts';

const SCRIPT = join(PACKAGE_DIR, 'scripts', 'orchestrate.ts');
const NOW = () => new Date('2026-03-04T05:06:07Z');
const STEP_FRAGMENTS = [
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
const LAUNCH_TEMPLATES = [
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
const EXISTING = 'apps/api/src/orders/legacy.ts';
const PRODUCTION = 'apps/api/src/orders/total.ts';
const RED_FILE = 'apps/api/src/orders/total.test.ts';
const OTHER_RED_FILE = 'apps/api/src/orders/tax.test.ts';
const LOCK = '.agent-runs/red-lock_backend.md';
const OUT_OF_HAND = 'Out: F1 issue EVAL-2\n';

after(() => disposeFixtureProjects());

function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

function read(root, path) {
	return existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '';
}

function git(root, ...args) {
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

function backendEntry(overrides = {}) {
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

function planOf({ envs = [backendEntry()], environments } = {}) {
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

function createRun({ plan = planOf(), binding, environments = ['backend'], script, baseFiles = {}, manualBlast = false } = {}) {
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

function orchestrate(run, ...args) {
	const cwd = run.cwd ?? run.root;
	const result = run.script ? spawnEngine(run.script, cwd, args) : runEngine(args, { cwd: repositoryRoot(cwd), now: () => new Date() });
	return { ...result, all: `${result.stdout}\n${result.stderr}` };
}

const ANSWER_BLAST = '.agent-runs/answer_blast.md';
const NO_AFFECTED_TEST = '## Tests\n\nNone — the block affects no test\n';
const engineNext = (run) => orchestrate(run, 'next', '--modes', run.modes, ...(run.flags ?? []));

function next(run) {
	const result = engineNext(run);
	const halted = /^Step: blast-radius /m.test(result.stdout) && !existsSync(join(run.root, ANSWER_BLAST));
	if (run.manualBlast || !halted) return result;
	write(run.root, ANSWER_BLAST, NO_AFFECTED_TEST);
	return engineNext(run);
}

const panel = (run, change, round, base) =>
	orchestrate(run, 'panel', '--change', change, '--round', String(round), '--base', base, '--modes', run.modes);

function okNext(run) {
	const result = next(run);
	assert.equal(result.code, 0, result.stderr);
	return result;
}

function launchesOf(stdout) {
	return [...stdout.matchAll(/^Launch: (\S+) (\S+)/gm)].map(([, role, file]) => ({
		role,
		file,
		name: file.replace(/^.*launch_(.*)\.md$/, '$1'),
	}));
}

const rolesOf = (stdout) => launchesOf(stdout).map((launch) => launch.role);

function launchOf(result, role) {
	const launch = launchesOf(result.stdout).find((entry) => entry.role === role);
	assert.ok(launch, `no Launch line for ${role}: ${result.all}`);
	return launch;
}

function reportOf(run, launch) {
	const path = read(run.root, launch.file).match(/^Report: (\S+)/m)?.[1];
	assert.ok(path, `${launch.file} names no report`);
	return path;
}

function declare(run, launch, word) {
	const report = reportOf(run, launch);
	const record = read(run.root, launch.file).match(/^Reply: .* reply \S+ <word> --record (\S+)$/m)?.[1];
	assert.ok(record, `${launch.file} has no Reply: line`);
	const result = runState(['reply', report, word, '--record', record], { cwd: run.root, now: NOW });
	assert.equal(result.code, 0, result.stderr);
}

function writeReport(run, launch, text) {
	const report = reportOf(run, launch);
	const launched = statSync(join(run.root, launch.file)).mtimeMs;
	do write(run.root, report, text);
	while (statSync(join(run.root, report)).mtimeMs <= launched);
}

function submit(run, launch, text) {
	writeReport(run, launch, text);
	const word = text.match(/^Status: (\S+)$/m)?.[1];
	if (word) declare(run, launch, word);
}

const failedLines = (run) => metricsOf(run).filter((line) => line.startsWith('failed '));

const metricsOf = (run) => read(run.root, '.agent-runs/metrics_none.md').split('\n').filter(Boolean);

function appendMetrics(run, ...lines) {
	const file = join(run.root, '.agent-runs', 'metrics_none.md');
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\n*$/, '')}\n${lines.join('\n')}\n`);
}

function cycleReport({ status = 'done', created = [PRODUCTION], disputed = 'None', issues = 'None' } = {}) {
	return [
		`Status: ${status}`,
		'',
		'## Report: none cycle EVAL-1',
		'',
		'### Files',
		`- Created: ${created.join(', ')}`,
		'- Modified: None',
		'',
		'### Disputed tests',
		disputed,
		'',
		'### Issues',
		issues,
		'',
	].join('\n');
}

function commitRed(run, files = [RED_FILE]) {
	for (const file of files) write(run.root, file, 'export const red = 1;\n');
	git(run.root, 'add', '--', ...files);
	git(run.root, 'commit', '--quiet', '-m', 'test(orders): order total — red (EVAL-1)', '-m', 'Agent-Environment: backend');
	appendMetrics(run, `batch red ${git(run.root, 'rev-parse', 'HEAD')}`);
	write(run.root, LOCK, `${files.join('\n')}\n`);
}

function overlappingWeb(binding) {
	binding.environments.find((environment) => environment.id === 'web').paths.push('apps/api/src/orders/');
}

function resume(run) {
	const identity = metricsOf(run).filter((line) => /^(issue|size|environments|context|harnessVersion) /.test(line));
	const result = runState(['init', '--resume', ...identity.map((line) => line.replace(' ', '='))], { cwd: run.root, now: NOW });
	assert.equal(result.code, 0, result.stderr);
}

function startCycle(options) {
	const run = createRun(options);
	const launch = launchOf(okNext(run), 'developer');
	return { run, launch };
}

function cycleDone({ arrange = () => {}, created = [], ...options } = {}) {
	const { run, launch } = startCycle(options);
	commitRed(run);
	write(run.root, PRODUCTION, 'export const total = 1;\n');
	arrange(run);
	submit(run, launch, cycleReport({ created: [PRODUCTION, ...created] }));
	return { run, result: okNext(run) };
}

function worktreeTree(run) {
	const directory = createTempDir('af-index');
	const index = join(directory, 'index');
	const source = resolve(run.root, git(run.root, 'rev-parse', '--git-path', 'index'));
	const seconds = Number(statSync(source, { bigint: true }).mtimeMs / 1000n);
	copyFileSync(source, index);
	utimesSync(index, seconds, seconds);
	const env = { ...process.env, GIT_INDEX_FILE: index };
	const withIndex = (...args) => spawnSync('git', args, { cwd: run.root, env, encoding: 'utf8' }).stdout.trim();
	withIndex('add', '-A');
	withIndex('rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.agent-runs');
	return withIndex('write-tree');
}

function verifyReport(run, launch, outcome) {
	const tests = outcome === 'PASS' ? '' : '\n```text\nFAIL apps/api/src/orders/total.test.ts > should total\n```\n';
	submit(
		run,
		launch,
		`Status: done\n\n## Verify-Runner Report: none run 1\n\n### Commands\n| Command | Result | Output tail |\n|---|---|---|\n| \`pnpm test\` | ${outcome} | see below |\n${tests}`,
	);
	appendMetrics(run, `verify gate ${outcome} ${worktreeTree(run)} pnpm test`);
}

function verified(outcome, options) {
	const { run, result } = cycleDone(options);
	const launch = launchOf(result, 'verify-runner');
	verifyReport(run, launch, outcome);
	return { run, result: okNext(run) };
}

function finding(severity, overrides = {}) {
	return {
		severity,
		category: 'Correctness',
		file: PRODUCTION,
		line: 1,
		claim: 'the total ignores the tax of the order',
		evidence: 'total.ts returns a constant',
		rule: null,
		repro: null,
		prior: null,
		reopens: null,
		...overrides,
	};
}

function reviewReport(findings = []) {
	return `Status: done\n\n## Review\n\n\`\`\`json findings\n${JSON.stringify(findings)}\n\`\`\`\n`;
}

function reviewed(findings, options) {
	const { run, result } = verified('PASS', options);
	const launch = launchOf(result, 'reviewer');
	submit(run, launch, reviewReport(findings));
	return { run, result: okNext(run) };
}

function changesRequested(options) {
	const { run, result } = reviewed([finding('CRITICAL')], options);
	const verifier = launchOf(result, 'finding-verifier');
	submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
	return { run, result: okNext(run) };
}

describe('next: plan and first launch', () => {
	test('should print the plan step with its fragment and no launch when the run has no plan', () => {
		const run = createRun({ plan: null });

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: \S+ — .+$/m);
		assert.match(result.stdout, /^FRAGMENT plan$/m);
		assert.match(result.stdout, /^Then: node \.agent-factory\/bin\/orchestrate\.mjs next --modes /m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should launch the cycle developer and record the milestones when the plan exists', () => {
		const run = createRun();

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		const launch = launchOf(result, 'developer');
		assert.equal(launch.file, `.agent-runs/launch_${launch.name}.md`);
		assert.match(read(run.root, launch.file), /^Report: \.agent-runs\/dev_none_cycle\.md$/m);
		assert.match(read(run.root, launch.file), /^Digest: \.agent-runs\/digest_none_backend\.md$/m);
		assert.match(read(run.root, launch.file), /^Start: contract$/m);
		assert.doesNotMatch(result.stdout, /FRAGMENT/);
		assert.ok(metricsOf(run).includes(`launch ${launch.name} 1`), metricsOf(run).join('\n'));
		for (const line of [/^plan end /, /^implement start /])
			assert.ok(
				metricsOf(run).some((entry) => line.test(entry)),
				`${line}`,
			);
	});

	test('should print the same block when two copies of the same run directory take the next step', () => {
		const run = createRun();
		const twin = { root: createTempDir('af-twin'), modes: run.modes };
		cpSync(run.root, twin.root, { recursive: true });

		const first = next(run);
		const second = next(twin);

		assert.equal(first.code, 0, first.stderr);
		assert.deepEqual(rolesOf(first.stdout), ['developer']);
		assert.equal(second.stdout, first.stdout);
	});

	test('should print the same launch and add no launch line when next is repeated with no report', () => {
		const { run, launch } = startCycle();
		const before = metricsOf(run);

		const results = [okNext(run), okNext(run), okNext(run)];

		for (const result of results) assert.equal(launchOf(result, 'developer').name, launch.name);
		assert.deepEqual(metricsOf(run), before);
	});

	test('should print a launch again as attempt 2 and then stop when the sub-agent leaves no finished report twice', () => {
		const { run, launch } = startCycle();
		submit(run, launch, cycleReport({ status: 'in progress' }));

		const second = next(run);
		const repeated = next(run);
		submit(run, launch, cycleReport({ status: 'in progress' }));
		const third = next(run);
		next(run);

		assert.equal(launchOf(second, 'developer').name, launch.name);
		assert.equal(launchOf(repeated, 'developer').name, launch.name);
		assert.ok(metricsOf(run).includes(`launch ${launch.name} 2`), metricsOf(run).join('\n'));
		assert.match(third.all, /sub-agent failed again/i);
		assert.deepEqual(rolesOf(third.stdout), []);
		assert.deepEqual(failedLines(run), [`failed ${launch.name}`]);
		const closed = runState(['end=early'], { cwd: run.root, now: NOW });
		assert.equal(closed.code, 0, closed.stderr);
	});

	test('should count a recorded blocked reply as an attempt when the engine removed the report', () => {
		const { run, result } = cycleDone();
		const launch = launchOf(result, 'verify-runner');
		submit(run, launch, 'Status: blocked\n');

		const second = okNext(run);
		const repeated = okNext(run);
		submit(run, launch, 'Status: blocked\n');
		const third = next(run);

		assert.equal(launchOf(second, 'verify-runner').name, launch.name);
		assert.equal(launchOf(repeated, 'verify-runner').name, launch.name);
		assert.deepEqual(launchesRecorded(run, /^launch verify_run/), [`launch ${launch.name} 1`, `launch ${launch.name} 2`]);
		assert.match(third.all, /sub-agent failed again/i);
		assert.deepEqual(failedLines(run), [`failed ${launch.name}`]);
	});

	const refusals = [
		['an unknown environment', planOf({ envs: [backendEntry({ env: 'moon' })] }), /moon/],
		['an entry with no environment', planOf({ envs: [], environments: ['backend'] }), /no env/i],
		['a green batch with no task', planOf({ envs: [backendEntry({ green: [{ tasks: [], risk: 'normal' }] })] }), /no task/i],
		['another risk value', planOf({ envs: [backendEntry({ green: [{ tasks: ['total'], risk: 'medium' }] })] }), /medium/],
		['a plan block that is not JSON', '{ nope', /plan_none\.md/],
	];
	for (const [name, plan, cause] of refusals) {
		test(`should exit 1 naming the cause and launch nothing when the plan has ${name}`, () => {
			const run = createRun({ plan });

			const result = next(run);

			assert.equal(result.code, 1);
			assert.match(result.stderr, cause);
			assert.match(result.stderr, /plan_none\.md/);
			assert.deepEqual(rolesOf(result.stdout), []);
		});
	}
});

describe('next: developer replies', () => {
	test('should delete the lock, commit the reported files as green and launch the verify-runner when the cycle is done', () => {
		const { run, result: halted } = cycleDone({ manualBlast: true });
		write(run.root, ANSWER_BLAST, NO_AFFECTED_TEST);
		const result = okNext(run);

		assert.equal(existsSync(join(run.root, LOCK)), false);
		assert.equal(git(run.root, 'log', '-1', '--format=%s'), 'feat(orders): order total — green (EVAL-1)');
		assert.equal(git(run.root, 'show', '--name-only', '--format=', 'HEAD'), PRODUCTION);
		assert.ok(metricsOf(run).includes(`batch green ${git(run.root, 'rev-parse', 'HEAD')}`), metricsOf(run).join('\n'));
		assert.deepEqual(rolesOf(result.stdout), ['verify-runner']);
		assert.match(halted.stdout, /^Run: git push /m);
	});

	test('should commit an exempt entry as contract when its cycle is done', () => {
		const exempt = backendEntry({ exempt: true, red: [] });
		const { run, launch } = startCycle({ plan: planOf({ envs: [exempt] }) });
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, launch, cycleReport());

		okNext(run);

		assert.ok(metricsOf(run).includes(`batch contract ${git(run.root, 'rev-parse', 'HEAD')}`), metricsOf(run).join('\n'));
		assert.equal(git(run.root, 'log', '-1', '--format=%s'), 'feat(orders): order total — contract (EVAL-1)');
	});

	const decisions = [
		['blocked', cycleReport({ status: 'blocked', issues: 'the task contradicts the spec' })],
		['reporting a design deviation', cycleReport({ issues: 'Design deviation: home · empty — no icon' })],
	];
	for (const [name, report] of decisions) {
		test(`should print the developer decision step and no launch when the developer is ${name}`, () => {
			const { run, launch } = startCycle();
			commitRed(run);
			write(run.root, PRODUCTION, 'export const total = 1;\n');
			submit(run, launch, report);

			const result = next(run);

			assert.equal(result.code, 0, result.stderr);
			assert.match(result.stdout, /^FRAGMENT decide-developer$/m);
			assert.deepEqual(rolesOf(result.stdout), []);
		});
	}

	test('should print the developer decision step when the developer left an intent and no report', () => {
		const risky = backendEntry({ green: [{ tasks: ['total'], risk: 'high' }] });
		const { run } = startCycle({ plan: planOf({ envs: [risky] }) });
		write(run.root, '.agent-runs/intent_none_batch1.md', 'Status: done\n\nI plan to change the contract.\n');

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^FRAGMENT decide-developer$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should rewrite the lock without the disputed file and continue the developer when the answer upholds the dispute', () => {
		const { run, launch } = startCycle();
		commitRed(run, [RED_FILE, OTHER_RED_FILE]);
		const disputed = `Disputed test: ${RED_FILE} › should total — asserts no task`;
		submit(run, launch, cycleReport({ status: 'blocked', disputed }));
		assert.match(okNext(run).stdout, /^FRAGMENT decide-developer$/m);
		write(run.root, `.agent-runs/answer_${launch.name}.md`, `Upheld: ${RED_FILE}\n`);

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(read(run.root, LOCK).split('\n').filter(Boolean), [OTHER_RED_FILE]);
		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	test('should relaunch the cycle at the first green step when the red commit and the lock exist and no report does', () => {
		const { run, launch } = startCycle();
		commitRed(run);

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.match(read(run.root, launchOf(result, 'developer').file), /^Start: green step 1$/m);
		assert.deepEqual(launchesRecorded(run, /^launch cycle/), [`launch ${launch.name} 1`]);
	});
});

const BLAST_SENTENCE =
	'Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.';

const OUTSIDE_FILE = 'apps/api/src/orders/invoice.ts';
const OUTSIDE_CONSUMER = { [OUTSIDE_FILE]: "import { total } from './total';\n\nexport const invoice = total;\n" };
const WEB_CONSUMER = 'apps/web/src/invoice.ts';

const blastSectionOf = (run) => read(run.root, '.agent-runs/digest_none_backend.md').split('## Location knowledge (step 7.8)\n')[1] ?? '';

describe('next: verification and blast radius', () => {
	test('should append the path and consumers of a changed file and not its content when the block is verified', () => {
		const importer = `${dirname(PRODUCTION)}/invoice.ts`;

		const { run } = verified('PASS', { baseFiles: { [importer]: "import { total } from './total';\n\nexport const invoice = total;\n" } });

		const section = blastSectionOf(run);
		const consumers = section.split(`## file ${PRODUCTION}\n## consumers\n`)[1]?.split('\n## file ')[0].split('\n') ?? [];

		assert.ok(section.startsWith(`${BLAST_SENTENCE}\n`), section);
		assert.ok(consumers.includes(importer), section);
		assert.doesNotMatch(section, /export const total/);
	});

	test('should not list a changed file that git marks as generated', () => {
		const directory = dirname(PRODUCTION);
		const generated = [`${directory}/generated.ts`, `${directory}/bare.ts`];
		const attributes = `${directory}/.gitattributes`;

		const { run } = verified('PASS', {
			created: [...generated, attributes],
			arrange: (run) => {
				write(run.root, attributes, 'generated.ts linguist-generated=true\nbare.ts linguist-generated\n');
				for (const file of generated) write(run.root, file, 'export const built = 1;\n');
			},
		});

		const section = blastSectionOf(run);
		assert.ok(section.includes(PRODUCTION), section);
		for (const file of generated) assert.ok(!section.includes(file), section);
	});

	test('should say the block changes no code when every changed file is generated', () => {
		const { run } = verified('PASS', {
			arrange: (run) => write(run.root, '.git/info/attributes', 'apps/** linguist-generated=true\n'),
		});

		assert.equal(blastSectionOf(run).trim(), `${BLAST_SENTENCE}\nN/A — the block changes no code`);
	});

	test('should list a deleted file as deleted and still ask for a decision when the block deletes one', () => {
		const { run, result } = cycleDone({ manualBlast: true, arrange: (run) => rmSync(join(run.root, EXISTING)) });

		assert.ok(blastSectionOf(run).includes(`${EXISTING}: deleted`), blastSectionOf(run));
		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
	});

	test('should halt at the blast radius when ctx fails on a changed file', () => {
		const link = `${dirname(PRODUCTION)}/linked`;

		const { result } = cycleDone({ manualBlast: true, created: [link], arrange: (run) => symlinkSync('.', join(run.root, link)) });

		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
	});

	test('should show the failure of ctx when it cannot read a changed file', () => {
		const link = `${dirname(PRODUCTION)}/linked`;

		const { run } = verified('PASS', {
			created: [link],
			arrange: (run) => symlinkSync('.', join(run.root, link)),
		});

		assert.ok(blastSectionOf(run).includes(`${link}: ctx failed: `), blastSectionOf(run));
	});

	test('should not append a second section when the digest already has one', () => {
		const written = '## Location knowledge (step 7.8)\nalready written\n';

		const { run } = verified('PASS', {
			arrange: (run) => write(run.root, '.agent-runs/digest_none_backend.md', `## Intent\nbackend\n\n${written}`),
		});

		assert.equal(blastSectionOf(run), 'already written\n');
	});

	test('should halt at the blast radius before the first verification when an unchanged file of the environment uses a changed one', () => {
		const { run, result } = cycleDone({ manualBlast: true, baseFiles: OUTSIDE_CONSUMER });

		assert.match(read(run.root, '.agent-runs/digest_none_backend.md'), /^## Location knowledge \(step 7\.8\)$/m);
		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
		assert.deepEqual(launchesRecorded(run, /^launch verify_run/), []);
	});

	test('should halt at the blast radius when an unchanged file of another environment uses a changed one', () => {
		const consumer = "import { total } from '../../api/src/orders/total';\n\nexport const invoice = total;\n";

		const { result } = cycleDone({ manualBlast: true, baseFiles: { [WEB_CONSUMER]: consumer } });

		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should not halt when the only consumers of the new files are changed files or files of no environment', () => {
		const outside = 'tools/report.ts';
		const report = "import { total } from '../apps/api/src/orders/total';\n\nexport const report = total;\n";

		const { run, result } = cycleDone({
			manualBlast: true,
			baseFiles: { [outside]: report },
			created: [OUTSIDE_FILE],
			arrange: (run) => write(run.root, OUTSIDE_FILE, OUTSIDE_CONSUMER[OUTSIDE_FILE]),
		});

		assert.deepEqual(rolesOf(result.stdout), ['verify-runner']);
		assert.match(blastSectionOf(run), /^apps\/api\/src\/orders\/invoice\.ts$/m);
		assert.ok(metricsOf(run).includes('accept blast_unasked'), metricsOf(run).join('\n'));
	});

	test('should not halt when the only consumer of a changed file is a generated file the block also wrote', () => {
		const directory = dirname(PRODUCTION);
		const generated = `${directory}/generated.ts`;
		const attributes = `${directory}/.gitattributes`;

		const { run, result } = cycleDone({
			manualBlast: true,
			created: [generated, attributes],
			arrange: (run) => {
				write(run.root, attributes, 'generated.ts linguist-generated\n');
				write(run.root, generated, "import { total } from './total';\n\nexport const built = total;\n");
			},
		});

		assert.deepEqual(rolesOf(result.stdout), ['verify-runner']);
		assert.doesNotMatch(result.stdout, /^FRAGMENT blast-radius$/m);
		assert.ok(metricsOf(run).includes('accept blast_unasked'), metricsOf(run).join('\n'));
		assert.ok(!blastSectionOf(run).includes(`## file ${generated}`), blastSectionOf(run));
	});

	test('should not halt and should run the tests when the only unchanged consumers are unit tests', () => {
		const { run, result } = cycleDone({ manualBlast: true, baseFiles: { [MOBILE_TEST]: CONSUMER_TEST } });

		assert.deepEqual(launchNamesOf(result), ['verify_run1_backend', 'verify_run1_mobile']);
		assert.match(textOf(run, result, 'verify_run1_mobile'), /^Affected test files:\n- apps\/mobile\/src\/total\.test\.ts$/m);
	});

	test('should not halt in the middle of the verification when a fix adds an outside consumer', () => {
		const { run, result } = cycleDone({ manualBlast: true });
		verifyReport(run, launchOf(result, 'verify-runner'), 'FAIL');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, 'apps/api/src/orders/extra.ts', "import { legacyTotal } from './legacy';\n\nexport const extra = legacyTotal;\n");
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		write(run.root, OUTSIDE_FILE, OUTSIDE_CONSUMER[OUTSIDE_FILE]);
		git(run.root, 'add', '--', OUTSIDE_FILE);
		git(run.root, 'commit', '--quiet', '-m', 'outside');
		submit(run, fix, fixReport());

		const second = okNext(run);
		const repeated = okNext(run);

		assert.deepEqual(rolesOf(second.stdout), ['verify-runner']);
		assert.deepEqual(rolesOf(repeated.stdout), ['verify-runner']);
		assert.equal(metricsOf(run).filter((line) => line === 'accept blast_unasked').length, 1, metricsOf(run).join('\n'));
	});

	test('should halt again when next is repeated before the blast radius is answered', () => {
		const { run } = cycleDone({ manualBlast: true, baseFiles: OUTSIDE_CONSUMER });

		const again = okNext(run);

		assert.match(again.stdout, /^FRAGMENT blast-radius$/m);
		assert.equal(metricsOf(run).includes('accept blast_unasked'), false, metricsOf(run).join('\n'));
	});

	test('should print the blast radius step when the block renames a file', () => {
		const { result } = cycleDone({
			manualBlast: true,
			arrange: (run) => git(run.root, 'mv', EXISTING, 'apps/api/src/orders/older.ts'),
		});

		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
	});

	test('should verify and then launch the panel with no fragment once the blast radius is answered', () => {
		const { run, result } = verified('PASS');

		assert.doesNotMatch(result.stdout, /FRAGMENT/);
		assert.deepEqual(rolesOf(result.stdout), ['reviewer']);
		for (const line of [/^verify end /, /^review start /, /^round 1 first start /])
			assert.ok(
				metricsOf(run).some((entry) => line.test(entry)),
				`${line}`,
			);
	});

	test('should not halt at the blast radius when the block changes no file of an environment', () => {
		const exempt = backendEntry({ exempt: true, red: [] });
		const { run, launch } = startCycle({ plan: planOf({ envs: [exempt] }), manualBlast: true });
		write(run.root, 'notes/total.md', 'total\n');
		submit(run, launch, cycleReport({ created: ['notes/total.md'] }));

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['verify-runner']);
	});

	test('should print the blast radius step before any verification when the binding has a graph', () => {
		const { run, result } = cycleDone({
			manualBlast: true,
			binding: (binding) => {
				binding.graph = { setup: 'true' };
			},
		});

		assert.match(read(run.root, '.agent-runs/digest_none_backend.md'), /^## Location knowledge \(step 7\.8\)$/m);
		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should print the blast radius step when the block deletes a symbol', () => {
		const { result } = cycleDone({
			manualBlast: true,
			arrange: (run) => write(run.root, EXISTING, 'function legacyTotal() {\n\treturn 0;\n}\n'),
		});

		assert.match(result.stdout, /^FRAGMENT blast-radius$/m);
	});

	test('should launch a fix-tests developer and count the failure when the verification fails the first time', () => {
		const { run, result } = verified('FAIL');

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.match(read(run.root, launchesOf(result.stdout)[0].file), /^TEMPLATE fix-tests$/m);
		assert.ok(metricsOf(run).includes('verificationFailures 1'), metricsOf(run).join('\n'));
	});

	test('should print the verify failure step and launch no developer when the retry fails again', () => {
		const { run, result } = verified('FAIL');
		const fix = launchOf(result, 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, cycleReport({ created: ['None'] }).replace('- Modified: None', `- Modified: ${PRODUCTION}`));
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'FAIL');

		const again = next(run);

		assert.match(again.all, /FRAGMENT verify-fail/);
		assert.deepEqual(rolesOf(again.stdout), []);
	});

	test('should count the second failed run and record end early when the retry fails again', () => {
		const { run, result } = verified('FAIL');
		const fix = launchOf(result, 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'FAIL');
		okNext(run);
		write(run.root, '.agent-runs/summary_none.md', '## Summary\n**What:** order total\n');

		okNext(run);
		okNext(run);

		assert.equal(metricsOf(run).filter((line) => line === 'verificationFailures 2').length, 1, metricsOf(run).join('\n'));
		assert.ok(metricsOf(run).includes('end early'), metricsOf(run).join('\n'));
	});
});

describe('next: the harness command in a verification', () => {
	const HARNESS_TEST = 'pnpm test';
	const REDUCED = 'zz-build && zz-check';
	const FULL = `${REDUCED} && ${HARNESS_TEST}`;
	const HARNESS_FILE = 'harness/notes.md';
	const REPLACEMENT = `run \`${REDUCED}\` instead of \`${FULL}\``;

	const exemptEntry = (env) => backendEntry({ env, exempt: true, red: [] });

	function verificationLaunches(envs, verification = {}) {
		const run = createRun({
			plan: planOf({ envs: envs.map(exemptEntry) }),
			environments: envs,
			binding: (binding) => {
				binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
				Object.assign(binding.tests.verification, { harness: FULL, harness_test: HARNESS_TEST, ...verification });
			},
		});
		for (const [index, launch] of launchesOf(okNext(run).stdout).entries()) {
			const file = envs[index] === 'harness' ? HARNESS_FILE : PRODUCTION;
			write(run.root, file, 'export const total = 1;\n');
			submit(run, launch, cycleReport({ created: [file] }));
		}
		const launches = launchesOf(okNext(run).stdout);
		assert.deepEqual(
			launches.map((launch) => launch.name),
			envs.map((env) => `verify_run1_${env}`),
		);
		return Object.fromEntries(launches.map((launch, index) => [envs[index], read(run.root, launch.file)]));
	}

	test('should tell the harness runner to run the harness command without its test when another environment already runs it', () => {
		const launches = verificationLaunches(['backend', 'harness']);

		assert.ok(launches.harness.includes(REPLACEMENT), launches.harness);
		assert.ok(!launches.backend.includes('zz-'), launches.backend);
	});

	for (const [title, envs, verification] of [
		['the harness environment is verified alone', ['harness'], {}],
		['the binding declares no harness test', ['backend', 'harness'], { harness_test: undefined }],
		['the harness command does not end with the harness test', ['backend', 'harness'], { harness: `${HARNESS_TEST} && zz-check` }],
		['no other environment checks run the harness test', ['backend', 'harness'], { harness: `${REDUCED} && zz-test`, harness_test: 'zz-test' }],
	]) {
		test(`should leave the harness launch unchanged when ${title}`, () => {
			const launches = verificationLaunches(envs, verification);

			assert.doesNotMatch(launches.harness, /instead of/);
		});
	}
});

describe('next: what a sub-agent declares', () => {
	test('should accept a report whose first line is Status: FAIL when a done reply is recorded', () => {
		const { run, result } = cycleDone();
		const launch = launchOf(result, 'verify-runner');
		verifyReport(run, launch, 'PASS');
		const report = reportOf(run, launch);
		write(run.root, report, read(run.root, report).replace(/^Status: done$/m, 'Status: FAIL'));

		const after = okNext(run);

		assert.deepEqual(rolesOf(after.stdout), ['reviewer']);
	});

	test('should launch again when the report says done and no reply is recorded', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		writeReport(run, launch, cycleReport());

		const result = okNext(run);

		assert.equal(launchOf(result, 'developer').name, launch.name);
		assert.ok(metricsOf(run).includes(`launch ${launch.name} 2`), metricsOf(run).join('\n'));
	});

	test('should keep the finished report and record its launch and reply when a resumed record holds no launch line', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, launch, cycleReport());
		resume(run);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['verify-runner']);
		assert.match(read(run.root, reportOf(run, launch)), /^Status: done\n/);
		assert.ok(metricsOf(run).includes(`launch ${launch.name} 1`), metricsOf(run).join('\n'));
		assert.ok(metricsOf(run).includes(`reply ${reportOf(run, launch)} done`), metricsOf(run).join('\n'));
	});

	test('should create no commit and leave later edits in the worktree when a resumed cycle is already committed', () => {
		const { run } = cycleDone();
		const head = git(run.root, 'rev-parse', 'HEAD');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		resume(run);

		okNext(run);

		assert.equal(git(run.root, 'rev-parse', 'HEAD'), head);
		assert.equal(git(run.root, 'diff', '--name-only'), PRODUCTION);
	});

	test('should commit the finished environment that is not on the branch yet when another one with the same subject is', () => {
		const run = createRun({ plan: planOf({ envs: [backendEntry(), webEntry()] }), environments: ['backend', 'web'] });
		const [backend, web] = launchesOf(okNext(run).stdout);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		submit(run, web, cycleReport({ created: [WEB_FILE] }));
		git(run.root, 'add', '--', PRODUCTION);
		git(run.root, 'commit', '--quiet', '-m', 'feat(orders): order total — green (EVAL-1)', '-m', 'Agent-Environment: backend');
		resume(run);

		okNext(run);

		assert.deepEqual(committedIn(run), [WEB_FILE]);
	});

	test('should commit the second environment when the first one committed a shared path under the same subject', () => {
		const run = createRun({
			plan: planOf({ envs: [backendEntry(), webEntry()] }),
			environments: ['backend', 'web'],
			binding: overlappingWeb,
		});
		const [backend] = launchesOf(okNext(run).stdout);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		const [web] = launchesOf(okNext(run).stdout);
		resume(run);
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, web, cycleReport({ created: [WEB_FILE] }));

		okNext(run);

		assert.deepEqual(committedIn(run), [WEB_FILE]);
		assert.equal(git(run.root, 'log', '-1', '--format=%(trailers:key=Agent-Environment,valueonly)').trim(), 'web');
	});

	test('should launch the developer again when a resumed report is still in progress', () => {
		const { run, launch } = startCycle();
		write(run.root, reportOf(run, launch), cycleReport({ status: 'in progress' }));
		resume(run);

		const result = okNext(run);

		assert.equal(launchOf(result, 'developer').name, launch.name);
		assert.ok(metricsOf(run).includes(`launch ${launch.name} 1`), metricsOf(run).join('\n'));
	});

	test('should not read a report left by an earlier run when the record is not a resumed one', () => {
		const run = createRun();
		write(run.root, '.agent-runs/dev_none_cycle.md', cycleReport());

		const result = okNext(run);

		assert.equal(launchOf(result, 'developer').name, 'cycle');
		assert.equal(read(run.root, '.agent-runs/dev_none_cycle.md'), '');
	});

	test('should ignore a blocked reply recorded before the last launch of the sub-agent', () => {
		const run = createRun();
		appendMetrics(run, 'reply .agent-runs/dev_none_cycle.md blocked');
		const launch = launchOf(okNext(run), 'developer');
		write(run.root, reportOf(run, launch), cycleReport({ status: 'in progress' }));

		const result = okNext(run);

		assert.doesNotMatch(result.stdout, /FRAGMENT/);
		assert.equal(launchOf(result, 'developer').name, launch.name);
	});
});

describe('next: panel verdict and result', () => {
	test('should print the summary step when the round is approved', () => {
		const { result } = reviewed([]);

		assert.match(result.stdout, /^FRAGMENT summary$/m);
	});

	test('should write the result and record end approved when the summary is written', () => {
		const { run } = reviewed([]);
		write(run.root, '.agent-runs/summary_none.md', '## Summary\n**What:** order total\n');

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.match(read(run.root, '.agent-runs/result_none.md'), /order total/);
		assert.ok(metricsOf(run).includes('end approved'), metricsOf(run).join('\n'));
	});

	test('should print the findings decision step when the verdict requests changes', () => {
		const { result } = changesRequested();

		assert.match(result.stdout, /^FRAGMENT decide-findings$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should launch a fix developer and count the round when the fix list is written', () => {
		const { run } = changesRequested();
		write(run.root, '.agent-runs/fixlist_r1.md', '- F1 apply the tax\n');

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.ok(metricsOf(run).includes('fixRounds 1'), metricsOf(run).join('\n'));
	});

	test('should stop when every finding of a round that requests changes is out of hand', () => {
		const { run } = changesRequested();
		write(run.root, '.agent-runs/fixlist_r1.md', OUT_OF_HAND);

		const result = next(run);

		assert.match(result.all, /empty fix list/i);
		assert.deepEqual(rolesOf(result.stdout), []);
	});
});

describe('next: every finding of a round is accounted for', () => {
	const LIST = '.agent-runs/fixlist_r1.md';

	function confirmed(findings) {
		const { run, result } = reviewed(findings);
		const verifier = launchOf(result, 'finding-verifier');
		const verdicts = findings.map((_, index) => ({ id: `F${index + 1}`, verdict: 'CONFIRMED', reason: 'reproduced' }));
		submit(run, verifier, `Status: done\n\n\`\`\`json verdicts\n${JSON.stringify(verdicts)}\n\`\`\`\n`);
		okNext(run);
		return run;
	}

	const twoFindings = () =>
		confirmed([
			finding('CRITICAL'),
			finding('CRITICAL', { line: 60, claim: 'any caller reads another discount', evidence: 'total.ts checks no owner' }),
		]);

	const approvedWithFinding = () => confirmed([finding('WARNING')]);

	function nextWith(run, text) {
		write(run.root, LIST, text);
		return next(run);
	}

	function assertHaltedNaming(result, missing, accounted = []) {
		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: decide-findings — /m);
		assert.deepEqual(rolesOf(result.stdout), []);
		const named = result.stdout.split('\n').find((line) => /^Not accounted for:/.test(line)) ?? '';
		assert.deepEqual(named.match(/F\d+/g), missing, `named "${named}", not ${missing}, accounted ${accounted}`);
	}

	test('should ask for one line per finding, on the list or out of it, when the verdict requests changes', () => {
		const { result } = changesRequested();

		const title = result.stdout.split('\n').find((line) => line.startsWith('Step: decide-findings')) ?? '';

		assert.match(title, /one line per finding/);
		assert.match(title, /- F<n>/);
		assert.match(title, /Out: F<n>/);
		assert.doesNotMatch(title, /empty when nothing is fixable/);
	});

	test('should halt and name every finding when the list is empty', () => {
		const run = twoFindings();

		const result = nextWith(run, '');

		assertHaltedNaming(result, ['F1', 'F2']);
	});

	test('should halt and name only the missing finding when the list leaves one out', () => {
		const run = twoFindings();

		const result = nextWith(run, '- F1 apply the tax\n');

		assertHaltedNaming(result, ['F2'], ['F1']);
	});

	test('should halt an approved round and name the finding when it is left with no line', () => {
		const run = approvedWithFinding();

		const result = nextWith(run, '');

		assertHaltedNaming(result, ['F1']);
	});

	test('should end as approved when the finding of an approved round is out of the list', () => {
		const run = approvedWithFinding();

		const result = nextWith(run, OUT_OF_HAND);

		assert.match(result.stdout, /^Step: summary — write /m);
		assert.match(result.stdout, /^FRAGMENT summary$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should halt again until the list accounts for the missing finding', () => {
		const run = twoFindings();
		const halted = nextWith(run, '- F1 apply the tax\n');

		const result = nextWith(run, '- F1 apply the tax\nOut: F2 issue EVAL-2\n');

		assertHaltedNaming(halted, ['F2'], ['F1']);
		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	test('should fix only the findings on the list when the others are out of it', () => {
		const run = twoFindings();

		const result = nextWith(run, '- F1 apply the tax\nOut: F2 issue EVAL-2\n');

		const launch = launchText(run, result);
		assert.match(launch, /^- F1 CRITICAL/m);
		assert.doesNotMatch(launch, /^- F2 /m);
	});

	for (const [kind, id] of [
		['followup', 'f9'],
		['doubt', 'q9'],
	]) {
		test(`should halt and name the finding when the ${kind} of its Out line is not registered`, () => {
			const { run } = changesRequested();

			const result = nextWith(run, `Out: F1 ${id}\n`);

			assertHaltedNaming(result, ['F1']);
		});
	}

	test('should halt and name the finding when its Out line names a registered decision', () => {
		const { run } = changesRequested();
		appendMetrics(run, 'decision d1');

		const result = nextWith(run, 'Out: F1 d1\n');

		assertHaltedNaming(result, ['F1']);
	});

	test('should stop with nothing to fix when the finding goes to a registered follow-up', () => {
		const { run } = changesRequested();
		appendMetrics(run, 'followup f1');

		const result = nextWith(run, 'Out: F1 f1\n');

		assert.match(result.all, /empty fix list/i);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should count a registered follow-up that was closed later', () => {
		const { run } = changesRequested();
		appendMetrics(run, 'followup f1', 'close f1 done');

		const result = nextWith(run, 'Out: F1 f1\n');

		assert.match(result.all, /empty fix list/i);
	});

	test('should end needing a decision when the finding goes to a registered doubt', () => {
		const { run } = changesRequested();
		write(run.root, '.agent-runs/entry_q1.md', '### Doubt: the tax\n');
		appendMetrics(run, 'doubt q1');

		const result = nextWith(run, 'Out: F1 q1\n');

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: summary — stopped: falta una decisión; write /m);
		assert.match(result.stdout, /^FRAGMENT summary$/m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});
});

const WEB_FILE = 'apps/web/src/total.ts';

function panelRun({ files = [PRODUCTION], binding, design = 0, script } = {}) {
	const environments = ['backend', 'web'];
	const run = createRun({ plan: null, binding, environments, script });
	const base = git(run.root, 'rev-parse', 'HEAD');
	for (const file of files) write(run.root, file, 'export const total = 1;\n');
	git(run.root, 'add', '-A');
	git(run.root, 'commit', '--quiet', '-m', 'change');
	if (design > 0) {
		const boards = Array.from({ length: design }, (_, index) => `- screen-${index + 1}.png`);
		write(run.root, '.agent-runs/design_none/index.md', `${boards.join('\n')}\n`);
	}
	return { run, base };
}

function reportsFor(run, stdout, findings = []) {
	for (const launch of launchesOf(stdout)) submit(run, launch, reviewReport(findings));
}

describe('panel', () => {
	test('should launch one reviewer per touched environment and the security lens when a security environment is touched', () => {
		const { run, base } = panelRun({
			files: [PRODUCTION, WEB_FILE],
			binding: (binding) => {
				binding.environments.find((environment) => environment.id === 'backend').security_review = true;
			},
		});

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(rolesOf(result.stdout).sort(), ['reviewer', 'reviewer', 'reviewer-security']);
		const reports = launchesOf(result.stdout).map((launch) => reportOf(run, launch));
		assert.deepEqual(reports.sort(), [
			'.agent-runs/review_none_r1_reviewer_backend.md',
			'.agent-runs/review_none_r1_reviewer_web.md',
			'.agent-runs/review_none_r1_security.md',
		]);
	});

	test('should launch one design reviewer per group of six artboards when a UI environment has a design pack', () => {
		const { run, base } = panelRun({ files: [WEB_FILE], design: 7 });

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		const reports = launchesOf(result.stdout).map((launch) => reportOf(run, launch));
		assert.deepEqual(reports.sort(), [
			'.agent-runs/review_none_r1_design_web-g1.md',
			'.agent-runs/review_none_r1_design_web-g2.md',
			'.agent-runs/review_none_r1_reviewer_web.md',
		]);
	});

	test('should consolidate and print the approved verdict when every report has no finding', () => {
		const { run, base } = panelRun();
		const launched = panel(run, 'none', 1, base);
		assert.equal(launched.code, 0, launched.stderr);
		reportsFor(run, launched.stdout);

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /Verdict: APPROVED/);
		assert.match(read(run.root, '.agent-runs/review_none.md'), /### Verdict: APPROVED/);
	});

	test('should launch the finding verifier and finalize after its report when a finding needs verification', () => {
		const { run, base } = panelRun();
		reportsFor(run, panel(run, 'none', 1, base).stdout, [finding('CRITICAL')]);

		const checked = panel(run, 'none', 1, base);

		const verifier = launchOf(checked, 'finding-verifier');
		submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
		const finalized = panel(run, 'none', 1, base);
		assert.equal(finalized.code, 0, finalized.stderr);
		assert.match(finalized.stdout, /Verdict: CHANGES_REQUESTED/);
	});

	test('should relaunch only the reviewer of the environment holding an open finding when it is a re-review', () => {
		const { run, base } = panelRun({ files: [PRODUCTION, WEB_FILE] });
		for (const launch of launchesOf(panel(run, 'none', 1, base).stdout)) {
			submit(run, launch, reviewReport(reportOf(run, launch).endsWith('_backend.md') ? [finding('CRITICAL')] : []));
		}
		const verifier = launchOf(panel(run, 'none', 1, base), 'finding-verifier');
		submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
		assert.match(panel(run, 'none', 1, base).stdout, /CHANGES_REQUESTED/);
		const snapshot = git(run.root, 'rev-parse', 'HEAD');
		write(run.root, PRODUCTION, 'export const total = 2;\n');

		const result = panel(run, 'none', 2, snapshot);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(
			launchesOf(result.stdout).map((launch) => reportOf(run, launch)),
			['.agent-runs/review_none_r2_reviewer_backend.md'],
		);
	});

	test('should keep the launch record of a PR review in its own file and reach the verdict without a metrics file', () => {
		const { run, base } = panelRun();
		rmSync(join(run.root, '.agent-runs', 'metrics_none.md'));
		write(run.root, '.agent-runs/digest_pr-1_backend.md', '## Intent\nbackend\n');

		const launched = panel(run, 'pr-1', 1, base);

		assert.equal(launched.code, 0, launched.stderr);
		const [launch] = launchesOf(launched.stdout);
		assert.ok(read(run.root, '.agent-runs/review_pr-1_r1_launches.md').split('\n').includes(`launch ${launch.name} 1`));
		const reply = `Reply: node .agent-factory/bin/run-state.mjs reply ${reportOf(run, launch)} <word> --record .agent-runs/review_pr-1_r1_launches.md`;
		assert.ok(read(run.root, launch.file).split('\n').includes(reply), read(run.root, launch.file));
		assert.equal(existsSync(join(run.root, '.agent-runs', 'metrics_none.md')), false);
		reportsFor(run, launched.stdout, [finding('CRITICAL')]);
		const verifier = launchOf(panel(run, 'pr-1', 1, base), 'finding-verifier');
		submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"REFUTED","reason":"covered"}]\n```\n');
		assert.match(panel(run, 'pr-1', 1, base).stdout, /Verdict: APPROVED/);
	});

	test('should print a panel launch again as attempt 2 and then stop when the reviewer leaves no finished report twice', () => {
		const { run, base } = panelRun();
		const [first] = launchesOf(panel(run, 'none', 1, base).stdout);
		assert.ok(first, 'the first panel call prints a launch');
		submit(run, first, 'Status: in progress\n');

		const second = panel(run, 'none', 1, base);
		submit(run, first, 'Status: in progress\n');
		const third = panel(run, 'none', 1, base);

		assert.equal(launchOf(second, 'reviewer').name, first.name);
		assert.ok(metricsOf(run).includes(`launch ${first.name} 2`), metricsOf(run).join('\n'));
		assert.match(third.all, /sub-agent failed again/i);
		assert.deepEqual(rolesOf(third.stdout), []);
		assert.deepEqual(failedLines(run), [`failed ${first.name}`]);
	});

	test('should keep the rejection line of attempt 2 through a repeated call and then stop when the report is rejected twice', () => {
		const { run, base } = panelRun();
		const [first] = launchesOf(panel(run, 'none', 1, base).stdout);
		submit(run, first, 'Status: done\n\n## Review\n');

		const second = panel(run, 'none', 1, base);
		const rejection = read(run.root, first.file).match(/^The previous report was rejected: .+$/m)?.[0];
		const repeated = panel(run, 'none', 1, base);
		const kept = read(run.root, first.file)
			.split('\n')
			.filter((line) => line.startsWith('The previous report was rejected: '));
		submit(run, first, 'Status: done\n\n## Review\n');
		const third = panel(run, 'none', 1, base);

		assert.equal(launchOf(second, 'reviewer').name, first.name);
		assert.ok(rejection, second.all);
		assert.equal(launchOf(repeated, 'reviewer').name, first.name);
		assert.deepEqual(kept, [rejection]);
		assert.deepEqual(
			launchesRecorded(run, /^launch /).filter((line) => line.includes(first.name)),
			[`launch ${first.name} 1`, `launch ${first.name} 2`],
		);
		assert.match(third.all, /sub-agent failed again/i);
		assert.deepEqual(rolesOf(third.stdout), []);
		assert.deepEqual(failedLines(run), [`failed ${first.name}`]);
	});

	for (const [position, specLine] of [
		['in the middle of a line', 'keeping a `The previous report was rejected: …` line'],
		['at the start of a line', 'The previous report was rejected: quoted by the spec'],
	]) {
		test(`should keep the rejection line of attempt 2 when the spec quotes the phrase ${position}`, () => {
			const { run, base } = panelRun();
			write(run.root, '.agent-runs/spec_none.md', `## Design\n${specLine}\n`);
			const [first] = launchesOf(panel(run, 'none', 1, base).stdout);
			const rejectionLines = () =>
				read(run.root, first.file)
					.split('\n')
					.filter((line) => line.startsWith('The previous report was rejected: ') && line !== specLine);
			submit(run, first, 'Status: done\n\n## Review\n');
			panel(run, 'none', 1, base);
			const rejected = rejectionLines();

			panel(run, 'none', 1, base);

			assert.equal(rejected.length, 1, read(run.root, first.file));
			assert.deepEqual(rejectionLines(), rejected);
			assert.ok(read(run.root, first.file).split('\n').includes(specLine));
		});
	}
});

describe('a start from a subfolder', () => {
	const MODES = '.agent-runs/modes';

	function fromSubfolder(run) {
		cpSync(run.modes, join(run.root, MODES), { recursive: true });
		const cwd = join(run.root, 'apps', 'api');
		mkdirSync(cwd, { recursive: true });
		return { ...run, modes: MODES, cwd, script: SCRIPT };
	}

	test('should resolve a relative modes path against the repository root and print it as given when next runs from a subfolder', () => {
		const run = fromSubfolder(createRun());

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(launchOf(result, 'developer').name, 'cycle');
		assert.match(result.stdout, /^Then: node \.agent-factory\/bin\/orchestrate\.mjs next --modes \.agent-runs\/modes$/m);
		assert.match(read(run.root, '.agent-runs/launch_cycle.md'), /^TEMPLATE cycle$/m);
		assert.equal(existsSync(join(run.cwd, '.agent-runs')), false);
	});

	test('should resolve a relative modes path against the repository root and print it as given when panel runs from a subfolder', () => {
		const { run: atRoot, base } = panelRun();
		const run = fromSubfolder(atRoot);

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(rolesOf(result.stdout), ['reviewer']);
		assert.match(result.stdout, /^Then: .* --modes \.agent-runs\/modes$/m);
		assert.equal(existsSync(join(run.cwd, '.agent-runs')), false);
	});
});

const red = (run, ...args) => orchestrate(run, 'red', ...args);
const RED_ARGS = ['backend', '--contract', PRODUCTION, '--red', RED_FILE];

function redRun(options) {
	const run = createRun(options);
	write(run.root, PRODUCTION, "export function total() {\n\tthrow new Error('not implemented: total');\n}\n");
	write(run.root, RED_FILE, 'export const red = 1;\n');
	return run;
}

function installHook(run, body) {
	const file = join(run.root, '.git', 'hooks', 'pre-commit');
	writeFileSync(file, `#!/bin/sh\n${body}\n`);
	chmodSync(file, 0o755);
}

const committedIn = (run) => git(run.root, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort();

describe('red', () => {
	test('should refuse a red file that only the unit globs of another environment match', () => {
		const ownGlobs = (binding) => {
			const kind = (files) => [{ id: 'unit', files: [files], run_file: 'pnpm vitest run <file>' }];
			binding.environments.find((entry) => entry.id === 'backend').tests = kind('apps/api/src/**/*.spec.ts');
			binding.environments.find((entry) => entry.id === 'web').tests = kind('apps/*/src/**/*.test.ts');
		};
		const run = redRun({ binding: ownGlobs });

		const result = red(run, ...RED_ARGS);

		assert.equal(result.code, 1, result.stdout);
		assert.match(result.stderr, /no unit test file of the binding \(apps\/api\/src\/\*\*\/\*\.spec\.ts\)/);
		assert.equal(existsSync(join(run.root, LOCK)), false);
	});

	test('should refuse the red commit when the cycle of the only entry is already accepted', () => {
		const run = redRun();
		const accepted = runState(['accept:cycle'], { cwd: run.root, now: NOW });
		assert.equal(accepted.code, 0, accepted.stderr);

		const result = red(run, ...RED_ARGS);

		assert.equal(result.code, 1);
		assert.match(result.stderr, /no entry of the plan is open in environment backend/);
		assert.equal(existsSync(join(run.root, LOCK)), false);
	});

	test('should commit exactly the listed paths, record batch red and lock only the red files', () => {
		const run = redRun();
		write(run.root, EXISTING, 'export function legacyTotal() {\n\treturn 1;\n}\n');

		const result = red(run, ...RED_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(git(run.root, 'log', '-1', '--format=%s'), 'feat(orders): order total — red (EVAL-1)');
		assert.equal(git(run.root, 'log', '-1', '--format=%(trailers:key=Agent-Environment,valueonly)').trim(), 'backend');
		assert.deepEqual(committedIn(run), [RED_FILE, PRODUCTION].sort());
		assert.match(git(run.root, 'status', '--short'), new RegExp(EXISTING));
		assert.ok(metricsOf(run).includes(`batch red ${git(run.root, 'rev-parse', 'HEAD')}`), metricsOf(run).join('\n'));
		assert.deepEqual(read(run.root, LOCK).split('\n').filter(Boolean), [RED_FILE]);
		assert.equal(existsSync(join(run.root, '.agent-runs', 'commit.lock')), false);
	});

	test('should keep what a pre-commit hook stages in the red commit when the commit takes no pathspec', () => {
		const run = redRun();
		installHook(run, 'echo generated >> gen.txt\ngit add gen.txt');

		const result = red(run, ...RED_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(committedIn(run), [RED_FILE, 'gen.txt', PRODUCTION].sort());
		assert.equal(git(run.root, 'status', '--short'), '');
	});

	test('should exit non-zero with the hook output and write no lock or batch line when the pre-commit hook rejects', () => {
		const run = redRun();
		installHook(run, 'echo lint-says-no >&2\nexit 1');

		const result = red(run, ...RED_ARGS);

		assert.notEqual(result.code, 0);
		assert.match(result.all, /lint-says-no/);
		assert.equal(existsSync(join(run.root, LOCK)), false);
		assert.equal(
			metricsOf(run).some((line) => line.startsWith('batch red')),
			false,
		);
		assert.equal(existsSync(join(run.root, '.agent-runs', 'commit.lock')), false);
	});

	test('should wait for the commit mutex and commit when the other holder releases it', async () => {
		const run = redRun();
		const mutex = join(run.root, '.agent-runs', 'commit.lock');
		mkdirSync(mutex);
		const released = setTimeout(() => rmSync(mutex, { recursive: true, force: true }), 1500);

		const code = await new Promise((done) => {
			spawn(process.execPath, [SCRIPT, 'red', ...RED_ARGS], { cwd: run.root, stdio: 'ignore' }).on('close', done);
		});
		clearTimeout(released);

		assert.equal(code, 0);
		assert.equal(git(run.root, 'log', '-1', '--format=%s'), 'feat(orders): order total — red (EVAL-1)');
	});

	const refusals = [
		['a lock file already exists', (run) => write(run.root, LOCK, `${RED_FILE}\n`), RED_ARGS, /already exists/i],
		['a red path is no unit test', () => {}, ['backend', '--contract', RED_FILE, '--red', PRODUCTION], /total\.ts.*unit test|unit test.*total\.ts/i],
		[
			'a path lies outside the paths of the environment',
			(run) => write(run.root, WEB_FILE, 'export const total = 1;\n'),
			['backend', '--contract', WEB_FILE, '--red', RED_FILE],
			/apps\/web\/src\/total\.ts/,
		],
	];
	for (const [name, arrange, args, cause] of refusals) {
		test(`should refuse and commit nothing when ${name}`, () => {
			const run = redRun();
			arrange(run);
			const head = git(run.root, 'rev-parse', 'HEAD');

			const result = red(run, ...args);

			assert.equal(result.code, 1);
			assert.match(result.stderr, cause);
			assert.equal(git(run.root, 'rev-parse', 'HEAD'), head);
		});
	}

	test('should refuse and commit nothing when the entry is exempt', () => {
		const run = redRun({ plan: planOf({ envs: [backendEntry({ exempt: true, red: [] })] }) });
		const head = git(run.root, 'rev-parse', 'HEAD');

		const result = red(run, ...RED_ARGS);

		assert.equal(result.code, 1);
		assert.match(result.stderr, /exempt/i);
		assert.equal(git(run.root, 'rev-parse', 'HEAD'), head);
		assert.equal(existsSync(join(run.root, LOCK)), false);
	});
});

const webEntry = () => backendEntry({ env: 'web' });
const stagedIn = (run) => git(run.root, 'diff', '--cached', '--name-only');
const fixReport = (issues = 'None') => cycleReport({ created: ['None'], issues }).replace('- Modified: None', `- Modified: ${PRODUCTION}`);

function launchText(run, result, role = 'developer') {
	return read(run.root, launchOf(result, role).file);
}

function finishCycle(run, launch, overrides = {}) {
	commitRed(run);
	write(run.root, PRODUCTION, 'export const total = 1;\n');
	submit(run, launch, cycleReport(overrides));
}

function fixStarted() {
	const { run } = changesRequested();
	write(run.root, '.agent-runs/fixlist_r1.md', '- F1 apply the tax\n');
	const launch = launchOf(okNext(run), 'developer');
	write(run.root, PRODUCTION, 'export const total = 2;\n');
	return { run, launch };
}

describe('design pack', () => {
	const webRun = (ui) => createRun({ plan: planOf({ envs: [backendEntry({ env: 'web', ui })] }), environments: ['web'] });
	const writeIndex = (run, text) => write(run.root, '.agent-runs/design_none/index.md', text);

	function assertRefusedForThePack(result) {
		assert.equal(result.code, 1, result.all);
		assert.match(result.stderr, /\.agent-runs\/design_none\/index\.md/);
		assert.match(result.stderr, /steps\/design\.md/);
		assert.doesNotMatch(result.stderr, /fix the json plan block/);
		assert.deepEqual(rolesOf(result.stdout), []);
	}

	test('should refuse the plan before any launch when it says there is a design and the pack has no index', () => {
		const run = webRun(true);

		const result = next(run);

		assertRefusedForThePack(result);
	});

	test('should refuse the plan before any launch when the index of the pack names no board', () => {
		const run = webRun(true);
		writeIndex(run, '# Design pack\n\nBoards pending.\n');

		const result = next(run);

		assertRefusedForThePack(result);
	});

	test('should launch the developer when the index of the pack names a board', () => {
		const run = webRun(true);
		writeIndex(run, '- orders.png\n');

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	test('should launch the developer when the plan of a UI environment says there is no design', () => {
		const run = webRun(false);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	for (const [label, ui] of [
		['has no ui value', undefined],
		['has a ui value that is not true or false', 'yes'],
	]) {
		test(`should refuse the plan when a UI environment ${label}`, () => {
			const run = webRun(ui);

			const result = next(run);

			assert.equal(result.code, 1, result.all);
			assert.match(result.stderr, /\bui\b/);
			assert.deepEqual(rolesOf(result.stdout), []);
		});
	}

	const DESIGN_SECTION = '## Intent\nweb\n\n## Design reference\n`.agent-runs/design_none/`\n';
	const writeDigest = (run, env, text) => write(run.root, `.agent-runs/digest_none_${env}.md`, text);
	const uiEntry = (ui) => backendEntry({ env: 'web', ui });

	function assertRefusedForTheSection(result) {
		assert.equal(result.code, 1, result.all);
		assert.match(result.stderr, /\.agent-runs\/digest_none_web\.md/);
		assert.match(result.stderr, /steps\/design\.md/);
		assert.match(result.stderr, /remove/i);
		assert.deepEqual(rolesOf(result.stdout), []);
	}

	for (const [label, ui, index] of [
		['the plan says there is no design and the pack names a board', false, '- orders.png\n'],
		['the plan says there is no design and there is no pack', false, null],
		['the plan says there is a design and there is no pack', true, null],
		['the plan says there is a design and the pack names no board', true, 'Boards pending.\n'],
	]) {
		test(`should refuse the plan when the digest has a design section and ${label}`, () => {
			const run = webRun(ui);
			writeDigest(run, 'web', DESIGN_SECTION);
			if (index !== null) writeIndex(run, index);

			const result = next(run);

			assertRefusedForTheSection(result);
		});
	}

	test('should refuse the plan when only an entry of a non-UI environment says there is a design', () => {
		const run = createRun({
			plan: planOf({ envs: [backendEntry({ ui: true }), uiEntry(false)] }),
			environments: ['backend', 'web'],
		});
		writeDigest(run, 'web', DESIGN_SECTION);
		writeIndex(run, '- orders.png\n');

		const result = next(run);

		assertRefusedForTheSection(result);
	});

	test('should launch the developer with a UI batch when the digest has a design section and the plan and pack agree', () => {
		const run = webRun(true);
		writeDigest(run, 'web', DESIGN_SECTION);
		writeIndex(run, '- orders.png\n');

		const result = okNext(run);

		assert.match(launchText(run, result), /^UI batch$/m);
	});

	test('should not take a mention of the design heading inside a line as the section', () => {
		const run = webRun(false);
		writeDigest(run, 'web', '## Intent\nOmit `## Design reference` with no design.\n### Design reference\n');

		const result = okNext(run);

		assert.doesNotMatch(launchText(run, result), /^UI batch$/m);
	});

	test('should launch the developer when the design section is in the digest of a non-UI environment', () => {
		const run = createRun();
		writeDigest(run, 'backend', DESIGN_SECTION);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	test('should launch the developer when one of two entries of the UI environment has the design', () => {
		const plan = planOf({ envs: [uiEntry(false)] });
		plan.entries.push({ ...plan.entries[0], id: 'EVAL-2', envs: [uiEntry(true)] });
		const run = createRun({ plan, environments: ['web'] });
		writeDigest(run, 'web', DESIGN_SECTION);
		writeIndex(run, '- orders.png\n');

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	test('should launch the developer when the UI environment has no digest yet', () => {
		const run = webRun(false);
		rmSync(join(run.root, '.agent-runs/digest_none_web.md'));

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});
});

describe('red after a rejected commit', () => {
	test('should leave nothing staged so the next environment commits only its own paths', () => {
		const run = createRun({ plan: planOf({ envs: [backendEntry(), webEntry()] }), environments: ['backend', 'web'] });
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, RED_FILE, 'export const red = 1;\n');
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		write(run.root, 'apps/web/src/total.test.ts', 'export const red = 1;\n');
		installHook(run, "if git diff --cached --name-only | grep -q '^apps/api/'; then exit 1; fi");

		const rejected = red(run, ...RED_ARGS);
		const staged = stagedIn(run);
		const web = red(run, 'web', '--contract', WEB_FILE, '--red', 'apps/web/src/total.test.ts');

		assert.equal(rejected.code, 1);
		assert.equal(staged, '');
		assert.equal(web.code, 0, web.stderr);
		assert.deepEqual(committedIn(run), ['apps/web/src/total.test.ts', WEB_FILE]);
	});
});

describe('an environment whose path is the repository root', () => {
	const rooted = (binding) => {
		const backend = binding.environments.find((entry) => entry.id === 'backend');
		backend.paths = ['./'];
		backend.tests = [{ id: 'unit', files: ['apps/api/src/**/*.test.ts', 'src/**/*.test.ts'], run: 'pnpm test', run_file: 'pnpm vitest run <file>' }];
	};

	test('should make the red commit when the paths lie anywhere in the repository', () => {
		const run = createRun({ binding: rooted });
		write(run.root, 'src/total.ts', 'export const total = 1;\n');
		write(run.root, 'src/total.test.ts', 'export const red = 1;\n');

		const result = red(run, 'backend', '--contract', 'src/total.ts', '--red', 'src/total.test.ts');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(committedIn(run), ['src/total.test.ts', 'src/total.ts']);
	});

	test('should review a file in it and leave a file of a narrower environment to that one', () => {
		const { run, base } = panelRun({ files: ['src/total.ts', WEB_FILE], binding: rooted });

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(
			launchesOf(result.stdout)
				.map((launch) => reportOf(run, launch))
				.sort(),
			['.agent-runs/review_none_r1_reviewer_backend.md', '.agent-runs/review_none_r1_reviewer_web.md'],
		);
	});
});

describe('an environment touched with no digest', () => {
	test('should launch no reviewer for it when the diff touches a harness file outside the plan', () => {
		const { run, base } = panelRun({
			files: [PRODUCTION, '.agent-factory/bin/x.mjs'],
			binding: (binding) => {
				binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
			},
		});

		const result = panel(run, 'none', 1, base);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(
			launchesOf(result.stdout).map((launch) => reportOf(run, launch)),
			['.agent-runs/review_none_r1_reviewer_backend.md'],
		);
	});
});

describe('a run with --no-pr', () => {
	function committedRun() {
		const run = redRun();
		run.flags = ['--no-pr'];
		const launch = launchOf(okNext(run), 'developer');
		const op = red(run, ...RED_ARGS);
		assert.equal(op.code, 0, op.stderr);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, launch, cycleReport());
		return { run, launch, result: okNext(run) };
	}

	test('should commit the red and the green at their commit points and push nothing', () => {
		const { run, launch, result } = committedRun();

		assert.doesNotMatch(read(run.root, launch.file), /--no-commit/);
		assert.deepEqual(git(run.root, 'log', '-2', '--format=%s').split('\n'), [
			'feat(orders): order total — green (EVAL-1)',
			'feat(orders): order total — red (EVAL-1)',
		]);
		for (const phase of ['red', 'green'])
			assert.ok(
				metricsOf(run).some((line) => line.startsWith(`batch ${phase} `)),
				metricsOf(run).join('\n'),
			);
		assert.doesNotMatch(result.stdout, /^Run: git push/m);
		assert.match(result.stdout, /^Then: .* next --modes \S+ --no-pr$/m);
	});

	test('should count the committed batch in the Metrics diff of the result', () => {
		const { run, result } = committedRun();
		verifyReport(run, launchOf(result, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		write(run.root, '.agent-runs/summary_none.md', '## Summary\n**What:** order total\n');

		okNext(run);

		assert.match(read(run.root, '.agent-runs/result_none.md'), /^- Diff: 2 ficheros, \+2 \/ -0$/m);
	});

	for (const [command, args] of [
		['next', ['--modes', 'modes', '--commit']],
		['red', ['backend', '--no-commit', '--contract', PRODUCTION, '--red', RED_FILE]],
	]) {
		test(`should refuse the retired commit switch of ${command}`, () => {
			const run = redRun();

			const result = orchestrate(run, command, ...args);

			assert.equal(result.code, 1);
			assert.match(result.stderr, /unknown argument "--(no-)?commit"/);
		});
	}
});

describe('known gaps of the panel', () => {
	test('should give the reviewer each gap a developer report names under Issues', () => {
		const { run, launch } = startCycle();
		finishCycle(run, launch, { issues: '- apps/api/src/orders/total.ts:1 — retry path unguarded' });
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');

		const result = okNext(run);

		assert.match(launchText(run, result, 'reviewer'), /^Known gaps:\n- apps\/api\/src\/orders\/total\.ts:1 — retry path unguarded$/m);
	});
});

describe('owed items of a developer report', () => {
	const owed = ['Needs UI evidence: order-total — empty', 'Criterion C2 uncovered (failure) — no harness for it'];
	for (const item of owed) {
		test(`should continue the developer once before verifying when the cycle report names "${item.split(':')[0]}"`, () => {
			const { run, launch } = startCycle();
			finishCycle(run, launch, { issues: `- ${item}` });

			const continued = okNext(run);

			assert.deepEqual(rolesOf(continued.stdout), ['developer']);
			assert.ok(launchText(run, continued).includes(item), launchText(run, continued));
			assert.match(launchText(run, continued), /^Start: close$/m);
			submit(run, launchOf(continued, 'developer'), fixReport(`- ${item}`));
			assert.deepEqual(rolesOf(okNext(run).stdout), ['verify-runner']);
		});
	}

	test('should continue the fix developer before the verification when its report owes a capture', () => {
		const { run, launch } = fixStarted();
		submit(run, launch, fixReport('- Needs UI evidence: order-total — empty'));

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
		assert.match(launchText(run, result), /Needs UI evidence: order-total — empty/);
	});
});

const onlyUnitKinds = (binding) => {
	for (const entry of binding.environments) entry.tests = [entry.tests].flat().filter((kind) => kind?.id === 'unit');
};

const integration = (binding) => {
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
};

describe('a final run of a fix round', () => {
	const PASSING = 'apps/api/integration/list.test.ts';
	const FAILING = 'apps/api/integration/total.test.ts';

	const REPORTED = {
		command: `pnpm vitest run ${PASSING} ${FAILING}`,
		output: [' ✓ integration/list.test.ts > lists', ' FAIL  integration/total.test.ts > totals'],
	};

	function finalReport(run, launch, { command, output }) {
		submit(
			run,
			launch,
			`Status: done\n\n### Commands\n| Command | Result | Output tail |\n|---|---|---|\n| \`${command}\` | FAIL | see below |\n\n#### \`${command}\`\n\`\`\`text\n${output.join('\n')}\n\`\`\`\n`,
		);
	}

	function rerunOfFinalRun(files, reported, { arrange = () => {}, ...options } = {}) {
		const { run } = reviewed([finding('CRITICAL')], { binding: integration, ...options });
		arrange(run);
		const verifier = launchOf({ stdout: okNext(run).stdout, all: '' }, 'finding-verifier');
		submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
		okNext(run);
		write(run.root, '.agent-runs/fixlist_r1.md', '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		for (const file of files) write(run.root, file, 'export const value = 1;\n');
		submit(run, fix, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		okNext(run);
		write(run.root, '.agent-runs/answer_run_fix1.md', `${files.join('\n')}\n`);
		finalReport(run, launchOf(okNext(run), 'verify-runner'), reported);
		const tests = launchOf(okNext(run), 'developer');
		submit(run, tests, fixReport());
		const rerun = okNext(run);
		return {
			run,
			rerun,
			listed: launchText(run, rerun, 'verify-runner')
				.split('\nFiles:\n')[1]
				.split('\n')
				.filter((line) => line.startsWith('- ')),
		};
	}

	test('should delete no capture before the run of a review round or its failed-only re-run when the evidence branch is set', () => {
		const capture = 'apps/api/ui-evidence/EVAL-1/01-total.png';

		const { run } = rerunOfFinalRun([PASSING, FAILING], REPORTED, {
			baseFiles: { 'apps/api/.gitignore': 'ui-evidence/\n' },
			arrange: (started) => write(started.root, capture, 'png'),
		});

		assert.equal(existsSync(join(run.root, capture)), true);
	});

	test('should re-run only the failed files and hand the still red run to the re-review', () => {
		const { run, rerun, listed } = rerunOfFinalRun([PASSING, FAILING], REPORTED);
		finalReport(run, launchOf(rerun, 'verify-runner'), REPORTED);

		const review = okNext(run);

		assert.deepEqual(listed, [`- ${FAILING}`]);
		assert.match(launchText(run, review, 'reviewer'), /^- Final run still red: pnpm vitest run .*verify_none_r1_final2\.md/m);
	});

	test('should re-run a failed file the output does not name along with the one it names as failed', () => {
		const unnamed = 'apps/api/integration/tax.test.ts';

		const { listed } = rerunOfFinalRun([FAILING, unnamed, PASSING], {
			command: `pnpm jest ${FAILING} ${unnamed} ${PASSING}`,
			output: [' FAIL  integration/total.test.ts', 'Error: expected 1, received 0', ' PASS  integration/list.test.ts'],
		});

		assert.deepEqual(listed, [`- ${unnamed}`, `- ${FAILING}`]);
	});

	test('should keep a failed file whose name a passing file also carries', () => {
		const passing = 'apps/api/integration/orders/route.test.ts';
		const unnamed = 'apps/api/integration/taxes/route.test.ts';
		const longer = 'apps/api/integration/subtotal.test.ts';

		const { listed } = rerunOfFinalRun([passing, unnamed, FAILING, longer], {
			command: `pnpm jest ${passing} ${unnamed} ${FAILING} ${longer}`,
			output: [' PASS  integration/orders/route.test.ts', ' PASS  integration/subtotal.test.ts', 'Error: boom'],
		});

		assert.deepEqual(listed, [`- ${unnamed}`, `- ${FAILING}`]);
	});
});

describe('the bundled engine', () => {
	const commands = [
		['an unknown command', ['bogus'], 1, 'orchestrate: unknown command "bogus": next, red, panel or unstack\n'],
		['next', ['next', '--modes'], 0, ''],
	];
	for (const [name, args, code, stderr] of commands) {
		test(`should print no run-state output when it is run with ${name}`, () => {
			const outDir = createTempDir('af-bundle');
			bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir });
			const run = createRun();
			const argv = args.at(-1) === '--modes' ? [...args, run.modes] : args;

			const result = spawnSync(process.execPath, [join(outDir, 'orchestrate.mjs'), ...argv], { cwd: run.root, encoding: 'utf8' });

			assert.equal(result.stderr, stderr);
			assert.equal(result.status, code);
		});
	}
});

describe('the sibling scripts of the engine', () => {
	const engines = [
		['the source', () => SCRIPT],
		[
			'the bundle',
			() => {
				const outDir = createTempDir('af-bundle');
				bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir });
				return join(outDir, 'orchestrate.mjs');
			},
		],
	];
	for (const [name, engine] of engines) {
		test(`should find review-consolidate when the engine runs from ${name}`, () => {
			const { run, base } = panelRun({ script: engine() });
			reportsFor(run, panel(run, 'none', 1, base).stdout);

			const result = panel(run, 'none', 1, base);

			assert.equal(result.code, 0, result.stderr);
			assert.match(result.stdout, /Verdict: APPROVED/);
		});

		test(`should find run-metrics when the engine runs from ${name}`, () => {
			const { run, base } = panelRun({ script: engine() });

			const result = panel(run, 'none', 1, base);

			const launch = read(run.root, launchOf(result, 'reviewer').file);
			assert.match(launch, /^--- ORCHESTRATOR CLAIMS ---$/m);
			assert.doesNotMatch(launch, /unavailable|not found/);
		});

		test(`should find ctx when the engine runs from ${name}`, () => {
			const { run } = verified('PASS', { script: engine() });

			const digest = read(run.root, '.agent-runs/digest_none_backend.md');
			assert.match(digest, /^## Location knowledge \(step 7\.8\)$/m);
			assert.match(digest, /total\.ts/);
			assert.doesNotMatch(digest, /ctx failed|not found/);
		});
	}
});

describe('the files of a commit point', () => {
	test('should commit a changed file under no environment with the accepted launch', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, 'root-lock.yaml', 'locked: 1\n');
		submit(run, launch, cycleReport());

		okNext(run);

		assert.deepEqual(committedIn(run), [PRODUCTION, 'root-lock.yaml'].sort());
	});

	test('should commit a file the developer changed and did not list when the report names another', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, EXISTING, 'export const legacy = 1;\n');
		submit(run, launch, cycleReport());

		const result = okNext(run);

		assert.deepEqual(committedIn(run), [EXISTING, PRODUCTION].sort());
		assert.match(launchText(run, result, 'verify-runner'), /legacy\.ts/);
	});

	const entriesOf = (run) =>
		metricsOf(run)
			.map((line) => line.match(/^decision (d\d+)$/)?.[1])
			.filter(Boolean)
			.map((id) => read(run.root, `.agent-runs/entry_${id}.md`));

	const crossings = (run) => entriesOf(run).filter((text) => text.includes('.ts'));

	function twoLaunches() {
		const run = createRun({ plan: planOf({ envs: [backendEntry(), webEntry()] }), environments: ['backend', 'web'] });
		const [backend, web] = launchesOf(okNext(run).stdout);
		return { run, backend, web };
	}

	const filesOfCommit = (run, revision) => git(run.root, 'show', '--name-only', '--format=', revision).split('\n').sort();

	test('should commit a file of another environment and register one decision naming it when a launch changes it', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, launch, cycleReport({ created: [PRODUCTION, WEB_FILE] }));

		okNext(run);
		okNext(run);

		assert.deepEqual(committedIn(run), [PRODUCTION, WEB_FILE].sort());
		assert.equal(crossings(run).length, 1, entriesOf(run).join(''));
		assert.ok(crossings(run)[0].includes(WEB_FILE), crossings(run)[0]);
		assert.ok(!crossings(run)[0].includes(PRODUCTION), crossings(run)[0]);
	});

	test('should commit each own file and register no crossing when two launches of one turn finish together', () => {
		const { run, backend, web } = twoLaunches();
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		submit(run, web, cycleReport({ created: [WEB_FILE] }));

		okNext(run);

		assert.deepEqual(filesOfCommit(run, 'HEAD~1'), [PRODUCTION]);
		assert.deepEqual(filesOfCommit(run, 'HEAD'), [WEB_FILE]);
		assert.deepEqual(crossings(run), []);
	});

	test('should commit a file of an already accepted launch of the turn with the later launch and name it', () => {
		const { run, backend, web } = twoLaunches();
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		appendMetrics(run, `accept ${backend.name}`);
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, web, cycleReport({ created: [WEB_FILE] }));

		okNext(run);

		assert.deepEqual(committedIn(run), [PRODUCTION, WEB_FILE].sort());
		assert.equal(crossings(run).length, 1, entriesOf(run).join(''));
		assert.ok(crossings(run)[0].includes(PRODUCTION), crossings(run)[0]);
	});

	test('should register a decision under the id after the registered ones when the engine registers it', () => {
		const run = createRun();
		appendMetrics(run, 'decision d5');

		okNext(run);

		assert.ok(metricsOf(run).includes('decision d6'), metricsOf(run).join('\n'));
		assert.match(read(run.root, '.agent-runs/entry_d6.md'), /Close skipped/);
	});

	test('should launch environments with overlapping paths one after the other when the entry names both', () => {
		const run = createRun({
			plan: planOf({ envs: [backendEntry(), webEntry()] }),
			environments: ['backend', 'web'],
			binding: overlappingWeb,
		});
		const first = launchesOf(okNext(run).stdout);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, first[0], cycleReport());

		const second = launchesOf(okNext(run).stdout);

		assert.equal(first.length, 1);
		assert.equal(second.length, 1);
		assert.match(second[0].name, /web/);
		assert.equal(git(run.root, 'log', '-1', '--format=%s'), 'feat(orders): order total — green (EVAL-1)');
	});
});

describe('a file a developer deletes', () => {
	const deleting = (report, path) => report.replace('- Modified: ', `- Deleted: ${path}\n- Modified: `);

	test('should commit the deletion with the green commit when the launch is accepted', () => {
		const { run, launch } = startCycle();
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		rmSync(join(run.root, EXISTING));
		submit(run, launch, deleting(cycleReport(), EXISTING));

		const result = okNext(run);

		assert.doesNotMatch(launchText(run, result, 'verify-runner'), /legacy\.ts/);
		assert.ok(git(run.root, 'show', '--name-status', '--format=', 'HEAD').split('\n').includes(`D\t${EXISTING}`));
		assert.equal(git(run.root, 'status', '--short'), '');
	});

	test('should accept the report when the red commit already holds the deletion', () => {
		const { run, launch } = startCycle();
		rmSync(join(run.root, EXISTING));
		git(run.root, 'add', '--', EXISTING);
		commitRed(run);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, launch, deleting(cycleReport(), EXISTING));

		const result = next(run);

		assert.equal(result.code, 0, result.stderr);
	});
});

describe('a launch that fails without ending the run', () => {
	test('should write no failed line when the run goes on after the revert-planner leaves no report twice', () => {
		const { run } = reviewed([], {
			binding: (binding) => {
				binding.migrations.folder = 'apps/api/migrations/';
			},
		});
		write(run.root, 'apps/api/migrations/0001_total/up.sql', 'select 1;\n');
		writeSummary(run);
		const launch = launchOf(okNext(run), 'revert-planner');
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		okNext(run);

		assert.ok(
			metricsOf(run)
				.filter((line) => line.startsWith('decision '))
				.some((line) => read(run.root, `.agent-runs/entry_${line.split(' ')[1]}.md`).startsWith('Rollback: not assessed')),
			metricsOf(run).join('\n'),
		);
		assert.deepEqual(failedLines(run), []);
	});
});

describe('next: what a later step reads', () => {
	test('should list the reports of earlier entries in the cycle launch of a later entry', () => {
		const plan = planOf();
		plan.entries.push({ ...plan.entries[0], id: 'EVAL-2', title: 'Order tax', summary: 'order tax' });
		const { run, launch } = startCycle({ plan });
		const report = reportOf(run, launch);
		finishCycle(run, launch);

		const result = okNext(run);

		assert.ok(
			launchText(run, result).includes(`Reports of earlier entries (read their ### New symbols rows):\n- ${report}`),
			launchText(run, result),
		);
	});

	function resultOf(options, arrange) {
		const { run } = reviewed([], options);
		arrange(run);
		write(run.root, '.agent-runs/summary_none.md', '## Summary\n**What:** order total\n');
		okNext(run);
		return read(run.root, '.agent-runs/result_none.md');
	}

	test('should put a what-change doubt before the plan of the result', () => {
		const text = resultOf(undefined, (run) => {
			write(run.root, '.agent-runs/entry_q1.md', '### Doubt: the total (what-change)\n');
			appendMetrics(run, 'doubt q1');
		});

		assert.ok(text.indexOf('the total (what-change)') >= 0, text);
		assert.ok(text.indexOf('the total (what-change)') < text.indexOf('## Plan'), text);
	});

	test('should head the rollback section of the result with the title of the binding', () => {
		const text = resultOf(
			{
				binding: (binding) => {
					binding.reports.sections.rollback = 'Way back';
				},
			},
			(run) => write(run.root, '.agent-runs/revert_none.md', 'Status: done\n\n### Rollback\nRevert the commit.\n'),
		);

		assert.match(text, /^## Way back\n\nRevert the commit\.$/m);
	});
});

const SUMMARY_FILE = '.agent-runs/summary_none.md';
const DELIVER_ANSWER = '.agent-runs/answer_deliver.md';

const writeSummary = (run) => write(run.root, SUMMARY_FILE, '## Summary\n**What:** order total\n');

const launchNamesOf = (result) => launchesOf(result.stdout).map((launch) => launch.name);

const launchesRecorded = (run, pattern) => metricsOf(run).filter((line) => pattern.test(line));

function delivering({ run }) {
	writeSummary(run);
	return { run, launch: launchOf(okNext(run), 'deliverer') };
}

function delivered(word = 'done', options) {
	const { run, launch } = delivering(reviewed([], options));
	submit(run, launch, `Status: ${word}\n\n## Delivery\n`);
	return { run, result: okNext(run) };
}

const answerOfTurn = (turn) => (turn === 1 ? DELIVER_ANSWER : `.agent-runs/answer_deliver-r${turn}.md`);

function requestChange(run, file = PRODUCTION, turn = 1) {
	write(run.root, answerOfTurn(turn), '- apply the tax\n');
	const launch = launchOf(okNext(run), 'developer');
	write(run.root, file, `export const total = ${turn + 1};\n`);
	submit(run, launch, fixReport());
	return { launch, verification: okNext(run) };
}

function assertRoundToTheEnd(run, turn = 1) {
	const { launch, verification } = requestChange(run, PRODUCTION, turn);
	assert.equal(launch.name, `handback${turn}`);
	assert.deepEqual(launchNamesOf(verification), [`verify_run${turn + 1}_backend`]);
	verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

	const review = okNext(run);
	assert.deepEqual(rolesOf(review.stdout), ['reviewer']);
	submit(run, launchOf(review, 'reviewer'), reviewReport());

	const summary = okNext(run);
	assert.match(summary.stdout, /^FRAGMENT summary$/m);
	assert.deepEqual(rolesOf(summary.stdout), []);
	writeSummary(run);

	const delivery = okNext(run);
	assert.deepEqual(launchNamesOf(delivery), [`deliver-r${turn + 1}`]);
	submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');

	const last = okNext(run);
	assert.match(last.stdout, /^FRAGMENT pr-events$/m);
	assert.doesNotMatch(last.stdout, /^FRAGMENT summary$/m);
	assert.deepEqual(rolesOf(last.stdout), []);
	assert.equal(launchesRecorded(run, /^launch verify_run/).length, turn + 1);
}

const RESULT_FILE = '.agent-runs/result_none.md';
const FIX_LIST = '.agent-runs/fixlist_r1.md';

function deliveredStopped(word = 'done') {
	const { run } = changesRequested();
	write(run.root, FIX_LIST, OUT_OF_HAND);
	okNext(run);
	const { launch } = delivering({ run });
	submit(run, launch, `Status: ${word}\n\n## Delivery\n`);
	return { run, result: okNext(run) };
}

function assertApprovedResult(run) {
	assert.equal(launchesRecorded(run, /^end /).at(-1), 'end approved');
	assert.match(read(run.root, RESULT_FILE), /^Verdict: APPROVED$/m);
}

describe('next: a change requested after approval', () => {
	test('should carry the change to a second delivery when the answer file follows a done delivery', () => {
		const { run } = delivered('done');

		assertRoundToTheEnd(run);
	});

	test('should carry the change to a second delivery when the deliverer handed back a failure', () => {
		const { run } = delivered('blocked');

		assertRoundToTheEnd(run);
	});

	test('should print the last step when a done delivery has no answer file', () => {
		const { result } = delivered('done');

		assert.match(result.stdout, /^Step: done — /m);
		assert.doesNotMatch(result.stdout, /^Then: /m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should launch one verification for the end check and number the fix round after it when the code is unverified', () => {
		const { run } = reviewed([]);
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);
		const check = okNext(run);
		assert.deepEqual(launchNamesOf(check), ['verify_run2_backend']);
		verifyReport(run, launchOf(check, 'verify-runner'), 'PASS');

		const delivery = okNext(run);
		assert.deepEqual(launchNamesOf(delivery), ['deliver']);
		submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');
		const last = okNext(run);
		const { verification } = requestChange(run);

		assert.deepEqual(rolesOf(last.stdout), []);
		assert.deepEqual(launchNamesOf(verification), ['verify_run3_backend']);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		assert.deepEqual(rolesOf(okNext(run).stdout), ['reviewer']);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 3);
	});

	test('should relaunch the deliverer with no fix round when the answer after a done delivery is Relaunch', () => {
		const { run } = delivered('done');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.deepEqual(launchesRecorded(run, /^(launch handback|fixRounds )/), []);
	});

	test('should relaunch the deliverer with no fix round when the answer after a blocked delivery is Relaunch', () => {
		const { run } = delivered('blocked');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.deepEqual(launchesRecorded(run, /^(launch handback|fixRounds )/), []);
	});

	test('should remove a leftover answer file when the deliverer is first launched', () => {
		const { run } = reviewed([]);
		write(run.root, DELIVER_ANSWER, '- a change of an earlier run\n');

		const { launch } = delivering({ run });
		const leftover = existsSync(join(run.root, DELIVER_ANSWER));
		submit(run, launch, 'Status: done\n\n## Delivery\n');
		const result = okNext(run);

		assert.equal(leftover, false);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should deliver again with no re-review when the change lies only in excluded review paths', () => {
		const excluded = 'apps/api/src/orders/notes/total.md';
		const { run } = delivered('done', {
			binding: (binding) => {
				binding.ci.review_excluded_paths = ['apps/api/src/orders/notes/**'];
			},
		});
		const { verification } = requestChange(run, excluded);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
	});

	test('should carry a second change to a third delivery when it follows the second done delivery', () => {
		const { run } = delivered('done');

		assertRoundToTheEnd(run, 1);
		assertRoundToTheEnd(run, 2);
	});

	for (const word of ['done', 'blocked']) {
		test(`should relaunch the deliverer of a stopped block when the answer after a ${word} delivery is Relaunch`, () => {
			const { run } = deliveredStopped(word);
			write(run.root, DELIVER_ANSWER, 'Relaunch\n');

			const result = okNext(run);

			assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
			assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved/m);
		});

		test(`should fix and relaunch the deliverer of a stopped block when a change follows a ${word} delivery`, () => {
			const { run } = deliveredStopped(word);
			const { launch, verification } = requestChange(run);
			verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

			const result = okNext(run);

			assert.equal(launch.name, 'handback1');
			assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
			assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved/m);
		});
	}

	test('should stop with no launch when the deliverer of a stopped block leaves no report twice', () => {
		const { run } = changesRequested();
		write(run.root, FIX_LIST, OUT_OF_HAND);
		okNext(run);
		const { launch } = delivering({ run });
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		const results = [okNext(run), okNext(run)];

		for (const result of results) {
			assert.match(result.stdout, /^Step: stopped — sub-agent failed again/m);
			assert.deepEqual(rolesOf(result.stdout), []);
		}
		assert.deepEqual(failedLines(run), [`failed ${launch.name}`]);
	});

	test('should record the approved end and rewrite the result when the doubt of a delivered block is answered', () => {
		const { run } = reviewed([]);
		write(run.root, '.agent-runs/entry_q1.md', '### Doubt: the tax\n');
		appendMetrics(run, 'doubt q1');
		const { launch } = delivering({ run });
		submit(run, launch, 'Status: done\n\n## Delivery\n');
		okNext(run);
		const closed = runState(['close:q1:answered'], { cwd: run.root, now: NOW });

		okNext(run);

		assert.equal(closed.code, 0, closed.stderr);
		assertApprovedResult(run);
	});

	test('should record the approved end and rewrite the result when a delivered stopped block is then approved', () => {
		const { run } = deliveredStopped();
		write(run.root, FIX_LIST, '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());

		okNext(run);

		assertApprovedResult(run);
	});

	test('should list only the commit after approval in the result when the deliverer is relaunched', () => {
		const { run } = delivered('done');
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.equal(
			read(run.root, RESULT_FILE).split('## Commits\n\n')[1],
			`- \`feat(orders): order total — fix after approval 1 (EVAL-1)\` — ${PRODUCTION} (review line)\n`,
		);
	});

	test('should verify the change when the end check run was recorded without its mark', () => {
		const { run } = reviewed([]);
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'deliverer'), 'Status: done\n\n## Delivery\n');
		okNext(run);
		const unmarked = metricsOf(run).filter((line) => line !== 'accept end_run2');
		write(run.root, '.agent-runs/metrics_none.md', `${unmarked.join('\n')}\n`);

		const { verification } = requestChange(run);

		assert.deepEqual(launchNamesOf(verification), ['verify_run3_backend']);
	});

	function failChange(run) {
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'FAIL');
		const retry = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 4;\n');
		submit(run, retry, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'FAIL');
		return okNext(run);
	}

	function exhaustDeveloper(run) {
		write(run.root, DELIVER_ANSWER, '- apply the tax\n');
		const launch = launchOf(okNext(run), 'developer');
		submit(run, launch, cycleReport({ status: 'in progress' }));
		okNext(run);
		submit(run, launch, cycleReport({ status: 'in progress' }));
		return okNext(run);
	}

	for (const [block, arrange] of [
		['a stopped', deliveredStopped],
		['an approved', delivered],
	]) {
		for (const [failure, fail] of [
			['its verification fails again', failChange],
			['its developer leaves no report twice', exhaustDeveloper],
		]) {
			test(`should deliver ${block} block as unapproved when a change is requested and ${failure}`, () => {
				const { run } = arrange();

				const result = fail(run);

				assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
				assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved — (verification run|sub-agent failed again)/m);
				submit(run, launchOf(result, 'deliverer'), 'Status: done\n\n## Delivery\n');
				assert.match(okNext(run).stdout, /^Step: done — /m);
			});
		}
	}

	test('should stop with no launch when the deliverer of a failed change leaves no report twice', () => {
		const { run } = deliveredStopped();
		const launch = launchOf(failChange(run), 'deliverer');
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		const results = [okNext(run), okNext(run)];

		for (const result of results) {
			assert.match(result.stdout, /^Step: stopped — sub-agent failed again/m);
			assert.deepEqual(rolesOf(result.stdout), []);
		}
	});

	test('should verify the continued fix round with a run of its own when a change was delivered before it', () => {
		const { run } = deliveredStopped();
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'deliverer'), 'Status: done\n\n## Delivery\n');
		okNext(run);
		write(run.root, FIX_LIST, '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		submit(run, fix, fixReport());

		const continued = okNext(run);
		assert.deepEqual(launchNamesOf(continued), ['verify_run3_backend']);
		verifyReport(run, launchOf(continued, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);

		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 3);
	});

	test('should deliver the stopped block when the review does not converge', () => {
		const { run } = changesRequested();
		write(run.root, '.agent-runs/fixlist_r1.md', OUT_OF_HAND);
		okNext(run);
		writeSummary(run);

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver']);
	});
});

describe('next: the final run line of the result file', () => {
	const NO_KIND = /^Final run: skipped — no test kind declared$/m;
	const UNAFFECTED = /^Final run: skipped — no test kind affected$/m;
	const SKIPPED = /^Final run: skipped — /m;
	const noKinds = onlyUnitKinds;

	function relaunched(run, launch, turn) {
		submit(run, launch, 'Status: done\n\n## Delivery\n');
		write(run.root, answerOfTurn(turn), 'Relaunch\n');
		const result = okNext(run);
		assert.deepEqual(launchNamesOf(result), [`deliver-r${turn + 1}`]);
		return launchOf(result, 'deliverer');
	}

	function deliveringWithFiles() {
		const { run } = reviewed([], { binding: integration });
		writeSummary(run);
		okNext(run);
		write(run.root, '.agent-runs/answer_final.md', `${PRODUCTION}\n`);
		return { run, result: okNext(run) };
	}

	test('should record the final run as skipped when the deliverer is first launched with no file to run', () => {
		const { run } = delivering(reviewed([], { binding: noKinds }));

		assert.match(read(run.root, RESULT_FILE), NO_KIND);
	});

	test('should record the final run as skipped when the deliverer of a block with no file to run is relaunched', () => {
		const { run, launch } = delivering(reviewed([], { binding: noKinds }));

		const second = relaunched(run, launch, 1);
		const afterSecond = read(run.root, RESULT_FILE);
		relaunched(run, second, 2);
		const afterThird = read(run.root, RESULT_FILE);

		assert.match(afterSecond, NO_KIND);
		assert.match(afterThird, NO_KIND);
	});

	test('should record the final run as running when the deliverer is first launched with files to run', () => {
		const { run, result } = deliveringWithFiles();

		assert.deepEqual(rolesOf(result.stdout), ['deliverer', 'verify-runner']);
		assert.match(read(run.root, RESULT_FILE), /^Final run: running — \.agent-runs\/verify_none_final1\.md$/m);
	});

	test('should not record the final run as skipped when the deliverer of a block with files to run is relaunched', () => {
		const { run, result } = deliveringWithFiles();
		submit(run, launchOf(result, 'verify-runner'), 'Status: done\n');

		relaunched(run, launchOf(result, 'deliverer'), 1);

		assert.doesNotMatch(read(run.root, RESULT_FILE), SKIPPED);
	});

	test('should drop the skipped final run when a fix after approval adds a file to run', () => {
		const { run } = reviewed([], { binding: integration });
		writeSummary(run);
		okNext(run);
		write(run.root, '.agent-runs/answer_final.md', 'None\n');
		submit(run, launchOf(okNext(run), 'deliverer'), 'Status: done\n\n## Delivery\n');
		const before = read(run.root, RESULT_FILE);
		const { verification } = requestChange(run, 'apps/api/integration/list.test.ts');
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);

		const result = okNext(run);

		assert.match(before, UNAFFECTED);
		assert.deepEqual(launchNamesOf(result), ['deliver-r2', 'final1']);
		assert.match(read(run.root, RESULT_FILE), /^Final run: running — \.agent-runs\/verify_none_final1\.md$/m);
	});

	test('should keep the skipped final run in the result file when the delivery is done with no answer', () => {
		const { run } = delivered('done', { binding: noKinds });

		assert.match(read(run.root, RESULT_FILE), NO_KIND);
	});

	test('should keep the running final run in the result file when the delivery is done with no answer', () => {
		const { run, result } = deliveringWithFiles();
		submit(run, launchOf(result, 'verify-runner'), 'Status: done\n');
		submit(run, launchOf(result, 'deliverer'), 'Status: done\n\n## Delivery\n');

		okNext(run);

		assert.match(read(run.root, RESULT_FILE), /^Final run: running — \.agent-runs\/verify_none_final1\.md$/m);
	});
});

const LOWER_FILE = 'apps/api/src/orders/lower.ts';

function commitFile(root, path, text, message = path) {
	write(root, path, text);
	git(root, 'add', '--', path);
	git(root, 'commit', '--quiet', '-m', message);
	return git(root, 'rev-parse', 'HEAD');
}

function stack(run, files = {}) {
	git(run.root, 'branch', '--force', 'main', 'HEAD');
	for (const [path, text] of Object.entries({ [LOWER_FILE]: 'export const lower = 1;\n', ...files })) commitFile(run.root, path, text);
	git(run.root, 'branch', 'lower');
	appendMetrics(run, 'base lower');
	return git(run.root, 'rev-parse', 'HEAD');
}

function stackedVerification({ arrange = () => {}, files, ...options } = {}) {
	const run = createRun(options);
	const lower = stack(run, files);
	arrange(run, lower);
	const launch = launchOf(okNext(run), 'developer');
	commitRed(run);
	write(run.root, PRODUCTION, 'export const total = 1;\n');
	submit(run, launch, cycleReport());
	return { run, lower, result: okNext(run) };
}

function stackedReview(options) {
	const { run, lower, result } = stackedVerification(options);
	verifyReport(run, launchOf(result, 'verify-runner'), 'PASS');
	return { run, lower, result: okNext(run) };
}

function stackedApproval(options) {
	const { run, lower, result } = stackedReview(options);
	submit(run, launchOf(result, 'reviewer'), reviewReport());
	okNext(run);
	return { run, lower };
}

const migrations = (binding) => {
	binding.migrations.folder = 'apps/api/migrations/';
};

const LOWER_MIGRATION = { 'apps/api/migrations/0000_lower/up.sql': 'select 0;\n' };

function addRemote(run, ...branches) {
	const remote = createTempDir('af-remote');
	git(remote, 'init', '--quiet', '--bare');
	git(run.root, 'remote', 'add', 'origin', remote);
	git(run.root, 'push', '--quiet', 'origin', ...branches);
	return remote;
}

function advance(run, branch) {
	const sha = git(run.root, 'commit-tree', '-p', branch, '-m', `later ${branch}`, `${branch}^{tree}`);
	git(run.root, 'push', '--quiet', 'origin', `${sha}:refs/heads/${branch}`);
	return sha;
}

const inHead = (root, sha) => spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: root }).status === 0;

describe('a run with a recorded base', () => {
	test('should name the recorded base to the verify-runner', () => {
		const { run, result } = stackedVerification();

		assert.match(launchText(run, result, 'verify-runner'), /^Base branch: lower$/m);
	});

	test('should name the project base when the record has no base line', () => {
		const { run, result } = cycleDone();

		assert.match(launchText(run, result, 'verify-runner'), /^Base branch: main$/m);
	});

	test('should use the last base line of the record', () => {
		const { run, result } = stackedVerification({ arrange: (arranged) => appendMetrics(arranged, 'base main', 'base lower') });

		assert.match(launchText(run, result, 'verify-runner'), /^Base branch: lower$/m);
	});

	test('should diff the review from the local base branch when origin has none', () => {
		const { run, lower, result } = stackedReview();

		assert.match(launchText(run, result, 'reviewer'), new RegExp(`^Diff: git diff ${lower} --stat;`, 'm'));
	});

	test('should diff the review from origin of the base branch when it exists', () => {
		const { run, lower, result } = stackedReview({
			arrange: (arranged, sha) => {
				git(arranged.root, 'update-ref', 'refs/remotes/origin/lower', sha);
				git(arranged.root, 'branch', '--force', 'lower', 'main');
			},
		});

		assert.match(launchText(run, result, 'reviewer'), new RegExp(`^Diff: git diff ${lower} --stat;`, 'm'));
	});

	test('should name the recorded base and list only the changed files of the block in the result file', () => {
		const { run } = stackedReview();
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		writeSummary(run);

		okNext(run);

		const text = read(run.root, RESULT_FILE);
		assert.match(text, /^- \*\*Base\*\*: lower$/m);
		assert.match(text, /total\.ts/);
		assert.doesNotMatch(text, /lower\.ts/);
	});

	for (const [ref, arrange] of [
		['lower', () => {}],
		['origin/lower', (run, sha) => git(run.root, 'update-ref', 'refs/remotes/origin/lower', sha)],
	]) {
		test(`should give the revert-planner ${ref} and only the migrations above it`, () => {
			const { run, lower } = stackedApproval({ binding: migrations, files: LOWER_MIGRATION, arrange });
			write(run.root, 'apps/api/migrations/0001_total/up.sql', 'select 1;\n');
			writeSummary(run);

			const result = okNext(run);

			const text = launchText(run, result, 'revert-planner');
			assert.match(text, new RegExp(`^Base: ${ref} \\(merge-base ${lower}\\)$`, 'm'));
			assert.match(text, /0001_total/);
			assert.doesNotMatch(text, /0000_lower/);
		});
	}

	test('should merge the recorded base before delivery and leave the project base out', () => {
		const { run } = stackedApproval();
		addRemote(run, 'main', 'lower');
		const lower = advance(run, 'lower');
		const main = advance(run, 'main');

		delivering({ run });

		assert.equal(inHead(run.root, lower), true);
		assert.equal(inHead(run.root, main), false);
	});

	test('should merge the local base branch before delivery when origin has none', () => {
		const { run } = stackedApproval();
		addRemote(run, 'main');
		const lower = git(run.root, 'commit-tree', '-p', 'lower', '-m', 'later lower', 'lower^{tree}');
		git(run.root, 'update-ref', 'refs/heads/lower', lower);
		const main = advance(run, 'main');

		delivering({ run });

		assert.equal(inHead(run.root, lower), true);
		assert.equal(inHead(run.root, main), false);
	});

	test('should merge the project base before delivery when the record has no base line', () => {
		const { run } = reviewed([]);
		git(run.root, 'branch', '--force', 'main', 'refs/remotes/origin/main');
		addRemote(run, 'main');
		const main = advance(run, 'main');

		delivering({ run });

		assert.equal(inHead(run.root, main), true);
	});
});

describe('the Next line of a run of an epic', () => {
	const NEXT = /^Next: \/explore-implement FRE-100$/m;
	const NEXT_NO_PR = /^Next: \/explore-implement FRE-100 --no-pr$/m;
	const epic = (run) => appendMetrics(run, 'epic FRE-100');

	test('should print the command that continues the epic only on the done step of a delivered run', () => {
		const { run } = reviewed([]);
		epic(run);
		writeSummary(run);
		const delivery = okNext(run);
		submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');

		const last = okNext(run);

		assert.doesNotMatch(delivery.stdout, /^Next: /m);
		assert.match(last.stdout, /^Step: done — /m);
		assert.match(last.stdout, NEXT);
	});

	test('should print no Next line on the done step when the record has no epic', () => {
		const { result } = delivered('done');

		assert.doesNotMatch(result.stdout, /^Next: /m);
	});

	test('should add --no-pr to the command of a run that presents its result', () => {
		const run = redRun();
		run.flags = ['--no-pr'];
		epic(run);
		const launch = launchOf(okNext(run), 'developer');
		assert.equal(red(run, ...RED_ARGS).code, 0);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, launch, cycleReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);

		const last = okNext(run);

		assert.match(last.stdout, /^Step: done — /m);
		assert.match(last.stdout, NEXT_NO_PR);
	});

	for (const [flags, expected] of [
		[[], NEXT],
		[['--no-pr'], NEXT_NO_PR],
	]) {
		test(`should print the command when the run stops before implementing ${flags.join(' ')}`, () => {
			const run = createRun({ plan: null });
			run.flags = flags;
			epic(run);
			writeSummary(run);

			const last = okNext(run);

			assert.match(last.stdout, /^Step: done — /m);
			assert.match(last.stdout, expected);
		});
	}

	test('should print the command when a run stopped later is presented with --no-pr', () => {
		const { run } = changesRequested();
		epic(run);
		run.flags = ['--no-pr'];
		write(run.root, FIX_LIST, OUT_OF_HAND);
		okNext(run);
		writeSummary(run);

		const last = okNext(run);

		assert.match(last.stdout, /^Step: done — stopped/m);
		assert.match(last.stdout, NEXT_NO_PR);
	});

	test('should print no Next line on the panel verdict and print it on the done step of the same record', () => {
		const { run, base } = panelRun();
		epic(run);
		reportsFor(run, panel(run, 'none', 1, base).stdout);
		const verdict = panel(run, 'none', 1, base);
		writeSummary(run);

		const last = okNext(run);

		assert.match(verdict.stdout, /^Step: verdict — /m);
		assert.doesNotMatch(verdict.stdout, /^Next: /m);
		assert.match(last.stdout, NEXT);
	});
});

const SHARED_FILE = 'apps/api/src/orders/shared.ts';
const UPPER_FILE = 'apps/api/src/orders/upper.ts';
const sharedText = (value) => `export const shared = ${value};\n`;

function stackedBranch({ merge = 'squash', later = false, own = true, before = {}, after = {}, base = 'main', binding } = {}) {
	const run = createRun({ baseFiles: { [SHARED_FILE]: sharedText(0) }, binding });
	const { root } = run;
	git(root, 'branch', '--force', base, 'HEAD');
	git(root, 'checkout', '--quiet', '-b', 'blocker');
	commitFile(root, SHARED_FILE, sharedText(1));
	const branched = commitFile(root, LOWER_FILE, 'export const lower = 1;\n');
	git(root, 'checkout', '--quiet', '-B', 'eval-1');
	if (own) {
		commitFile(root, SHARED_FILE, sharedText(2));
		commitFile(root, UPPER_FILE, 'export const upper = 1;\n');
	}
	const upper = git(root, 'rev-parse', 'HEAD');
	git(root, 'checkout', '--quiet', 'blocker');
	const blocker = later ? commitFile(root, LOWER_FILE, 'export const lower = 2;\n') : branched;
	git(root, 'checkout', '--quiet', base);
	const initial = git(root, 'rev-parse', 'HEAD');
	commitFile(root, 'apps/api/src/orders/earlier.ts', 'export const earlier = 1;\n');
	for (const [path, text] of Object.entries(before)) commitFile(root, path, text);
	const previous = git(root, 'rev-parse', 'HEAD');
	if (merge === 'squash') {
		git(root, 'merge', '--quiet', '--squash', 'blocker');
		git(root, 'commit', '--quiet', '-m', 'squash');
	} else git(root, 'merge', '--quiet', '--no-ff', '-m', 'merge commit', 'blocker');
	const merged = git(root, 'rev-parse', 'HEAD');
	commitFile(root, 'apps/api/src/orders/post.ts', 'export const post = 1;\n');
	for (const [path, text] of Object.entries(after)) commitFile(root, path, text);
	const tip = git(root, 'rev-parse', 'HEAD');
	const remote = addRemote(run, base, 'blocker', 'eval-1');
	git(root, 'reset', '--quiet', '--hard', initial);
	git(root, 'checkout', '--quiet', 'eval-1');
	appendMetrics(run, 'base blocker');
	return { run, remote, upper, blocker, previous, merged, tip };
}

const unstackArgs = (run, blocker, merged) => ['unstack', '--blocker', blocker, '--merged', merged, '--modes', run.modes];

const unstack = ({ run, blocker, merged }) => orchestrate(run, ...unstackArgs(run, blocker, merged));

const mergedParents = (run, from) =>
	git(run.root, 'log', '--first-parent', '--reverse', '--format=%P', `${from}..HEAD`)
		.split('\n')
		.filter((line) => line.includes(' '))
		.map((line) => line.split(' ')[1]);

const baseLines = (run) => metricsOf(run).filter((line) => line.startsWith('base '));

function assertOnlyUpper(scene, base = 'main') {
	const { run, upper, tip } = scene;
	assert.equal(inHead(run.root, tip), true);
	assert.equal(inHead(run.root, upper), true);
	assert.deepEqual(git(run.root, 'diff', '--name-only', `origin/${base}`, 'HEAD').split('\n'), [SHARED_FILE, UPPER_FILE]);
	assert.equal(read(run.root, SHARED_FILE), sharedText(2));
	assert.equal(git(run.root, 'status', '--short'), '');
}

describe('unstack', () => {
	for (const [name, later] of [
		['with an edit on the same line', false],
		['with later commits on the blocker', true],
	]) {
		test(`should leave only the upper change after a squash ${name}`, () => {
			const scene = stackedBranch({ later });

			const result = unstack(scene);

			assert.equal(result.code, 0, result.stderr);
			assertOnlyUpper(scene);
			const expected = [...(later ? [scene.blocker] : []), scene.previous, scene.merged, scene.tip];
			assert.deepEqual(mergedParents(scene.run, scene.upper), expected);
			assert.equal(git(scene.run.root, 'show', `HEAD:${LOWER_FILE}`), `export const lower = ${later ? 2 : 1};`);
			assert.deepEqual(baseLines(scene.run), ['base blocker', 'base main']);
		});
	}

	for (const [name, options] of [
		['a merge commit', { merge: 'commit' }],
		['a squash after later blocker commits', { later: true }],
	]) {
		test(`should write the project base when the branch has no commit of its own after ${name}`, () => {
			const scene = stackedBranch({ own: false, ...options });

			const result = unstack(scene);

			assert.equal(result.code, 0, result.stderr);
			assert.match(result.stdout, /^Step: unstacked — /m);
			assert.equal(inHead(scene.run.root, scene.tip), true);
			assert.equal(git(scene.run.root, 'diff', '--name-only', 'origin/main', 'HEAD'), '');
			assert.equal(git(scene.run.root, 'status', '--short'), '');
			assert.deepEqual(baseLines(scene.run), ['base blocker', 'base main']);
		});
	}

	test('should obtain a blocker head that only the remote holds', () => {
		const scene = stackedBranch();
		const clone = createTempDir('af-clone');
		git(clone, 'clone', '--quiet', '--branch', 'blocker', scene.remote, '.');
		git(clone, 'config', 'user.email', 'test@example.com');
		git(clone, 'config', 'user.name', 'Test');
		git(clone, 'config', 'commit.gpgsign', 'false');
		const blocker = commitFile(clone, 'apps/api/src/orders/remote.ts', 'export const remote = 1;\n');
		git(clone, 'push', '--quiet', 'origin', 'blocker');

		const result = unstack({ ...scene, blocker });

		assert.equal(result.code, 0, result.stderr);
		assert.equal(inHead(scene.run.root, blocker), true);
	});

	test('should only merge the project base after a merge commit', () => {
		const scene = stackedBranch({ merge: 'commit' });

		const result = unstack(scene);

		assert.equal(result.code, 0, result.stderr);
		assertOnlyUpper(scene);
		assert.deepEqual(mergedParents(scene.run, scene.upper), [scene.tip]);
		assert.deepEqual(baseLines(scene.run), ['base blocker', 'base main']);
	});

	test('should sync against the base branch of the binding', () => {
		const scene = stackedBranch({
			base: 'trunk',
			binding: (binding) => {
				binding.ci.base_branch = 'trunk';
			},
		});

		const result = unstack(scene);

		assert.equal(result.code, 0, result.stderr);
		assertOnlyUpper(scene, 'trunk');
		assert.equal(baseLines(scene.run).at(-1), 'base trunk');
	});

	test('should print a last step with no push when it succeeds', () => {
		const scene = stackedBranch();
		appendMetrics(scene.run, 'epic FRE-100');
		const pushed = git(scene.remote, 'rev-parse', 'eval-1');

		const result = unstack(scene);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: /m);
		assert.doesNotMatch(result.stdout, /^Then: /m);
		assert.doesNotMatch(result.stdout, /^Next: /m);
		assert.doesNotMatch(result.stdout, /git push/);
		assert.equal(git(scene.remote, 'rev-parse', 'eval-1'), pushed);
	});

	test('should halt as base-merge with the conflicted paths and the same command, and leave the base unwritten', () => {
		const scene = stackedBranch({ after: { [UPPER_FILE]: 'export const upper = 9;\n' } });

		const result = unstack(scene);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: base-merge — /m);
		assert.match(result.stdout, new RegExp(`^${UPPER_FILE}$`, 'm'));
		const command = unstackArgs(scene.run, scene.blocker, scene.merged).join(' ');
		assert.ok(result.stdout.split('\n').includes(`Then: node .agent-factory/bin/orchestrate.mjs ${command}`), result.stdout);
		assert.deepEqual(baseLines(scene.run), ['base blocker']);
	});

	test('should skip the merges already in HEAD and finish when it runs again after the conflict is committed', () => {
		const scene = stackedBranch({ before: { [UPPER_FILE]: 'export const upper = 9;\n' } });
		const halted = unstack(scene);
		assert.match(halted.stdout, /^Step: base-merge — /m, halted.all);
		write(scene.run.root, UPPER_FILE, 'export const upper = 1;\n');
		git(scene.run.root, 'add', '--', UPPER_FILE);
		git(scene.run.root, 'commit', '--quiet', '--no-edit');

		const result = unstack(scene);

		assert.equal(result.code, 0, result.stderr);
		assert.doesNotMatch(result.stdout, /^Step: base-merge/m);
		assertOnlyUpper(scene);
		assert.deepEqual(mergedParents(scene.run, scene.upper), [scene.previous, scene.merged, scene.tip]);
		assert.deepEqual(baseLines(scene.run), ['base blocker', 'base main']);
	});

	function assertRefused(scene, argv, reason) {
		const head = git(scene.run.root, 'rev-parse', 'HEAD');
		const record = read(scene.run.root, '.agent-runs/metrics_none.md');

		const result = orchestrate(scene.run, ...argv);

		assert.equal(result.code, 1, result.all);
		assert.doesNotMatch(result.stderr, /not implemented/);
		assert.match(result.stderr, reason);
		assert.equal(git(scene.run.root, 'rev-parse', 'HEAD'), head);
		assert.equal(read(scene.run.root, '.agent-runs/metrics_none.md'), record);
	}

	test('should refuse a merged commit that is not in the project base', () => {
		const scene = stackedBranch({ later: true });

		assertRefused(scene, unstackArgs(scene.run, scene.blocker, scene.blocker), new RegExp(scene.blocker.slice(0, 7)));
	});

	for (const name of ['--blocker', '--merged', '--modes']) {
		test(`should refuse when ${name} is missing`, () => {
			const scene = stackedBranch();
			const argv = unstackArgs(scene.run, scene.blocker, scene.merged);
			argv.splice(argv.indexOf(name), 2);

			assertRefused(scene, argv, new RegExp(name));
		});
	}

	test('should refuse when there is no run record', () => {
		const scene = stackedBranch();
		rmSync(join(scene.run.root, '.agent-runs', 'metrics_none.md'));

		assertRefused(scene, unstackArgs(scene.run, scene.blocker, scene.merged), /metrics_none|run record/);
	});

	test('should refuse when the run record belongs to another branch', () => {
		const scene = stackedBranch();
		git(scene.run.root, 'checkout', '--quiet', '-b', 'other');

		assertRefused(scene, unstackArgs(scene.run, scene.blocker, scene.merged), /branch eval-1/);
	});
});

const MOBILE_TEST = 'apps/mobile/src/total.test.ts';
const WEB_TEST = 'apps/web/src/total.test.ts';
const CONSUMER_TEST = `import { total } from '../../api/src/orders/total';\n\nexport const seen = total;\n`;
const BACKEND_PASS = [['PASS', 'pnpm test']];
const mobileRun = (file = MOBILE_TEST) => `pnpm --filter mobile exec vitest run ${file}`;

const answerTests = (run, ...files) => write(run.root, ANSWER_BLAST, `## Tests\n\n${files.map((file) => `- ${file}`).join('\n')}\n`);

const launchNamed = (result, name) => {
	const launch = launchesOf(result.stdout).find((entry) => entry.name === name);
	assert.ok(launch, `no launch ${name}: ${result.all}`);
	return launch;
};

const textOf = (run, result, name) => read(run.root, launchNamed(result, name).file);

function runnerReport(run, launch, commands) {
	const rows = commands.map(([outcome, command]) => `| \`${command}\` | ${outcome} | see below |`);
	submit(run, launch, `Status: done\n\n### Commands\n| Command | Result | Output tail |\n|---|---|---|\n${rows.join('\n')}\n`);
	const tree = worktreeTree(run);
	if (commands.length > 0) appendMetrics(run, ...commands.map(([outcome, command]) => `verify gate ${outcome} ${tree} ${command}`));
}

function runnerReports(run, result, byName) {
	for (const [name, commands] of Object.entries(byName)) runnerReport(run, launchNamed(result, name), commands);
}

function listedRun({ files = [MOBILE_TEST], baseFiles = {}, ...options } = {}) {
	const listed = Object.fromEntries(files.map((file) => [file, 'export const seen = 1;\n']));
	const { run } = cycleDone({ manualBlast: true, baseFiles: { ...listed, ...OUTSIDE_CONSUMER, ...baseFiles }, ...options });
	answerTests(run, ...files);
	return { run, result: okNext(run) };
}

const COVERED = { verify_run1_backend: BACKEND_PASS, verify_run1_mobile: [['PASS', mobileRun()]] };

function deleteInFix(run, result, file) {
	const fix = launchOf(result, 'developer');
	rmSync(join(run.root, file));
	submit(run, fix, fixReport().replace('- Modified: ', `- Deleted: ${file}\n- Modified: `));
}

describe('next: the affected tests of the blast radius', () => {
	const refusals = [
		['has no Tests section', '## Notes\n', /## Tests/],
		['says None with no reason', '## Tests\n\nNone\n', /reason/i],
		['lists a file that does not exist', '## Tests\n\n- apps/web/src/gone.test.ts\n', /apps\/web\/src\/gone\.test\.ts/],
		['lists a file outside every unit glob', `## Tests\n\n- ${EXISTING}\n`, /legacy\.ts/],
	];
	for (const [name, answer, cause] of refusals) {
		test(`should refuse and launch nothing when the blast answer ${name}`, () => {
			const { run } = cycleDone({ manualBlast: true, baseFiles: OUTSIDE_CONSUMER });
			write(run.root, ANSWER_BLAST, answer);

			const result = next(run);

			assert.equal(result.code, 1, result.stdout);
			assert.match(result.stderr, cause);
			assert.match(result.stderr, /answer_blast\.md/);
			assert.deepEqual(launchesRecorded(run, /^launch verify_run/), []);
		});
	}

	test('should add the test files among the consumers of the changed code to the listed tests', () => {
		const consumer = 'apps/api/src/orders/invoice.test.ts';

		const { run } = cycleDone({ baseFiles: { [consumer]: "import { total } from './total';\n\nexport const seen = total;\n" } });

		assert.match(read(run.root, '.agent-runs/blast_tests.md'), /apps\/api\/src\/orders\/invoice\.test\.ts/);
	});

	const kindFiles = [
		['that the unit globs also match', 'apps/mobile/src/total.evidence.test.ts'],
		['that only the globs of the kind match', 'apps/mobile/src/total.e2e.ts'],
	];
	const withMobileKind = (binding) =>
		binding.environments
			.find((environment) => environment.id === 'mobile')
			.tests.push({
				id: 'ui-evidence',
				files: ['apps/mobile/src/**/*.evidence.test.ts', 'apps/mobile/src/**/*.e2e.ts'],
				skill: 'ui-evidence',
				run_file: 'pnpm --filter mobile exec playwright test <file>…',
				captures: false,
				in_session: false,
			});

	for (const [name, file] of kindFiles) {
		test(`should neither list nor halt for a consumer of a test kind ${name}`, () => {
			const { run, result } = cycleDone({ manualBlast: true, binding: withMobileKind, baseFiles: { [file]: CONSUMER_TEST } });

			assert.equal(read(run.root, '.agent-runs/blast_tests.md'), '');
			assert.deepEqual(launchNamesOf(result), ['verify_run1_backend']);
		});

		test(`should refuse a file of a test kind ${name} in the Tests section of the blast answer`, () => {
			const { run } = cycleDone({
				manualBlast: true,
				binding: withMobileKind,
				baseFiles: { ...OUTSIDE_CONSUMER, [file]: CONSUMER_TEST },
			});
			answerTests(run, file);

			const result = next(run);

			assert.equal(result.code, 1, result.stdout);
			assert.ok(result.stderr.includes(file), result.stderr);
			assert.deepEqual(launchesRecorded(run, /^launch verify_run/), []);
		});
	}

	test('should leave out and not refuse a consumer test of the engine list that does not exist', () => {
		const { run } = cycleDone({ manualBlast: true, baseFiles: OUTSIDE_CONSUMER });
		write(run.root, ANSWER_BLAST, NO_AFFECTED_TEST);
		write(run.root, '.agent-runs/blast_tests.md', 'apps/mobile/src/gone.test.ts\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['verify_run1_backend']);
	});

	test('should verify the environment of a listed test outside the plan and name no digest that does not exist', () => {
		const { run, result } = listedRun();

		assert.deepEqual(launchNamesOf(result), ['verify_run1_backend', 'verify_run1_mobile']);
		assert.match(textOf(run, result, 'verify_run1_backend'), /^Digest: \.agent-runs\/digest_none_backend\.md$/m);
		assert.doesNotMatch(textOf(run, result, 'verify_run1_mobile'), /^Digest:/m);
	});

	test('should carry the affected test files only to an environment without a whole unit run', () => {
		const { run, result } = listedRun({ files: [MOBILE_TEST, WEB_TEST] });

		assert.match(textOf(run, result, 'verify_run1_mobile'), /^Affected test files:\n- apps\/mobile\/src\/total\.test\.ts$/m);
		assert.doesNotMatch(textOf(run, result, 'verify_run1_web'), /Affected test files/);
		assert.doesNotMatch(textOf(run, result, 'verify_run1_backend'), /Affected test files/);
	});

	test('should approve in round 1 with no fix when every listed test was run', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, COVERED);
		const review = okNext(run);
		submit(run, launchOf(review, 'reviewer'), reviewReport());
		writeSummary(run);

		const delivery = okNext(run);

		assert.deepEqual(launchNamesOf(delivery), ['deliver']);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
		assert.ok(metricsOf(run).includes('accept tests_run1_ok'), metricsOf(run).join('\n'));
		assert.match(read(run.root, RESULT_FILE), /^Verdict: APPROVED$/m);
	});

	test('should verify the environment of a listed test in a fix round', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, COVERED);
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport([finding('CRITICAL')]));
		const verifier = launchOf(okNext(run), 'finding-verifier');
		submit(run, verifier, 'Status: done\n\n```json verdicts\n[{"id":"F1","verdict":"CONFIRMED","reason":"reproduced"}]\n```\n');
		okNext(run);
		write(run.root, '.agent-runs/fixlist_r1.md', '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());

		const verification = okNext(run);

		assert.deepEqual(launchNamesOf(verification), ['verify_run2_backend', 'verify_run2_mobile']);
	});

	test('should verify the environment of a listed test in the end run', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, COVERED);
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);

		const check = okNext(run);

		assert.deepEqual(launchNamesOf(check), ['verify_run2_backend', 'verify_run2_mobile']);
	});

	test('should record no end approved while an end run leaves a listed test unrun and add nothing when next is repeated', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, COVERED);
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);
		const uncovered = { verify_run2_backend: BACKEND_PASS, verify_run2_mobile: [] };
		runnerReports(run, okNext(run), uncovered);

		const again = okNext(run);

		assert.deepEqual(launchNamesOf(again), ['verify_run3_backend', 'verify_run3_mobile']);
		assert.equal(metricsOf(run).includes('end approved'), false, metricsOf(run).join('\n'));
		runnerReports(run, again, { verify_run3_backend: BACKEND_PASS, verify_run3_mobile: [] });
		next(run);
		const record = metricsOf(run);
		next(run);
		assert.deepEqual(metricsOf(run), record);
		assert.equal(record.filter((line) => line === 'end early').length, 1, record.join('\n'));
		assert.equal(record.includes('end approved'), false, record.join('\n'));
	});

	for (const [name, commands] of [
		['nothing names it', []],
		['only a lint command names it', [['PASS', `pnpm biome lint ${MOBILE_TEST}`]]],
	]) {
		test(`should run again with no developer and stop the second time when a listed test is not run because ${name}`, () => {
			const { run, result } = listedRun();
			runnerReports(run, result, { verify_run1_backend: BACKEND_PASS, verify_run1_mobile: commands });

			const again = okNext(run);
			const repeated = okNext(run);
			assert.deepEqual(launchNamesOf(again), ['verify_run2_backend', 'verify_run2_mobile']);
			assert.deepEqual(launchNamesOf(repeated), ['verify_run2_backend', 'verify_run2_mobile']);
			assert.equal(metricsOf(run).filter((line) => line === 'accept tests_run1_missing').length, 1);
			assert.ok(metricsOf(run).includes('verificationFailures 1'), metricsOf(run).join('\n'));
			runnerReports(run, again, { verify_run2_backend: BACKEND_PASS, verify_run2_mobile: commands });
			const stopped = next(run);

			assert.match(stopped.all, /FRAGMENT verify-fail/);
			assert.deepEqual(rolesOf(stopped.stdout), []);
		});
	}

	test('should keep a covered run covered when the tree changes afterwards', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, COVERED);
		okNext(run);
		write(run.root, PRODUCTION, 'export const total = 5;\n');

		const replay = okNext(run);

		assert.deepEqual(rolesOf(replay.stdout), ['reviewer']);
		assert.equal(metricsOf(run).filter((line) => line === 'accept tests_run1_ok').length, 1, metricsOf(run).join('\n'));
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
	});

	test('should count the harness test of another environment as the run of a listed harness test', () => {
		const harnessTest = 'harness/total.test.mjs';
		const envs = ['backend', 'harness'];
		const run = createRun({
			plan: planOf({ envs: envs.map((env) => backendEntry({ env, exempt: true, red: [] })) }),
			environments: envs,
			manualBlast: true,
			baseFiles: { [harnessTest]: 'export const seen = 1;\n', ...OUTSIDE_CONSUMER },
			binding: (binding) => {
				binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
				Object.assign(binding.tests.verification, { harness: 'zz-build && pnpm test', harness_test: 'pnpm test' });
			},
		});
		for (const [index, launch] of launchesOf(okNext(run).stdout).entries()) {
			const file = index === 1 ? 'harness/notes.md' : PRODUCTION;
			write(run.root, file, 'export const total = 1;\n');
			submit(run, launch, cycleReport({ created: [file] }));
		}
		okNext(run);
		answerTests(run, harnessTest);
		const result = okNext(run);
		runnerReports(run, result, { verify_run1_backend: BACKEND_PASS, verify_run1_harness: [['PASS', 'zz-build']] });

		okNext(run);

		assert.ok(metricsOf(run).includes('accept tests_run1_ok'), metricsOf(run).join('\n'));
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
	});

	test('should no longer list a consumer test of the engine list that a fix deletes', () => {
		const { run } = cycleDone({ manualBlast: true, baseFiles: { [MOBILE_TEST]: CONSUMER_TEST } });
		write(run.root, ANSWER_BLAST, NO_AFFECTED_TEST);
		const result = okNext(run);
		assert.match(textOf(run, result, 'verify_run1_mobile'), /apps\/mobile\/src\/total\.test\.ts/);
		runnerReports(run, result, { verify_run1_backend: [['FAIL', 'pnpm test']], verify_run1_mobile: [['PASS', mobileRun()]] });
		deleteInFix(run, okNext(run), MOBILE_TEST);

		const second = okNext(run);

		assert.deepEqual(launchNamesOf(second), ['verify_run2_backend']);
	});

	test('should refuse a file of the Tests section that a fix deletes', () => {
		const { run, result } = listedRun();
		runnerReports(run, result, { verify_run1_backend: [['FAIL', 'pnpm test']], verify_run1_mobile: [['PASS', mobileRun()]] });
		deleteInFix(run, okNext(run), MOBILE_TEST);

		const refused = next(run);

		assert.equal(refused.code, 1, refused.stdout);
		assert.match(refused.stderr, /apps\/mobile\/src\/total\.test\.ts/);
	});

	test('should give a failure outside the plan to the planned developer and run that environment again', () => {
		const { run, result } = listedRun({ files: [WEB_TEST] });
		runnerReports(run, result, { verify_run1_backend: BACKEND_PASS, verify_run1_web: [['FAIL', 'pnpm test']] });

		const retry = okNext(run);
		const fix = launchOf(retry, 'developer');
		const text = read(run.root, fix.file);
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());
		const second = okNext(run);

		assert.equal(fix.name, 'fix-tests1');
		assert.match(text, /^Digest: \.agent-runs\/digest_none_backend\.md$/m);
		assert.match(text, /verify_none_run1_web\.md/);
		assert.deepEqual(launchNamesOf(second), ['verify_run2_backend', 'verify_run2_web']);
	});

	test('should leave the environments of the final run of the test kinds as the plan and the files give them', () => {
		const file = 'apps/api/integration/list.test.ts';
		const { run, result } = listedRun({
			binding: integration,
			created: [file],
			arrange: (run) => write(run.root, file, 'export const value = 1;\n'),
		});
		runnerReports(run, result, COVERED);
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		writeSummary(run);
		write(run.root, '.agent-runs/answer_final.md', 'None\n');

		const delivery = okNext(run);

		assert.match(textOf(run, delivery, 'final1'), /^Environments: backend$/m);
	});
});

const unapprovedReason = /^Verdict: unapproved — end approved needs a verified green: .+$/m;

function endRunStarted() {
	const { run } = reviewed([]);
	appendMetrics(run, `verify gate FAIL ${worktreeTree(run)} pnpm tset`);
	writeSummary(run);
	const check = okNext(run);
	assert.deepEqual(launchNamesOf(check), ['verify_run2_backend']);
	return { run, launch: launchOf(check, 'verify-runner') };
}

const passWithoutGateLine = (run, launch) =>
	submit(run, launch, 'Status: done\n\n### Commands\n| Command | Result | Output tail |\n|---|---|---|\n| `pnpm test` | PASS | see below |\n');

function passWithRedCommand(run, launch) {
	verifyReport(run, launch, 'PASS');
	appendMetrics(run, `verify gate FAIL ${worktreeTree(run)} pnpm lint`);
}

function stoppedAfterEndRun(pass = passWithRedCommand) {
	const { run, launch } = endRunStarted();
	pass(run, launch);
	return { run, result: okNext(run) };
}

const verdictLine = (run) => read(run.root, RESULT_FILE).match(/^Verdict: .*$/m)?.[0];

function deliveredAfterStop() {
	const { run, result } = stoppedAfterEndRun();
	submit(run, launchOf(result, 'deliverer'), 'Status: done\n\n## Delivery\n');
	okNext(run);
	return { run, verdict: verdictLine(run) };
}

const assertNoNewEndRun = (run) => assert.equal(metricsOf(run).includes('accept end_run3'), false, metricsOf(run).join('\n'));

describe('next: a record that stays red after the end run', () => {
	test('should approve when a passing end run follows a stale FAIL', () => {
		const { run, launch } = endRunStarted();
		verifyReport(run, launch, 'PASS');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver']);
		assertApprovedResult(run);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
	});

	test('should still block when the end run really fails', () => {
		const { run, launch } = endRunStarted();
		verifyReport(run, launch, 'FAIL');

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), ['developer']);
	});

	for (const [name, pass, reason] of [
		['a command of the record is still red', passWithRedCommand, /pnpm lint/],
		['the record holds no gate line', passWithoutGateLine, /no gate verification ran/],
	]) {
		test(`should deliver the block unapproved with the reason when the end run passed and ${name}`, () => {
			const { run, result } = stoppedAfterEndRun(pass);
			const repeated = okNext(run);

			assert.deepEqual(launchNamesOf(result), ['deliver']);
			assert.equal(repeated.stdout, result.stdout);
			assert.match(read(run.root, RESULT_FILE), unapprovedReason);
			assert.match(verdictLine(run), reason);
			assert.equal(launchesRecorded(run, /^end /).at(-1), 'end early');
			assert.equal(metricsOf(run).filter((line) => line === 'accept end_stopped1').length, 1, metricsOf(run).join('\n'));
			assert.match(read(run.root, '.agent-runs/end_stopped.md'), reason);
			assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
		});
	}

	test('should fix a handback list and deliver again unapproved with the same reason and no panel round', () => {
		const { run, verdict } = deliveredAfterStop();
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

		const result = okNext(run);
		const repeated = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.deepEqual(launchNamesOf(repeated), ['deliver-r2']);
		assert.equal(verdictLine(run), verdict);
		assert.match(verdict, /unapproved/);
		assertNoNewEndRun(run);
	});

	test('should relaunch the deliverer unapproved with the same reason when the answer is Relaunch', () => {
		const { run, verdict } = deliveredAfterStop();
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.equal(verdictLine(run), verdict);
		assert.match(verdict, /unapproved/);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
	});

	test('should stay unapproved with the same reason when the base is merged after the stopped delivery', () => {
		const { run, verdict } = deliveredAfterStop();
		commitFile(run.root, 'apps/api/src/orders/base.ts', 'export const base = 1;\n');

		const result = okNext(run);

		assert.match(result.stdout, /^Step: done — /m);
		assert.equal(verdictLine(run), verdict);
		assert.match(verdict, /unapproved/);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 2);
	});
});

const distBuild = (command) => (binding) => {
	binding.tests.verification.dist_build = command;
};

const distLines = (run) => read(run.root, '.agent-runs/dist.log').split('\n').filter(Boolean);

describe('next: dist_build before a verification', () => {
	test('should build once before the runners of each verification run across replays', () => {
		const { run, result } = cycleDone({ binding: distBuild('echo built >> .agent-runs/dist.log') });
		okNext(run);
		assert.deepEqual(distLines(run), ['built']);
		verifyReport(run, launchOf(result, 'verify-runner'), 'FAIL');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());

		okNext(run);
		okNext(run);

		assert.deepEqual(distLines(run), ['built', 'built']);
	});

	test('should stop with the command and its output, launch no runner and end early when dist_build fails', () => {
		const command = 'echo boom-output; echo ran >> .agent-runs/dist.log; exit 3';
		const { run, result } = cycleDone({ binding: distBuild(command) });

		assert.ok(result.all.includes(command), result.all);
		assert.match(result.stdout, /^boom-output$/m);
		assert.deepEqual(launchesRecorded(run, /^launch verify_run/), []);
		writeSummary(run);
		okNext(run);
		okNext(run);
		assert.equal(launchesRecorded(run, /^end /).at(-1), 'end early');
		assert.deepEqual(launchesRecorded(run, /^launch verify_run/), []);
		assert.deepEqual(distLines(run), ['ran']);
	});

	test('should build nothing when no dist_build is declared', () => {
		const { run } = cycleDone();

		assert.equal(
			metricsOf(run).some((line) => line.startsWith('accept dist_build')),
			false,
		);
	});
});

const sharedLine = (text) => text.split('\n').filter((line) => line.includes('same time in this worktree'));

describe('next: developers of several environments at once', () => {
	const together = () => {
		const run = createRun({ plan: planOf({ envs: [backendEntry(), webEntry()] }), environments: ['backend', 'web'] });
		return { run, result: okNext(run) };
	};

	test('should name the other environment and its paths in each launch of a turn', () => {
		const { run, result } = together();

		const [backend, web] = launchesOf(result.stdout).map((launch) => sharedLine(read(run.root, launch.file)));

		assert.equal(backend.length, 1);
		assert.equal(web.length, 1);
		assert.match(backend[0], /web \(apps\/web\/\)/);
		assert.doesNotMatch(backend[0], /apps\/api/);
		assert.match(web[0], /backend \(apps\/api\/\)/);
		assert.match(web[0], /never create or edit a file that belongs to one of those environments/);
		assert.match(web[0], /report `blocked` naming the file/);
	});

	test('should give each file to the narrowest path in both launches when one environment is the repository root', () => {
		const rootBackend = (binding) => {
			binding.environments.find((entry) => entry.id === 'backend').paths = ['./'];
		};
		const run = createRun({
			plan: planOf({ envs: [backendEntry(), webEntry()] }),
			binding: rootBackend,
			environments: ['backend', 'web'],
		});

		const [backend, web] = launchesOf(okNext(run).stdout).map((launch) => sharedLine(read(run.root, launch.file)));

		assert.match(backend[0], /^Developers of web \(apps\/web\/\) work/);
		assert.match(web[0], /^Developers of backend \(\.\/\) work/);
		for (const line of [backend[0], web[0]]) {
			assert.match(line, /a file belongs to the environment whose path is the narrowest that contains it/);
			assert.match(line, /never create or edit a file that belongs to one of those environments/);
			assert.doesNotMatch(line, /outside your own paths/);
		}
	});

	test('should keep the line when one developer of the turn is relaunched', () => {
		const { run, result } = together();
		const [backend, web] = launchesOf(result.stdout);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		rmSync(join(run.root, web.file));

		const again = okNext(run);

		assert.deepEqual(launchNamesOf(again), [web.name]);
		assert.equal(sharedLine(read(run.root, web.file)).length, 1);
	});

	test('should carry the line in a fix round of several environments', () => {
		const findings = [
			finding('CRITICAL'),
			finding('CRITICAL', { file: WEB_FILE, evidence: 'the web total has no currency', claim: 'the web page shows the total without its currency' }),
		];
		const run = createRun({ plan: planOf({ envs: [backendEntry(), webEntry()] }), environments: ['backend', 'web'] });
		const [backend, web] = launchesOf(okNext(run).stdout);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		write(run.root, WEB_FILE, 'export const total = 1;\n');
		submit(run, backend, cycleReport());
		submit(run, web, cycleReport({ created: [WEB_FILE] }));
		const verification = okNext(run);
		const byName = Object.fromEntries(launchNamesOf(verification).map((name) => [name, BACKEND_PASS]));
		runnerReports(run, verification, byName);
		const review = okNext(run);
		for (const [index, launch] of launchesOf(review.stdout).entries()) submit(run, launch, reviewReport([findings[index]]));

		const verifier = okNext(run);
		const verdicts = '[{"id":"F1","verdict":"CONFIRMED","reason":"r"},{"id":"F2","verdict":"CONFIRMED","reason":"r"}]';
		for (const launch of launchesOf(verifier.stdout)) submit(run, launch, `Status: done\n\n\`\`\`json verdicts\n${verdicts}\n\`\`\`\n`);
		okNext(run);
		write(run.root, '.agent-runs/fixlist_r1.md', '- F1 apply the tax\n- F2 apply the tax\n');

		const fix = okNext(run);

		const launches = launchesOf(fix.stdout);
		assert.equal(launches.length, 2, fix.all);
		for (const launch of launches) assert.equal(sharedLine(read(run.root, launch.file)).length, 1, launch.name);
	});

	test('should carry no line when a turn holds one environment', () => {
		const { run, launch } = startCycle();

		assert.deepEqual(sharedLine(read(run.root, launch.file)), []);
	});
});

const PROTECTED = 'apps/api/src/orders/rule.test.ts';
const PROTECTED_LOCK = '.agent-runs/red-lock_protected_tests.md';

const protectedEntry = (files = [PROTECTED]) => backendEntry({ protectedTests: files });

const protectedRun = (options = {}) =>
	createRun({ plan: planOf({ envs: [protectedEntry()] }), baseFiles: { [PROTECTED]: 'export const rule = 1;\n' }, ...options });

const lockedTests = (run) => read(run.root, PROTECTED_LOCK).split('\n').filter(Boolean);

function protectedApproved(options) {
	const run = protectedRun(options);
	const launch = launchOf(okNext(run), 'developer');
	commitRed(run);
	write(run.root, PRODUCTION, 'export const total = 1;\n');
	submit(run, launch, cycleReport());
	const verification = okNext(run);
	verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
	const review = okNext(run);
	submit(run, launchOf(review, 'reviewer'), reviewReport());
	writeSummary(run);
	return run;
}

describe('next: protected tests', () => {
	for (const [name, files, cause] of [
		['is not a list', PROTECTED, /protectedTests/],
		['names a file that does not exist', ['apps/api/src/orders/gone.test.ts'], /gone\.test\.ts/],
		['names a file outside every unit glob', [EXISTING], /legacy\.ts/],
		['names a file outside the repository', ['../rule.test.ts'], /rule\.test\.ts/],
	]) {
		test(`should refuse the plan and launch nothing when protectedTests ${name}`, () => {
			const run = protectedRun({ plan: planOf({ envs: [protectedEntry(files)] }) });

			const result = next(run);

			assert.equal(result.code, 1, result.stdout);
			assert.match(result.stderr, cause);
			assert.match(result.stderr, /protectedTests/);
			assert.deepEqual(launchesRecorded(run, /^launch /), []);
		});
	}

	test('should refuse the plan and launch nothing when protectedTests names a file of a test kind', () => {
		const kindFile = 'apps/api/src/orders/rule.evidence.test.ts';
		const run = protectedRun({
			plan: planOf({ envs: [protectedEntry([kindFile])] }),
			baseFiles: { [kindFile]: 'export const rule = 1;\n' },
			binding: (binding) =>
				binding.environments
					.find((environment) => environment.id === 'backend')
					.tests.push({
						id: 'ui-evidence',
						files: ['apps/api/src/**/*.evidence.test.ts'],
						skill: 'ui-evidence',
						run_file: 'pnpm exec playwright test <file>…',
						captures: false,
						in_session: false,
					}),
		});

		const result = next(run);

		assert.equal(result.code, 1, result.stdout);
		assert.match(result.stderr, /rule\.evidence\.test\.ts is a file of a test kind/);
		assert.deepEqual(launchesRecorded(run, /^launch /), []);
	});

	test('should lock the protected files from the first developer launch and across a replay', () => {
		const run = protectedRun();

		okNext(run);
		assert.deepEqual(lockedTests(run), [PROTECTED]);
		okNext(run);

		assert.deepEqual(lockedTests(run), [PROTECTED]);
	});

	test('should keep the lock through an upheld dispute, the accepted cycle and a fix', () => {
		const run = protectedRun();
		const launch = launchOf(okNext(run), 'developer');
		commitRed(run, [RED_FILE, OTHER_RED_FILE]);
		submit(run, launch, cycleReport({ status: 'blocked', disputed: `Disputed test: ${RED_FILE} › x — y` }));
		okNext(run);
		write(run.root, `.agent-runs/answer_${launch.name}.md`, `Upheld: ${RED_FILE}\nUpheld: ${PROTECTED}\n`);
		const relaunched = launchOf(okNext(run), 'developer');
		assert.deepEqual(lockedTests(run), [PROTECTED]);
		write(run.root, PRODUCTION, 'export const total = 1;\n');
		submit(run, relaunched, cycleReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'FAIL');

		const retry = okNext(run);

		assert.deepEqual(rolesOf(retry.stdout), ['developer']);
		assert.deepEqual(lockedTests(run), [PROTECTED]);
	});

	test('should remove the lock at the last step and write it again when a change after approval continues the run', () => {
		const run = protectedApproved();
		const delivery = okNext(run);
		assert.deepEqual(lockedTests(run), [PROTECTED]);
		submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');

		const last = okNext(run);
		assert.match(last.stdout, /^Step: done — /m);
		assert.equal(existsSync(join(run.root, PROTECTED_LOCK)), false);
		write(run.root, DELIVER_ANSWER, '- apply the tax\n');
		const change = okNext(run);

		assert.deepEqual(rolesOf(change.stdout), ['developer']);
		assert.deepEqual(lockedTests(run), [PROTECTED]);
	});

	test('should remove the lock when the run ends with no pull request', () => {
		const run = protectedApproved();
		run.flags = ['--no-pr'];

		const last = okNext(run);

		assert.match(last.stdout, /^Step: done — /m);
		assert.equal(existsSync(join(run.root, PROTECTED_LOCK)), false);
	});

	test('should remove the lock when the run stops because the deliverer leaves no report twice', () => {
		const { run } = changesRequested({
			plan: planOf({ envs: [protectedEntry()] }),
			baseFiles: { [PROTECTED]: 'export const rule = 1;\n' },
		});
		write(run.root, FIX_LIST, OUT_OF_HAND);
		okNext(run);
		const { launch } = delivering({ run });
		assert.deepEqual(lockedTests(run), [PROTECTED]);
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		for (const result of [okNext(run), okNext(run)]) {
			assert.match(result.stdout, /^Step: stopped — sub-agent failed again/m);
			assert.equal(existsSync(join(run.root, PROTECTED_LOCK)), false);
		}
	});

	test('should remove the lock another run left when the plan protects nothing', () => {
		const run = createRun();
		write(run.root, PROTECTED_LOCK, `${RED_FILE}\n`);

		okNext(run);

		assert.equal(existsSync(join(run.root, PROTECTED_LOCK)), false);
	});
});

describe('next: the captures of a delivery', () => {
	const CAPTURE_TEST = 'apps/api/evidence/total.test.ts';
	const IGNORED = 'apps/api/ui-evidence/EVAL-1/01-total.png';
	const OTHER_ISSUE = 'apps/api/ui-evidence/EVAL-2/01-total.png';
	const TRACKED = 'apps/api/ui-evidence/EVAL-1/00-kept.png';
	const UNIGNORED = 'shots/ui-evidence/EVAL-1/02-loose.png';

	const evidenceKind = (binding) => {
		binding.environments
			.find((entry) => entry.id === 'backend')
			.tests.push({
				id: 'evidence',
				files: ['apps/api/evidence/**/*.test.ts'],
				skill: 'api-handlers',
				run_file: 'pnpm playwright test <file>',
				captures: true,
				in_session: true,
			});
	};
	const captures = (binding) => {
		onlyUnitKinds(binding);
		evidenceKind(binding);
	};
	const capturesAndSessionless = (binding) => {
		integration(binding);
		evidenceKind(binding);
	};
	const unpublished = (binding) => {
		captures(binding);
		binding.ci.ui_evidence.branch = 'none';
	};

	const present = (run, file) => existsSync(join(run.root, file));

	function takeCaptures(run) {
		for (const file of [IGNORED, OTHER_ISSUE]) write(run.root, file, 'png');
	}

	function approved(binding = captures, flags) {
		const { run, result } = cycleDone({
			binding,
			baseFiles: { 'apps/api/.gitignore': 'ui-evidence/\n' },
			created: [CAPTURE_TEST],
			arrange: (started) => {
				write(started.root, CAPTURE_TEST, 'export const evidence = 1;\n');
				write(started.root, TRACKED, 'png');
				git(started.root, 'add', '--force', '--', TRACKED);
				git(started.root, 'commit', '--quiet', '-m', 'keep a capture');
				write(started.root, UNIGNORED, 'png');
			},
		});
		verifyReport(run, launchOf(result, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);
		takeCaptures(run);
		run.flags = flags;
		return { run };
	}

	function deliveredCaptures(binding) {
		const { run } = approved(binding);
		return { run, result: okNext(run) };
	}

	const listedFiles = (run, result) =>
		launchText(run, result, 'verify-runner')
			.split('\nFiles:\n')[1]
			.split('\n')
			.filter((line) => line.startsWith('- '));

	const finalRunOfResult = (run) => read(run.root, RESULT_FILE).match(/^Final run: (.+)$/m)?.[1];

	function finishDelivery(run, result) {
		for (const launch of launchesOf(result.stdout))
			submit(run, launch, launch.role === 'deliverer' ? 'Status: done\n\n## Delivery\n' : 'Status: done\n');
		okNext(run);
	}

	function changedAfterDelivery(run, turn) {
		const { verification } = requestChange(run, PRODUCTION, turn);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);
		takeCaptures(run);
		return okNext(run);
	}

	function relaunchedAfterFix(binding) {
		const { run, result } = deliveredCaptures(binding);
		finishDelivery(run, result);
		return { run, first: result, second: changedAfterDelivery(run, 1) };
	}

	test('should list the files of a capture kind in the final run, asking for no impacted list, when every kind runs in session', () => {
		const { run, result } = deliveredCaptures();

		assert.deepEqual(rolesOf(result.stdout), ['deliverer', 'verify-runner']);
		assert.deepEqual(listedFiles(run, result), [`- ${CAPTURE_TEST}`]);
		assert.match(finalRunOfResult(run), /^running — /);
		assert.equal(present(run, '.agent-runs/answer_final.md'), false);
	});

	test('should add the capture files to the impacted files when a kind does not run in session', () => {
		const { run } = approved(capturesAndSessionless);
		const asked = okNext(run);
		write(run.root, '.agent-runs/answer_final.md', 'None\n');

		const result = okNext(run);

		assert.match(asked.stdout, /answer_final\.md/);
		assert.deepEqual(listedFiles(run, result), [`- ${CAPTURE_TEST}`]);
	});

	test('should launch no final run and delete no capture when the evidence branch is none', () => {
		const { run, result } = deliveredCaptures(unpublished);

		assert.deepEqual(rolesOf(result.stdout), ['deliverer']);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch no capture run and delete no capture when the run has no pull request', () => {
		const { run } = approved(captures, ['--no-pr']);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), []);
		assert.equal(present(run, IGNORED), true);
	});

	test('should delete only the ignored captures of the issue folders when the capture run is first launched', () => {
		const { run } = deliveredCaptures();

		assert.deepEqual(
			[IGNORED, OTHER_ISSUE, TRACKED, UNIGNORED].map((file) => present(run, file)),
			[false, true, true, true],
		);
	});

	test('should keep the captures the run takes when the engine replays the walk', () => {
		const { run } = deliveredCaptures();
		const deletedFirst = !present(run, IGNORED);
		takeCaptures(run);

		okNext(run);

		assert.equal(deletedFirst, true);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch the capture files again with a report of their own when the relaunch follows a fix', () => {
		const { run, first, second } = relaunchedAfterFix();

		assert.deepEqual(rolesOf(second.stdout), ['deliverer', 'verify-runner']);
		const report = reportOf(run, launchOf(second, 'verify-runner'));
		assert.notEqual(report, reportOf(run, launchOf(first, 'verify-runner')));
		assert.deepEqual(listedFiles(run, second), [`- ${CAPTURE_TEST}`]);
		assert.equal(finalRunOfResult(run), `running — ${report}`);
		assert.equal(present(run, IGNORED), false);
	});

	test('should give the capture run of a second fix another report when it follows the second delivery', () => {
		const { run, first, second } = relaunchedAfterFix();
		const reports = [first, second].map((result) => reportOf(run, launchOf(result, 'verify-runner')));
		finishDelivery(run, second);

		const third = changedAfterDelivery(run, 2);

		assert.deepEqual(rolesOf(third.stdout), ['deliverer', 'verify-runner']);
		assert.equal(reports.includes(reportOf(run, launchOf(third, 'verify-runner'))), false);
		assert.equal(present(run, IGNORED), false);
	});

	const FIRST_REPORT = '.agent-runs/verify_none_final1.md';

	const IMPACTED = 'apps/api/integration/total.test.ts';

	function firstDelivery() {
		const { run } = approved(capturesAndSessionless);
		okNext(run);
		write(run.root, '.agent-runs/answer_final.md', `${IMPACTED}\n`);
		return { run, result: okNext(run) };
	}

	function handBack(run, result, kind) {
		const items = `- ${kind} — the run failed — CI loop`;
		for (const launch of launchesOf(result.stdout))
			submit(run, launch, launch.role === 'deliverer' ? `Status: blocked\n\n## Delivery\n\n### Handback\n${items}\n` : 'Status: done\n');
		okNext(run);
	}

	function finalRunAfterFix(run, turn) {
		const result = changedAfterDelivery(run, turn);
		return { result, line: finalRunOfResult(run), report: reportOf(run, launchOf(result, 'verify-runner')) };
	}

	function handedBackAfterDelivery(...kinds) {
		let { run, result } = firstDelivery();
		return kinds.map((kind, index) => {
			handBack(run, result, kind);
			const fixed = finalRunAfterFix(run, index + 1);
			result = fixed.result;
			return fixed;
		});
	}

	test('should keep the first final report named beside the capture report when the deliverer stops before resolving it', () => {
		const [second, third] = handedBackAfterDelivery('ci', 'ci');

		assert.equal(second.line, `running — ${FIRST_REPORT}, ${second.report}`);
		assert.equal(third.line, `running — ${FIRST_REPORT}, ${third.report}`);
	});

	test('should name only the capture report when the deliverer handed the first one back as final-run', () => {
		const [second, third] = handedBackAfterDelivery('final-run', 'ci');

		assert.equal(second.line, `running — ${second.report}`);
		assert.equal(third.line, `running — ${third.report}`);
	});

	test('should name only the capture report when an earlier turn than the previous one handed the first one back', () => {
		const { run, result } = firstDelivery();
		handBack(run, result, 'final-run');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');
		handBack(run, okNext(run), 'ci');

		const third = finalRunAfterFix(run, 2);

		assert.equal(third.line, `running — ${third.report}`);
	});

	for (const item of ['kind: final-run', '**final-run**'])
		test(`should name only the capture report when the handback item reads ${item}`, () => {
			const [second] = handedBackAfterDelivery(item);

			assert.equal(second.line, `running — ${second.report}`);
		});

	for (const item of ['ci — see job - final-run', 'final-runner'])
		test(`should keep the first final report named when the handback item reads ${item}`, () => {
			const [second] = handedBackAfterDelivery(item);

			assert.equal(second.line, `running — ${FIRST_REPORT}, ${second.report}`);
		});

	test('should launch no capture run when the answer is Relaunch with no change', () => {
		const { run, result } = deliveredCaptures();
		const report = reportOf(run, launchOf(result, 'verify-runner'));
		finishDelivery(run, result);
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');
		takeCaptures(run);

		const relaunch = okNext(run);

		assert.deepEqual(launchNamesOf(relaunch), ['deliver-r2']);
		assert.equal(finalRunOfResult(run), `running — ${report}`);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch only the deliverer after a fix when the evidence branch is none', () => {
		const { run, second } = relaunchedAfterFix(unpublished);

		assert.deepEqual(launchNamesOf(second), ['deliver-r2']);
		assert.equal(present(run, IGNORED), true);
	});
});
