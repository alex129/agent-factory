import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { bundleEntryPoints } from './bundle.ts';
import { FAKE_RECEIVER_SOURCE, fileAppears, PACKAGE_DIR, startedReceiver, stopFakeReceiver, writeFakeReceiver } from './fixture-project.mjs';

const HOOKS = [
	'block-convention-writes',
	'block-non-progress-writes',
	'block-source-writes',
	'block-test-writes',
	'block-unscoped-runs',
	'block-verification',
	'codex-dispatch',
	'danger-guard',
	'record-agent-session',
	'require-end',
	'require-report',
	'require-run-record',
	'require-verify-wrapper',
	'start-otel-receiver',
];

const BINDING = {
	code_roots: ['apps/'],
	environments: [],
	tests: { unit: { files: [], run_file: 'run <file>' }, kinds: [], verification: { package_typecheck: 'typecheck' } },
	ci: { lint_files: 'lint <file>', format_files: 'format <file>' },
	conventions: { sources: ['docs/conventions.md'], generated: [] },
};

const temporary = [];

function temporaryDirectory(prefix) {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	temporary.push(directory);
	return directory;
}

after(() => {
	for (const directory of temporary) rmSync(directory, { recursive: true, force: true });
});

const bundleDirectory = temporaryDirectory('hook-bundles-');
bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir: bundleDirectory });
const bundledHooks = join(bundleDirectory, 'hooks');

function write(root, file, content) {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), content);
}

function installedProject({ runState = true, hooks = HOOKS } = {}) {
	const root = temporaryDirectory('hook-project-');
	execFileSync('git', ['init', '--quiet', root]);
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	write(root, '.agent-factory/binding.json', JSON.stringify(BINDING));
	for (const hook of hooks) {
		const bundle = join(bundledHooks, `${hook}.mjs`);
		if (existsSync(bundle)) cpSync(bundle, join(root, '.agent-factory', 'bin', 'hooks', `${hook}.mjs`), { recursive: true });
	}
	if (runState) cpSync(join(bundleDirectory, 'run-state.mjs'), join(root, '.agent-factory', 'bin', 'run-state.mjs'));
	return root;
}

function environmentFor(root, extra = {}) {
	const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
	return { ...inherited, CLAUDE_PROJECT_DIR: root, HOME: root, ...extra };
}

function runInstalled(root, hook, input, { args = [], env = environmentFor(root), cwd = root } = {}) {
	const result = spawnSync(process.execPath, [join(root, '.agent-factory', 'bin', 'hooks', `${hook}.mjs`), ...args], {
		input: typeof input === 'string' ? input : JSON.stringify(input),
		encoding: 'utf8',
		cwd,
		env,
	});
	return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const command = (text) => ({ tool_input: { command: text } });
const fileWrite = (file_path) => ({ tool_name: 'Write', tool_input: { file_path, content: 'x' } });

function lockedProject() {
	const root = installedProject();
	write(root, '.agent-runs/red-lock_core.md', 'apps/locked.test.mjs\n');
	return root;
}

describe('core hooks with only node and git on PATH', () => {
	const tools = temporaryDirectory('hook-tools-');
	symlinkSync(process.execPath, join(tools, 'node'));
	symlinkSync(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), join(tools, 'git'));

	const cases = [
		['block-convention-writes', fileWrite('docs/conventions.md'), [], 2],
		['block-non-progress-writes', fileWrite('apps/a.ts'), [], 2],
		['block-source-writes', command('echo x > apps/a.ts'), [], 2],
		['block-test-writes', fileWrite('apps/locked.test.mjs'), [], 2],
		['block-unscoped-runs', command('pnpm test'), ['developer'], 2],
		['block-unscoped-runs', command('git status'), ['developer'], 0],
		['block-verification', command('pnpm test'), [], 2],
		['block-verification', command('git status'), [], 0],
		['require-verify-wrapper', command('pnpm test'), [], 2],
		['require-run-record', fileWrite('apps/a.ts'), [], 2],
		['require-report', { tool_name: 'SubagentHandback', tool_input: { message: 'finished' } }, [], 2],
		['require-end', {}, [], 0],
		['record-agent-session', { session_id: 'a' }, [], 0],
		['start-otel-receiver', {}, [], 0],
	];

	for (const [hook, payload, args, expected] of cases) {
		test(`should exit ${expected} for ${hook} ${args.join(' ')} when the payload is ${JSON.stringify(payload)}`, () => {
			const root = lockedProject();

			const result = runInstalled(root, hook, { cwd: root, ...payload }, { args, env: environmentFor(root, { PATH: tools }) });

			assert.equal(result.code, expected, result.stderr);
		});
	}

	test('should deny a destructive command when danger-guard answers Codex', () => {
		const root = installedProject();

		const result = runInstalled(root, 'danger-guard', command('git reset --hard'), {
			env: environmentFor(root, { PATH: tools, HARNESS_PROVIDER: 'codex' }),
		});

		assert.equal(result.code, 2, result.stderr);
		assert.match(result.stderr, /^git-reset-hard:/);
	});
});

describe('core hooks that cannot inspect the call', () => {
	const blocking = [
		['block-convention-writes', []],
		['block-non-progress-writes', []],
		['block-test-writes', []],
		['block-unscoped-runs', ['developer']],
		['block-verification', []],
		['require-verify-wrapper', []],
		['require-run-record', []],
		['danger-guard', []],
	];

	for (const [hook, args] of blocking) {
		test(`should exit 2 with a message when ${hook} reads a malformed payload`, () => {
			const root = lockedProject();

			const result = runInstalled(root, hook, 'not json', { args });

			assert.equal(result.code, 2, result.stderr);
			assert.notEqual(result.stderr.trim(), '');
		});
	}

	for (const hook of ['block-source-writes', 'require-end', 'require-report', 'record-agent-session', 'start-otel-receiver']) {
		test(`should let the call through when ${hook} reads a malformed payload`, () => {
			const root = installedProject();

			assert.equal(runInstalled(root, hook, 'not json').code, 0);
		});
	}

	const crashes = [
		['block-test-writes', '.agent-runs/red-lock_core.md'],
		['block-convention-writes', '.agent-runs/metrics_none.md'],
	];

	for (const [hook, directory] of crashes) {
		test(`should exit 2 when ${hook} crashes reading ${directory}`, () => {
			const root = installedProject();
			mkdirSync(join(root, directory), { recursive: true });

			const result = runInstalled(root, hook, fileWrite('apps/a.ts'));

			assert.equal(result.code, 2, result.stderr);
			assert.match(result.stderr, /^Blocked:/);
		});
	}
});

describe('core hooks run through a symlinked project path', () => {
	function linked() {
		const root = lockedProject();
		const link = join(temporaryDirectory('hook-link-'), 'project');
		symlinkSync(root, link, 'dir');
		return link;
	}

	const cases = [
		['block-verification', () => command('pnpm test'), 2],
		['block-test-writes', (link) => fileWrite(join(link, 'apps', 'locked.test.mjs')), 2],
		['block-non-progress-writes', (link) => fileWrite(join(link, 'apps', 'a.ts')), 2],
		['block-non-progress-writes', (link) => fileWrite(join(link, '.agent-runs', 'x.md')), 0],
	];

	for (const [hook, payload, expected] of cases) {
		test(`should exit ${expected} for ${hook} when CLAUDE_PROJECT_DIR is a symlink`, () => {
			const link = linked();

			const result = runInstalled(link, hook, payload(link));

			assert.equal(result.code, expected, result.stderr);
		});
	}
});

describe('block-non-progress-writes from the installed bundle', () => {
	test('should allow an absolute report path of the project and block one elsewhere', () => {
		const root = installedProject();
		const elsewhere = temporaryDirectory('hook-elsewhere-');

		assert.equal(runInstalled(root, 'block-non-progress-writes', fileWrite(join(root, '.agent-runs', 'x.md'))).code, 0);
		assert.equal(runInstalled(root, 'block-non-progress-writes', fileWrite(join(elsewhere, '.agent-runs', 'x.md'))).code, 2);
		assert.equal(runInstalled(root, 'block-non-progress-writes', fileWrite(join(root, 'apps', 'x.ts'))).code, 2);
	});

	test('should take the git top level of the payload cwd when CLAUDE_PROJECT_DIR is unset', () => {
		const root = installedProject();
		const subfolder = join(root, 'apps', 'web');
		mkdirSync(subfolder, { recursive: true });
		const elsewhere = temporaryDirectory('hook-elsewhere-');
		const env = environmentFor(root, { CLAUDE_PROJECT_DIR: undefined });
		const run = (file) => runInstalled(root, 'block-non-progress-writes', { cwd: subfolder, ...fileWrite(file) }, { env, cwd: elsewhere });

		const own = run(join(root, '.agent-runs', 'x.md'));
		const other = run(join(elsewhere, '.agent-runs', 'x.md'));

		assert.equal(own.code, 0, own.stderr);
		assert.equal(other.code, 2, other.stderr);
	});
});

describe('the ASCII space class of the write guards', () => {
	const space = '\u00a0';
	const patch = (text) => ({ tool_name: 'apply_patch', tool_input: { patch: text } });

	const cases = [
		['block-source-writes', 'a redirection between no-break spaces', command(`git log --grep '${space}>${space}' -- apps/web`)],
		['block-source-writes', 'a tee after a pipe and a no-break space', command(`echo apps/web '|${space}tee'`)],
		['block-source-writes', 'a patch header spaced with a no-break space', patch(`***${space}Add File: apps/a.ts`)],
		['block-non-progress-writes', 'a patch header spaced with a no-break space', patch(`***${space}Add File: apps/a.ts`)],
		['block-non-progress-writes', 'a progress path ending in a no-break space', patch(`*** Add File: .agent-runs/${space}`)],
	];

	for (const [hook, label, payload] of cases) {
		test(`should let ${label} through when ${hook} reads it`, () => {
			const root = installedProject();

			const result = runInstalled(root, hook, payload);

			assert.equal(result.code, 0, result.stderr);
		});
	}
});

describe('require-run-record from the installed bundle', () => {
	test('should block a code write when no other hook bundle is installed', () => {
		const root = installedProject({ hooks: ['require-run-record'] });

		const result = runInstalled(root, 'require-run-record', fileWrite('apps/a.ts'));

		assert.equal(result.code, 2, result.stderr);
		assert.match(result.stderr, /^Blocked: no run record/);
	});

	test('should let a code write through when run-state is not installed', () => {
		const root = installedProject({ runState: false });

		assert.equal(runInstalled(root, 'require-run-record', fileWrite('apps/a.ts')).code, 0);
	});
});

describe('the fake receiver test support', () => {
	test('should kill nothing when the receiver record is still empty', (context) => {
		const record = join(temporaryDirectory('hook-record-'), 'receiver-pid');
		writeFileSync(record, '');
		const kill = context.mock.method(process, 'kill', () => true);

		stopFakeReceiver(record);

		assert.equal(kill.mock.callCount(), 0);
	});
});

const RECEIVER_START_WAIT_MS = 5000;

describe('the start-otel-receiver bundle', () => {
	const hook = 'start-otel-receiver';

	test('should hold no server of its own', () => {
		assert.doesNotMatch(readFileSync(join(bundledHooks, `${hook}.mjs`), 'utf8'), /createServer/);
	});

	test('should return while the receiver it started is still running', async () => {
		const root = installedProject();
		const record = join(root, 'receiver-pid');
		write(root, 'harness/project.yaml', 'telemetry:\n  receiver_id: hook-bundles-test\n');
		writeFakeReceiver(join(root, '.agent-factory', 'bin'), FAKE_RECEIVER_SOURCE);
		const env = environmentFor(root, { HARNESS_OTEL_RECEIVER_PORT: '1', FAKE_RECEIVER_RECORD: record });

		try {
			const result = runInstalled(root, hook, {}, { env });

			assert.equal(result.code, 0, result.stderr);
			assert.equal(await fileAppears(record, RECEIVER_START_WAIT_MS), true, 'the receiver was started');
			const { pid } = startedReceiver(record);
			assert.ok(pid > 0, `the receiver recorded its pid, got ${pid}`);
			assert.doesNotThrow(() => process.kill(pid, 0));
		} finally {
			stopFakeReceiver(record);
		}
	});
});

function probe(name, { status = 0, output = '', errors = '' } = {}) {
	return [
		"import { appendFileSync } from 'node:fs';",
		`appendFileSync(process.env.DISPATCH_LOG, [${JSON.stringify(name)}, ...process.argv.slice(2), process.env.HARNESS_PROVIDER ?? '-'].join(' ') + '\\n');`,
		`process.stdout.write(${JSON.stringify(output)});`,
		`process.stderr.write(${JSON.stringify(errors)});`,
		`process.exitCode = ${status};`,
		'',
	].join('\n');
}

function dispatchProject(dispatch, probes) {
	const root = installedProject({ hooks: ['codex-dispatch'] });
	write(root, '.codex/hooks/dispatch.json', JSON.stringify(dispatch));
	for (const [name, behaviour] of Object.entries(probes)) write(root, `.agent-factory/bin/hooks/${name}.mjs`, probe(name, behaviour));
	for (const name of ['project-global', 'project-role']) {
		write(root, `harness/hooks/${name}.sh`, `#!/usr/bin/env bash\necho "${name} $* -" >> "$DISPATCH_LOG"\n`);
	}
	return root;
}

const DISPATCH = {
	global: ['danger-guard'],
	project_global: ['project-global one two'],
	roles: { developer: ['core-role developer'], orchestrator: ['core-orchestrator'] },
	project_roles: { developer: ['project-role three'] },
};
const PROBES = { 'danger-guard': {}, 'core-role': {}, 'core-orchestrator': {} };

function dispatch(root, payload) {
	const log = join(root, 'dispatch.log');
	rmSync(log, { force: true });
	const result = runInstalled(root, 'codex-dispatch', payload, { env: environmentFor(root, { DISPATCH_LOG: log }) });
	return { ...result, ran: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] };
}

describe('codex-dispatch', () => {
	test('should run the core global, project global, core role and project role hooks in that order with their arguments', () => {
		const root = dispatchProject(DISPATCH, PROBES);

		const result = dispatch(root, { agent_type: 'developer' });

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(result.ran, ['danger-guard codex', 'project-global one two -', 'core-role developer -', 'project-role three -']);
	});

	test('should apply the orchestrator policy when the agent type is unknown or missing', () => {
		const root = dispatchProject(DISPATCH, PROBES);

		for (const payload of [{}, { agent_type: 'stranger' }]) {
			assert.deepEqual(dispatch(root, payload).ran, ['danger-guard codex', 'project-global one two -', 'core-orchestrator -']);
		}
	});

	test('should stop with the status and stderr of the first hook that exits non-zero', () => {
		const root = dispatchProject(DISPATCH, { ...PROBES, 'danger-guard': { status: 2, errors: 'denied by the probe\n' } });

		const result = dispatch(root, { agent_type: 'developer' });

		assert.equal(result.code, 2);
		assert.match(result.stderr, /denied by the probe/);
		assert.deepEqual(result.ran, ['danger-guard codex']);
	});

	test('should end with the output of the first hook that prints one', () => {
		const root = dispatchProject(DISPATCH, { ...PROBES, 'danger-guard': { output: 'decision\n' } });

		const result = dispatch(root, { agent_type: 'developer' });

		assert.equal(result.code, 0, result.stderr);
		assert.equal(result.stdout, 'decision');
		assert.deepEqual(result.ran, ['danger-guard codex']);
	});

	for (const [kind, list, missing] of [
		['core', 'global', 'absent-hook.mjs'],
		['project', 'project_global', 'absent-hook.sh'],
	]) {
		test(`should exit 127 and name the file when a listed ${kind} hook is missing`, () => {
			const root = dispatchProject({ ...DISPATCH, [list]: ['absent-hook'] }, PROBES);

			const result = dispatch(root, { agent_type: 'developer' });

			assert.equal(result.code, 127);
			assert.match(result.stderr, new RegExp(missing.replace('.', '\\.')));
		});
	}

	test('should run each core hook with its arguments when its entry has leading, trailing or repeated spaces', () => {
		const root = dispatchProject(
			{
				global: [' danger-guard', 'core-role developer ', 'core-orchestrator  one   two'],
				project_global: [],
				roles: { orchestrator: [] },
				project_roles: {},
			},
			PROBES,
		);

		const result = dispatch(root, {});

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(result.ran, ['danger-guard codex', 'core-role developer -', 'core-orchestrator one two -']);
	});

	test('should run each project hook with its arguments when its entry has leading, trailing or repeated spaces', () => {
		const root = dispatchProject(
			{
				global: [],
				project_global: [' project-global one', 'project-global two ', 'project-global  three   four'],
				roles: { orchestrator: [] },
				project_roles: {},
			},
			{},
		);

		const result = dispatch(root, {});

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(result.ran, ['project-global one -', 'project-global two -', 'project-global three four -']);
	});

	test('should exit 2 when dispatch.json is missing', () => {
		const root = installedProject({ hooks: ['codex-dispatch'] });

		assert.equal(runInstalled(root, 'codex-dispatch', {}).code, 2);
	});
});

const HOOK_SOURCES = join(PACKAGE_DIR, 'hooks');
const LIBRARY_SOURCES = join(HOOK_SOURCES, 'lib');
const sourcesIn = (directory) =>
	readdirSync(directory)
		.filter((file) => file.endsWith('.ts') || file.endsWith('.mjs'))
		.map((file) => join(directory, file));

describe('the hook libraries', () => {
	test('should run nothing when each one is imported', () => {
		const libraries = sourcesIn(LIBRARY_SOURCES);
		for (const name of ['convention-writes', 'danger-guard', 'require-verify-wrapper', 'scoped-runs', 'test-writes']) {
			assert.ok(libraries.includes(join(LIBRARY_SOURCES, `${name}.ts`)), `hooks/lib/${name}.ts`);
		}
		for (const library of libraries) {
			const result = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(library).href)});`], {
				input: 'not json',
				encoding: 'utf8',
			});
			assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', ''], library);
		}
	});

	test('should never import an entry file', () => {
		const entries = new Set(HOOKS.map((hook) => join(HOOK_SOURCES, `${hook}.ts`)));
		for (const file of [...sourcesIn(HOOK_SOURCES), ...sourcesIn(LIBRARY_SOURCES)]) {
			for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/from '(\.[^']+)'/g)) {
				assert.equal(entries.has(resolve(dirname(file), specifier)), false, `${file} imports ${specifier}`);
			}
		}
	});
});
