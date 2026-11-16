import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { RUNTIME_SCRIPTS } from './build.mjs';
import { gitTopLevel, resolveProjectRoot } from './project-root.mjs';
import { harnessVersionAtGit } from './run-metrics-block.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const BINDING_FILE = 'harness/project.yaml';
const PACKAGE_VERSION = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;
const RELEASE_TAG = `v${PACKAGE_VERSION}`;
const PROJECT_MANIFEST = '{\n\t"name": "zz-runtime-project",\n\t"private": true\n}\n';
const RUNTIME_DIR = '.agent-factory';
const RUNTIME_SCRIPTS_DIR = `${RUNTIME_DIR}/scripts`;
const RUNTIME_HOOKS_DIR = `${RUNTIME_DIR}/hooks`;
const VERSION_FILE = `${RUNTIME_DIR}/version`;
const MIT_NOTICE = 'LICENSE.rsc-harness';
const MISSING_MODULE = /ERR_MODULE_NOT_FOUND|Cannot find (module|package)/;
const PROJECT_DIR_TOKEN = '$CLAUDE_PROJECT_DIR';
const CLAUDE_HOOK_COMMAND = /command: "([^"]+)"/g;
const DISPATCH_HOOK = /^\s*(?:[A-Za-z_]\w*=\S*\s+)*run_hook\s+(\S+\.sh)\s*$/gm;
const ROLE_OUTPUT_DIRS = ['.claude/agents', '.codex/agents', '.claude/agent-modes', '.codex/agent-modes', '.claude/skills', '.codex/skills'];
const RUNTIME_TOKEN = '{{runtime-dir}}';
const OLD_SCRIPT_CALL = 'scripts/harness/';
const VENDORED_SCRIPT_CALL = `node ${RUNTIME_SCRIPTS_DIR}/`;
const UNDECLARED_ENVIRONMENT = 'zz-undeclared-env';
const DECLARED_ENVIRONMENT = 'zz-top-level-env';
const TEMPLATE_ENVIRONMENT = 'harness';
const E2E_FILE = 'e2e/zz/flow.integration.test.ts';
const GIT_ENV = {
	...process.env,
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_AUTHOR_NAME: 'Runtime Test',
	GIT_AUTHOR_EMAIL: 'runtime@test.invalid',
	GIT_COMMITTER_NAME: 'Runtime Test',
	GIT_COMMITTER_EMAIL: 'runtime@test.invalid',
};

const roots = [];
let project = '';
let build = { status: null, output: '' };

function tempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	roots.push(root);
	return root;
}

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function git(repo, ...args) {
	const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, env: GIT_ENV, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
	return result.stdout.trim();
}

function envWithoutProjectDir(extra) {
	const env = { ...process.env };
	delete env.CLAUDE_PROJECT_DIR;
	return { ...env, ...extra };
}

function runNode(args, cwd, env = envWithoutProjectDir()) {
	const result = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 60_000 });
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function readOut(relative) {
	return readFileSync(join(project, relative), 'utf8');
}

function filesUnder(root, relativeDir) {
	const absolute = join(root, relativeDir);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute)
		.sort()
		.flatMap((name) => {
			const relative = `${relativeDir}/${name}`;
			return statSync(join(root, relative)).isDirectory() ? filesUnder(root, relative) : [relative];
		});
}

function bindingWithTopLevelEnvironment() {
	const binding = parseYaml(readFileSync(join(PACKAGE_ROOT, BINDING_FILE), 'utf8'));
	const template = binding.environments.find(({ id }) => id === TEMPLATE_ENVIRONMENT);
	assert.ok(template, `${BINDING_FILE} declares no ${TEMPLATE_ENVIRONMENT} environment`);
	const topLevel = parseYaml(stringifyYaml(template, { lineWidth: 0 }).replaceAll(`environments.${TEMPLATE_ENVIRONMENT}.`, `environments.${DECLARED_ENVIRONMENT}.`));
	binding.environments.push({
		...topLevel,
		id: DECLARED_ENVIRONMENT,
		label: 'Zz Top Level',
		tasks_rank: binding.environments.length,
		paths: ['zz-top-level/'],
		docs: { ...topLevel.docs, path: 'zz-top-level/docs/' },
	});
	return binding;
}

function assertBuilt() {
	assert.equal(build.status, 0, `the build of the temporary project failed: ${build.output}`);
}

before(() => {
	project = tempDir('runtime-project-');
	mkdirSync(join(project, 'harness'), { recursive: true });
	writeProjectFile(project, BINDING_FILE, stringifyYaml(bindingWithTopLevelEnvironment(), { lineWidth: 0 }));
	writeProjectFile(project, 'package.json', PROJECT_MANIFEST);
	git(project, 'init', '-q', '-b', 'main');
	git(project, 'add', '-A');
	git(project, 'commit', '-q', '-m', 'project layer');
	build = runNode([CLI, 'build', '--project', project], PACKAGE_ROOT);
});

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('vendored scripts with no node_modules', () => {
	test('should load every vendored script without a missing-module error when the project has no node_modules', () => {
		assertBuilt();
		const scripts = filesUnder(project, RUNTIME_SCRIPTS_DIR).filter((relative) => relative.endsWith('.mjs'));
		assert.ok(scripts.length > 0, `no script under ${RUNTIME_SCRIPTS_DIR}`);
		const failures = scripts
			.map((relative) => ({
				relative,
				run: runNode(['--input-type=module', '-e', 'await import(process.env.ZZ_VENDORED_SCRIPT)'], project, envWithoutProjectDir({ ZZ_VENDORED_SCRIPT: join(project, relative) })),
			}))
			.filter(({ run }) => MISSING_MODULE.test(run.output))
			.map(({ relative, run }) => `${relative}: ${run.output.trim().split('\n')[0]}`);
		assert.deepEqual(failures, []);
	});

	test('should read the binding from a vendored script without a missing-module error when the project has no node_modules', () => {
		assertBuilt();
		const run = runNode([join(project, RUNTIME_SCRIPTS_DIR, 'burn-in.mjs'), 'web', E2E_FILE], project);
		assert.doesNotMatch(run.output, MISSING_MODULE);
	});
});

describe('runtime references in the generated outputs', () => {
	test('should resolve {{runtime-dir}} and call the vendored scripts in every provider role, mode and skill', () => {
		assertBuilt();
		const outputs = [...ROLE_OUTPUT_DIRS.flatMap((dir) => filesUnder(project, dir)), 'CLAUDE.md', 'AGENTS.md'];
		assert.deepEqual(
			{
				unresolved: outputs.filter((relative) => readOut(relative).includes(RUNTIME_TOKEN)),
				oldCallSites: outputs.filter((relative) => readOut(relative).includes(OLD_SCRIPT_CALL)),
				claudeLeaderCallsRuntime: readOut('.claude/agents/leader.md').includes(VENDORED_SCRIPT_CALL),
				codexLeaderCallsRuntime: readOut('.codex/agents/leader.md').includes(VENDORED_SCRIPT_CALL),
			},
			{ unresolved: [], oldCallSites: [], claudeLeaderCallsRuntime: true, codexLeaderCallsRuntime: true },
		);
	});

	test('should point every provider hook command at an existing file under .agent-factory/hooks', () => {
		assertBuilt();
		const settings = JSON.parse(readOut('.claude/settings.json'));
		const claudeCommands = [
			...Object.values(settings.hooks).flatMap((entries) => entries.flatMap((entry) => entry.hooks.map((hook) => hook.command))),
			...filesUnder(project, '.claude/agents').flatMap((relative) => [...readOut(relative).matchAll(CLAUDE_HOOK_COMMAND)].map((match) => match[1])),
		];
		const dispatch = readOut('.codex/hooks/dispatch.sh');
		const codexHooks = [...dispatch.matchAll(DISPATCH_HOOK)].map((match) => `${RUNTIME_HOOKS_DIR}/${match[1]}`);
		assert.ok(claudeCommands.length > 0 && codexHooks.length > 0);
		assert.deepEqual(
			{
				claudeOutside: claudeCommands.filter((command) => !command.startsWith(`${PROJECT_DIR_TOKEN}/${RUNTIME_HOOKS_DIR}/`)),
				claudeMissing: claudeCommands.filter((command) => !existsSync(join(project, command.slice(PROJECT_DIR_TOKEN.length + 1)))),
				codexDispatchesRuntime: dispatch.includes(`/${RUNTIME_HOOKS_DIR}`),
				codexMissing: codexHooks.filter((relative) => !existsSync(join(project, relative))),
			},
			{ claudeOutside: [], claudeMissing: [], codexDispatchesRuntime: true, codexMissing: [] },
		);
	});
});

describe('MIT notice', () => {
	test('should place the rsc-harness MIT notice next to the vendored guard and consolidation code', () => {
		assertBuilt();
		assert.deepEqual(
			[
				`${RUNTIME_HOOKS_DIR}/lib/${MIT_NOTICE}`,
				`${RUNTIME_HOOKS_DIR}/lib/danger-guard.mjs`,
				`${RUNTIME_SCRIPTS_DIR}/${MIT_NOTICE}`,
				`${RUNTIME_SCRIPTS_DIR}/review-consolidate.mjs`,
			].filter((relative) => !existsSync(join(project, relative))),
			[],
		);
	});
});

describe('release tag of the build', () => {
	test('should write the release tag into .agent-factory/version and leave the root manifest without a dependency', () => {
		assertBuilt();
		assert.deepEqual(
			{
				version: existsSync(join(project, VERSION_FILE)) ? readOut(VERSION_FILE).trim() : `${VERSION_FILE} is missing`,
				manifest: readOut('package.json'),
			},
			{ version: RELEASE_TAG, manifest: PROJECT_MANIFEST },
		);
	});
});

describe('project root of the vendored scripts', () => {
	function runVendoredBurnIn(cwd, env) {
		return runNode([join(project, RUNTIME_SCRIPTS_DIR, 'burn-in.mjs'), UNDECLARED_ENVIRONMENT, E2E_FILE], cwd, env);
	}

	function outsideWorkTree() {
		const fence = realpathSync(tempDir('runtime-outside-'));
		writeFileSync(join(fence, '.git'), `gitdir: ${join(fence, 'zz-no-git-dir')}\n`);
		const cwd = join(fence, 'cwd');
		mkdirSync(cwd);
		assert.equal(gitTopLevel(cwd), '', `${cwd} resolves a git top level`);
		return cwd;
	}

	test('should read the binding at the work tree top level when a vendored script runs from a subdirectory', () => {
		assertBuilt();
		const subdirectory = join(project, 'zz-sub', 'deeper');
		mkdirSync(subdirectory, { recursive: true });
		const run = runVendoredBurnIn(subdirectory);
		assert.notEqual(run.status, 0);
		assert.ok(run.output.includes(DECLARED_ENVIRONMENT), `the failure does not name the declared environment: ${run.output}`);
	});

	test('should fall back to CLAUDE_PROJECT_DIR when a vendored script runs outside a git work tree', () => {
		assertBuilt();
		const cwd = outsideWorkTree();
		const run = runVendoredBurnIn(cwd, envWithoutProjectDir({ CLAUDE_PROJECT_DIR: project }));
		assert.notEqual(run.status, 0);
		assert.ok(run.output.includes(DECLARED_ENVIRONMENT), `the failure does not name the declared environment: ${run.output}`);
	});

	test('should resolve the git work tree top level over CLAUDE_PROJECT_DIR when resolveProjectRoot runs from a subdirectory', () => {
		assertBuilt();
		const subdirectory = join(project, 'zz-sub', 'resolve');
		mkdirSync(subdirectory, { recursive: true });
		assert.equal(resolveProjectRoot({ cwd: subdirectory, env: { CLAUDE_PROJECT_DIR: outsideWorkTree() } }), project);
	});

	test('should resolve CLAUDE_PROJECT_DIR when resolveProjectRoot runs outside a git work tree', () => {
		const cwd = outsideWorkTree();
		const projectDir = outsideWorkTree();
		assert.equal(resolveProjectRoot({ cwd, env: { CLAUDE_PROJECT_DIR: projectDir } }), projectDir);
	});

	test('should fail naming the git work tree and CLAUDE_PROJECT_DIR when a vendored script has neither', () => {
		assertBuilt();
		const cwd = outsideWorkTree();
		const run = runVendoredBurnIn(cwd, envWithoutProjectDir());
		assert.notEqual(run.status, 0);
		assert.match(run.output, /git work tree/);
		assert.match(run.output, /CLAUDE_PROJECT_DIR/);
	});
});

describe('inlined library entries of the vendored bundles', () => {
	const openAsk = { event: 'ask', id: 'toolu_zz', session: 'session-zz', command: 'git reset --hard', rule: 'git-reset-hard', at: '2026-11-01T10:00:00.000Z' };
	const libraryEntryArguments = ['done', 'record', '--zz-bad-argument'];

	for (const script of RUNTIME_SCRIPTS) {
		test(`should record no approval wait and no session when ${script} runs with done, record or a bad argument in a project with no node_modules`, () => {
			assertBuilt();
			const logs = tempDir('runtime-inlined-entry-');
			const approvals = `${JSON.stringify(openAsk)}\n`;
			writeProjectFile(logs, 'openspec/progress/approvals.md', approvals);
			writeProjectFile(logs, 'openspec/progress/tokens.md', '');
			const payload = JSON.stringify({ tool_use_id: openAsk.id, session_id: openAsk.session, tool_input: { command: openAsk.command }, cwd: logs });
			const runs = libraryEntryArguments.map((argument) =>
				spawnSync(process.execPath, [join(project, RUNTIME_SCRIPTS_DIR, script), argument], {
					cwd: logs,
					input: payload,
					env: envWithoutProjectDir({ CLAUDE_PROJECT_DIR: logs, GIT_CEILING_DIRECTORIES: dirname(logs) }),
					encoding: 'utf8',
					timeout: 60_000,
				}),
			);
			assert.deepEqual(
				{
					missingModule: runs.filter((run) => MISSING_MODULE.test(`${run.stdout}${run.stderr}`)).length,
					approvals: readFileSync(join(logs, 'openspec/progress/approvals.md'), 'utf8'),
					tokens: readFileSync(join(logs, 'openspec/progress/tokens.md'), 'utf8'),
				},
				{ missingModule: 0, approvals, tokens: '' },
			);
		});
	}
});

describe('harness version of a run', () => {
	test('should record the package version and the last commit of the project harness layer', () => {
		const repo = tempDir('runtime-history-');
		git(repo, 'init', '-q', '-b', 'main');
		writeProjectFile(repo, BINDING_FILE, readFileSync(join(PACKAGE_ROOT, BINDING_FILE), 'utf8'));
		writeProjectFile(repo, VERSION_FILE, `${RELEASE_TAG}\n`);
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'project layer');
		const layerCommit = git(repo, 'rev-parse', 'HEAD');
		writeProjectFile(repo, 'docs/harness/notes.md', '# Notes\n');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'docs outside the layer');
		writeProjectFile(repo, 'src/zz.txt', 'zz\n');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'source outside the layer');
		let version;
		try {
			version = harnessVersionAtGit({ planStart: null, cwd: repo });
		} catch (error) {
			version = `threw: ${error.message}`;
		}
		const [packagePart, commitPart] = String(version).split('+');
		assert.deepEqual(
			{ packagePart, commitIsLayerCommit: typeof commitPart === 'string' && commitPart.length >= 7 && layerCommit.startsWith(commitPart) },
			{ packagePart: PACKAGE_VERSION, commitIsLayerCommit: true },
			`harnessVersion was ${version}`,
		);
	});
});
