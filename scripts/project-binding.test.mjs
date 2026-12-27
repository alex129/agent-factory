import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parseDocument, parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { matchTemplate } from '../hooks/lib/command-template.ts';
import {
	buildClaudeManifest,
	buildCodexManifest,
	buildManifest,
	checkManifest,
	HARNESS_ENVIRONMENT,
	harnessEnvironmentOf,
	PROCESS_SKILLS,
	PROJECT_BLOCK_RENDERERS,
	renderBatchStrategiesBlock,
	renderClaudeInstructionsAppendix,
	renderCodexAgentsAppendix,
	renderCodexRoleAppendices,
	renderEnvironmentChecksBlock,
	renderEnvironmentConfigBlock,
	renderEnvironmentPathsBlock,
	renderExploreEnvironmentsBlock,
	ruleAppsFromBinding,
} from './build/index.ts';
import * as buildModule from './build/index.ts';
import { createProject, createProjectWithoutCore, FIXTURE_DIR, PACKAGE_DIR, runCli } from './fixture-project.mjs';
import * as projectBindingModule from './project-binding.ts';
import {
	assertTokensResolved,
	findUnresolvedTokens,
	HARNESS_ENVIRONMENT_PATHS,
	loadProjectBinding,
	optionalBindingKeys,
	PROJECT_BINDING_FILE,
	parseProjectBinding,
	renderProjectBlocks,
	renderProjectTokens,
	resolveProjectKey,
	gateCommands,
	testKinds,
	unitTestOf,
	validateProjectBinding,
} from './project-binding.ts';

const CLAUDE_ORCHESTRATOR = '.claude/agents/orchestrator.md';
const CODEX_ORCHESTRATOR = '.codex/agents/orchestrator.md';
const ENVIRONMENT_CONFIG_HEADING = '## Environment Config';
const BATCH_STRATEGIES_HEADING = '## Batch Strategies';
const TEST_COMMANDS_HEADING = '### Test commands';
const ISSUE_PREFIX = 'EVAL-';
const NO_FAILURE = 'no failure';
const NEW_ENVIRONMENT = 'desktop';
const NEW_ENVIRONMENT_LABEL = 'Desktop';
const PACKAGE_COMMAND = 'pnpm --filter @packages/integration-contract test';
const CODEX_APPENDIX_ROLES = [
	'orchestrator',
	'developer',
	'reviewer',
	'proposal-reviewer',
	'reviewer-security',
	'design-reviewer',
	'finding-verifier',
	'revert-planner',
	'deliverer',
	'explore',
	'verify-runner',
];
const GITATTRIBUTES = '.gitattributes';
const BATCH_STRATEGIES_HEADER_ROW = /^\| Env \|/;
const EMPTY_CELL = '—';
const DISTINCT_HARNESS_COMMAND = 'make harness-verify';
const NEW_ENVIRONMENT_PATH = 'apps/desktop/';
const NEW_ENVIRONMENT_SIGNAL = 'Desktop shell windows and native menus';
const BINDING_TEXT_BLOCKS = [
	{ block: 'report-summary-template', key: ['reports', 'templates', 'summary'] },
	{ block: 'report-follow-up-template', key: ['reports', 'templates', 'follow_up'] },
	{ block: 'report-doubt-template', key: ['reports', 'templates', 'doubt'] },
	{ block: 'ci-local-hook-coverage', key: ['ci', 'templates', 'local_hook_coverage'] },
];
const CLAUDE_SUMMARY_STEP = '.claude/agent-modes/orchestrator/steps/summary.md';
const CODEX_SUMMARY_STEP = '.codex/agent-modes/orchestrator/steps/summary.md';

const BLOCK_PLACEMENTS = [
	{
		block: 'report-summary-template',
		source: 'agent-factory/roles/modes/orchestrator/steps/summary.md',
		outputs: [CLAUDE_SUMMARY_STEP, CODEX_SUMMARY_STEP],
	},
	{
		block: 'report-follow-up-template',
		source: 'agent-factory/roles/modes/orchestrator/steps/summary.md',
		outputs: [CLAUDE_SUMMARY_STEP, CODEX_SUMMARY_STEP],
	},
	{
		block: 'report-follow-up-template',
		source: 'agent-factory/skills/deliver-pr/SKILL.md',
		outputs: ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md'],
	},
	{
		block: 'report-doubt-template',
		source: 'agent-factory/roles/modes/orchestrator/steps/summary.md',
		outputs: [CLAUDE_SUMMARY_STEP, CODEX_SUMMARY_STEP],
	},
	{
		block: 'report-doubt-template',
		source: 'agent-factory/skills/deliver-pr/SKILL.md',
		outputs: ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md'],
	},
	{
		block: 'ci-local-hook-coverage',
		source: 'agent-factory/skills/code-review-pr/SKILL.md',
		outputs: ['.claude/skills/code-review-pr/SKILL.md', '.codex/skills/code-review-pr/SKILL.md'],
	},
	{
		block: 'environment-paths',
		source: 'agent-factory/skills/code-review-pr/SKILL.md',
		outputs: ['.claude/skills/code-review-pr/SKILL.md', '.codex/skills/code-review-pr/SKILL.md'],
	},
	{
		block: 'explore-environments',
		source: 'agent-factory/skills/explore/SKILL.md',
		outputs: ['.claude/skills/explore/SKILL.md', '.codex/skills/explore/SKILL.md'],
	},
];

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function outcome(run) {
	try {
		return { value: run() };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	}
}

function failureMessage(run) {
	try {
		run();
		return NO_FAILURE;
	} catch (error) {
		return String(error?.message ?? error);
	}
}

function assertFailureNames(message, parts) {
	assert.notEqual(message, NO_FAILURE, `expected a failure naming ${parts.join(' and ')}`);
	for (const part of parts) assert.ok(message.includes(part), `failure "${message}" does not name ${part}`);
}

function tempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	roots.push(root);
	return root;
}

function createRepoCopy() {
	const root = tempDir('project-binding-repo-');
	cpSync(join(FIXTURE_DIR, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(PACKAGE_DIR, join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
	cpSync(join(FIXTURE_DIR, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	cpSync(join(FIXTURE_DIR, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(FIXTURE_DIR, '.gitattributes'), join(root, '.gitattributes'));
	const file = join(root, PROJECT_BINDING_FILE);
	const binding = parseYaml(readFileSync(file, 'utf8'));
	binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
	binding.tests.verification.harness = 'zz-harness-build && zz-harness-check';
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

const REPO_ROOT = createRepoCopy();

function createRunnableRepoCopy() {
	const root = createRepoCopy();
	symlinkSync(join(PACKAGE_DIR, 'node_modules'), join(root, 'agent-factory', 'node_modules'), 'dir');
	return root;
}

function readBindingAt(root) {
	const file = join(root, PROJECT_BINDING_FILE);
	assert.ok(existsSync(file), `${PROJECT_BINDING_FILE} does not exist under ${root}`);
	return parseYaml(readFileSync(file, 'utf8'));
}

function writeBindingAt(root, binding) {
	writeFileSync(join(root, PROJECT_BINDING_FILE), stringifyYaml(binding, { lineWidth: 0 }));
}

function editBindingAt(root, edit) {
	const binding = readBindingAt(root);
	edit(binding);
	writeBindingAt(root, binding);
	return binding;
}

function environmentsOf(binding) {
	assert.ok(Array.isArray(binding?.environments), 'the binding has no environments list');
	return binding.environments;
}

function environmentById(binding, id) {
	const environment = environmentsOf(binding).find((entry) => entry.id === id);
	assert.ok(environment, `the binding has no environment ${id}`);
	return environment;
}

function addDesktopEnvironment(binding) {
	const ranks = environmentsOf(binding)
		.map((entry) => entry.tasks_rank)
		.filter((rank) => Number.isFinite(rank));
	const clone = structuredClone(environmentById(binding, 'web'));
	clone.id = NEW_ENVIRONMENT;
	clone.label = NEW_ENVIRONMENT_LABEL;
	clone.tasks_rank = ranks.length === 0 ? 0 : Math.max(...ranks) + 1;
	binding.environments.push(clone);
	return binding;
}

function withDesktop(binding) {
	return addDesktopEnvironment(structuredClone(binding));
}

function realBindingText() {
	const file = join(REPO_ROOT, PROJECT_BINDING_FILE);
	assert.ok(existsSync(file), `${PROJECT_BINDING_FILE} does not exist in the repository`);
	return readFileSync(file, 'utf8');
}

function rawRealBinding() {
	return parseYaml(realBindingText());
}

function fileOf(manifest, path) {
	const file = manifest.files.find((entry) => entry.path === path);
	assert.ok(file, `manifest has no file ${path}`);
	return file.content.toString('utf8');
}

function appendToFile(root, relativePath, line) {
	const file = join(root, relativePath);
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${line}\n`);
}

function writeRole(root, name, content) {
	writeFileSync(join(root, 'agent-factory', 'roles', `${name}.md`), content);
}

function sectionLines(text, heading) {
	const lines = text.split('\n');
	const start = lines.indexOf(heading);
	assert.notEqual(start, -1, `no line "${heading}"`);
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => /^#{1,3} /.test(line));
	return end === -1 ? rest : rest.slice(0, end);
}

function tableLines(lines) {
	return lines.filter((line) => line.startsWith('|'));
}

function committed(relativePath) {
	return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

function rowIndex(lines, id) {
	return lines.findIndex((line) => line.startsWith(`| ${id} |`));
}

let regeneratedManifest = null;

function regenerated(relativePath) {
	if (regeneratedManifest === null) regeneratedManifest = buildManifest(REPO_ROOT);
	return fileOf(regeneratedManifest, relativePath);
}

function productLine(binding) {
	return `${binding.product.name}: ${binding.product.description}`;
}

function claudeHeaderStart(binding) {
	return `# CLAUDE.md\n\n${productLine(binding)}\n\n`;
}

function codexHeader(binding) {
	return `# AGENTS.md — ${binding.product.agents_title}\n\n${productLine(binding)}\n\n## Agent harness — main-thread bootstrap (Codex)\n`;
}

function headerRows(lines) {
	return lines.filter((line) => BATCH_STRATEGIES_HEADER_ROW.test(line));
}

function tableCells(row) {
	return row
		.split('|')
		.slice(1, -1)
		.map((cell) => cell.trim());
}

function dataRows(text) {
	return tableLines(text.split('\n')).slice(2);
}

function blockIndentation(text, block) {
	const line = text.split('\n').find((candidate) => candidate.trim() === `{{project-block:${block}}}`);
	assert.ok(line !== undefined, `no {{project-block:${block}}} line`);
	return line.slice(0, line.length - line.trimStart().length);
}

function indentedBlock(block, indentation) {
	return block
		.split('\n')
		.map((line) => (line === '' ? '' : `${indentation}${line}`))
		.join('\n');
}

function snapshotFiles(root, relativeDir) {
	return readdirSync(join(root, relativeDir), { recursive: true })
		.map((entry) => `${relativeDir}/${String(entry)}`)
		.filter((path) => statSync(join(root, path)).isFile())
		.sort()
		.map((path) => [path, readFileSync(join(root, path), 'utf8')]);
}

function manifestTexts(manifest) {
	return new Map(manifest.files.map((file) => [file.path, file.content.toString('utf8')]));
}

function outputsContaining(texts, needle) {
	return [...texts.entries()].filter(([, text]) => text.includes(needle)).map(([path]) => path);
}

function outputsShowingCommand(texts, command) {
	return outputsContaining(texts, command).filter((path) =>
		(texts.get(path) ?? '')
			.split(command)
			.slice(1)
			.some((rest) => !/^[\w:-]/.test(rest)),
	);
}

function generatedRows(text, heading) {
	return tableLines(sectionLines(text, heading)).slice(2).map(tableCells);
}

function backticked(value) {
	return `\`${value}\``;
}

describe('binding validation', () => {
	test('should accept the repository binding when every required key is present', () => {
		assert.deepEqual(
			outcome(() => validateProjectBinding(rawRealBinding())),
			{ value: undefined },
		);
	});

	test('should fail naming the environment and paths when an environment has no paths', () => {
		let id = '';
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			const environment = environmentsOf(binding)[0];
			id = environment.id;
			delete environment.paths;
			validateProjectBinding(binding);
		});
		assertFailureNames(message, [id, 'paths']);
	});

	test('should fail naming the key when an environment paths value has the wrong type', () => {
		let id = '';
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			const environment = environmentsOf(binding)[0];
			id = environment.id;
			environment.paths = 42;
			validateProjectBinding(binding);
		});
		assertFailureNames(message, [id, 'paths']);
	});

	test('should fail naming the key when a top-level section is missing', () => {
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			delete binding.tracker;
			validateProjectBinding(binding);
		});
		assertFailureNames(message, ['tracker']);
	});

	test('should fail naming harness.docs with its fix when tests.verification.harness is set and the binding has no harness section', () => {
		const binding = rawRealBinding();
		delete binding.harness;
		binding.tests.verification.harness = 'zz-harness-build && zz-harness-check';
		let thrown;
		try {
			validateProjectBinding(binding);
		} catch (error) {
			thrown = error;
		}
		assert.ok(thrown, 'expected the validation to fail');
		assert.ok(thrown.message.includes('harness.docs'), thrown.message);
		assert.ok(thrown.message.includes('tests.verification.harness'), thrown.message);
		assert.equal(typeof thrown.fix, 'string', 'the error carries its fix');
		assert.ok(thrown.fix.length > 0);
	});

	test('should fail the parse naming harness.docs when tests.verification.harness is set and the binding has no harness section', () => {
		const binding = rawRealBinding();
		delete binding.harness;
		binding.tests.verification.harness = 'zz-harness-build && zz-harness-check';
		const message = failureMessage(() => parseProjectBinding(stringifyYaml(binding)));
		assertFailureNames(message, ['harness.docs']);
	});

	test('should accept the binding when tests.verification.harness is set and harness.docs is present', () => {
		const binding = rawRealBinding();
		binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
		binding.tests.verification.harness = 'zz-harness-build && zz-harness-check';
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should accept the binding when neither tests.verification.harness nor the harness section is set', () => {
		const binding = rawRealBinding();
		delete binding.harness;
		delete binding.tests.verification.harness;
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should fail naming the toolchain section when the binding has no toolchain section', () => {
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			delete binding.toolchain;
			validateProjectBinding(binding);
		});
		assertFailureNames(message, ['toolchain', 'is missing']);
	});

	for (const key of ['package_manager', 'unit_test_runner']) {
		test(`should fail naming toolchain.${key} as missing when the toolchain section has no ${key}`, () => {
			const message = failureMessage(() => {
				const binding = rawRealBinding();
				delete binding.toolchain[key];
				validateProjectBinding(binding);
			});
			assertFailureNames(message, [`toolchain.${key}`, 'is missing']);
		});
	}

	test("should fail naming the key when a value contains '''", () => {
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			environmentsOf(binding)[0].label = "Web ''' breaks TOML";
			validateProjectBinding(binding);
		});
		assertFailureNames(message, ['label']);
	});

	test("should fail naming the key when the parsed text holds a value containing '''", () => {
		const message = failureMessage(() => {
			const binding = rawRealBinding();
			environmentsOf(binding)[0].test_command = "pnpm test '''";
			parseProjectBinding(stringifyYaml(binding, { lineWidth: 0 }));
		});
		assertFailureNames(message, ['test_command']);
	});

	test('should load the binding of a repository and fail naming the key when it is invalid', () => {
		const message = failureMessage(() => {
			const root = createRepoCopy();
			editBindingAt(root, (binding) => {
				delete binding.tracker;
			});
			loadProjectBinding(root);
		});
		assertFailureNames(message, ['tracker']);
	});

	test('should fail naming the binding file when the repository has none', () => {
		const message = failureMessage(() => loadProjectBinding(tempDir('project-binding-empty-')));
		assertFailureNames(message, [PROJECT_BINDING_FILE]);
	});

	test('should fail the manifest build naming the key when the binding is invalid', () => {
		const root = createRepoCopy();
		let id = '';
		editBindingAt(root, (binding) => {
			const environment = environmentsOf(binding)[0];
			id = environment.id;
			delete environment.paths;
		});
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			[id, 'paths'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			[id, 'paths'],
		);
	});

	test('should exit non-zero and write no output when the build runs on a binding with a missing key', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			delete environmentsOf(binding)[0].paths;
		});
		const result = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.ts')], { cwd: root, encoding: 'utf8' });
		assert.notEqual(result.status, 0, `build succeeded: ${result.stdout}`);
		assert.ok(result.stderr.includes('paths'), result.stderr);
		assert.deepEqual(
			['CLAUDE.md', 'AGENTS.md', '.claude/agents', '.codex/agents', '.claude/skills'].filter((path) => existsSync(join(root, path))),
			[],
		);
	});

	test('should build and generate no proposer-routine-procedure skill when the binding has no tracker.backlog', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			delete binding.tracker.backlog;
		});
		const result = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.ts')], { cwd: root, encoding: 'utf8' });
		assert.equal(result.status, 0, `build failed: ${result.stderr}`);
		assert.equal(existsSync(join(root, '.claude', 'skills', 'proposer-routine-procedure')), false);
		assert.equal(existsSync(join(root, '.codex', 'skills', 'proposer-routine-procedure')), false);
	});

	test('should not list proposer-routine-procedure among the process skills', () => {
		assert.equal(PROCESS_SKILLS.includes('proposer-routine-procedure'), false);
	});

	test('should accept a binding that keeps a tracker.backlog block when it is validated', () => {
		const binding = rawRealBinding();
		binding.tracker.backlog = {
			name: 'Backlog board',
			pr_property: 'Pull request',
			person_property: 'Owner',
		};
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});
});

describe('the lsp section of the binding', () => {
	const bindingWith = (lsp) => ({ ...rawRealBinding(), lsp });

	test('should accept a list of languages under the optional key lsp', () => {
		assert.ok(optionalBindingKeys().includes('lsp'), optionalBindingKeys().join(', '));
		assert.deepEqual(
			outcome(() => validateProjectBinding(bindingWith({ languages: ['typescript', 'python'] }))),
			{ value: undefined },
		);
	});

	for (const [name, lsp, parts] of [
		['an unknown key', { languages: ['typescript'], enabled: true }, ['lsp.enabled', 'is not a known key']],
		['an empty list of languages', { languages: [] }, ['lsp.languages', 'must not be empty']],
		['a blank language', { languages: [' '] }, ['lsp.languages', 'must not be empty']],
		['no list of languages', {}, ['lsp.languages', 'is missing']],
	]) {
		test(`should refuse the binding naming the key when the lsp section has ${name}`, () => {
			assertFailureNames(
				failureMessage(() => validateProjectBinding(bindingWith(lsp))),
				parts,
			);
		});
	}
});

function declaredUnit() {
	return {
		id: 'unit',
		files: ['apps/web/**/*.test.{ts,tsx}', 'scripts/*.test.mjs'],
		run_file: 'pnpm --filter <pkg> exec vitest run [--project=<unit project>] <file>',
	};
}

function declaredKinds() {
	return {
		web: {
			id: 'web-evidence',
			files: ['apps/web/e2e/**/*.evidence.test.ts'],
			skill: 'web-e2e-tests',
			run_file: "pnpm --filter web e2e:evidence [--retries=0] <file>… [-g '<title>']",
			before: ['pnpm --filter @packages/shared build'],
			checks: ['pnpm lint:e2e-stability --files <files>'],
			captures: true,
			in_session: true,
		},
		backend: {
			id: 'backend-integration',
			files: ['apps/backend/tests/integration/**/*.integration.test.ts'],
			skill: 'backend-integration-tests',
			run_file: 'pnpm --filter backend exec vitest run --config vitest.config.integration.mts --retry=0 <file>…',
			dir: 'apps/backend',
			captures: false,
			in_session: false,
		},
	};
}

function declaredTests() {
	return {
		support: ['apps/web/e2e/setup/**'],
		ui_evidence_dir: 'ui-evidence/',
		services_check: 'docker info',
		verification: {
			package_typecheck: 'pnpm --filter <pkg> ts-check',
			dist_packages: ['packages/shared', 'packages/ui'],
			dist_build: 'pnpm --filter @packages/shared --filter @packages/ui build',
			harness_build: 'pnpm harness:build',
			harness_check: 'pnpm harness:check',
			harness_test: 'pnpm harness:test',
			harness: 'pnpm harness:build && pnpm harness:check && pnpm harness:test',
		},
	};
}

function declaredBinding() {
	const binding = structuredClone(rawRealBinding());
	binding.tests = declaredTests();
	const kinds = declaredKinds();
	for (const environment of environmentsOf(binding)) {
		delete environment.scoped_checks;
		const source = environment.ui?.source;
		if (source === undefined) delete environment.ui;
		else environment.ui = { source };
		environment.checks = ['pnpm lint:no-comments'];
		environment.tests = [declaredUnit(), ...(kinds[environment.id] ? [kinds[environment.id]] : [])];
	}
	return binding;
}

describe('declared tests and environment checks', () => {
	test('should accept a binding whose environments declare tests and whose tests hold support and verification', () => {
		assert.deepEqual(
			outcome(() => validateProjectBinding(declaredBinding())),
			{ value: undefined },
		);
	});

	test('should accept a binding with no kind and with no optional test key', () => {
		const binding = declaredBinding();
		for (const environment of environmentsOf(binding)) environment.tests = [];
		delete binding.tests.services_check;
		delete binding.tests.verification.dist_build;
		delete binding.tests.verification.harness_build;
		delete binding.tests.verification.harness_check;
		delete binding.tests.verification.harness_test;
		delete binding.tests.verification.harness;
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should accept a binding with no dist_build', () => {
		const binding = declaredBinding();
		delete binding.tests.verification.dist_build;
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should accept an environment with no ui', () => {
		const binding = declaredBinding();
		const environment = environmentById(binding, 'web');
		delete environment.ui;
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	const UNKNOWN_KEYS = [
		['tests', (binding) => (binding.tests.burn_in_workflow = 'x'), 'tests.burn_in_workflow'],
		['a unit entry', (binding) => (environmentById(binding, 'web').tests[0].extra = 'x'), 'environments[web].tests[unit].extra'],
		['tests.verification', (binding) => (binding.tests.verification.burn_in_web = 'x'), 'tests.verification.burn_in_web'],
		['a test kind entry', (binding) => (environmentById(binding, 'web').tests[1].bogus = 'x'), 'environments[web].tests[web-evidence].bogus'],
		['the old tests.red', (binding) => (binding.tests.red = ['x']), 'tests.red'],
		['the old tests.close', (binding) => (binding.tests.close = ['x']), 'tests.close'],
		['an environments item', (binding) => (environmentById(binding, 'backend').bogus_key = 'x'), 'environments[backend].bogus_key'],
		['the ui of an environment', (binding) => (environmentById(binding, 'web').ui.evidence = 'x'), 'environments[web].ui.evidence'],
		[
			'the old scoped_checks of an environment',
			(binding) => (environmentById(binding, 'web').scoped_checks = ['x']),
			'environments[web].scoped_checks',
		],
	];
	for (const [label, edit, keyPath] of UNKNOWN_KEYS) {
		test(`should fail naming ${keyPath} when ${label} holds an unknown key`, () => {
			const binding = declaredBinding();
			edit(binding);
			assertFailureNames(
				failureMessage(() => validateProjectBinding(binding)),
				[keyPath],
			);
		});
	}

	test('should fail with one message naming every problem one per line in schema order when the binding holds several independent problems', () => {
		const binding = declaredBinding();
		delete binding.toolchain.unit_test_runner;
		environmentById(binding, 'web').scoped_checks = ['x'];
		binding.tests.red = ['x'];
		binding.tests.burn_in_workflow = 'x';
		const message = failureMessage(() => validateProjectBinding(binding));
		const lines = message.split('\n');
		assert.equal(lines.length, 4, message);
		for (const line of lines) assert.ok(line.startsWith('harness/project.yaml: '), line);
		const keyPaths = ['toolchain.unit_test_runner', 'environments[web].scoped_checks', 'tests.burn_in_workflow', 'tests.red'];
		keyPaths.forEach((keyPath, index) => {
			assert.ok(lines[index].includes(keyPath), `line ${index} "${lines[index]}" does not name ${keyPath}`);
		});
	});

	test('should report a value of the wrong type once and not walk its children when the section is not a mapping', () => {
		const binding = declaredBinding();
		binding.toolchain = 'pnpm';
		const message = failureMessage(() => validateProjectBinding(binding));
		assert.equal(message.split('\n').length, 1, message);
		assertFailureNames(message, ['harness/project.yaml: toolchain must be a mapping']);
		assert.ok(!message.includes('toolchain.package_manager'), message);
	});

	test('should name the missing key and every unknown key in one message in schema order when both are present', () => {
		const binding = declaredBinding();
		delete binding.tracker.issue_prefix;
		binding.tests.burn_in_workflow = 'x';
		environmentById(binding, 'backend').bogus_key = 'x';
		const lines = failureMessage(() => validateProjectBinding(binding)).split('\n');
		assert.equal(lines.length, 3, lines.join('\n'));
		assert.ok(lines[0].includes('environments[backend].bogus_key'), lines[0]);
		assert.ok(lines[1].includes('tests.burn_in_workflow'), lines[1]);
		assert.ok(lines[2].includes('tracker.issue_prefix') && lines[2].includes('is missing'), lines[2]);
	});

	test('should say scoped_checks was renamed to checks when an environment holds scoped_checks', () => {
		const binding = declaredBinding();
		environmentById(binding, 'web').scoped_checks = ['x'];
		const message = failureMessage(() => validateProjectBinding(binding));
		assert.ok(message.includes('environments[web].scoped_checks is not a known key'), message);
		assert.ok(message.includes('renamed to `checks`'), message);
	});

	for (const [keyPath, edit] of [
		['environments[web].ui.evidence', (binding) => (environmentById(binding, 'web').ui.evidence = 'x')],
		['tests.red', (binding) => (binding.tests.red = ['x'])],
		['tests.close', (binding) => (binding.tests.close = ['x'])],
	]) {
		test(`should append a removal hint after is not a known key when the binding holds ${keyPath}`, () => {
			const binding = declaredBinding();
			edit(binding);
			const message = failureMessage(() => validateProjectBinding(binding));
			assert.match(message, new RegExp(`${keyPath.replace(/[[\].]/g, '\\$&')} is not a known key — \\S`));
		});
	}

	test('should append a hint naming the UI source folder when an environment ui has no source', () => {
		const binding = declaredBinding();
		environmentById(binding, 'web').ui = {};
		const message = failureMessage(() => validateProjectBinding(binding));
		assert.match(message, /environments\[web\]\.ui\.source is missing — .*\bsource\b.*\bfolder\b/i);
	});

	for (const key of [
		'backend_unit',
		'package_filter_aliases',
		'root_typecheck',
		'shared',
		'stub_search_roots',
		'unit_file_run',
		'unit_project_alias',
		'web_typecheck_lint',
		'web_unit',
	]) {
		test(`should append a removal hint after is not a known key when the binding holds tests.verification.${key}`, () => {
			const binding = declaredBinding();
			binding.tests.verification[key] = 'x';
			const message = failureMessage(() => validateProjectBinding(binding));
			assert.match(message, new RegExp(`tests\\.verification\\.${key} is not a known key — \\S`));
		});
	}

	test('should accept a string tracker.project', () => {
		const binding = declaredBinding();
		binding.tracker.project = 'Acme Platform';
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should fail naming tracker.project when it is not a string', () => {
		const binding = declaredBinding();
		binding.tracker.project = 42;
		assertFailureNames(
			failureMessage(() => validateProjectBinding(binding)),
			['tracker.project', 'must be a string'],
		);
	});

	test('should fail the build naming the unknown tests key when the binding file holds one', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			Object.assign(binding, declaredBinding());
			binding.tests.verification.burn_in_web = 'x';
		});
		const build = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.ts')], { cwd: root, encoding: 'utf8' });
		assert.notEqual(build.status, 0, 'the build passed on an unknown tests key');
		assert.ok(build.stderr.includes('harness/project.yaml: tests.verification.burn_in_web'), build.stderr);
	});

	test('should leave the rest of the binding permissive when it holds an unknown key outside tests and environments', () => {
		const binding = declaredBinding();
		binding.product.extra_note = 'x';
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should add no harness environment to the generated tables when the binding has no tests.verification.harness', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		delete binding.tests.verification.harness;
		assert.deepEqual(
			{
				paths: renderEnvironmentPathsBlock(binding).includes('| harness |'),
				config: renderEnvironmentConfigBlock(binding).includes('| harness |'),
				batches: renderBatchStrategiesBlock(binding).includes('| harness |'),
			},
			{ paths: false, config: false, batches: false },
		);
	});
});

describe('conditional project lines', () => {
	const binding = { filled: { value: 'x', list: ['a'] }, empty: { value: '', list: [] } };

	function render(text, target = binding) {
		return renderProjectBlocks(text, target, {}, 'agent-factory/roles/demo.md');
	}

	test('should keep the rest of the line without its prefix when the key exists and is not empty', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-if:filled.value}} Run the thing.\nTail')),
			{ value: 'Head\nRun the thing.\nTail' },
		);
	});

	test('should keep the indentation without the prefix when the project-if line is indented and the key is not empty', () => {
		assert.deepEqual(
			outcome(() => render('Head\n  {{project-if:filled.value}} Run the thing.\nTail')),
			{ value: 'Head\n  Run the thing.\nTail' },
		);
	});

	test('should drop an indented project-if line when the key is empty', () => {
		assert.deepEqual(
			outcome(() => render('Head\n  {{project-if:empty.value}} Run the thing.\nTail')),
			{ value: 'Head\nTail' },
		);
	});

	for (const [title, tests, expected] of [
		['should keep a test_kinds line when an environment declares a test kind', [{ id: 'unit' }, { id: 'e2e' }], 'Run.'],
		['should drop a test_kinds line when the environments declare only unit tests', [{ id: 'unit' }], ''],
	]) {
		test(title, () => {
			assert.equal(render('{{project-if:test_kinds}} Run.', { environments: [{ id: 'api', tests }] }), expected);
		});
	}

	test('should validate the eval fixture binding with only the storefront ui-evidence kind and no none under tests', () => {
		const binding = loadProjectBinding(join(REPO_ROOT, 'agent-factory', 'evals', 'fixture'));
		assert.deepEqual(
			testKinds(binding).map(({ id, environment, skill, captures, in_session }) => ({ id, environment, skill, captures, in_session })),
			[{ id: 'ui-evidence', environment: 'storefront', skill: 'ui-evidence', captures: true, in_session: true }],
		);
		assert.equal(JSON.stringify(binding.tests).includes('"none"'), false);
	});

	test('should accept --retries=0 before the file and -g after it in the run of the eval fixture ui-evidence kind', () => {
		const binding = loadProjectBinding(join(REPO_ROOT, 'agent-factory', 'evals', 'fixture'));
		const template = testKinds(binding)[0]?.run_file ?? '';
		const file = 'apps/storefront/src/pages/home/renderHomePage.evidence.test.ts';
		const command = ['pnpm', 'exec', 'playwright', 'test', '--config', 'playwright.evidence.config.mjs'];
		assert.deepEqual(matchTemplate(template, [...command, file])?.files, [file]);
		assert.deepEqual(matchTemplate(template, [...command, '--retries=0', file, '-g', 'shows the heading'])?.files, [file]);
	});

	test('should keep the rest of the line when the key is a non-empty list', () => {
		assert.deepEqual(
			outcome(() => render('{{project-if:filled.list}} Run the thing.')),
			{ value: 'Run the thing.' },
		);
	});

	test('should drop the whole line when the key holds an empty string', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-if:empty.value}} Run the thing.\nTail')),
			{ value: 'Head\nTail' },
		);
	});

	test('should drop the whole line when the key holds an empty list', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-if:empty.list}} Run the thing.\nTail')),
			{ value: 'Head\nTail' },
		);
	});

	test('should drop the line when an optional key of the schema is absent from the binding', () => {
		const target = declaredBinding();
		delete target.tests.verification.dist_build;
		assert.deepEqual(
			outcome(() => render('Head\n{{project-if:tests.verification.dist_build}} Build it.\nTail', target)),
			{ value: 'Head\nTail' },
		);
	});

	test('should keep the line when an optional key of the schema is present in the binding', () => {
		assert.deepEqual(
			outcome(() => render('{{project-if:tests.verification.dist_build}} Build it.', declaredBinding())),
			{ value: 'Build it.' },
		);
	});

	test('should render a project-if line on tracker.project with the key when the binding has it', () => {
		const target = declaredBinding();
		target.tracker.project = 'Acme Platform';
		const text = 'Head\n{{project-if:tracker.project}} In the project {{project:tracker.project}}.\nTail';
		assert.deepEqual(
			outcome(() => renderProjectTokens(render(text, target), target, 'agent-factory/roles/demo.md')),
			{ value: 'Head\nIn the project Acme Platform.\nTail' },
		);
	});

	test('should drop a project-if line on tracker.project when the binding has no project', () => {
		const target = declaredBinding();
		delete target.tracker.project;
		const text = 'Head\n{{project-if:tracker.project}} In the project {{project:tracker.project}}.\nTail';
		assert.deepEqual(
			outcome(() => renderProjectTokens(render(text, target), target, 'agent-factory/roles/demo.md')),
			{ value: 'Head\nTail' },
		);
	});

	test('should fail naming the file and the key when the key is not in the schema', () => {
		assertFailureNames(
			failureMessage(() => render('{{project-if:tests.verification.burn_in_web}} Run it.', declaredBinding())),
			['agent-factory/roles/demo.md', 'tests.verification.burn_in_web'],
		);
	});

	test('should keep the rest of the line without its prefix when a project-unless key is empty', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-unless:empty.value}} Do it directly.\nTail')),
			{ value: 'Head\nDo it directly.\nTail' },
		);
	});

	test('should keep the indented line without its prefix when a project-unless key is an empty list', () => {
		assert.deepEqual(
			outcome(() => render('Head\n  {{project-unless:empty.list}} Do it directly.\nTail')),
			{ value: 'Head\n  Do it directly.\nTail' },
		);
	});

	test('should keep the line when a project-unless key of the schema is absent from the binding', () => {
		const target = declaredBinding();
		delete target.tests.verification.dist_build;
		assert.deepEqual(
			outcome(() => render('Head\n{{project-unless:tests.verification.dist_build}} Skip it.\nTail', target)),
			{ value: 'Head\nSkip it.\nTail' },
		);
	});

	test('should drop the line when a project-unless key is filled', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-unless:filled.value}} Do it directly.\nTail')),
			{ value: 'Head\nTail' },
		);
	});

	test('should drop the line when a project-unless key is a filled list', () => {
		assert.deepEqual(
			outcome(() => render('Head\n  {{project-unless:filled.list}} Do it directly.\nTail')),
			{ value: 'Head\nTail' },
		);
	});

	test('should fail naming project-unless, the file and the key when the key is not in the schema', () => {
		assertFailureNames(
			failureMessage(() => render('{{project-unless:tests.verification.burn_in_web}} Run it.', declaredBinding())),
			['agent-factory/roles/demo.md', 'tests.verification.burn_in_web', 'project-unless'],
		);
	});

	test('should keep naming project-if and not project-unless when a project-if key is not in the schema', () => {
		const message = failureMessage(() => render('{{project-if:tests.verification.burn_in_web}} Run it.', declaredBinding()));
		assert.ok(message.includes('project-if'), message);
		assert.ok(!message.includes('project-unless'), message);
	});

	test('should drop the line when a project-if key holds the string none', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-if:migrations.tool}} Run the thing.\nTail', { migrations: { tool: 'none' } })),
			{ value: 'Head\nTail' },
		);
	});

	test('should keep the line when a project-unless key holds the string none', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-unless:migrations.tool}} Do it directly.\nTail', { migrations: { tool: 'none' } })),
			{ value: 'Head\nDo it directly.\nTail' },
		);
	});

	test('should keep a project-if line when the key holds None with a capital', () => {
		assert.deepEqual(
			outcome(() => render('{{project-if:reports.none}} Run the thing.', { reports: { none: 'None' } })),
			{ value: 'Run the thing.' },
		);
	});

	test('should drop a project-unless line when the key holds None with a capital', () => {
		assert.deepEqual(
			outcome(() => render('Head\n{{project-unless:reports.none}} Do it directly.\nTail', { reports: { none: 'None' } })),
			{ value: 'Head\nTail' },
		);
	});

	test('should fail the build naming the key when a role holds a project-if line on a key outside the schema', () => {
		const root = createRunnableRepoCopy();
		appendToFile(root, 'agent-factory/roles/verify-runner.md', '{{project-if:tests.verification.nope}} Never.');
		const build = runBuildAt(root);
		assert.notEqual(build.status, 0, 'the build passed on a project-if of an unknown key');
		assert.ok(build.stderr.includes('tests.verification.nope'), build.stderr);
	});
});

describe('binding without the OpenSpec keys', () => {
	test('should carry no openspec section, no openspec_check verification command and no openspec review-excluded path in the repository binding', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		assert.deepEqual(
			{
				openspec: 'openspec' in binding,
				openspecCheck: 'openspec_check' in (binding.tests?.verification ?? {}),
				excluded: (binding.ci?.review_excluded_paths ?? []).filter((path) => path.startsWith('openspec')),
			},
			{ openspec: false, openspecCheck: false, excluded: [] },
		);
	});

	test('should validate the binding when it has no openspec section and no openspec_check command', () => {
		const binding = rawRealBinding();
		delete binding.openspec;
		delete binding.tests.verification.openspec_check;
		binding.ci.review_excluded_paths = binding.ci.review_excluded_paths.filter((path) => path !== 'openspec/**');
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should export no tasks binding reader from the binding module', () => {
		assert.equal('loadRepositoryTasksBinding' in projectBindingModule, false);
	});

	test('should export no OpenSpec renderer and no openspec-environments block from the build module', () => {
		assert.deepEqual(
			{
				config: 'renderOpenspecConfig' in buildModule,
				environments: 'renderOpenspecEnvironmentsBlock' in buildModule,
				block: 'openspec-environments' in PROJECT_BLOCK_RENDERERS,
				scopeLabelsBlock: 'tracker-scope-labels' in PROJECT_BLOCK_RENDERERS,
			},
			{ config: false, environments: false, block: false, scopeLabelsBlock: false },
		);
	});
});

describe('rule-app rank validation', () => {
	for (const [label, rank] of [
		['false', false],
		['the rank 0', 0],
	]) {
		test(`should accept a rules_app of ${label}`, () => {
			const binding = rawRealBinding();
			environmentsOf(binding)[0].rules_app = rank;
			assert.deepEqual(
				outcome(() => validateProjectBinding(binding)),
				{ value: undefined },
			);
		});
	}

	for (const [label, rank] of [
		['the rank -1', -1],
		['a fractional rank', 1.5],
		['true', true],
		['a numeric string', '2'],
		['null', null],
	]) {
		test(`should fail naming the environment and rules_app when rules_app is ${label}`, () => {
			let id = '';
			const message = failureMessage(() => {
				const binding = rawRealBinding();
				const environment = environmentsOf(binding)[0];
				id = environment.id;
				environment.rules_app = rank;
				validateProjectBinding(binding);
			});
			assertFailureNames(message, [id, 'rules_app']);
		});
	}
});

describe('scalar project tokens', () => {
	const binding = { tracker: { issue_prefix: 'ACME-' }, product: { name: 'Acme' } };

	test('should resolve a dotted key to its scalar value', () => {
		assert.deepEqual(
			outcome(() => resolveProjectKey(binding, 'tracker.issue_prefix')),
			{ value: 'ACME-' },
		);
	});

	test('should fail naming the key when the dotted key does not exist', () => {
		assertFailureNames(
			failureMessage(() => resolveProjectKey(binding, 'tracker.no_such_key')),
			['tracker.no_such_key'],
		);
	});

	test('should replace every project token of a text and leave other tokens untouched', () => {
		const text =
			'Issues {{project:tracker.issue_prefix}}123 and {{project:tracker.issue_prefix}}9 for {{project:product.name}} via {{explore}} and {{asset}}.\n';
		assert.deepEqual(
			outcome(() => renderProjectTokens(text, binding, 'agent-factory/roles/reviewer.md')),
			{ value: 'Issues ACME-123 and ACME-9 for Acme via {{explore}} and {{asset}}.\n' },
		);
	});

	test('should fail naming the file and the token when a project token names an unknown key', () => {
		assertFailureNames(
			failureMessage(() => renderProjectTokens('Paths {{project:enviroments.web.paths}}\n', binding, 'agent-factory/roles/reviewer.md')),
			['agent-factory/roles/reviewer.md', 'enviroments.web.paths'],
		);
	});

	test('should resolve tracker.issue_prefix to EVAL- in the fixture binding', () => {
		assert.deepEqual(
			outcome(() => resolveProjectKey(loadProjectBinding(REPO_ROOT), 'tracker.issue_prefix')),
			{ value: ISSUE_PREFIX },
		);
	});
});

describe('project blocks', () => {
	const binding = { marker: 'demo' };
	const renderers = { demo: (received) => `| ${received.marker} | one |\n| ${received.marker} | two |` };

	test('should replace a line holding only a block token by the output of its renderer', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('Head\n{{project-block:demo}}\nTail\n', binding, renderers, 'agent-factory/roles/orchestrator.md')),
			{ value: 'Head\n| demo | one |\n| demo | two |\nTail\n' },
		);
	});

	test('should fail naming the file and the block when the block name is unknown', () => {
		assertFailureNames(
			failureMessage(() => renderProjectBlocks('Head\n{{project-block:no-such-block}}\n', binding, renderers, 'agent-factory/roles/orchestrator.md')),
			['agent-factory/roles/orchestrator.md', 'no-such-block'],
		);
	});

	test('should register the environment-config, batch-strategies and test-commands renderers', () => {
		assert.deepEqual(
			['batch-strategies', 'environment-config', 'test-commands'].filter((name) => !Object.hasOwn(PROJECT_BLOCK_RENDERERS, name)),
			[],
		);
	});
});

describe('unresolved tokens', () => {
	test('should list every token left in a text', () => {
		assert.deepEqual(
			outcome(() => findUnresolvedTokens('Uses {{project:a.b}} and {{asset}} here.\n')),
			{ value: ['{{project:a.b}}', '{{asset}}'] },
		);
	});

	test('should list nothing for a text without tokens', () => {
		assert.deepEqual(
			outcome(() => findUnresolvedTokens('Plain text with { braces } only.\n')),
			{ value: [] },
		);
	});

	test('should fail naming the file and the token when a token is left', () => {
		assertFailureNames(
			failureMessage(() => assertTokensResolved('Left {{no-such-token}} here.\n', 'agent-factory/skills/task/SKILL.md')),
			['agent-factory/skills/task/SKILL.md', '{{no-such-token}}'],
		);
	});

	test('should pass a text without tokens', () => {
		assert.deepEqual(
			outcome(() => assertTokensResolved('Plain text.\n', 'agent-factory/roles/orchestrator.md')),
			{ value: undefined },
		);
	});
});

describe('generated roles, instructions and rules', () => {
	test('should render a scalar token of a role source for every provider', () => {
		const root = createRepoCopy();
		writeRole(root, 'reviewer', 'Reviewer intro\nIssues look like {{project:tracker.issue_prefix}}123.\n');
		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(claude.includes(`Issues look like ${ISSUE_PREFIX}123.`), 'Claude reviewer lacks the resolved token');
		assert.ok(codex.includes(`Issues look like ${ISSUE_PREFIX}123.`), 'Codex reviewer lacks the resolved token');
		assert.ok(!claude.includes('{{project:'));
		assert.ok(!codex.includes('{{project:'));
	});

	test('should resolve includes first, then project tokens, then provider tokens', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.tracker.issue_prefix = 'ACME-{{explore}}-';
		});
		writeRole(root, 'review-core', 'Core prefix {{project:tracker.issue_prefix}} done.\n');
		writeRole(root, 'reviewer', 'Reviewer intro\n{{include:review-core}}\nReviewer outro\n');
		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(claude.includes('Core prefix ACME-Explore- done.'), 'Claude reviewer did not render the provider token inside the project value');
		assert.ok(codex.includes('Core prefix ACME-explore- done.'), 'Codex reviewer did not render the provider token inside the project value');
	});

	test('should render a scalar token of the instructions into CLAUDE.md and AGENTS.md', () => {
		const root = createRepoCopy();
		appendToFile(root, 'harness/instructions.md', 'Prefijo de issue: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), 'CLAUDE.md').includes(`Prefijo de issue: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), 'AGENTS.md').includes(`Prefijo de issue: ${ISSUE_PREFIX}\n`));
	});

	test('should render a scalar token of a rule into its Claude rule and its app AGENTS.md', () => {
		const root = createRepoCopy();
		appendToFile(root, 'harness/rules/backend.md', 'Issue prefix: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), '.claude/rules/backend.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), 'apps/backend/AGENTS.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
	});

	test('should render a scalar token of a process skill for every provider', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/skills/task/SKILL.md', 'Issue prefix: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), '.claude/skills/task/SKILL.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), '.codex/skills/task/SKILL.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
	});

	test('should fail naming the role file and the token when a role names an unknown key', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/roles/reviewer.md', 'Paths: {{project:enviroments.web.paths}}');
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['reviewer.md', 'enviroments.web.paths'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			['reviewer.md', 'enviroments.web.paths'],
		);
	});

	test('should fail naming the role file and the block when a role names an unknown block', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/roles/reviewer.md', '{{project-block:no-such-block}}');
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['reviewer.md', 'no-such-block'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			['reviewer.md', 'no-such-block'],
		);
	});

	test('should fail naming the role file and the token when a role keeps an unresolved token', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/roles/reviewer.md', 'Left over {{no-such-token}} here.');
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['reviewer.md', '{{no-such-token}}'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			['reviewer.md', '{{no-such-token}}'],
		);
	});

	test('should fail naming the skill file and the token when a process skill names an unknown key', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/skills/task/SKILL.md', 'Paths: {{project:enviroments.web.paths}}');
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['task/SKILL.md', 'enviroments.web.paths'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			['task/SKILL.md', 'enviroments.web.paths'],
		);
	});

	test('should fail naming the skill file and the token when a process skill keeps an unresolved token', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/skills/deliver-pr/SKILL.md', 'Left over {{no-such-token}} here.');
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['deliver-pr/SKILL.md', '{{no-such-token}}'],
		);
		assertFailureNames(
			failureMessage(() => buildCodexManifest(root)),
			['deliver-pr/SKILL.md', '{{no-such-token}}'],
		);
	});

	test('should keep a role inline {{include:<name>}} mention without failing the leftover check for every provider', () => {
		const root = createRepoCopy();
		const mention = 'Write `{{include:review-core}}` on its own line to include the core.';
		writeRole(root, 'reviewer', `Reviewer intro\n${mention}\n`);
		assert.deepEqual(
			outcome(() => [
				fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md').includes(mention),
				fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml').includes(mention),
			]),
			{ value: [true, true] },
		);
	});

	test('should fail naming the role file and the other token when a role keeps an inline include mention and another leftover', () => {
		const root = createRepoCopy();
		writeRole(root, 'reviewer', 'Reviewer intro\nWrite `{{include:review-core}}` on its own line.\nLeft over {{no-such-token}} here.\n');
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = failureMessage(() => build(root));
			assertFailureNames(message, ['reviewer.md', '{{no-such-token}}']);
			assert.ok(!message.includes('{{include:review-core}}'), `failure "${message}" names the exempt include mention`);
		}
	});

	test('should fail naming the skill file and the token when a process skill keeps an inline include mention', () => {
		const root = createRepoCopy();
		appendToFile(root, 'agent-factory/skills/task/SKILL.md', 'Write `{{include:review-core}}` on its own line.');
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			assertFailureNames(
				failureMessage(() => build(root)),
				['task/SKILL.md', '{{include:review-core}}'],
			);
		}
	});

	test('should copy a domain skill carrying an unknown literal token unchanged without failing', () => {
		const root = createRepoCopy();
		const skillDir = join(root, '.agents', 'skills', 'fake-domain-skill');
		mkdirSync(skillDir, { recursive: true });
		const skill = [
			'---',
			'name: fake-domain-skill',
			'description: Domain skill with a literal placeholder.',
			'---',
			'',
			'Render {{asset}} and {{whatever}} as written.',
			'',
		].join('\n');
		writeFileSync(join(skillDir, 'SKILL.md'), skill);
		assert.equal(fileOf(buildClaudeManifest(root), '.claude/skills/fake-domain-skill/SKILL.md'), skill);
		assert.equal(fileOf(buildCodexManifest(root), '.codex/skills/fake-domain-skill/SKILL.md'), skill);
	});

	test('should generate every skill folder for every provider when a folder carries a name the build once skipped', () => {
		const root = createRepoCopy();
		const names = ['terraform-specialist', 'vercel-react-best-practices'];
		for (const name of names) {
			const skillDir = join(root, '.agents', 'skills', name);
			rmSync(skillDir, { recursive: true, force: true });
			mkdirSync(skillDir, { recursive: true });
			writeFileSync(join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: Third-party skill copied as written.\n---\n\nBody of ${name}.\n`);
		}

		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);

		for (const name of names) {
			const skill = readFileSync(join(root, '.agents', 'skills', name, 'SKILL.md'), 'utf8');
			assert.equal(fileOf(claude, `.claude/skills/${name}/SKILL.md`), skill);
			assert.equal(fileOf(codex, `.codex/skills/${name}/SKILL.md`), skill);
		}
	});
});

describe('environment and test-command blocks', () => {
	test('should give the Environment Config table of the regenerated orchestrator one row per binding environment, then the harness row, with each value of the binding', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const harnessRow = { ...harnessEnvironmentOf(binding), tests: [{ id: 'unit', run: binding.tests.verification.harness }] };
		const expected = [...environmentsOf(binding), harnessRow].map((environment) => ({
			id: environment.id,
			docsPath: backticked(environment.docs.path),
			readInFull: environment.docs.read_in_full.join(', '),
			missingSkillParts: [],
			testCommand: unitTestOf(environment)?.run === undefined ? EMPTY_CELL : backticked(unitTestOf(environment).run),
			paths: environment.paths.map(backticked).join(', '),
		}));
		for (const orchestrator of [CLAUDE_ORCHESTRATOR, CODEX_ORCHESTRATOR]) {
			const environments = [...environmentsOf(binding), harnessEnvironmentOf(binding)];
			const rows = generatedRows(regenerated(orchestrator), ENVIRONMENT_CONFIG_HEADING).map((cells, index) => ({
				id: cells[0],
				docsPath: cells[1],
				readInFull: cells[2],
				missingSkillParts: (environments[index]?.skills ?? [])
					.flatMap(({ topic, names }) => [topic, ...names])
					.filter((part) => !cells[3].includes(part)),
				testCommand: cells[4],
				paths: cells[6],
			}));
			assert.deepEqual(rows, expected, `${orchestrator} Environment Config does not follow the binding`);
		}
	});

	test('should give the Batch Strategies table of the regenerated orchestrator one row per binding environment, then the harness row, with its batch values', () => {
		const binding = rawRealBinding();
		const expected = [...environmentsOf(binding), HARNESS_ENVIRONMENT].map(({ id, batch }) => [
			id,
			batch.green_batches,
			batch.strategy,
			batch.parallel,
		]);
		for (const orchestrator of [CLAUDE_ORCHESTRATOR, CODEX_ORCHESTRATOR]) {
			assert.deepEqual(
				generatedRows(regenerated(orchestrator), BATCH_STRATEGIES_HEADING),
				expected,
				`${orchestrator} Batch Strategies does not follow the binding`,
			);
		}
	});

	test('should render the Batch Strategies block with exactly one header row', () => {
		assert.deepEqual(
			outcome(() => headerRows(renderBatchStrategiesBlock(loadProjectBinding(REPO_ROOT)).split('\n')).length),
			{ value: 1 },
		);
	});

	test('should give the Batch Strategies section of the regenerated orchestrator exactly one header row for every provider', () => {
		assert.deepEqual(
			[CLAUDE_ORCHESTRATOR, CODEX_ORCHESTRATOR].map((path) => [path, headerRows(sectionLines(regenerated(path), BATCH_STRATEGIES_HEADING)).length]),
			[
				[CLAUDE_ORCHESTRATOR, 1],
				[CODEX_ORCHESTRATOR, 1],
			],
		);
	});

	test('should give the test-command table of the regenerated CLAUDE.md and AGENTS.md one row per distinct gate command with its environments', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const harness = binding.tests.verification.harness;
		const gates = [
			...binding.environments.map((environment) => ({ id: environment.id, commands: gateCommands(environment) })),
			{ id: 'harness', commands: [harness, binding.ci.lint_files.replace('<file> <file> …', 'harness scripts')] },
		];
		const commands = [...new Set(gates.flatMap((gate) => gate.commands))];
		const expected = commands.map((command) => [
			gates
				.filter((gate) => gate.commands.includes(command))
				.map((gate) => gate.id)
				.join(', '),
			backticked(command),
		]);
		for (const output of ['CLAUDE.md', 'AGENTS.md']) {
			assert.deepEqual(generatedRows(regenerated(output), TEST_COMMANDS_HEADING), expected, `${output} test commands do not follow the binding`);
		}
	});

	test('should place a new environment row before the harness row in both orchestrator tables for every provider', () => {
		const root = createRepoCopy();
		cpSync(join(root, 'harness', 'rules', 'web.md'), join(root, 'harness', 'rules', `${NEW_ENVIRONMENT}.md`));
		editBindingAt(root, addDesktopEnvironment);
		const orchestrators = [
			['Claude orchestrator', fileOf(buildClaudeManifest(root), CLAUDE_ORCHESTRATOR)],
			['Codex orchestrator', fileOf(buildCodexManifest(root), CODEX_ORCHESTRATOR)],
		];
		for (const [label, body] of orchestrators) {
			for (const heading of [ENVIRONMENT_CONFIG_HEADING, BATCH_STRATEGIES_HEADING]) {
				const lines = sectionLines(body, heading);
				const shared = rowIndex(lines, 'shared');
				const added = rowIndex(lines, NEW_ENVIRONMENT);
				const harness = rowIndex(lines, 'harness');
				assert.ok(added > shared, `${label} ${heading} has no ${NEW_ENVIRONMENT} row after the shared row`);
				assert.ok(harness > added, `${label} ${heading} does not keep the harness row after the ${NEW_ENVIRONMENT} row`);
			}
		}
	});

	test('should render a gate command shared by two environments once in CLAUDE.md and AGENTS.md', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			for (const id of ['web', 'shared']) environmentById(binding, id).checks = [PACKAGE_COMMAND];
		});
		const outputs = [
			['CLAUDE.md', fileOf(buildClaudeManifest(root), 'CLAUDE.md')],
			['AGENTS.md', fileOf(buildCodexManifest(root), 'AGENTS.md')],
		];
		for (const [label, text] of outputs) {
			const rows = text.split('\n').filter((line) => line.includes(PACKAGE_COMMAND) && line.startsWith('|'));
			assert.deepEqual(rows, [`| web, shared | \`${PACKAGE_COMMAND}\` |`], label);
		}
	});
});

describe('values derived from the binding', () => {
	test('should derive the rule apps in their current order', () => {
		assert.deepEqual(
			outcome(() => ruleAppsFromBinding(loadProjectBinding(REPO_ROOT))),
			{ value: ['web', 'backend'] },
		);
	});

	test('should render the CLAUDE.md header from the binding product as the regenerated CLAUDE.md begins', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		assert.deepEqual(
			outcome(() => {
				const header = renderClaudeInstructionsAppendix(binding);
				return [header.startsWith(claudeHeaderStart(binding)), regenerated('CLAUDE.md').startsWith(header)];
			}),
			{ value: [true, true] },
		);
	});

	test('should render the AGENTS.md header from the binding product as the regenerated AGENTS.md begins', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		assert.deepEqual(
			outcome(() => [renderCodexAgentsAppendix(binding).startsWith(codexHeader(binding)), regenerated('AGENTS.md').startsWith(codexHeader(binding))]),
			{ value: [true, true] },
		);
	});

	test('should render one Codex appendix per Codex role', () => {
		assert.deepEqual(
			outcome(() => Object.keys(renderCodexRoleAppendices(loadProjectBinding(REPO_ROOT))).sort()),
			{ value: [...CODEX_APPENDIX_ROLES].sort() },
		);
	});

	test('should build the verify-runner Codex agent file when the codex build runs', () => {
		assert.deepEqual(
			outcome(() => buildCodexManifest(REPO_ROOT).files.some((entry) => entry.path === '.codex/agents/verify-runner.toml')),
			{ value: true },
		);
	});

	test('should list the deliverer in the orchestrator sub-agent allowlist of AGENTS.md and of the Codex orchestrator appendix when the deliverer role exists', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const allowlistNames = (text) => (/agent_type` ∈ \{([^}]*)\}/.exec(text)?.[1] ?? '').match(/"[^"]+"/g) ?? [];
		assert.deepEqual(
			outcome(() => [
				allowlistNames(renderCodexAgentsAppendix(binding)).includes('"deliverer"'),
				allowlistNames(renderCodexRoleAppendices(binding).orchestrator ?? '').includes('"deliverer"'),
			]),
			{ value: [true, true] },
		);
	});

	test('should list the verify-runner in the orchestrator sub-agent allowlist of AGENTS.md and of the Codex orchestrator appendix when the verify-runner role exists', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const allowlistNames = (text) => (/agent_type` ∈ \{([^}]*)\}/.exec(text)?.[1] ?? '').match(/"[^"]+"/g) ?? [];
		assert.deepEqual(
			outcome(() => [
				allowlistNames(renderCodexAgentsAppendix(binding)).includes('"verify-runner"'),
				allowlistNames(renderCodexRoleAppendices(binding).orchestrator ?? '').includes('"verify-runner"'),
			]),
			{ value: [true, true] },
		);
	});

	test('should name a process skill folder that exists for every process skill', () => {
		const skills = readdirSync(join(REPO_ROOT, 'agent-factory', 'skills')).filter((name) =>
			statSync(join(REPO_ROOT, 'agent-factory', 'skills', name)).isDirectory(),
		);
		assert.deepEqual(
			PROCESS_SKILLS.filter((name) => !skills.includes(name)),
			[],
		);
		assert.deepEqual(
			skills.filter((name) => name.startsWith('openspec-')),
			[],
		);
	});

	test('should list the explore and plan-audit process skills and no openspec skill when the OpenSpec skills are gone', () => {
		assert.deepEqual(
			{
				listed: ['explore', 'plan-audit'].filter((name) => !PROCESS_SKILLS.includes(name)),
				openspec: PROCESS_SKILLS.filter((name) => name.startsWith('openspec-')),
			},
			{ listed: [], openspec: [] },
		);
	});

	test('should carry the explore and plan-audit skills under the renamed name in both manifests and no openspec skill', () => {
		const manifests = [
			['claude', buildClaudeManifest(REPO_ROOT), '.claude'],
			['codex', buildCodexManifest(REPO_ROOT), '.codex'],
		];
		assert.deepEqual(
			manifests.map(([provider, manifest, folder]) => ({
				provider,
				openspec: manifest.files.map((entry) => entry.path).filter((path) => path.includes('/skills/openspec-')),
				renamed: ['explore', 'plan-audit'].filter((name) => !manifest.files.some((entry) => entry.path === `${folder}/skills/${name}/SKILL.md`)),
			})),
			manifests.map(([provider]) => ({ provider, openspec: [], renamed: [] })),
		);
	});

	test('should name the renamed skill in the frontmatter of the explore and plan-audit sources', () => {
		assert.deepEqual(
			['explore', 'plan-audit'].filter((name) => {
				const file = join(REPO_ROOT, 'agent-factory', 'skills', name, 'SKILL.md');
				return !existsSync(file) || !new RegExp(`^name: ${name}$`, 'm').test(readFileSync(file, 'utf8'));
			}),
			[],
		);
	});

	test('should register explore-implement as a process skill, name it in its source and ship it in both manifests when the flow runs end to end', () => {
		const source = join(REPO_ROOT, 'agent-factory', 'skills', 'explore-implement', 'SKILL.md');
		const manifests = [
			[buildClaudeManifest(REPO_ROOT), '.claude'],
			[buildCodexManifest(REPO_ROOT), '.codex'],
		];
		assert.deepEqual(
			{
				processSkill: PROCESS_SKILLS.includes('explore-implement'),
				named: existsSync(source) && /^name: explore-implement$/m.test(readFileSync(source, 'utf8')),
				shipped: manifests.map(([manifest, folder]) => manifest.files.some((entry) => entry.path === `${folder}/skills/explore-implement/SKILL.md`)),
			},
			{ processSkill: true, named: true, shipped: [true, true] },
		);
	});

	test('should delete the archive and to-linear skill sources', () => {
		assert.deepEqual(
			['openspec-archive-change', 'openspec-to-linear', 'openspec-explore', 'openspec-audit-proposal'].filter((name) =>
				existsSync(join(REPO_ROOT, '.agents', 'skills', name)),
			),
			[],
		);
	});

	const REMOVED_SKILL_NAMES = [`${'openspec'}-${'propose'}`, `${'openspec'}-${'review-proposal'}`, `${'curate'}-${'learnings'}`];

	test('should keep the removed proposal and curate skills out of PROCESS_SKILLS and out of both manifests when the flow plans in Linear', () => {
		const skillDirectories = REMOVED_SKILL_NAMES.filter((name) => existsSync(join(REPO_ROOT, '.agents', 'skills', name)));
		const manifestPaths = [
			...buildClaudeManifest(REPO_ROOT).files.map((entry) => entry.path),
			...buildCodexManifest(REPO_ROOT).files.map((entry) => entry.path),
		].filter((path) => REMOVED_SKILL_NAMES.some((name) => path.includes(`/skills/${name}/`)));
		assert.deepEqual(
			{
				process: PROCESS_SKILLS.filter((name) => REMOVED_SKILL_NAMES.includes(name)),
				skillDirectories,
				manifestPaths,
			},
			{ process: [], skillDirectories: [], manifestPaths: [] },
		);
	});

	test('should register no role with the removed propose skill and name explore in the artifact and proposal batches', () => {
		const { roles } = parseYaml(readFileSync(join(REPO_ROOT, 'agent-factory', 'roles.yaml'), 'utf8'));
		const removed = REMOVED_SKILL_NAMES[0];
		const registrations = Object.entries(roles).flatMap(([role, definition]) => [
			...(definition.skills ?? []).filter((name) => name === removed).map(() => `${role} skills`),
			...Object.entries(definition.batch_skills ?? {}).flatMap(([batch, names]) => (names.includes(removed) ? [`${role} batch ${batch}`] : [])),
		]);
		assert.deepEqual(registrations, []);
		assert.ok(roles.developer.batch_skills.artifact.includes('explore'), 'developer artifact batch lacks explore');
		assert.ok(roles['proposal-reviewer'].batch_skills.proposal.includes('explore'), 'proposal-reviewer proposal batch lacks explore');
	});

	test('should register the design-reviewer as a read-only support role with the reviewer hooks and no skill in roles.yaml', () => {
		const { roles } = parseYaml(readFileSync(join(REPO_ROOT, 'agent-factory', 'roles.yaml'), 'utf8'));
		const design = roles['design-reviewer'];
		assert.deepEqual(
			design === undefined
				? null
				: { tier: design.tier, hooks: design.hooks, canEdit: design['can-edit-source'], canVerify: design['can-verify'], skills: design.skills },
			{
				tier: 'support',
				hooks: roles.reviewer.hooks,
				canEdit: false,
				canVerify: false,
				skills: [],
			},
		);
	});

	test('should register no openspec skill in any role of roles.yaml', () => {
		const { roles } = parseYaml(readFileSync(join(REPO_ROOT, 'agent-factory', 'roles.yaml'), 'utf8'));
		const registrations = Object.entries(roles).flatMap(([role, definition]) => [
			...(definition.skills ?? []).filter((name) => name.startsWith('openspec-')).map((name) => `${role} skills ${name}`),
			...Object.entries(definition.batch_skills ?? {}).flatMap(([batch, names]) =>
				names.filter((name) => name.startsWith('openspec-')).map((name) => `${role} batch ${batch} ${name}`),
			),
		]);
		assert.deepEqual(registrations, []);
	});

	test('should find no mention of the removed skills or of the specs directory in the harness sources when the flow plans in Linear', () => {
		const patterns = [`${'openspec'}-${'propose'}`, `${'openspec'}-${'review-proposal'}`, `${'openspec'}/${'specs'}`];
		const result = spawnSync(
			'git',
			[
				'grep',
				'--no-index',
				'--exclude-standard',
				'-n',
				'-F',
				...patterns.flatMap((pattern) => ['-e', pattern]),
				'--',
				'.',
				':(exclude)*.test.mjs',
				':(exclude)node_modules',
			],
			{ cwd: PACKAGE_DIR, encoding: 'utf8' },
		);
		assert.deepEqual(result.stdout.split('\n').filter(Boolean), []);
		assert.equal(result.error, undefined);
		assert.equal(result.status, 1);
	});
});

describe('generated outputs without the OpenSpec configuration', () => {
	test('should write no openspec/config.yaml in the manifest', () => {
		assert.deepEqual(
			buildManifest(REPO_ROOT)
				.files.map((entry) => entry.path)
				.filter((path) => path.startsWith('openspec/')),
			[],
		);
	});

	test('should name every environment label of the binding in the generated explore skill environments table', () => {
		const explore = fileOf(buildClaudeManifest(REPO_ROOT), '.claude/skills/explore/SKILL.md');
		assert.deepEqual(
			environmentsOf(loadProjectBinding(REPO_ROOT)).filter((environment) => !explore.includes(environment.label)),
			[],
		);
	});
});

describe('generated .gitattributes', () => {
	test('should mark no openspec path as generated in the regenerated .gitattributes', () => {
		assert.deepEqual(
			regenerated(GITATTRIBUTES)
				.split('\n')
				.filter((line) => line.includes('openspec')),
			[],
		);
	});

	test('should mark both provider mode directories as generated in the regenerated .gitattributes', () => {
		const entries = ['.claude/agent-modes/** linguist-generated=true', '.codex/agent-modes/** linguist-generated=true'];
		const problems = [];
		for (const [label, text] of [['regenerated', regenerated(GITATTRIBUTES)]]) {
			const lines = text.split('\n');
			for (const entry of entries) if (!lines.includes(entry)) problems.push(`the ${label} ${GITATTRIBUTES} lacks "${entry}"`);
		}
		assert.deepEqual(problems, []);
	});
});

function domainSkillProblems(environment, skills) {
	const registered = environment.skills.flatMap(({ names }) => names);
	return skills.flatMap((skill) => [
		...(registered.includes(skill) ? [] : [`${environment.id}: ${skill} is not in its skills`]),
		...(existsSync(join(REPO_ROOT, '.agents', 'skills', skill, 'SKILL.md')) ? [] : [`${environment.id}: ${skill} has no SKILL.md`]),
	]);
}

function domainDesignProblems(environment) {
	const paths = environment.domain_design_paths ?? [];
	const skills = environment.domain_design_skills;
	if (!Array.isArray(skills)) return [`${environment.id}: no domain_design_skills list`];
	const unskilled = paths.length > 0 && skills.length === 0 ? [`${environment.id}: domain design paths without domain design skills`] : [];
	return [...unskilled, ...domainSkillProblems(environment, skills)];
}

describe('domain design skills of the binding', () => {
	test('should give every environment with domain design paths registered domain design skills that exist', () => {
		assert.deepEqual(environmentsOf(rawRealBinding()).flatMap(domainDesignProblems), []);
	});
});

describe('id selector of project keys', () => {
	const binding = {
		environments: [
			{ id: 'web', label: 'Web', paths: ['apps/web/'] },
			{ id: 'backend', label: 'Backend', paths: ['apps/backend/', 'apps/worker/'] },
		],
		test_commands: [{ label: 'Web', command: 'pnpm web' }],
	};

	test('should select the environment with that id when a segment follows the environments list', () => {
		assert.deepEqual(
			outcome(() => [resolveProjectKey(binding, 'environments.backend.paths'), resolveProjectKey(binding, 'environments.web.label')]),
			{ value: ['apps/backend/, apps/worker/', 'Web'] },
		);
	});

	test('should fail naming the key when no environment has that id', () => {
		assertFailureNames(
			failureMessage(() => resolveProjectKey(binding, 'environments.integrations.paths')),
			['environments.integrations.paths'],
		);
	});

	test('should fail naming the key when the entries of the list carry no id', () => {
		assertFailureNames(
			failureMessage(() => resolveProjectKey(binding, 'test_commands.Web.command')),
			['test_commands.Web.command'],
		);
	});

	test('should resolve an environment selected by id in the repository binding', () => {
		const repository = loadProjectBinding(REPO_ROOT);
		assert.deepEqual(
			outcome(() => resolveProjectKey(repository, 'environments.backend.docs.path')),
			{ value: environmentById(repository, 'backend').docs.path },
		);
	});

	for (const key of ['enviroments.web.paths', 'environments.no-such-environment.paths', 'environments.web.no_such_key']) {
		test(`should fail naming ${key} when the repository binding has no such key`, () => {
			assertFailureNames(
				failureMessage(() => resolveProjectKey(loadProjectBinding(REPO_ROOT), key)),
				[key],
			);
		});
	}

	test('should render an id-selected project token of a role source for every provider', () => {
		const root = createRepoCopy();
		writeRole(
			root,
			'reviewer',
			'Reviewer intro\nBackend docs: {{project:environments.backend.docs.path}} ({{project:environments.backend.label}}).\n',
		);
		const backend = environmentById(readBindingAt(root), 'backend');
		const expected = `Backend docs: ${backend.docs.path} (${backend.label}).`;
		assert.deepEqual(
			outcome(() => [
				fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md').includes(expected),
				fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml').includes(expected),
			]),
			{ value: [true, true] },
		);
	});
});

describe('project block indentation', () => {
	const renderers = { demo: () => 'first\n\n  nested\nlast' };

	test('should prefix every non-empty rendered line with the indentation of an indented block line', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('Head\n    {{project-block:demo}}\nTail\n', {}, renderers, 'agent-factory/roles/orchestrator.md')),
			{ value: 'Head\n    first\n\n      nested\n    last\nTail\n' },
		);
	});

	test('should keep a tab indentation of the block line on every non-empty rendered line', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('\t{{project-block:demo}}\n', {}, renderers, 'agent-factory/roles/orchestrator.md')),
			{ value: '\tfirst\n\n\t  nested\n\tlast\n' },
		);
	});

	test('should render a column-0 block line unchanged', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('{{project-block:demo}}\n', {}, renderers, 'agent-factory/roles/orchestrator.md')),
			{ value: 'first\n\n  nested\nlast\n' },
		);
	});
});

describe('blocks rendered from binding values', () => {
	test('should register every project block the roles and process skills use', () => {
		const used = [...new Set(BLOCK_PLACEMENTS.map(({ block }) => block))];
		assert.deepEqual(
			used.filter((name) => !Object.hasOwn(PROJECT_BLOCK_RENDERERS, name)),
			[],
		);
	});

	for (const { block, key } of BINDING_TEXT_BLOCKS) {
		test(`should render the ${block} block as the binding value ${key.join('.')} without its trailing whitespace`, () => {
			const binding = structuredClone(loadProjectBinding(REPO_ROOT));
			const owner = key.slice(0, -1).reduce((value, segment) => value[segment], binding);
			owner[key.at(-1)] = 'Line one\n  Line two\n\n';
			assert.deepEqual(
				outcome(() => PROJECT_BLOCK_RENDERERS[block](binding)),
				{ value: 'Line one\n  Line two' },
			);
		});
	}

	test('should hold the widened follow-up template heading in the binding', () => {
		assert.deepEqual(
			outcome(() => PROJECT_BLOCK_RENDERERS['report-follow-up-template'](loadProjectBinding(REPO_ROOT)).split('\n')[0]),
			{ value: '### 🔧 N. <short title> (<report and finding, or file:line and evidence>)' },
		);
	});

	test('should hold the doubt template heading in the binding', () => {
		assert.deepEqual(
			outcome(() => PROJECT_BLOCK_RENDERERS['report-doubt-template'](loadProjectBinding(REPO_ROOT)).split('\n')[0]),
			{ value: '### ❓ Doubt: <title>' },
		);
	});

	for (const { block, source, outputs } of BLOCK_PLACEMENTS) {
		test(`should render the ${block} block of ${source} at the indentation of its block line in every provider output`, () => {
			const expected = indentedBlock(PROJECT_BLOCK_RENDERERS[block](loadProjectBinding(REPO_ROOT)), blockIndentation(committed(source), block));
			assert.deepEqual(
				outputs.filter((output) => !regenerated(output).includes(expected)),
				[],
			);
		});
	}

	test('should render the follow-up template from the binding in the summary step and deliver-pr for every provider', () => {
		const root = createRepoCopy();
		const marker = '### N. <follow-up marker from the binding>';
		editBindingAt(root, (binding) => {
			binding.reports.templates.follow_up = `${marker}\nQué: <one line>.`;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, CLAUDE_SUMMARY_STEP),
				fileOf(codex, CODEX_SUMMARY_STEP),
				fileOf(claude, '.claude/skills/deliver-pr/SKILL.md'),
				fileOf(codex, '.codex/skills/deliver-pr/SKILL.md'),
			].map((text) => text.includes(marker)),
			[true, true, true, true],
		);
	});

	test('should render the doubt template from the binding in the summary step and deliver-pr for every provider', () => {
		const root = createRepoCopy();
		const marker = '### ❓ Doubt marker from the binding';
		editBindingAt(root, (binding) => {
			binding.reports.templates.doubt = `${marker}\n**Pregunta:** <one line>`;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, CLAUDE_SUMMARY_STEP),
				fileOf(codex, CODEX_SUMMARY_STEP),
				fileOf(claude, '.claude/skills/deliver-pr/SKILL.md'),
				fileOf(codex, '.codex/skills/deliver-pr/SKILL.md'),
			].map((text) => text.includes(marker)),
			[true, true, true, true],
		);
	});

	test('should append a hint naming the template project.yaml when the binding has no reports.templates.doubt', () => {
		const binding = declaredBinding();
		delete binding.reports.templates.doubt;
		const message = failureMessage(() => validateProjectBinding(binding));
		assert.match(message, /reports\.templates\.doubt is missing — .*template.*project\.yaml/i);
	});

	test('should render the summary template and the local hook coverage from the binding for every provider', () => {
		const root = createRepoCopy();
		const summary = '## Summary marker from the binding';
		const coverage = '- Coverage marker from the binding';
		editBindingAt(root, (binding) => {
			binding.reports.templates.summary = summary;
			binding.ci.templates.local_hook_coverage = coverage;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, CLAUDE_SUMMARY_STEP).includes(summary),
				fileOf(codex, CODEX_SUMMARY_STEP).includes(summary),
				fileOf(claude, '.claude/skills/code-review-pr/SKILL.md').includes(coverage),
				fileOf(codex, '.codex/skills/code-review-pr/SKILL.md').includes(coverage),
			],
			[true, true, true, true],
		);
	});
});

describe('environment tables of the process skills', () => {
	function withNewEnvironment(binding) {
		const edited = withDesktop(binding);
		const added = environmentById(edited, NEW_ENVIRONMENT);
		added.paths = [NEW_ENVIRONMENT_PATH];
		added.explore_signal = NEW_ENVIRONMENT_SIGNAL;
		return edited;
	}

	test('should render one explore-environments row per environment in tasks_rank order and no harness row', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const expected = [...environmentsOf(binding)]
			.sort((first, second) => first.tasks_rank - second.tasks_rank)
			.map((environment) => [environment.explore_signal, `${environment.label} (\`${environment.paths[0].replace(/\/$/, '')}\`)`]);
		assert.deepEqual(
			outcome(() => dataRows(renderExploreEnvironmentsBlock(binding)).map(tableCells)),
			{ value: expected },
		);
	});

	test('should move an environment in the explore-environments rows when its tasks_rank changes', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		const ranks = environmentsOf(binding).map((environment) => environment.tasks_rank);
		const first = [...environmentsOf(binding)].sort((one, other) => one.tasks_rank - other.tasks_rank)[0];
		first.tasks_rank = Math.max(...ranks) + 1;
		assert.deepEqual(
			outcome(() => tableCells(dataRows(renderExploreEnvironmentsBlock(binding)).at(-1))[0]),
			{ value: first.explore_signal },
		);
	});

	test('should render a new environment in the explore-environments rows with its explore signal', () => {
		assert.deepEqual(
			outcome(() => dataRows(renderExploreEnvironmentsBlock(withNewEnvironment(loadProjectBinding(REPO_ROOT)))).at(-1)),
			{ value: `| ${NEW_ENVIRONMENT_SIGNAL} | ${NEW_ENVIRONMENT_LABEL} (\`apps/desktop\`) |` },
		);
	});

	test('should render the environment-paths rows in the binding order and then the harness row with the harness sources', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const expected = [...environmentsOf(binding), HARNESS_ENVIRONMENT].map((environment) => [
			environment.paths.map((path) => `\`${path}\``).join(', '),
			environment.id,
		]);
		assert.deepEqual(
			outcome(() => dataRows(renderEnvironmentPathsBlock(binding)).map(tableCells)),
			{ value: expected },
		);
	});

	test('should place a new environment in the environment-paths rows right before the harness row', () => {
		assert.deepEqual(
			outcome(() =>
				dataRows(renderEnvironmentPathsBlock(withNewEnvironment(loadProjectBinding(REPO_ROOT))))
					.slice(-2)
					.map((row) => tableCells(row)[1]),
			),
			{ value: [NEW_ENVIRONMENT, 'harness'] },
		);
	});

	test('should render no Depends on subtask line of any environment into the generated task skills', () => {
		const root = createRepoCopy();
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		const skills = [
			['.claude/skills/task/SKILL.md', fileOf(claude, '.claude/skills/task/SKILL.md')],
			['.codex/skills/task/SKILL.md', fileOf(codex, '.codex/skills/task/SKILL.md')],
		];
		assert.deepEqual(
			skills.filter(([, text]) => /Depends on:/.test(text)).map(([path]) => path),
			[],
		);
	});

	test('should count a canceled sibling subtask as finished in the deliver-pr subtask delivery for every provider', () => {
		const root = createRepoCopy();
		const canceled = 'Closed as not planned';
		editBindingAt(root, (binding) => {
			binding.tracker.states.canceled = canceled;
		});
		const inReview = resolveProjectKey(rawRealBinding(), 'tracker.states.in_review');
		const done = resolveProjectKey(rawRealBinding(), 'tracker.states.done');
		const expected = [
			`when every one of them is ${inReview}, ${done} or ${canceled} (or the epic has no other subtask), it is the last pending group`,
			`one \`<subtask id> (<state>)\` per other subtask that is neither ${inReview}, ${done} nor ${canceled}`,
		];
		const skills = [
			fileOf(buildClaudeManifest(root), '.claude/skills/deliver-pr/SKILL.md'),
			fileOf(buildCodexManifest(root), '.codex/skills/deliver-pr/SKILL.md'),
		];
		assert.deepEqual(
			skills.map((skill) => expected.map((phrase) => skill.includes(phrase))),
			[
				[true, true],
				[true, true],
			],
		);
	});

	test('should render the merged pull request issue-done step into the deliver-pr skill for every provider', () => {
		const root = createRepoCopy();
		const done = 'Shipped to production';
		const read = 'fetching the ticket through the distinctive reader';
		const setState = 'the distinctive state mover';
		const name = 'Distinctive Tracker';
		editBindingAt(root, (binding) => {
			binding.tracker.states.done = done;
			binding.tracker.read = read;
			binding.tracker.set_state = setState;
			binding.tracker.name = name;
		});
		const expected = [
			'For a merged pull request (one closed without merge moves nothing), right before `unsubscribe_pr_activity`',
			`skipped when the tracker, \`${name}\`, is \`none\``,
			`read its state with ${read}`,
			`when it is not already "${done}", move it there with ${setState}`,
		];
		const skills = [
			fileOf(buildClaudeManifest(root), '.claude/skills/deliver-pr/SKILL.md'),
			fileOf(buildCodexManifest(root), '.codex/skills/deliver-pr/SKILL.md'),
		];
		assert.deepEqual(
			skills.map((skill) => expected.map((phrase) => skill.includes(phrase))),
			[
				[true, true, true, true],
				[true, true, true, true],
			],
		);
	});

	test('should render a new environment into the generated process skills with no source edit', () => {
		const root = createRepoCopy();
		cpSync(join(root, 'harness', 'rules', 'web.md'), join(root, 'harness', 'rules', `${NEW_ENVIRONMENT}.md`));
		editBindingAt(root, (binding) => {
			const edited = withNewEnvironment(binding);
			binding.environments = edited.environments;
		});
		const claude = buildClaudeManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, '.claude/skills/explore/SKILL.md').includes(`| ${NEW_ENVIRONMENT_SIGNAL} | ${NEW_ENVIRONMENT_LABEL} (\`apps/desktop\`) |`),
				fileOf(claude, '.claude/skills/code-review-pr/SKILL.md').includes(`| \`${NEW_ENVIRONMENT_PATH}\` | ${NEW_ENVIRONMENT} |`),
			],
			[true, true],
		);
	});
});

describe('Environment Config columns', () => {
	function configRows(binding) {
		return tableLines(renderEnvironmentConfigBlock(binding).split('\n'));
	}

	function configRow(binding, id) {
		const row = configRows(binding).find((line) => line.startsWith(`| ${id} |`));
		assert.ok(row, `no Environment Config row for ${id}`);
		return tableCells(row);
	}

	test('should keep Skills as cell 4 and append the Paths, Domain design and Security lens columns', () => {
		const header = tableCells(configRows(loadProjectBinding(REPO_ROOT))[0]);
		assert.deepEqual(
			[header.length, header[3], header[6], header[7], header[8]],
			[9, 'Skills (by topic, loaded on demand)', 'Paths', 'Domain design (paths → skills)', 'Security lens'],
		);
	});

	test('should give every Environment Config row nine cells', () => {
		assert.deepEqual(
			configRows(loadProjectBinding(REPO_ROOT))
				.map(tableCells)
				.filter((cells) => cells.length !== 9),
			[],
		);
	});

	test('should render the backend skills, paths, domain design and security lens from the binding', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		binding.environments.find((environment) => environment.id === 'backend').domain_design_paths = ['apps/api/src/domain/'];
		binding.environments.find((environment) => environment.id === 'backend').domain_design_skills = ['api-handlers'];
		binding.environments.find((environment) => environment.id === 'backend').security_review = true;
		const backend = environmentById(binding, 'backend');
		const cells = configRow(binding, 'backend');
		assert.deepEqual(
			{
				skills: backend.skills.flatMap(({ topic, names }) => [topic, ...names]).filter((part) => !cells[3].includes(part)),
				paths: cells[6],
				domainDesign: cells[7],
				securityLens: cells[8],
			},
			{
				skills: [],
				paths: backend.paths.map((path) => `\`${path}\``).join(', '),
				domainDesign: `${backend.domain_design_paths.map((path) => `\`${path}\``).join(', ')} → ${backend.domain_design_skills.join(', ')}`,
				securityLens: 'yes',
			},
		);
	});

	test('should render an empty domain design and security lens cell for an environment without them', () => {
		const cells = configRow(loadProjectBinding(REPO_ROOT), 'web');
		assert.deepEqual([cells[7], cells[8]], [EMPTY_CELL, EMPTY_CELL]);
	});

	test('should turn the security lens and domain design cells on when the binding turns them on', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		const web = environmentById(binding, 'web');
		web.security_review = true;
		web.domain_design_paths = ['apps/web/src/domain/**'];
		web.domain_design_skills = ['web-forms'];
		const cells = configRow(binding, 'web');
		assert.deepEqual([cells[7], cells[8]], ['`apps/web/src/domain/**` → web-forms', 'yes']);
	});

	test('should render the harness row with the harness sources as its paths and no domain design or security lens', () => {
		const cells = configRow(loadProjectBinding(REPO_ROOT), 'harness');
		assert.deepEqual(
			{
				sources: ['harness/', 'agent-factory/', '.agent-factory/', '.agents/skills/', '.claude/routines/'].filter(
					(path) => !cells[6].split(', ').includes(`\`${path}\``),
				),
				paths: cells[6],
				domainDesign: cells[7],
				securityLens: cells[8],
			},
			{
				sources: [],
				paths: HARNESS_ENVIRONMENT.paths.map((path) => `\`${path}\``).join(', '),
				domainDesign: EMPTY_CELL,
				securityLens: EMPTY_CELL,
			},
		);
	});

	test('should render the harness test command of the binding when its tests.verification.harness differs from the repository one', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		const repositoryCommand = binding.tests.verification.harness;
		binding.tests.verification.harness = DISTINCT_HARNESS_COMMAND;
		assert.deepEqual(
			{
				testCommand: configRow(binding, 'harness')[4],
				repositoryCommandShown: renderEnvironmentConfigBlock(binding).includes(repositoryCommand),
			},
			{ testCommand: backticked(DISTINCT_HARNESS_COMMAND), repositoryCommandShown: false },
		);
	});

	test('should carry a distinct binding harness test command into the Environment Config of the generated orchestrators', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		binding.tests.verification.harness = DISTINCT_HARNESS_COMMAND;
		const harnessCommands = [
			fileOf(buildClaudeManifest(REPO_ROOT, binding), CLAUDE_ORCHESTRATOR),
			fileOf(buildCodexManifest(REPO_ROOT, binding), CODEX_ORCHESTRATOR),
		].map((orchestrator) => generatedRows(orchestrator, ENVIRONMENT_CONFIG_HEADING).find((cells) => cells[0] === 'harness')?.[4]);
		assert.deepEqual(harnessCommands, [backticked(DISTINCT_HARNESS_COMMAND), backticked(DISTINCT_HARNESS_COMMAND)]);
	});
});

describe('explore signal of an environment', () => {
	test('should fail naming environments[<id>].explore_signal when an environment has none', () => {
		const binding = rawRealBinding();
		delete environmentById(binding, 'backend').explore_signal;
		assertFailureNames(
			failureMessage(() => validateProjectBinding(binding)),
			['environments[backend].explore_signal', 'missing'],
		);
	});

	test('should fail naming environments[<id>].explore_signal when it is not a string', () => {
		const binding = rawRealBinding();
		environmentById(binding, 'web').explore_signal = ['Web UI'];
		assertFailureNames(
			failureMessage(() => validateProjectBinding(binding)),
			['environments[web].explore_signal'],
		);
	});

	test('should fail the build naming environments[<id>].explore_signal when an environment has none', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			delete environmentById(binding, 'mobile').explore_signal;
		});
		assertFailureNames(
			failureMessage(() => buildClaudeManifest(root)),
			['environments[mobile].explore_signal'],
		);
	});
});

describe('review line icons of the reports', () => {
	const DELIVER_PR_SKILLS = ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md'];
	const BINDINGS = [
		['real binding', () => rawRealBinding()],
		['defaults binding', () => parseYaml(readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8'))],
		['fixture binding', () => parseYaml(readFileSync(join(FIXTURE_DIR, 'harness/project.yaml'), 'utf8'))],
	];

	function occurrences(text, needle) {
		return text.split(needle).length - 1;
	}

	for (const [key, icon] of [
		['reports.texts.review_approved', '✅'],
		['reports.texts.review_unapproved', '❌'],
	]) {
		test(`should render every ${key} text preceded by ${icon} in the generated deliver-pr of every provider`, () => {
			const text = resolveProjectKey(rawRealBinding(), key);
			for (const skill of DELIVER_PR_SKILLS) {
				const content = regenerated(skill);
				const total = occurrences(content, text);
				assert.ok(total > 0, `${skill} does not render ${key}`);
				assert.equal(occurrences(content, `${icon} ${text}`), total, `${skill} has a ${key} occurrence without the ${icon} icon`);
			}
		});

		test(`should keep ${key} free of the ${icon} icon in every binding`, () => {
			for (const [label, read] of BINDINGS) {
				const text = resolveProjectKey(read(), key);
				assert.ok(!/^[✅❌]/u.test(text), `${label} ${key} starts with an icon`);
			}
		});
	}
});

describe('harness issues section of the reports', () => {
	test('should carry the binding harness issues section in the regenerated summary step and deliver-pr of every provider', () => {
		const section = resolveProjectKey(rawRealBinding(), 'reports.sections.harness_issues');
		for (const summary of [CLAUDE_SUMMARY_STEP, CODEX_SUMMARY_STEP]) {
			assert.ok(regenerated(summary).includes(`- **${section}** — `), `${summary} has no **${section}** section`);
		}
		for (const skill of ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md']) {
			assert.ok(regenerated(skill).includes(`under the heading \`## ${section}\``), `${skill} does not render the ## ${section} body section`);
			assert.ok(!regenerated(skill).includes('{{project:reports.sections.harness_issues}}'), `${skill} keeps the harness issues token unresolved`);
		}
	});

	test('should render a changed harness issues section into the generated summary step and deliver-pr for every provider', () => {
		const root = createRepoCopy();
		const section = 'Tracker harness issues';
		editBindingAt(root, (binding) => {
			binding.reports.sections.harness_issues = section;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		for (const summary of [fileOf(claude, CLAUDE_SUMMARY_STEP), fileOf(codex, CODEX_SUMMARY_STEP)]) {
			assert.ok(summary.includes(`- **${section}** — `), `a generated summary step has no **${section}** section`);
			assert.ok(summary.includes(`when the run has any, the **${section}**`), `a generated summary step does not list the ${section}`);
		}
		for (const skill of [fileOf(claude, '.claude/skills/deliver-pr/SKILL.md'), fileOf(codex, '.codex/skills/deliver-pr/SKILL.md')]) {
			assert.ok(skill.includes(`under the heading \`## ${section}\``), `a generated deliver-pr does not render the ## ${section} body section`);
		}
	});

	test('should fail the build naming reports.sections.harness_issues when the binding has no harness issues section', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			delete binding.reports.sections.harness_issues;
		});
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			assertFailureNames(
				failureMessage(() => build(root)),
				['reports.sections.harness_issues'],
			);
		}
	});
});

const CHANGED_BACKEND_TEST_COMMAND = 'zzrun backend-suite --changed-once';
const SOURCE_DIRS = ['agent-factory/roles', 'agent-factory/skills', '.agents/skills'];
const RULE_APP_GITATTRIBUTE = /^apps\/(.+)\/AGENTS\.md linguist-generated=true$/;
const CHANGED_PRODUCT = { name: 'Zzproduct', description: 'field operations platform for zz teams.', agents_title: 'Zzproduct Workspace' };
const CHANGED_CODE_ROOTS = ['zzsrc/', 'zzlib/'];
const CHANGED_MIGRATIONS_FOLDER = 'db/zz-migrations/';
const CHANGED_CONNECTORS = { perDeveloper: 'Zzconnector', tracker: 'zztracker-server', forge: 'zzforge' };
const CODE_ROOT_APPENDIX_OUTPUTS = [
	'.codex/agents/reviewer.toml',
	'.codex/agents/proposal-reviewer.toml',
	'.codex/agents/reviewer-security.toml',
	'.codex/agents/finding-verifier.toml',
	'AGENTS.md',
];

describe('a project value changed once', () => {
	test('should show a changed environment test command in every generated output that showed it, with no role or skill source edited', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			environmentById(binding, 'backend').tests[0].run = 'zzrun backend-suite --original';
		});
		const sourcesBefore = SOURCE_DIRS.flatMap((dir) => snapshotFiles(root, dir));
		const regeneratedBefore = manifestTexts(buildManifest(root));
		let previous = '';
		editBindingAt(root, (binding) => {
			const backend = environmentById(binding, 'backend');
			previous = backend.tests[0].run;
			backend.tests[0].run = CHANGED_BACKEND_TEST_COMMAND;
		});
		const regeneratedAfter = manifestTexts(buildManifest(root));
		const showing = outputsShowingCommand(regeneratedBefore, previous);
		assert.ok(showing.includes(CLAUDE_ORCHESTRATOR), `the orchestrator did not show ${previous} before the change`);
		assert.deepEqual(outputsContaining(regeneratedBefore, CHANGED_BACKEND_TEST_COMMAND), []);
		assert.deepEqual(
			{
				stillShowingOld: outputsShowingCommand(regeneratedAfter, previous),
				missingNew: showing.filter((path) => !outputsShowingCommand(regeneratedAfter, CHANGED_BACKEND_TEST_COMMAND).includes(path)),
			},
			{ stillShowingOld: [], missingNew: [] },
		);
		assert.deepEqual(
			SOURCE_DIRS.flatMap((dir) => snapshotFiles(root, dir)),
			sourcesBefore,
		);
	});
});

describe('binding change not regenerated', () => {
	test('should report every output the binding change alters as differing when the binding is edited without regenerating', () => {
		const root = createRunnableRepoCopy();
		const build = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.ts')], { cwd: root, encoding: 'utf8' });
		assert.equal(build.status, 0, `build failed: ${build.stderr}`);
		assert.deepEqual(checkManifest(root, buildManifest(root)), []);
		const regeneratedBefore = manifestTexts(buildManifest(root));
		editBindingAt(root, (binding) => {
			environmentById(binding, 'web').tests[0].run = 'pnpm --filter web test:zz-drift';
		});
		const regeneratedAfter = manifestTexts(buildManifest(root));
		const altered = [...regeneratedAfter.keys()].filter((path) => regeneratedAfter.get(path) !== regeneratedBefore.get(path)).sort();
		assert.deepEqual(
			[CLAUDE_ORCHESTRATOR, CODEX_ORCHESTRATOR].filter((path) => !altered.includes(path)),
			[],
		);
		assert.deepEqual(
			[...checkManifest(root, buildManifest(root))].sort(),
			altered.map((path) => `differs: ${path}`),
		);
		const check = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'check.ts')], { cwd: root, encoding: 'utf8' });
		const output = `${check.stdout}\n${check.stderr}`;
		assert.notEqual(check.status, 0, `harness:check passed on a binding change that was not regenerated: ${output}`);
		assert.deepEqual(
			altered.filter((path) => !output.includes(`differs: ${path}`)),
			[],
		);
	});
});

describe('rule outputs follow the binding rule apps', () => {
	test('should generate no web rule, no web AGENTS.md and no web .gitattributes entry when the web environment has no rule app', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			environmentById(binding, 'web').rules_app = false;
		});
		const texts = manifestTexts(buildManifest(root));
		assert.deepEqual(
			{
				claudeRule: texts.has('.claude/rules/web.md'),
				codexRule: texts.has('apps/web/AGENTS.md'),
				gitattribute: (texts.get(GITATTRIBUTES) ?? '').split('\n').includes('apps/web/AGENTS.md linguist-generated=true'),
				otherApps: ['backend'].flatMap((app) => [`.claude/rules/${app}.md`, `apps/${app}/AGENTS.md`]).filter((path) => !texts.has(path)),
			},
			{ claudeRule: false, codexRule: false, gitattribute: false, otherApps: [] },
		);
	});

	test('should order the rule app .gitattributes entries by the binding rule-app ranks', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			environmentById(binding, 'web').rules_app = 9;
		});
		const apps = (manifestTexts(buildManifest(root)).get(GITATTRIBUTES) ?? '')
			.split('\n')
			.map((line) => line.match(RULE_APP_GITATTRIBUTE)?.[1])
			.filter((app) => app !== undefined);
		assert.deepEqual(apps, ['backend', 'web']);
	});
});

describe('Codex appendices and instruction headers follow the binding values', () => {
	test('should open CLAUDE.md and AGENTS.md with the binding product name, description and agents title', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			Object.assign(binding.product, CHANGED_PRODUCT);
		});
		const texts = manifestTexts(buildManifest(root));
		const productLineText = `${CHANGED_PRODUCT.name}: ${CHANGED_PRODUCT.description}`;
		assert.deepEqual(
			[
				(texts.get('CLAUDE.md') ?? '').startsWith(`# CLAUDE.md\n\n${productLineText}\n`),
				(texts.get('AGENTS.md') ?? '').startsWith(`# AGENTS.md — ${CHANGED_PRODUCT.agents_title}\n\n${productLineText}\n`),
			],
			[true, true],
		);
	});

	test('should name the binding code roots in the read-only Codex appendices and the Codex orchestrator bootstrap', () => {
		const root = createRepoCopy();
		let previous = [];
		editBindingAt(root, (binding) => {
			previous = binding.code_roots;
			binding.code_roots = CHANGED_CODE_ROOTS;
		});
		const texts = manifestTexts(buildManifest(root));
		const changed = CHANGED_CODE_ROOTS.map(backticked).join(', ');
		const old = previous.map(backticked).join(', ');
		assert.deepEqual(
			{
				missing: CODE_ROOT_APPENDIX_OUTPUTS.filter((path) => !(texts.get(path) ?? '').includes(changed)),
				stale: CODE_ROOT_APPENDIX_OUTPUTS.filter((path) => (texts.get(path) ?? '').includes(old)),
			},
			{ missing: [], stale: [] },
		);
	});

	test('should name the binding migrations folder in the Codex revert-planner appendix', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.migrations.folder = CHANGED_MIGRATIONS_FOLDER;
		});
		assert.ok(
			(manifestTexts(buildManifest(root)).get('.codex/agents/revert-planner.toml') ?? '').includes(
				`adds or modifies migration folders under ${backticked(CHANGED_MIGRATIONS_FOLDER)}`,
			),
			'the Codex revert-planner appendix does not name the binding migrations folder',
		);
	});

	test('should name the binding connectors in the Codex orchestrator, developer and AGENTS.md', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.product.per_developer_connectors = ['Zzprevious'];
		});
		let previousPerDeveloper = '';
		editBindingAt(root, (binding) => {
			previousPerDeveloper = binding.product.per_developer_connectors.join(', ');
			binding.product.per_developer_connectors = [CHANGED_CONNECTORS.perDeveloper];
			binding.tracker.connector = CHANGED_CONNECTORS.tracker;
			binding.ci.forge_connector = CHANGED_CONNECTORS.forge;
		});
		const texts = manifestTexts(buildManifest(root));
		const named = `${backticked(CHANGED_CONNECTORS.tracker)} and ${backticked(CHANGED_CONNECTORS.forge)}`;
		const perDeveloper = `${CHANGED_CONNECTORS.perDeveloper} is configured per developer`;
		assert.deepEqual(
			{
				orchestratorPerDeveloper: (texts.get(CODEX_ORCHESTRATOR) ?? '').includes(perDeveloper),
				orchestratorToolIds: (texts.get(CODEX_ORCHESTRATOR) ?? '').includes(
					`\`mcp__${CHANGED_CONNECTORS.tracker}__…\`, \`mcp__${CHANGED_CONNECTORS.forge}__…\``,
				),
				developerConnectors: (texts.get('.codex/agents/developer.toml') ?? '').includes(named),
				agentsConnectors: (texts.get('AGENTS.md') ?? '').includes(named),
				agentsPerDeveloper: (texts.get('AGENTS.md') ?? '').includes(perDeveloper),
				staleOutputs: outputsContaining(texts, `${previousPerDeveloper} is configured per developer`),
			},
			{
				orchestratorPerDeveloper: true,
				orchestratorToolIds: true,
				developerConnectors: true,
				agentsConnectors: true,
				agentsPerDeveloper: true,
				staleOutputs: [],
			},
		);
	});
});

describe('empty per-developer connectors', () => {
	test('Repro F7 should leave the per-developer clause out of the Codex bootstrap and AGENTS.md when the binding lists none', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.product.per_developer_connectors = [];
		});
		const texts = manifestTexts(buildManifest(root));
		assert.deepEqual(outputsContaining(texts, 'is configured per developer'), []);
		assert.equal((texts.get('AGENTS.md') ?? '').includes('skills;'), false);
	});
});

const PROJECT_SKILLS_HEADING = '## Project skills (load on demand)';
const DELIVER_PR_SKILL_LINE = '- `deliver-pr` — ';
const UNRESOLVED_PROJECT_TOKEN = '{{project:';
const LITERAL_ONLY_FAILURE = 'must be a literal value, not a {{project:…}} reference: a dependency-free reader reads it';
const DEPENDENCY_FREE_KEYS = [
	{
		key: 'environments[backend].tasks_rank',
		edit: (binding) => {
			environmentById(binding, 'backend').tasks_rank = '{{project:tests.verification.package_typecheck}}';
		},
	},
	{
		key: 'environments[web].paths[0]',
		edit: (binding) => {
			environmentById(binding, 'web').paths[0] = '{{project:product.name}}';
		},
	},
	{
		key: 'telemetry.receiver_id',
		edit: (binding) => {
			binding.telemetry.receiver_id = '{{project:product.name}}';
		},
	},
];

function runBuildAt(root) {
	const build = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.ts')], { cwd: root, encoding: 'utf8' });
	return { status: build.status, stderr: build.stderr };
}

describe('the generated agent-factory binding reaches the commit and the fixture formatter leaves it alone', () => {
	test('should exclude the generated agent-factory binding from the evals fixture biome files when the fixture formats its tree', () => {
		const biome = JSON.parse(readFileSync(join(REPO_ROOT, 'agent-factory', 'evals', 'fixture', 'biome.json'), 'utf8'));
		const excluded = biome.files.includes.some((glob) => glob === '!.agent-factory' || glob === '!.agent-factory/binding.json');
		assert.ok(excluded, `harness/evals/fixture/biome.json files.includes does not exclude .agent-factory: ${JSON.stringify(biome.files.includes)}`);
	});
});

describe('in-binding references that cannot resolve', () => {
	test('should fail the build naming the referencing key when an in-binding reference names an unknown key', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			binding.tests.verification.package_typecheck = '{{project:nope.key}}';
		});
		const build = runBuildAt(root);
		assert.notEqual(build.status, 0, 'the build passed on an unknown in-binding reference');
		assert.ok(
			build.stderr.includes(
				'harness/project.yaml: tests.verification.package_typecheck cannot resolve {{project:nope.key}}: unknown project key "nope.key"',
			),
			build.stderr,
		);
	});

	test('should fail the build naming the chain when an in-binding reference forms a cycle', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			binding.tests.verification.package_typecheck = '{{project:tests.verification.package_typecheck}}';
		});
		const build = runBuildAt(root);
		assert.notEqual(build.status, 0, 'the build passed on a reference cycle');
		assert.ok(build.stderr.includes('in a cycle: tests.verification.package_typecheck → tests.verification.package_typecheck'), build.stderr);
	});

	for (const { key, edit } of DEPENDENCY_FREE_KEYS) {
		test(`should fail the build naming ${key} when that dependency-free key holds an in-binding reference`, () => {
			const root = createRunnableRepoCopy();
			editBindingAt(root, edit);
			const build = runBuildAt(root);
			assert.notEqual(build.status, 0, `the build passed on a reference in ${key}`);
			assert.ok(build.stderr.includes(`harness/project.yaml: ${key} ${LITERAL_ONLY_FAILURE}`), build.stderr);
		});
	}
});

describe('process-skill descriptions in the generated roles', () => {
	test('should render the deliver-pr line of the Project skills of the regenerated orchestrator with the binding tracker name and no project token', () => {
		for (const orchestrator of [CLAUDE_ORCHESTRATOR, CODEX_ORCHESTRATOR]) {
			const line = sectionLines(regenerated(orchestrator), PROJECT_SKILLS_HEADING).find((candidate) => candidate.startsWith(DELIVER_PR_SKILL_LINE));
			assert.ok(line !== undefined, `${orchestrator} has no deliver-pr line under ${PROJECT_SKILLS_HEADING}`);
			assert.deepEqual(
				{ tracker: line.includes(loadProjectBinding(REPO_ROOT).tracker.name), unresolved: line.includes(UNRESOLVED_PROJECT_TOKEN) },
				{ tracker: true, unresolved: false },
				`${orchestrator}: ${line}`,
			);
		}
	});

	test('should leave no project token in the Project skills section of any regenerated role', () => {
		const texts = manifestTexts(buildManifest(REPO_ROOT));
		const roles = [...texts.keys()].filter(
			(path) =>
				(path.startsWith('.claude/agents/') || path.startsWith('.codex/agents/')) && texts.get(path).split('\n').includes(PROJECT_SKILLS_HEADING),
		);
		assert.ok(roles.includes(CLAUDE_ORCHESTRATOR) && roles.includes(CODEX_ORCHESTRATOR), 'no regenerated orchestrator has a Project skills section');
		assert.deepEqual(
			roles.filter((path) => sectionLines(texts.get(path), PROJECT_SKILLS_HEADING).some((line) => line.includes(UNRESOLVED_PROJECT_TOKEN))),
			[],
		);
	});
});

describe('environment paths read by the dependency-free reader', () => {
	test('should give the build harness environment the paths of HARNESS_ENVIRONMENT_PATHS when the build defines the harness row', () => {
		assert.equal(HARNESS_ENVIRONMENT.paths, HARNESS_ENVIRONMENT_PATHS);
		assert.deepEqual(HARNESS_ENVIRONMENT_PATHS, ['harness/', 'agent-factory/', '.agent-factory/', '.agents/skills/', '.claude/routines/']);
	});

	test('should give the built-in harness environment the plan-audit skill and no openspec skill', () => {
		const skillNames = HARNESS_ENVIRONMENT.skills.flatMap(({ names }) => names);
		assert.deepEqual(skillNames, ['plan-audit']);
	});
});

describe('generated outputs after the OpenSpec removal', () => {
	test('should name OpenSpec in no generated output', () => {
		const texts = manifestTexts(buildManifest(REPO_ROOT));
		const offenders = [...texts.entries()].filter(([, text]) => /openspec/i.test(text)).map(([path]) => path);
		assert.deepEqual(offenders, []);
	});

	test('should write no output under openspec/ in the manifest', () => {
		const paths = buildManifest(REPO_ROOT).files.map((file) => file.path);
		assert.deepEqual(
			paths.filter((path) => path.startsWith('openspec/')),
			[],
		);
	});

	test('should accept role_skills, role_batch_skills and the tracker ops in the binding', () => {
		const binding = structuredClone(rawRealBinding());
		binding.role_skills = { developer: ['a', 'b'] };
		binding.role_batch_skills = { developer: { artifact: ['a'] } };
		binding.tracker = { ...binding.tracker, read: 'r', children: 'c', set_state: 's', create: 'n' };
		assert.equal(outcome(() => validateProjectBinding(binding)).error, undefined);
	});

	test('should reject a role_skills entry that is not a list of strings', () => {
		const binding = structuredClone(rawRealBinding());
		binding.role_skills = { developer: 'a' };
		assertFailureNames(
			failureMessage(() => validateProjectBinding(binding)),
			['role_skills'],
		);
	});

	test('should reject a role_batch_skills batch that is not a list of strings', () => {
		const binding = structuredClone(rawRealBinding());
		binding.role_batch_skills = { developer: { artifact: 'a' } };
		assertFailureNames(
			failureMessage(() => validateProjectBinding(binding)),
			['role_batch_skills'],
		);
	});
});

describe('sources of the package repository', () => {
	test('should declare no ./ prefix in the environment paths and docs files when the repository binding is read', () => {
		const binding = parseYaml(readFileSync(join(PACKAGE_DIR, PROJECT_BINDING_FILE), 'utf8'));
		const paths = [
			...binding.environments.flatMap((environment) => [...environment.paths, environment.docs.path]),
			...binding.harness.docs.read_in_full,
		];
		assert.deepEqual(
			paths.filter((path) => path.startsWith('./')),
			[],
		);
	});
});

describe('review report wording of the core and the bindings', () => {
	const BINDING_FILES = ['harness/project.yaml', 'defaults.yaml', 'evals/fixture/harness/project.yaml'];
	const CORE_FOLDERS = ['roles', 'skills', 'templates'];
	const FORBIDDEN_WORD = 'Recomendada';

	for (const file of BINDING_FILES) {
		test(`should state the review rounds in the review_approved text of ${file}`, () => {
			const binding = parseYaml(readFileSync(join(PACKAGE_DIR, file), 'utf8'));
			assert.ok(binding.reports.texts.review_approved.includes('(rounds: <n>)'), binding.reports.texts.review_approved);
		});
	}

	test('should not hold the word Recomendada in the roles, skills, scripts or templates of the core', () => {
		const scripts = readdirSync(join(PACKAGE_DIR, 'scripts'))
			.filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))
			.map((name) => join('scripts', name));
		const folderFiles = CORE_FOLDERS.flatMap((folder) => snapshotFiles(PACKAGE_DIR, folder));
		const scriptFiles = scripts.map((path) => [path, readFileSync(join(PACKAGE_DIR, path), 'utf8')]);
		const offenders = [...folderFiles, ...scriptFiles].filter(([, content]) => content.includes(FORBIDDEN_WORD)).map(([path]) => path);
		assert.deepEqual(offenders, []);
	});
});

describe('migrateBindingText', () => {
	const DEFAULTS = [
		'reports:',
		'  templates:',
		'    summary: S',
		'    doubt: D',
		'  texts:',
		'    review_approved: default approved',
		'    items:',
		'      - x',
		'      - y',
		'',
	].join('\n');

	function migrate(bindingText, defaultsText = DEFAULTS) {
		return projectBindingModule.migrateBindingText(bindingText, defaultsText);
	}

	const PROJECT = [
		'# keep me',
		'tracker: linear',
		'reports:',
		'  templates:',
		'    summary: S',
		'  texts:',
		'    review_approved: project approved',
		'    items:',
		'      - z',
		'',
	].join('\n');

	function migrateRoles(binding) {
		const { text, changes } = migrate(stringifyYaml(binding), 'reports: {}\n');
		return { binding: parseYaml(text), changes };
	}

	const WITHOUT_LINT_CONFIG = ['ci:', '  lint_files: none', 'reports: {}', ''].join('\n');

	function migrateLintConfig(bindingText, lintConfig) {
		return projectBindingModule.migrateBindingText(bindingText, 'reports: {}\n', lintConfig);
	}

	test('should add the detected files as ci.lint_config when the binding lacks the key', () => {
		const { text, changes } = migrateLintConfig(WITHOUT_LINT_CONFIG, ['biome.json', '.prettierrc']);
		assert.deepEqual(parseYaml(text).ci.lint_config, ['biome.json', '.prettierrc']);
		assert.ok(changes.includes('added ci.lint_config'), JSON.stringify(changes));
	});

	test('should add ci.lint_config as none when the binding lacks the key and no file matched', () => {
		const { text, changes } = migrateLintConfig(WITHOUT_LINT_CONFIG, []);
		assert.equal(parseYaml(text).ci.lint_config, 'none');
		assert.ok(changes.includes('added ci.lint_config'), JSON.stringify(changes));
	});

	test('should leave the binding unchanged when it already has ci.lint_config', () => {
		const binding = ['ci:', '  lint_config: none', 'reports: {}', ''].join('\n');
		const { text, changes } = migrateLintConfig(binding, ['biome.json']);
		assert.equal(text, binding);
		assert.deepEqual(changes, []);
	});

	test('should keep every original line and add only the lint_config lines when the binding has scalars longer than 80 columns', () => {
		const original = [
			'product:',
			'  description: a plain scalar that runs well past the eightieth column so that a folding serialiser would wrap it onto more lines',
			'  summary: "a quoted scalar that runs well past the eightieth column so that a folding serialiser would wrap it onto more lines"',
			'ci:',
			'  lint_files: none',
			'reports: {}',
			'',
		];
		const { text } = migrateLintConfig(original.join('\n'), ['biome.json']);
		assert.equal(text, original.toSpliced(5, 0, '  lint_config:', '    - biome.json').join('\n'));
	});

	test('should add no ci.lint_config when the linter config argument is not given', () => {
		const { text, changes } = migrate(WITHOUT_LINT_CONFIG, 'reports: {}\n');
		assert.equal(text, WITHOUT_LINT_CONFIG);
		assert.deepEqual(changes, []);
	});

	test('should add the root linter config and report it when update runs on a binding without ci.lint_config', () => {
		const root = createProjectWithoutCore();
		try {
			const file = join(root, PROJECT_BINDING_FILE);
			const doc = parseDocument(readFileSync(file, 'utf8'));
			doc.deleteIn(['ci', 'lint_config']);
			writeFileSync(file, String(doc));

			const result = runCli(['update', '--from', PACKAGE_DIR], root);

			assert.equal(result.status, 0, result.stderr);
			assert.deepEqual(parseYaml(readFileSync(file, 'utf8')).ci.lint_config, ['biome.json']);
			assert.match(`${result.stdout}${result.stderr}`, /added ci\.lint_config/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should move the implementer key of role_skills, role_batch_skills and hooks.roles to developer when the project has no developer key', () => {
		const { binding, changes } = migrateRoles({
			role_skills: { implementer: ['a', 'b'] },
			role_batch_skills: { implementer: { artifact: ['c'], code: ['d'] } },
			hooks: { roles: { implementer: ['h1'] } },
		});
		assert.deepEqual(binding.role_skills, { developer: ['a', 'b'] });
		assert.deepEqual(binding.role_batch_skills, { developer: { artifact: ['c'], code: ['d'] } });
		assert.deepEqual(binding.hooks.roles, { developer: ['h1'] });
		for (const section of ['role_skills', 'role_batch_skills', 'hooks.roles']) {
			assert.ok(
				changes.some((line) => line.includes(section) && line.includes('implementer')),
				`${section} change missing in ${JSON.stringify(changes)}`,
			);
		}
	});

	test('should move the test-writer key of role_skills, role_batch_skills and hooks.roles to developer when the project has no developer key', () => {
		const { binding, changes } = migrateRoles({
			role_skills: { 'test-writer': ['a'] },
			role_batch_skills: { 'test-writer': { ui: ['b'] } },
			hooks: { roles: { 'test-writer': ['h1'] } },
		});
		assert.deepEqual(binding.role_skills, { developer: ['a'] });
		assert.deepEqual(binding.role_batch_skills, { developer: { ui: ['b'] } });
		assert.deepEqual(binding.hooks.roles, { developer: ['h1'] });
		for (const section of ['role_skills', 'role_batch_skills', 'hooks.roles']) {
			assert.ok(
				changes.some((line) => line.includes(section) && line.includes('test-writer')),
				`${section} change missing in ${JSON.stringify(changes)}`,
			);
		}
	});

	test('should merge the lists of both keys without duplicates when the project has an implementer and a test-writer key', () => {
		const { binding } = migrateRoles({
			role_skills: { implementer: ['a', 'b'], 'test-writer': ['b', 'c'] },
			hooks: { roles: { implementer: ['h1', 'h2'], 'test-writer': ['h2', 'h3'] } },
		});
		assert.deepEqual([...binding.role_skills.developer].sort(), ['a', 'b', 'c']);
		assert.deepEqual([...binding.hooks.roles.developer].sort(), ['h1', 'h2', 'h3']);
		assert.equal('implementer' in binding.role_skills, false);
		assert.equal('test-writer' in binding.role_skills, false);
		assert.equal('implementer' in binding.hooks.roles, false);
		assert.equal('test-writer' in binding.hooks.roles, false);
	});

	test('should merge role_batch_skills per batch type without duplicates when both old keys declare batches', () => {
		const { binding } = migrateRoles({
			role_batch_skills: {
				implementer: { artifact: ['a', 'b'], code: ['x'] },
				'test-writer': { artifact: ['b', 'c'], ui: ['y'] },
			},
		});
		const developer = binding.role_batch_skills.developer;
		assert.deepEqual(Object.keys(developer).sort(), ['artifact', 'code', 'ui']);
		assert.deepEqual([...developer.artifact].sort(), ['a', 'b', 'c']);
		assert.deepEqual(developer.code, ['x']);
		assert.deepEqual(developer.ui, ['y']);
		assert.equal('implementer' in binding.role_batch_skills, false);
		assert.equal('test-writer' in binding.role_batch_skills, false);
	});

	test('should keep the entries of an existing developer key when the old keys are merged into it', () => {
		const { binding } = migrateRoles({
			role_skills: { developer: ['own', 'a'], implementer: ['a', 'b'] },
			role_batch_skills: { developer: { artifact: ['own'] }, implementer: { artifact: ['a'] } },
			hooks: { roles: { developer: ['own-hook'], 'test-writer': ['h'] } },
		});
		assert.deepEqual([...binding.role_skills.developer].sort(), ['a', 'b', 'own']);
		assert.deepEqual([...binding.role_batch_skills.developer.artifact].sort(), ['a', 'own']);
		assert.deepEqual([...binding.hooks.roles.developer].sort(), ['h', 'own-hook']);
		assert.equal('implementer' in binding.role_skills, false);
	});

	test('should leave the other role keys untouched when the old keys are moved', () => {
		const { binding } = migrateRoles({
			role_skills: { implementer: ['a'], reviewer: ['r'] },
			hooks: { roles: { implementer: ['h'], reviewer: ['rh'] } },
		});
		assert.deepEqual(binding.role_skills.developer, ['a']);
		assert.deepEqual(binding.role_skills.reviewer, ['r']);
		assert.deepEqual(binding.hooks.roles.reviewer, ['rh']);
	});

	test('should move the leader key of role_skills, role_batch_skills and hooks.roles to orchestrator with a change line when the project has no orchestrator key', () => {
		const { binding, changes } = migrateRoles({
			role_skills: { leader: ['a', 'b'] },
			role_batch_skills: { leader: { artifact: ['c'], code: ['d'] } },
			hooks: { roles: { leader: ['h1'] } },
		});
		assert.deepEqual(binding.role_skills, { orchestrator: ['a', 'b'] });
		assert.deepEqual(binding.role_batch_skills, { orchestrator: { artifact: ['c'], code: ['d'] } });
		assert.deepEqual(binding.hooks.roles, { orchestrator: ['h1'] });
		for (const section of ['role_skills', 'role_batch_skills', 'hooks.roles']) {
			assert.ok(changes.includes(`moved ${section}.leader -> ${section}.orchestrator`), `${section} change missing in ${JSON.stringify(changes)}`);
		}
	});

	test('should keep the orchestrator value unchanged, remove the leader key and report it when both keys are set', () => {
		const { binding, changes } = migrateRoles({
			role_skills: { leader: ['a', 'b'], orchestrator: ['own'] },
			role_batch_skills: { leader: { artifact: ['c'] }, orchestrator: { code: ['own'] } },
			hooks: { roles: { leader: ['h1'], orchestrator: ['own-hook'] } },
		});
		assert.deepEqual(binding.role_skills, { orchestrator: ['own'] });
		assert.deepEqual(binding.role_batch_skills, { orchestrator: { code: ['own'] } });
		assert.deepEqual(binding.hooks.roles, { orchestrator: ['own-hook'] });
		const removedValues = { role_skills: ['a', 'b'], role_batch_skills: { artifact: ['c'] }, 'hooks.roles': ['h1'] };
		for (const section of ['role_skills', 'role_batch_skills', 'hooks.roles']) {
			assert.ok(
				changes.includes(`removed ${section}.leader (orchestrator already set; its value was ${JSON.stringify(removedValues[section])})`),
				`${section} change missing in ${JSON.stringify(changes)}`,
			);
		}
	});

	test('should still merge the implementer and test-writer keys into developer when the binding also has a leader key', () => {
		const { binding } = migrateRoles({
			role_skills: { leader: ['l'], implementer: ['a'], 'test-writer': ['b'] },
		});
		assert.deepEqual([...binding.role_skills.developer].sort(), ['a', 'b']);
		assert.deepEqual(binding.role_skills.orchestrator, ['l']);
		assert.equal('implementer' in binding.role_skills, false);
	});

	test('should leave a binding unchanged and report no role change when it has neither the implementer nor the test-writer key', () => {
		const original = {
			role_skills: { developer: ['a'], reviewer: ['r'] },
			role_batch_skills: { developer: { artifact: ['a'] } },
			hooks: { roles: { developer: ['h'] } },
		};
		const { binding, changes } = migrateRoles(original);
		assert.deepEqual(binding.role_skills, original.role_skills);
		assert.deepEqual(binding.role_batch_skills, original.role_batch_skills);
		assert.deepEqual(binding.hooks, original.hooks);
		assert.ok(!changes.some((line) => line.includes('developer')), JSON.stringify(changes));
		const bare = migrate('tracker: linear\n', 'tracker: {}\n');
		assert.equal(bare.text, 'tracker: linear\n');
		assert.deepEqual(bare.changes, []);
	});

	test('should leave a malformed implementer or test-writer key in place and report no move when its value is not a list or not a map', () => {
		const original = {
			role_skills: { implementer: 'not-a-list', 'test-writer': { a: 1 } },
			role_batch_skills: { implementer: ['not', 'a', 'map'], 'test-writer': 'text' },
			hooks: { roles: { implementer: 'h', 'test-writer': null } },
		};
		const { binding, changes } = migrateRoles(original);
		assert.deepEqual(binding.role_skills, original.role_skills);
		assert.deepEqual(binding.role_batch_skills, original.role_batch_skills);
		assert.deepEqual(binding.hooks, original.hooks);
		assert.ok(!changes.some((line) => line.startsWith('moved')), JSON.stringify(changes));
	});

	test('should leave a role_batch_skills section in place when one of its batch values is not a list', () => {
		for (const artifact of [null, 'explore']) {
			const original = { role_batch_skills: { implementer: { artifact } } };
			const { binding, changes } = migrateRoles(original);
			assert.deepEqual(binding.role_batch_skills, original.role_batch_skills);
			assert.ok(!changes.some((line) => line.startsWith('moved')), JSON.stringify(changes));
		}
	});

	test('should leave the old key in place and report no move when the existing developer key is malformed', () => {
		const original = {
			role_skills: { developer: 'not-a-list', implementer: ['a'] },
			role_batch_skills: { developer: ['x'], 'test-writer': { ui: ['b'] } },
		};
		const { binding, changes } = migrateRoles(original);
		assert.deepEqual(binding.role_skills, original.role_skills);
		assert.deepEqual(binding.role_batch_skills, original.role_batch_skills);
		assert.ok(!changes.some((line) => line.startsWith('moved')), JSON.stringify(changes));
	});

	test('should move a well-shaped key and leave a malformed one in place when the old keys are mixed', () => {
		const { binding, changes } = migrateRoles({ role_skills: { implementer: 'not-a-list', 'test-writer': ['a'] } });
		assert.deepEqual(binding.role_skills, { implementer: 'not-a-list', developer: ['a'] });
		assert.deepEqual(
			changes.filter((line) => line.startsWith('moved')),
			['moved role_skills.test-writer -> role_skills.developer'],
		);
	});

	test('should add the generic harness.docs and report it when tests.verification.harness is set and the project has no harness section', () => {
		const binding = ['tests:', '  verification:', '    harness: zz-build && zz-check', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		assert.deepEqual(parseYaml(text).harness, { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } });
		assert.ok(changes.includes('added harness.docs'), JSON.stringify(changes));
	});

	test('should leave the harness section untouched when the project already has one', () => {
		const binding = [
			'tests:',
			'  verification:',
			'    harness: zz-build && zz-check',
			'harness:',
			'  docs:',
			'    path: own/docs/',
			'    read_in_full:',
			'      - own.md',
			'',
		].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		assert.deepEqual(parseYaml(text).harness, { docs: { path: 'own/docs/', read_in_full: ['own.md'] } });
		assert.ok(!changes.some((line) => line.includes('harness.docs')), JSON.stringify(changes));
	});

	test('should not add harness.docs when tests.verification.harness is not set', () => {
		const { text, changes } = migrate(PROJECT);
		assert.equal(parseYaml(text).harness, undefined);
		assert.ok(!changes.some((line) => line.includes('harness.docs')), JSON.stringify(changes));
	});

	test('should add a missing nested key and report it when the project lacks reports.templates.doubt', () => {
		const { text, changes } = migrate(PROJECT);
		assert.equal(parseYaml(text).reports.templates.doubt, 'D');
		assert.ok(changes.includes('added reports.templates.doubt'), JSON.stringify(changes));
	});

	test('should keep a value the project already has when it differs from the default', () => {
		const { text, changes } = migrate(PROJECT);
		assert.equal(parseYaml(text).reports.texts.review_approved, 'project approved');
		assert.ok(!changes.some((line) => line.includes('review_approved')), JSON.stringify(changes));
	});

	test('should never merge a list the project already has with the default list', () => {
		const { text } = migrate(PROJECT);
		assert.deepEqual(parseYaml(text).reports.texts.items, ['z']);
	});

	test('should preserve the comments and the formatting of the untouched parts', () => {
		const { text } = migrate(PROJECT);
		assert.ok(text.startsWith('# keep me\ntracker: linear\n'), text);
	});

	test('should remove a retired key present and report it when the project holds tests.red', () => {
		const binding = ['tests:', '  red: yarn red', '  verification:', '    web: yarn web', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		assert.equal(parseYaml(text).tests.red, undefined);
		assert.equal(parseYaml(text).tests.verification.web, 'yarn web');
		assert.ok(
			changes.some((line) => line.startsWith('removed tests.red')),
			JSON.stringify(changes),
		);
	});

	test('should remove ci.watch_runner and report it when the project holds the key valued none', () => {
		const binding = ['ci:', '  watch_runner: none', '  forge: GitHub', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		assert.equal(parseYaml(text).ci.watch_runner, undefined);
		assert.equal(parseYaml(text).ci.forge, 'GitHub');
		assert.ok(changes.includes('removed ci.watch_runner'), JSON.stringify(changes));
	});

	test('should rename environments[].scoped_checks to checks and report it when an item with id web holds it', () => {
		const binding = ['environments:', '  - id: web', '    scoped_checks: pnpm lint', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		const item = parseYaml(text).environments[0];
		assert.equal(item.checks, 'pnpm lint');
		assert.equal(item.scoped_checks, undefined);
		assert.ok(changes.includes('renamed environments[web].scoped_checks -> checks'), JSON.stringify(changes));
	});

	test('should rename tests.verification.unit_file_run to tests.unit.run_file and report it when the project holds it', () => {
		const binding = ['tests:', '  verification:', '    unit_file_run: node --test', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		const tests = parseYaml(text).tests;
		assert.equal(tests.unit.run_file, 'node --test');
		assert.equal(tests.verification.unit_file_run, undefined);
		assert.ok(
			changes.some((line) => line.startsWith('renamed') && line.includes('unit_file_run')),
			JSON.stringify(changes),
		);
	});

	test('should return the text unchanged with no changes when the binding does not parse', () => {
		const broken = 'product: [unclosed\n';
		const { text, changes } = migrate(broken);
		assert.equal(text, broken);
		assert.deepEqual(changes, []);
	});

	test('should remove the old key and print its value when the rename target already exists', () => {
		const binding = ['environments:', '  - id: web', '    scoped_checks: old', '    checks: new', ''].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		const item = parseYaml(text).environments[0];
		assert.equal(item.scoped_checks, undefined);
		assert.equal(item.checks, 'new');
		assert.ok(changes.includes('removed environments[web].scoped_checks (checks already set; its value was "old")'), JSON.stringify(changes));
	});

	test('should repoint a reference to the old key when the rename target already exists', () => {
		const binding = [
			'tests:',
			'  verification:',
			'    unit_file_run: old run',
			'  unit:',
			'    run_file: new run',
			'environments:',
			'  - id: web',
			'    file_command: "{{project:tests.verification.unit_file_run}} file"',
			'',
		].join('\n');
		const { text, changes } = migrate(binding, 'reports: {}\n');
		const parsed = parseYaml(text);
		assert.equal(parsed.tests.verification?.unit_file_run, undefined);
		assert.equal(parsed.environments[0].file_command, 'new run file');
		assert.ok(
			changes.some((line) => line.startsWith('rewrote') && line.includes('file_command')),
			JSON.stringify(changes),
		);
	});

	test('should inline the old value when the new key itself references the old key in a rename conflict', () => {
		const binding = [
			'tests:',
			'  verification:',
			'    unit_file_run: old run',
			'  unit:',
			'    run_file: "{{project:tests.verification.unit_file_run}} --watch"',
			'',
		].join('\n');
		const { text } = migrate(binding, 'reports: {}\n');
		const parsed = parseYaml(text);
		assert.equal(parsed.tests.unit.run_file, 'old run --watch');
	});

	describe('previous defaults', () => {
		const OLD_FOLLOW_UP = [
			'### N. <short title> (<report and finding, or file:line and evidence>)',
			'What: 1–2 lines and a concrete example.',
			'Why not here: <the hard signal that applies>.',
			'Options (best first):',
			'  a) <option> — Recommended. Size <S/M/L>.',
			'  b) <option>. Size <…>.',
			'Decide: answer "implement follow-up N" to do it in this PR, "create the issue" to open it or "do nothing" to drop it; without an answer nothing is created.',
		].join('\n');
		const OLD_ROLLBACK = '**Level: none** — the fixture has no migrations\n\nRollback procedure: revert the commit.';
		const OLD_APPROVED = 'Approved by the panel at <sha> (<n> rounds). Commits after <sha> were not reviewed by the panel.';
		const NEW_DEFAULTS = [
			'reports:',
			'  language: en',
			'  language_name: English',
			'  texts:',
			'    review_approved: new approved',
			'  templates:',
			'    follow_up: new follow up',
			'    rollback: new rollback',
			'',
		].join('\n');

		const withOld = (extra = []) =>
			stringifyYaml({
				reports: {
					language: 'en',
					texts: { review_approved: OLD_APPROVED },
					templates: { follow_up: OLD_FOLLOW_UP, rollback: OLD_ROLLBACK },
					...Object.fromEntries(extra),
				},
			});

		test('should replace a value equal to a previous default with the current default', () => {
			const { text, changes } = migrate(withOld(), NEW_DEFAULTS);
			const reports = parseYaml(text).reports;
			assert.equal(reports.texts.review_approved, 'new approved');
			assert.equal(reports.templates.follow_up, 'new follow up');
			assert.equal(reports.templates.rollback, 'new rollback');
			for (const key of ['reports.texts.review_approved', 'reports.templates.follow_up', 'reports.templates.rollback']) {
				assert.ok(changes.includes(`updated ${key} (previous default)`), JSON.stringify(changes));
			}
		});

		test('should keep a value that differs from every previous default', () => {
			const binding = stringifyYaml({
				reports: {
					language: 'en',
					texts: { review_approved: `${OLD_APPROVED} Edited.` },
					templates: { follow_up: 'my own', rollback: 'Reversión: revertir el commit.' },
				},
			});
			const { text, changes } = migrate(binding, NEW_DEFAULTS);
			const reports = parseYaml(text).reports;
			assert.equal(reports.texts.review_approved, `${OLD_APPROVED} Edited.`);
			assert.equal(reports.templates.follow_up, 'my own');
			assert.equal(reports.templates.rollback, 'Reversión: revertir el commit.');
			assert.ok(!changes.some((line) => line.startsWith('updated')), JSON.stringify(changes));
		});

		test('should give no changes on its own output when the binding held previous defaults', () => {
			const first = migrate(withOld(), NEW_DEFAULTS);
			assert.equal(parseYaml(first.text).reports.templates.rollback, 'new rollback');
			const second = migrate(first.text, NEW_DEFAULTS);
			assert.equal(second.text, first.text);
			assert.deepEqual(second.changes, []);
		});

		test('should mark an updated previous default as to decide when the language is not en', () => {
			const binding = withOld([
				['language', 'es'],
				['language_name', 'Español'],
			]);
			const { changes } = migrate(binding, NEW_DEFAULTS);
			assert.ok(
				changes.includes('updated reports.texts.review_approved (previous default) — to decide: translate it to Español'),
				JSON.stringify(changes),
			);
		});

		test('should not mark an updated previous default as to decide when the language is en', () => {
			const { changes } = migrate(withOld(), NEW_DEFAULTS);
			assert.ok(!changes.some((line) => line.includes('to decide')), JSON.stringify(changes));
		});
	});

	test('should mark the reports keys it adds as to decide when the language is not en', () => {
		const binding = stringifyYaml({
			tracker: 'linear',
			reports: { language: 'es', language_name: 'Español', templates: { summary: 'S' }, texts: { review_approved: 'x', items: ['z'] } },
		});
		const { text, changes } = migrate(binding);
		assert.equal(parseYaml(text).reports.templates.doubt, 'D');
		assert.ok(changes.includes('added reports.templates.doubt — to decide: translate it to Español'), JSON.stringify(changes));
	});

	test('should not mark the reports keys it adds as to decide when the language is en', () => {
		const binding = stringifyYaml({
			tracker: 'linear',
			reports: { language: 'en', language_name: 'English', templates: { summary: 'S' }, texts: { review_approved: 'x', items: ['z'] } },
		});
		const { changes } = migrate(binding);
		assert.ok(changes.includes('added reports.templates.doubt'), JSON.stringify(changes));
	});

	test('should mark a removed decide key as to decide with its hint', () => {
		const binding = ['tests:', '  red: yarn red', ''].join('\n');
		const { changes } = migrate(binding, 'reports: {}\n');
		assert.ok(changes.includes("removed tests.red — to decide: declare the project's test runs in `environments[].tests`"), JSON.stringify(changes));
	});

	test('should not mark a removed key as to decide when its retirement needs no decision', () => {
		const binding = ['ci:', '  watch_runner: none', ''].join('\n');
		const { changes } = migrate(binding, 'reports: {}\n');
		assert.ok(changes.includes('removed ci.watch_runner'), JSON.stringify(changes));
	});

	test('should never delete an unknown key that is not retired', () => {
		const binding = ['mystery: 1', 'reports:', '  texts:', '    other: 2', ''].join('\n');
		const { text } = migrate(binding);
		assert.equal(parseYaml(text).mystery, 1);
		assert.equal(parseYaml(text).reports.texts.other, 2);
	});

	test('should give the same text and no changes when it runs on its own output', () => {
		const first = migrate(`${PROJECT}tests:\n  red: x\n`);
		assert.ok(first.changes.length > 0);
		const second = migrate(first.text);
		assert.equal(second.text, first.text);
		assert.deepEqual(second.changes, []);
	});

	test('should return the text byte-identical when there is nothing to do', () => {
		const complete = `${DEFAULTS}tracker: linear\n`;
		const { text, changes } = migrate(complete);
		assert.equal(text, complete);
		assert.deepEqual(changes, []);
	});

	describe('references to retired keys', () => {
		const OLD_BINDING = [
			'tests:',
			'  verification:',
			'    web_typecheck_lint: pnpm typecheck',
			'    unit_file_run: node --test',
			'environments:',
			'  - id: web',
			'    test_filter: "run {{project:tests.verification.web_typecheck_lint}} now"',
			'    file_command: "{{project:tests.verification.unit_file_run}} file"',
			'',
		].join('\n');

		function unresolvedMessage(text) {
			try {
				parseProjectBinding(text);
			} catch (error) {
				return /cannot resolve/.test(error.message) ? error.message : '';
			}
			return '';
		}

		test('should inline the value of a deleted key when another value references it', () => {
			const { text } = migrate(OLD_BINDING, 'reports: {}\n');
			const web = parseYaml(text).environments[0];
			assert.equal(web.test_filter, 'run pnpm typecheck now');
		});

		test('should point a reference to the new key when the referenced key was renamed', () => {
			const { text } = migrate(OLD_BINDING, 'reports: {}\n');
			const web = parseYaml(text).environments[0];
			assert.equal(web.file_command, 'node --test file');
		});

		test('should leave no reference to a retired key when the binding is migrated', () => {
			const { text } = migrate(OLD_BINDING, 'reports: {}\n');
			assert.ok(!text.includes('tests.verification.'), text);
		});

		test('should not fail with cannot resolve when an old binding with references to retired keys is migrated', () => {
			const { text } = migrate(OLD_BINDING, 'reports: {}\n');
			assert.equal(unresolvedMessage(text), '');
		});

		test('should keep the removed and renamed lines and add one line per rewritten reference', () => {
			const { changes } = migrate(OLD_BINDING, 'reports: {}\n');
			assert.ok(
				changes.some((line) => line.startsWith('removed tests.verification.web_typecheck_lint')),
				JSON.stringify(changes),
			);
			assert.ok(
				changes.some((line) => line.startsWith('renamed') && line.includes('unit_file_run')),
				JSON.stringify(changes),
			);
			const testCommandLine = changes.filter((line) => line.includes('test_filter') && line.includes('web_typecheck_lint'));
			assert.equal(testCommandLine.length, 1, JSON.stringify(changes));
			const fileCommandLine = changes.filter((line) => line.includes('file_command') && line.includes('unit_file_run'));
			assert.equal(fileCommandLine.length, 1, JSON.stringify(changes));
		});

		test('should leave a reference inside the inlined value as it is when the deleted key value holds one', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint: "lint {{project:other}}"',
				'other: x',
				'note: "see {{project:tests.verification.web_typecheck_lint}}"',
				'',
			].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).note, 'see lint {{project:other}}');
		});

		test('should rewrite a reference to a list-scoped renamed key with the entry id when it was renamed', () => {
			const binding = [
				'environments:',
				'  - id: web',
				'    scoped_checks: pnpm lint',
				'  - id: api',
				'    note: "{{project:environments.web.scoped_checks}}"',
				'',
			].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).environments[1].note, '{{project:environments.web.checks}}');
		});

		test('should rewrite every reference of one value when it holds a deleted and a renamed key', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint: pnpm typecheck',
				'    unit_file_run: node --test',
				'note: "{{project:tests.verification.web_typecheck_lint}} && {{project:tests.verification.unit_file_run}}"',
				'',
			].join('\n');
			assert.equal(parseYaml(migrate(binding, 'reports: {}\n').text).note, 'pnpm typecheck && {{project:tests.unit.run_file}}');
		});

		test('should rewrite both occurrences when the same reference appears twice in one value', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint: pnpm typecheck',
				'note: "{{project:tests.verification.web_typecheck_lint}} then {{project:tests.verification.web_typecheck_lint}}"',
				'',
			].join('\n');
			assert.equal(parseYaml(migrate(binding, 'reports: {}\n').text).note, 'pnpm typecheck then pnpm typecheck');
		});

		test('should rewrite a reference held by a list item when the referenced key was deleted', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint: pnpm typecheck',
				'environments:',
				'  - id: web',
				'    checks:',
				'      - "{{project:tests.verification.web_typecheck_lint}}"',
				'      - pnpm lint',
				'',
			].join('\n');
			assert.deepEqual(parseYaml(migrate(binding, 'reports: {}\n').text).environments[0].checks, ['pnpm typecheck', 'pnpm lint']);
		});

		test('should leave no reference and fail no resolution when the deleted key holds a list', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint:',
				'      - pnpm typecheck',
				'      - pnpm lint',
				'note: "run {{project:tests.verification.web_typecheck_lint}}"',
				'',
			].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.ok(!text.includes('{{project:tests.verification.web_typecheck_lint}}'), text);
			assert.equal(unresolvedMessage(text), '');
		});

		test('should not throw and leave the note unchanged when the deleted key holds a mapping', () => {
			const binding = [
				'tests:',
				'  verification:',
				'    web_typecheck_lint:',
				'      cmd: pnpm typecheck',
				'note: "run {{project:tests.verification.web_typecheck_lint}}"',
				'',
			].join('\n');
			let result;
			assert.doesNotThrow(() => {
				result = migrate(binding, 'reports: {}\n');
			});
			assert.equal(parseYaml(result.text).note, 'run {{project:tests.verification.web_typecheck_lint}}');
			assert.ok(
				result.changes.includes(
					"removed tests.verification.web_typecheck_lint — to decide: declare the run in the environment's `tests` or `checks`",
				),
				JSON.stringify(result.changes),
			);
			assert.ok(!result.changes.some((line) => line.startsWith('rewrote')), JSON.stringify(result.changes));
		});

		test('should add no extra change line when the binding has no reference to a retired key', () => {
			const binding = ['tests:', '  red: yarn red', 'other: x', 'note: "{{project:other}}"', ''].join('\n');
			const { changes } = migrate(binding, 'other: x\n');
			assert.deepEqual(changes, ["removed tests.red — to decide: declare the project's test runs in `environments[].tests`"]);
		});
	});

	describe('the graph section', () => {
		function graphBinding(lines) {
			return ['graph:', ...lines.map((line) => `  ${line}`), 'note: x', ''].join('\n');
		}

		test('should drop every none key and the whole section and report each when no key holds a real setup or install', () => {
			const binding = graphBinding(['setup: none', 'install: none', 'install_fallback: none', 'covers: none']);
			const { text, changes } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).graph, undefined);
			assert.equal(parseYaml(text).note, 'x');
			for (const line of [
				'removed graph.setup (none)',
				'removed graph.install (none)',
				'removed graph.install_fallback (none)',
				'removed graph.covers (none)',
				'removed graph (no setup or install)',
			]) {
				assert.ok(changes.includes(line), `${line} missing in ${JSON.stringify(changes)}`);
			}
		});

		test('should drop the section when the legacy keys of an all-none graph section are migrated', () => {
			const binding = graphBinding([
				'unpack: none',
				'install: none',
				'install_fallback: none',
				'branch: graph',
				'local: graphify-out/graph.json',
				'covers: none',
			]);
			const { text, changes } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).graph, undefined);
			assert.ok(changes.includes('removed graph (no setup or install)'), JSON.stringify(changes));
		});

		test('should keep the section with its real install and drop only the none keys when install is real', () => {
			const binding = graphBinding(['setup: none', 'install: npm i graph', 'covers: none']);
			const { text, changes } = migrate(binding, 'reports: {}\n');
			assert.deepEqual(parseYaml(text).graph, { install: 'npm i graph' });
			assert.ok(changes.includes('removed graph.setup (none)'), JSON.stringify(changes));
			assert.ok(changes.includes('removed graph.covers (none)'), JSON.stringify(changes));
			assert.ok(!changes.includes('removed graph (no setup or install)'), JSON.stringify(changes));
		});

		test('should rename unpack to setup and remove branch and local and report each when the section holds a real unpack', () => {
			const binding = graphBinding(['unpack: tar -xf graph.tar', 'branch: graph', 'local: graphify-out/graph.json']);
			const { text, changes } = migrate(binding, 'reports: {}\n');
			assert.deepEqual(parseYaml(text).graph, { setup: 'tar -xf graph.tar' });
			assert.ok(changes.includes('renamed graph.unpack -> graph.setup'), JSON.stringify(changes));
			assert.ok(changes.includes('removed graph.branch'), JSON.stringify(changes));
			assert.ok(changes.includes('removed graph.local'), JSON.stringify(changes));
		});

		test('should rename unpack to setup, drop the none install and keep the section when unpack is real and install is none', () => {
			const binding = graphBinding(['unpack: graphify .', 'install: none']);
			const { text, changes } = migrate(binding, 'reports: {}\n');
			assert.deepEqual(parseYaml(text).graph, { setup: 'graphify .' });
			assert.ok(changes.includes('removed graph.install (none)'), JSON.stringify(changes));
			assert.ok(!changes.includes('removed graph (no setup or install)'), JSON.stringify(changes));
		});

		test('should rewrite a reference to unpack as a reference to setup when unpack is renamed', () => {
			const binding = ['graph:', '  unpack: graphify .', 'note: "run {{project:graph.unpack}}"', ''].join('\n');
			assert.equal(parseYaml(migrate(binding, 'reports: {}\n').text).note, 'run {{project:graph.setup}}');
		});

		test('should inline a reference to local with its value when local is removed', () => {
			const binding = ['graph:', '  unpack: graphify .', '  local: graphify-out/graph.json', 'note: "read {{project:graph.local}}"', ''].join('\n');
			assert.equal(parseYaml(migrate(binding, 'reports: {}\n').text).note, 'read graphify-out/graph.json');
		});

		test('should inline a reference to a none key with its value when the key is dropped', () => {
			const binding = ['graph:', '  setup: graphify .', '  covers: none', 'note: "covers {{project:graph.covers}}"', ''].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).note, 'covers none');
			assert.deepEqual(parseYaml(text).graph, { setup: 'graphify .' });
		});

		test('should inline a reference to a dropped key when the whole section is dropped', () => {
			const binding = ['graph:', '  setup: none', '  install: none', 'note: "run {{project:graph.setup}}"', ''].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).graph, undefined);
			assert.equal(parseYaml(text).note, 'run none');
		});

		test('should give the same text and no changes when it runs on its own output', () => {
			const first = migrate(graphBinding(['unpack: none', 'install: none', 'branch: graph']), 'reports: {}\n');
			assert.equal(parseYaml(first.text).graph, undefined);
			assert.ok(first.changes.includes('removed graph (no setup or install)'), JSON.stringify(first.changes));
			const second = migrate(first.text, 'reports: {}\n');
			assert.equal(second.text, first.text);
			assert.deepEqual(second.changes, []);
		});

		test('should give the same text and no changes when it runs on its own output with a kept section', () => {
			const first = migrate(graphBinding(['unpack: graphify .', 'install: none', 'branch: graph', 'covers: none']), 'reports: {}\n');
			assert.deepEqual(parseYaml(first.text).graph, { setup: 'graphify .' });
			assert.ok(first.changes.includes('renamed graph.unpack -> graph.setup'), JSON.stringify(first.changes));
			const second = migrate(first.text, 'reports: {}\n');
			assert.equal(second.text, first.text);
			assert.deepEqual(second.changes, []);
		});

		test('should inline a reference to a surviving key when the whole section is dropped', () => {
			const binding = ['graph:', '  install: none', '  covers: TypeScript', 'note: "covers {{project:graph.covers}}"', ''].join('\n');
			const { text } = migrate(binding, 'reports: {}\n');
			assert.equal(parseYaml(text).graph, undefined);
			assert.equal(parseYaml(text).note, 'covers TypeScript');
		});

		test('should leave a binding without a graph section byte-identical', () => {
			const binding = ['note: x', ''].join('\n');
			const { text, changes } = migrate(binding, 'note: x\n');
			assert.equal(text, binding);
			assert.deepEqual(changes, []);
		});
	});
});

describe('the graph section of the binding', () => {
	const TEMPLATE_BINDING = join(PACKAGE_DIR, 'templates/project/harness/project.yaml');

	function bindingWithGraph(graph) {
		const binding = parseYaml(readFileSync(TEMPLATE_BINDING, 'utf8'));
		binding.graph = graph;
		return binding;
	}

	test('should accept a graph section with setup, install, install_fallback and covers', () => {
		const graph = { setup: 'graphify .', install: 'uv tool install graphifyy==0.0.0', install_fallback: 'pipx install graphifyy', covers: 'src/' };
		assert.doesNotThrow(() => validateProjectBinding(bindingWithGraph(graph)));
	});

	test('should name the key and the rename when the graph section still holds unpack', () => {
		assertFailureNames(
			failureMessage(() => validateProjectBinding(bindingWithGraph({ unpack: 'graphify .' }))),
			['graph.unpack', 'renamed to `graph.setup`'],
		);
	});

	test('should name the key when the graph section still holds branch', () => {
		assertFailureNames(
			failureMessage(() => validateProjectBinding(bindingWithGraph({ setup: 'graphify .', branch: 'graph' }))),
			['graph.branch', 'is not a known key'],
		);
	});

	test('should name the key when the graph section still holds local', () => {
		assertFailureNames(
			failureMessage(() => validateProjectBinding(bindingWithGraph({ setup: 'graphify .', local: 'graphify-out/graph.json' }))),
			['graph.local', 'is not a known key'],
		);
	});

	test('should name the key when the graph section holds a key that was never known', () => {
		assertFailureNames(
			failureMessage(() => validateProjectBinding(bindingWithGraph({ setup: 'graphify .', nope: 'x' }))),
			['graph.nope', 'is not a known key'],
		);
	});

	test('should name the renamed key and the file when a project source still cites graph.unpack', async () => {
		const root = await createProject();
		const file = join(root, 'harness', 'instructions.md');
		writeFileSync(file, `${readFileSync(file, 'utf8')}\nRun {{project:graph.unpack}}.\n`);
		const binding = loadProjectBinding(root);
		binding.graph = { setup: 'graphify .' };
		const problems = buildModule.checkBindingPlaceholders(root, binding).filter((problem) => problem.includes('graph.unpack'));
		assert.equal(problems.length, 1, JSON.stringify(problems));
		assert.ok(problems[0].includes('harness/instructions.md'), problems[0]);
		assert.ok(problems[0].includes('renamed to `graph.setup`'), problems[0]);
	});

	for (const [guard, key, hint] of [
		['project-if', 'graph.unpack', 'renamed to `graph.setup`'],
		['project-unless', 'graph.branch', 'removed: `graph.setup` says how to obtain the graph'],
	]) {
		test(`should name the fix when a project source cites ${key} through ${guard}`, async () => {
			const root = await createProject();
			const file = join(root, 'harness', 'instructions.md');
			writeFileSync(file, `${readFileSync(file, 'utf8')}\n{{${guard}:${key}}} Run it.\n`);
			const binding = loadProjectBinding(root);
			binding.graph = { setup: 'graphify .' };
			const result = outcome(() => buildModule.checkBindingPlaceholders(root, binding));
			const message = result.error ?? JSON.stringify(result.value);
			assert.ok(message.includes(key), message);
			assert.ok(message.includes(hint), message);
		});
	}

	for (const key of ['graph.branch', 'graph.local']) {
		test(`should name the removal hint and the file when a project source still cites ${key}`, async () => {
			const root = await createProject();
			const file = join(root, 'harness', 'instructions.md');
			writeFileSync(file, `${readFileSync(file, 'utf8')}\nRun {{project:${key}}}.\n`);
			const binding = loadProjectBinding(root);
			binding.graph = { setup: 'graphify .' };
			const problems = buildModule.checkBindingPlaceholders(root, binding).filter((problem) => problem.includes(key));
			assert.equal(problems.length, 1, JSON.stringify(problems));
			assert.ok(problems[0].includes('harness/instructions.md'), problems[0]);
			assert.ok(problems[0].includes('removed: `graph.setup` says how to obtain the graph'), problems[0]);
		});
	}

	test('should keep a graph section when the binding is migrated', () => {
		const fixtureText = readFileSync(join(FIXTURE_DIR, 'harness/project.yaml'), 'utf8');
		const text = `${fixtureText.replace(/\n*$/, '\n')}graph: { setup: graphify ., install: uv tool install graphifyy==0.0.0, covers: TypeScript }\n`;
		const before = parseYaml(text).graph;
		assert.ok(before?.setup, 'the binding text has no graph.setup');
		const { text: migrated } = projectBindingModule.migrateBindingText(text, readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8'));
		assert.deepEqual(parseYaml(migrated).graph, before);
	});
});

describe('default bindings', () => {
	const TEMPLATE = join(PACKAGE_DIR, 'templates/project/harness/project.yaml');
	const DEFAULTS_FILE = join(PACKAGE_DIR, 'defaults.yaml');

	test('should hold reports.templates.doubt in the template project.yaml', () => {
		const reports = parseYaml(readFileSync(TEMPLATE, 'utf8')).reports;
		assert.equal(typeof reports?.templates?.doubt, 'string');
	});

	test('should hold only reports keys in defaults.yaml', () => {
		const defaults = parseYaml(readFileSync(DEFAULTS_FILE, 'utf8'));
		assert.deepEqual(Object.keys(defaults).sort(), ['reports']);
	});

	test('should pass the validation when the template is migrated with defaults.yaml', () => {
		const { text } = projectBindingModule.migrateBindingText(readFileSync(TEMPLATE, 'utf8'), readFileSync(DEFAULTS_FILE, 'utf8'));
		validateProjectBinding(parseYaml(text));
	});
});

describe('migration always leaves a valid binding', () => {
	const TEMPLATE_PATH = 'templates/project/harness/project.yaml';
	const HARNESS_TEMPLATE_DIR = 'templates/project/harness';
	const TEMPLATE = join(PACKAGE_DIR, TEMPLATE_PATH);
	const DEFAULTS_TEXT = readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8');

	const SAMPLE_CHANGES = [
		'renamed environments[backend].scoped_checks -> checks',
		'renamed environments[web].scoped_checks -> checks',
		'renamed environments[shared].scoped_checks -> checks',
		...['backend', 'web', 'shared'].map(
			(id) => `removed environments[${id}].ui.evidence — to decide: declare UI-evidence runs in \`environments[].tests\` with \`captures: true\``,
		),
		"removed tests.red — to decide: declare the project's test runs in `environments[].tests`",
		"removed tests.close — to decide: declare the project's test runs in `environments[].tests`",
		"removed tests.verification.backend_unit — to decide: declare the run in the environment's `tests` or `checks`",
		"removed tests.verification.web_unit — to decide: declare the run in the environment's `tests` or `checks`",
		"removed tests.verification.shared — to decide: declare the run in the environment's `tests` or `checks`",
		"removed tests.verification.web_typecheck_lint — to decide: declare the run in the environment's `tests` or `checks`",
		'removed tests.verification.stub_search_roots',
		'removed tests.verification.root_typecheck',
		'removed tests.verification.package_filter_aliases',
		'removed tests.verification.unit_project_alias',
		'rewrote environments[web].test_command: {{project:tests.verification.web_unit}} -> pnpm --filter web test',
		'rewrote environments[web].test_command: {{project:tests.verification.web_typecheck_lint}} -> {{project:tests.verification.root_typecheck}} && pnpm biome lint apps/web',
		'rewrote environments[web].test_command: {{project:tests.verification.root_typecheck}} -> pnpm ts-check',
		'renamed tests.verification.unit_file_run -> tests.unit.run_file',
		'removed environments[backend].ui',
		'removed environments[shared].ui',
		'removed tests.unit.run_file (no environment gets a unit entry): pnpm vitest run <file>',
		'removed tests.unit',
		'removed environments[backend].test_command',
		'removed environments[shared].test_command',
		'removed environments[web].test_command (no gate ran it): pnpm --filter web test && pnpm ts-check && pnpm biome lint apps/web',
		'removed test_commands "Unit tests" (no gate runs it): pnpm test',
		'removed test_commands',
		'added reports.sections.impacted_areas',
		'added reports.templates.doubt',
	];

	function sampleBindingText() {
		const binding = parseYaml(readFileSync(TEMPLATE, 'utf8'));
		const base = binding.environments[0];
		const environment = (id, ui) => {
			const item = {
				...base,
				id,
				label: id,
				paths: [`apps/${id}/`],
				test_command: `pnpm --filter ${id} test`,
				scoped_checks: [`pnpm --filter ${id} test`],
			};
			delete item.checks;
			delete item.tests;
			if (ui !== undefined) item.ui = ui;
			return item;
		};
		binding.product.name = 'sample-app';
		binding.product.agents_title = 'sample-app';
		binding.environments = [
			environment('backend', { evidence: 'pnpm --filter backend test:evidence' }),
			environment('web', { source: 'apps/web/src', evidence: 'pnpm --filter web test:evidence' }),
			environment('shared', { evidence: 'pnpm --filter shared test:evidence' }),
		];
		binding.environments[1].test_command = '{{project:tests.verification.web_unit}} && {{project:tests.verification.web_typecheck_lint}}';
		binding.test_commands = [{ label: 'Unit tests', command: 'pnpm test' }];
		binding.ci.templates.local_hook_coverage = '- Unit tests (pnpm test) — run in CI';
		binding.tracker = { ...binding.tracker, name: 'Sample Tracker', issue_prefix: 'SMP-', branch_prefix: 'smp-', team: 'sample-team' };
		delete binding.reports.sections.impacted_areas;
		delete binding.reports.templates.doubt;
		binding.tests = {
			support: [],
			ui_evidence_dir: 'ui-evidence/',
			red: 'pnpm test:red',
			close: 'pnpm test:close',
			verification: {
				package_typecheck: 'pnpm typecheck',
				dist_packages: [],
				backend_unit: 'pnpm --filter backend test',
				web_unit: 'pnpm --filter web test',
				shared: 'pnpm --filter shared test',
				web_typecheck_lint: '{{project:tests.verification.root_typecheck}} && pnpm biome lint apps/web',
				root_typecheck: 'pnpm ts-check',
				unit_file_run: 'pnpm vitest run <file>',
				stub_search_roots: ['apps/'],
				package_filter_aliases: ['web'],
				unit_project_alias: 'unit',
				harness: 'zz-harness-build && zz-harness-check',
			},
		};
		delete binding.harness;
		return stringifyYaml(binding);
	}

	function taggedTemplates() {
		const listed = spawnSync('git', ['tag', '--list'], { cwd: PACKAGE_DIR, encoding: 'utf8' });
		if (listed.status !== 0) return [];
		const templates = [];
		for (const tag of listed.stdout.split('\n').filter(Boolean)) {
			const shown = spawnSync('git', ['show', `${tag}:${TEMPLATE_PATH}`], { cwd: PACKAGE_DIR, encoding: 'utf8' });
			if (shown.status === 0) templates.push({ tag, text: shown.stdout });
		}
		return templates;
	}

	const TAGGED = taggedTemplates();

	test('should pass the validation with no test declared when a sample binding with no test globs is migrated', () => {
		const { text, changes } = migrateBindingTextOf(sampleBindingText());
		assert.doesNotThrow(() => parseProjectBinding(text), JSON.stringify(changes));
		const binding = parseYaml(text);
		assert.equal(binding.tests.unit, undefined);
		assert.deepEqual(
			binding.environments.map((environment) => environment.tests),
			[[], [], []],
		);
	});

	test('should report exactly the retired-key changes and added harness.docs when the sample binding is migrated', () => {
		const { changes } = migrateBindingTextOf(sampleBindingText());
		assert.deepEqual([...changes].sort(), [...SAMPLE_CHANGES, 'added harness.docs'].sort());
	});

	test('should name no real project in the sample binding', () => {
		const text = sampleBindingText();
		assert.ok(text.includes('sample-app'));
		const binding = parseYaml(text);
		assert.equal(binding.product.name, 'sample-app');
		assert.equal(binding.product.agents_title, 'sample-app');
	});

	test('should build without errors after the validation when a migrated binding is built', () => {
		const migrated = migrateBindingTextOf(sampleBindingText()).text;
		const binding = parseProjectBinding(migrated);
		assert.doesNotThrow(() => buildClaudeManifest(REPO_ROOT, binding));
		assert.doesNotThrow(() => buildCodexManifest(REPO_ROOT, binding));
		assert.doesNotThrow(() => renderEnvironmentChecksBlock(binding));
	});

	function taggedHarnessFiles(tag) {
		const listed = spawnSync('git', ['ls-tree', '-r', '--name-only', tag, HARNESS_TEMPLATE_DIR], { cwd: PACKAGE_DIR, encoding: 'utf8' });
		if (listed.status !== 0) return [];
		const files = [];
		for (const path of listed.stdout.split('\n').filter(Boolean)) {
			const shown = spawnSync('git', ['show', `${tag}:${path}`], { cwd: PACKAGE_DIR, encoding: 'utf8' });
			if (shown.status === 0) files.push({ relative: path.slice(HARNESS_TEMPLATE_DIR.length + 1), content: shown.stdout });
		}
		return files;
	}

	test('should build both manifests and render the environment checks without errors when a published template is migrated', {
		skip: TAGGED.length === 0,
	}, () => {
		const root = createRepoCopy();
		for (const { tag, text } of TAGGED) {
			const files = taggedHarnessFiles(tag);
			rmSync(join(root, 'harness'), { recursive: true, force: true });
			for (const { relative, content } of files) {
				const target = join(root, 'harness', relative);
				mkdirSync(dirname(target), { recursive: true });
				writeFileSync(target, content);
			}
			const binding = parseProjectBinding(migrateBindingTextOf(text).text);
			assert.doesNotThrow(() => buildClaudeManifest(root, binding), `${tag} claude`);
			assert.doesNotThrow(() => buildCodexManifest(root, binding), `${tag} codex`);
			assert.doesNotThrow(() => renderEnvironmentChecksBlock(binding), tag);
		}
	});

	test('should drop ui from an environment when removing ui.evidence leaves it empty', () => {
		const { text } = migrateBindingTextOf(sampleBindingText());
		const environments = parseYaml(text).environments;
		assert.equal('ui' in environments.find((item) => item.id === 'backend'), false);
		assert.equal('ui' in environments.find((item) => item.id === 'shared'), false);
		assert.deepEqual(environments.find((item) => item.id === 'web').ui, { source: 'apps/web/src' });
	});

	test('should name the environment by id in the change line when removing its empty ui', () => {
		const { changes } = migrateBindingTextOf(sampleBindingText());
		assert.ok(changes.includes('removed environments[backend].ui'), JSON.stringify(changes));
	});

	test('should name the environment by index in the change line when removing the empty ui of an environment without id', () => {
		const binding = parseYaml(sampleBindingText());
		delete binding.environments[0].id;
		const { changes } = migrateBindingTextOf(stringifyYaml(binding));
		assert.ok(changes.includes('removed environments[0].ui'), JSON.stringify(changes));
		assert.ok(!changes.some((change) => change.includes('undefined')), JSON.stringify(changes));
	});

	test('should pass the validation of every published template when it is migrated with defaults.yaml', { skip: TAGGED.length === 0 }, () => {
		for (const { tag, text } of TAGGED) {
			const migrated = migrateBindingTextOf(text).text;
			assert.doesNotThrow(() => parseProjectBinding(migrated), tag);
		}
	});

	test('should pass the validation of the current template without a migration', () => {
		const text = readFileSync(TEMPLATE, 'utf8');
		assert.doesNotThrow(() => parseProjectBinding(text));
		assert.deepEqual(migrateBindingTextOf(text).changes, []);
	});

	function migrateBindingTextOf(bindingText) {
		return projectBindingModule.migrateBindingText(bindingText, DEFAULTS_TEXT);
	}
});

describe('findMissingProjectKeys', () => {
	const FILE = 'roles/demo.md';
	const binding = { graph: { install: 'npm i graph', setup: '' }, tracker: { name: 'T' } };

	test('should report the key and the file when an unguarded project token is missing from the binding', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('Run {{project:graph.covers}} now.', binding, FILE), [
			{ file: FILE, key: 'graph.covers' },
		]);
	});

	test('should report each missing key when several unguarded tokens are missing', () => {
		const missing = projectBindingModule.findMissingProjectKeys('A {{project:graph.covers}}\nB {{project:tracker.team}}', binding, FILE);
		assert.deepEqual(missing.map(({ key }) => key).sort(), ['graph.covers', 'tracker.team']);
	});

	test('should report nothing when the missing key sits on a project-if line guarded by the same absent key', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('{{project-if:graph.covers}} Run {{project:graph.covers}} now.', binding, FILE), []);
	});

	test('should report nothing when the guarded key holds an empty string', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('{{project-if:graph.setup}} Run {{project:graph.setup}} now.', binding, FILE), []);
	});

	test('should report nothing when a project-unless line holds a missing key and the guard key is filled', () => {
		assert.deepEqual(
			projectBindingModule.findMissingProjectKeys('{{project-unless:graph.install}} Use {{project:tracker.team}}.', binding, FILE),
			[],
		);
	});

	test('should report the missing key when a project-unless line is kept because its guard key is empty', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('{{project-unless:graph.setup}} Use {{project:tracker.team}}.', binding, FILE), [
			{ file: FILE, key: 'tracker.team' },
		]);
	});

	test('should report the missing key when a project-unless line is kept because its guard key is absent', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('{{project-unless:graph.covers}} Use {{project:tracker.team}}.', binding, FILE), [
			{ file: FILE, key: 'tracker.team' },
		]);
	});

	test('should fail naming project-unless when its key is not in the schema', () => {
		assertFailureNames(
			failureMessage(() => projectBindingModule.findMissingProjectKeys('{{project-unless:graph.nope}} Run it.', binding, FILE)),
			['project-unless', 'graph.nope'],
		);
	});

	test('should fail naming project-if when a project-if key under graph is not in the schema', () => {
		assertFailureNames(
			failureMessage(() => projectBindingModule.findMissingProjectKeys('{{project-if:graph.unknown}} Run it.', binding, FILE)),
			['project-if', 'graph.unknown'],
		);
	});

	test('should report nothing when every project token resolves against the binding', () => {
		assert.deepEqual(projectBindingModule.findMissingProjectKeys('Use {{project:graph.install}} for {{project:tracker.name}}.', binding, FILE), []);
	});

	test('should rethrow the error when a block renderer fails with something other than a missing key', () => {
		const renderers = {
			broken: () => {
				throw new Error('renderer exploded');
			},
		};
		assert.throws(() => projectBindingModule.findMissingProjectKeys('{{project-block:broken}}', binding, FILE, renderers), /renderer exploded/);
	});

	test('should validate a binding without the graph section when graph is optional', () => {
		const withoutGraph = parseYaml(readFileSync(join(PACKAGE_DIR, 'templates/project/harness/project.yaml'), 'utf8'));
		delete withoutGraph.graph;
		assert.doesNotThrow(() => validateProjectBinding(withoutGraph));
	});
});

describe('migrateRenamedSlots', () => {
	const roots = [];
	after(() => {
		for (const root of roots) rmSync(root, { recursive: true, force: true });
	});

	function projectWithSlots(files) {
		const root = mkdtempSync(join(tmpdir(), 'af-renamed-slots-'));
		roots.push(root);
		mkdirSync(join(root, 'harness', 'slots'), { recursive: true });
		for (const [name, content] of Object.entries(files)) writeFileSync(join(root, 'harness', 'slots', name), content);
		return root;
	}

	function migrateSlots(root) {
		try {
			return projectBindingModule.migrateRenamedSlots(root);
		} catch (error) {
			return error.message;
		}
	}

	const slotAt = (root, name) => join(root, 'harness', 'slots', name);
	const asideAt = (root, name) => join(root, '.agent-factory', 'previous', 'harness', 'slots', name);

	test('should move both slot files to their orchestrator names and print each move when no new file exists', () => {
		const root = projectWithSlots({ 'leader.md': 'slot text\n', 'leader-plan.md': 'plan text\n' });
		const lines = migrateSlots(root);
		assert.equal(readFileSync(slotAt(root, 'orchestrator.md'), 'utf8'), 'slot text\n');
		assert.equal(readFileSync(slotAt(root, 'orchestrator-plan.md'), 'utf8'), 'plan text\n');
		assert.equal(existsSync(slotAt(root, 'leader.md')), false);
		assert.equal(existsSync(slotAt(root, 'leader-plan.md')), false);
		assert.equal(lines.length, 2);
		assert.ok(lines.some((line) => line.includes('harness/slots/leader.md') && line.includes('harness/slots/orchestrator.md')));
		assert.ok(lines.some((line) => line.includes('harness/slots/leader-plan.md') && line.includes('harness/slots/orchestrator-plan.md')));
	});

	test('should set the old slot file aside and leave the new one untouched when the new file already exists', () => {
		const root = projectWithSlots({ 'leader.md': 'old text\n', 'orchestrator.md': 'new text\n' });
		const lines = migrateSlots(root);
		assert.equal(readFileSync(slotAt(root, 'orchestrator.md'), 'utf8'), 'new text\n');
		assert.equal(existsSync(slotAt(root, 'leader.md')), false);
		assert.equal(readFileSync(asideAt(root, 'leader.md'), 'utf8'), 'old text\n');
		assert.equal(lines.length, 1);
		assert.ok(lines[0].includes('harness/slots/leader.md') && lines[0].includes('.agent-factory/previous/harness/slots/leader.md'));
	});

	test('should print nothing and change no file when the project has no old slot file', () => {
		const root = projectWithSlots({ 'orchestrator.md': 'new text\n', 'reviewer.md': 'r\n' });
		assert.deepEqual(migrateSlots(root), []);
		assert.equal(readFileSync(slotAt(root, 'orchestrator.md'), 'utf8'), 'new text\n');
		assert.equal(readFileSync(slotAt(root, 'reviewer.md'), 'utf8'), 'r\n');
	});
});

describe('the retired keys of the CI publish path', () => {
	const KEYS = ['ci.names.publish_ui_evidence', 'ci.ui_evidence.burn_in_artifact'];
	const BINDING = [
		'ci:',
		'  names:',
		'    publish_ui_evidence: Publish UI Evidence',
		'  ui_evidence:',
		'    branch: ui-evidence',
		'    burn_in_artifact: none',
		'',
	].join('\n');

	for (const key of KEYS) {
		test(`should retire ${key} as a decision when update migrates a binding`, () => {
			const retired = projectBindingModule.RETIRED_KEYS.find((entry) => entry.key === key);

			assert.equal(retired?.decide, true);
		});
	}

	test('should remove both keys, keep the evidence branch and mark each change to decide when a binding holds them', () => {
		const { text, changes } = projectBindingModule.migrateBindingText(BINDING, 'reports: {}\n');

		assert.equal(parseYaml(text).ci.names?.publish_ui_evidence, undefined);
		assert.equal(parseYaml(text).ci.ui_evidence.burn_in_artifact, undefined);
		assert.equal(parseYaml(text).ci.ui_evidence.branch, 'ui-evidence');
		for (const key of KEYS)
			assert.ok(
				changes.some((change) => change.startsWith(`removed ${key}`) && change.includes('to decide')),
				JSON.stringify(changes),
			);
	});

	test('should say to delete the own publish job and how to keep publication off when the publish job name is retired', () => {
		const hint = projectBindingModule.retiredKeyHint('ci.names.publish_ui_evidence');

		assert.match(hint ?? '', /delete/);
		assert.match(hint ?? '', /cleanup/);
		assert.ok(hint?.includes('ci.ui_evidence.branch: none'), hint);
	});

	for (const template of [
		['templates', 'project'],
		['evals', 'fixture'],
		['evals', 'cases', 'C12', 'seed'],
	]) {
		test(`should hold neither key in the binding of ${template.join('/')}`, () => {
			const binding = parseYaml(readFileSync(join(PACKAGE_DIR, ...template, 'harness', 'project.yaml'), 'utf8'));

			assert.deepEqual([binding.ci.names.publish_ui_evidence, binding.ci.ui_evidence.burn_in_artifact], [undefined, undefined]);
		});
	}
});

describe('the captures answer of an environment ui', () => {
	const withCaptures = (value) => {
		const binding = declaredBinding();
		environmentById(binding, 'web').ui.captures = value;
		return binding;
	};

	for (const value of [true, false]) {
		test(`should accept ui.captures when it is ${value}`, () => {
			assert.deepEqual(
				outcome(() => validateProjectBinding(withCaptures(value))),
				{ value: undefined },
			);
		});
	}

	test('should reject ui.captures naming its type when it is not a boolean', () => {
		const message = failureMessage(() => validateProjectBinding(withCaptures('no')));

		assert.ok(message.includes('environments[web].ui.captures'), message);
		assert.match(message, /boolean/);
	});
});
