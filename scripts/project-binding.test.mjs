import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	buildClaudeManifest as buildClaudeManifestFrom,
	buildCodexManifest as buildCodexManifestFrom,
	buildManifest as buildManifestFrom,
	checkManifest,
	HARNESS_ENVIRONMENT,
	PACKAGE_ROOT,
	PROCESS_SKILLS,
	PROJECT_BLOCK_RENDERERS,
	renderBatchStrategiesBlock,
	renderClaudeInstructionsAppendix,
	renderCodexAgentsAppendix,
	renderCodexRoleAppendices,
	renderEnvironmentConfigBlock,
	renderEnvironmentPathsBlock,
	renderOpenspecConfig,
	renderOpenspecEnvironmentsBlock,
	renderTrackerScopeLabelsBlock,
	ruleAppsFromBinding,
	writeManifest,
} from './build.mjs';
import {
	BindingShapeError,
	mappingScalarList,
	mappingSequenceItemScalars,
	mappingSequenceItemScalarsWithOptional,
	sequenceItemScalarLists,
} from './binding-text-reader.mjs';
import {
	assertTokensResolved,
	environmentsByTasksRank,
	findUnresolvedTokens,
	HARNESS_ENVIRONMENT_PATHS,
	loadProjectBinding,
	loadRepositoryBinding,
	loadRepositoryEnvironmentBinding,
	loadRepositoryEnvironmentPaths,
	loadRepositoryTasksBinding,
	PROJECT_BINDING_FILE,
	parseProjectBinding,
	renderProjectBlocks,
	renderProjectTokens,
	resolveProjectKey,
	validateProjectBinding,
} from './project-binding.mjs';
import { DEFAULT_METRICS_LABELS } from './run-metrics-labels.mjs';

const OPENSPEC_CONFIG = 'openspec/config.yaml';
const CLAUDE_LEADER = '.claude/agents/leader.md';
const CODEX_LEADER = '.codex/agents/leader.md';
const ENVIRONMENT_CONFIG_HEADING = '## Environment Config';
const BATCH_STRATEGIES_HEADING = '## Batch Strategies';
const TEST_COMMANDS_HEADING = '### Test commands';
const ISSUE_PREFIX = 'FLUX-';
const NO_FAILURE = 'no failure';
const NEW_ENVIRONMENT = 'integrations';
const NEW_ENVIRONMENT_LABEL = 'Integrations';
const PACKAGE_ROW = { label: '@packages/integration-contract', command: 'pnpm --filter @packages/integration-contract test' };
const CODEX_APPENDIX_ROLES = [
	'leader',
	'implementer',
	'test-writer',
	'reviewer',
	'reviewer-correctness',
	'reviewer-conventions',
	'reviewer-security',
	'reviewer-tests',
	'finding-verifier',
	'curator',
	'revert-planner',
	'explore',
];
const GITATTRIBUTES = '.gitattributes';
const OPENSPEC_CONFIG_GITATTRIBUTE = `${OPENSPEC_CONFIG} linguist-generated=true`;
const BATCH_STRATEGIES_HEADER_ROW = /^\| Env \|/;
const DOMAIN_DESIGN_SKILLS = { backend: ['backend-use-cases', 'backend-domain-model'] };
const EMPTY_CELL = '—';
const NEW_ENVIRONMENT_PATH = 'apps/integrations/';
const NEW_ENVIRONMENT_SIGNAL = 'Inbound adapters of third-party integrations';
const NEW_SCOPE_LABEL = { section: '"Integrations"', labels: '"Integrations"' };
const BINDING_TEXT_BLOCKS = [
	{ block: 'report-summary-template', key: ['reports', 'templates', 'summary'] },
	{ block: 'report-follow-up-template', key: ['reports', 'templates', 'follow_up'] },
	{ block: 'ci-local-hook-coverage', key: ['ci', 'templates', 'local_hook_coverage'] },
];
const BLOCK_PLACEMENTS = [
	{ block: 'report-summary-template', source: 'roles/leader.md', outputs: [CLAUDE_LEADER, CODEX_LEADER] },
	{ block: 'report-follow-up-template', source: 'roles/leader.md', outputs: [CLAUDE_LEADER, CODEX_LEADER] },
	{
		block: 'report-follow-up-template',
		source: 'skills/deliver-pr/SKILL.md',
		outputs: ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md'],
	},
	{
		block: 'ci-local-hook-coverage',
		source: 'skills/code-review-pr/SKILL.md',
		outputs: ['.claude/skills/code-review-pr/SKILL.md', '.codex/skills/code-review-pr/SKILL.md'],
	},
	{
		block: 'environment-paths',
		source: 'skills/code-review-pr/SKILL.md',
		outputs: ['.claude/skills/code-review-pr/SKILL.md', '.codex/skills/code-review-pr/SKILL.md'],
	},
	{
		block: 'openspec-environments',
		source: 'skills/openspec-explore/SKILL.md',
		outputs: ['.claude/skills/openspec-explore/SKILL.md', '.codex/skills/openspec-explore/SKILL.md'],
	},
	{
		block: 'tracker-scope-labels',
		source: 'skills/openspec-to-linear/SKILL.md',
		outputs: ['.claude/skills/openspec-to-linear/SKILL.md', '.codex/skills/openspec-to-linear/SKILL.md'],
	},
];
const GIT_ENV = {
	...process.env,
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_AUTHOR_NAME: 'Binding Test',
	GIT_AUTHOR_EMAIL: 'binding@test.invalid',
	GIT_COMMITTER_NAME: 'Binding Test',
	GIT_COMMITTER_EMAIL: 'binding@test.invalid',
};

const HARNESS_CI_WORKFLOW = '.github/workflows/tests.yml';
const PRE_COMMIT_HOOK = '.husky/pre-commit';

const CORE_ENTRIES = ['roles', 'modes', 'providers', 'hooks', 'skills', 'scripts', 'bin', 'runtime', 'roles.yaml', 'instructions.md', 'term-check.yaml', 'LICENSE.rsc-harness', 'package.json'];
const PROJECT_SOURCE_ENTRIES = ['harness', '.agents', '.gitignore', '.gitattributes', OPENSPEC_CONFIG];
const SAMPLE_ENVIRONMENTS = [
	{
		id: 'backend',
		label: 'Backend',
		tasks_rank: 1,
		explore_signal: 'New/changed domain models, endpoints, persistence, business rules',
		paths: ['apps/backend/'],
		docs: { path: 'apps/backend/docs/', read_in_full: ['architecture.md', 'conventions.md'], conventions: 'conventions.md' },
		skills: [
			{ topic: 'domain', names: ['backend-domain-model'] },
			{ topic: 'application', names: ['backend-use-cases'] },
		],
		test_command: 'pnpm --filter backend test',
		scoped_checks: ['pnpm --filter backend exec vitest run --project=unit-fast <test-file-path>', 'pnpm --filter backend ts-check'],
		batch: { green_batches: '3 fixed', strategy: 'Contract → red → Domain → App+Infra → DB → close', parallel: 'No (sequential dependencies)' },
		rules_app: 2,
		security_review: true,
		domain_design_paths: ['apps/backend/src/domain/**', 'apps/backend/src/application/**'],
		domain_design_skills: ['backend-use-cases', 'backend-domain-model'],
		ui: { evidence: false },
		tests: { unit_projects: ['unit-fast', 'unit-isolated'] },
		verification: { unit: '{{project:environments.backend.test_command}}' },
		agents_file: 'apps/backend/AGENTS.md',
	},
	{
		id: 'web',
		label: 'Web',
		tasks_rank: 2,
		explore_signal: 'Web UI, web-only flows',
		paths: ['apps/web/'],
		docs: { path: 'apps/web/docs/', read_in_full: ['architecture.md', 'conventions.md'], conventions: 'conventions.md' },
		skills: [{ topic: 'forms and overlays', names: ['web-forms'] }],
		test_command: 'pnpm --filter web test',
		scoped_checks: ['pnpm --filter web exec vitest run --project=unit <test-file-path>', 'pnpm --filter web ts-check'],
		batch: { green_batches: '1-2 dynamic', strategy: 'Contract → red → Foundation+UI → close', parallel: 'Foundation+UI can run in parallel' },
		rules_app: 0,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		ui: { evidence: true, source: 'apps/web/src' },
		tests: { unit_projects: ['unit'] },
		verification: { unit: 'pnpm --filter web test:unit' },
		agents_file: 'apps/web/AGENTS.md',
	},
	{
		id: 'mobile',
		label: 'Mobile',
		tasks_rank: 2,
		explore_signal: 'Mobile UI, offline behavior, native plugins',
		paths: ['apps/mobile/'],
		docs: { path: 'apps/mobile/docs/', read_in_full: ['architecture.md', 'conventions.md'], conventions: 'conventions.md' },
		skills: [{ topic: 'screens and UI', names: ['mobile-ui-components'] }],
		test_command: 'cd apps/mobile && npm test',
		scoped_checks: ['pnpm --filter mobile exec vitest run <test-file-path>', 'pnpm --filter mobile ts-check'],
		batch: { green_batches: '2 fixed', strategy: 'Contract → red → Foundation → UI → close', parallel: 'No (UI depends on Foundation)' },
		rules_app: 1,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		ui: { evidence: true, source: 'apps/mobile/src' },
		tests: { unit_projects: [] },
		verification: { unit: '{{project:environments.mobile.test_command}}' },
		agents_file: 'apps/mobile/AGENTS.md',
	},
	{
		id: 'shared',
		label: 'Shared',
		tasks_rank: 0,
		explore_signal: 'New/changed HTTP contracts, enums, error codes',
		paths: ['packages/shared/', 'packages/ui/'],
		docs: { path: 'packages/shared/docs/', read_in_full: ['conventions.md'], conventions: 'conventions.md' },
		skills: [{ topic: 'tests and contract mothers', names: ['backend-domain-model'] }],
		test_command: 'pnpm --filter @packages/shared test',
		scoped_checks: ['pnpm --filter @packages/shared exec vitest run <test-file-path>'],
		batch: { green_batches: '1', strategy: 'Models+Schemas → close', parallel: 'No (the test-writer depends on Models)' },
		rules_app: false,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		ui: { evidence: false },
		tests: { unit_projects: [] },
		verification: { unit: '{{project:environments.shared.test_command}}' },
	},
];
const SAMPLE_TEST_COMMANDS = [
	{ label: 'Backend unit', command: '{{project:environments.backend.test_command}}' },
	{ label: 'Backend integration', command: 'pnpm test:backend:integration tests/integration/{feature}/' },
	{ label: 'Web', command: 'pnpm --filter web ts-check' },
	{ label: 'Mobile', command: '{{project:environments.mobile.test_command}}' },
	{ label: 'Web/Mobile e2e lint', command: 'pnpm lint:e2e-stability --files <every e2e file created or modified>' },
	{ label: 'Web/Mobile UI evidence test ids', command: 'pnpm lint:ui-evidence-testids --base origin/<base branch>' },
	{ label: 'Shared', command: '{{project:environments.shared.test_command}}' },
	{ label: 'Integration contract', command: 'pnpm --filter @packages/integration-contract test' },
];
const ENVIRONMENT_NAMED_VERIFICATION_KEYS = [
	'backend_unit',
	'backend_integration',
	'web_typecheck_lint',
	'web_unit',
	'web_e2e',
	'web_e2e_full_suite_minutes',
	'e2e_backend_port',
	'e2e_web_port',
	'mobile',
	'shared',
	'burn_in_backend',
	'burn_in_web',
	'burn_in_mobile',
];
const SAMPLE_SCOPE_LABELS = [
	{ section: '"Backend"', labels: '"Backend"' },
	{ section: '"Web"', labels: '"Frontend"' },
	{ section: '"Mobile"', labels: '"Mobile"' },
	{ section: '"Shared"', labels: '"Backend" + "Frontend"' },
];
const SAMPLE_REGISTRY_FILES = ['apps/web/src/messages/**', 'apps/backend/src/infrastructure/di/ContainerNames.ts'];
const SAMPLE_EXCLUDED_PATHS = ['apps/backend/tests/integration/visual/__snapshots__/**'];
const SAMPLE_RULE_APPS = ['web', 'mobile', 'backend'];
const SAMPLE_DOMAIN_SKILLS = {
	'backend-domain-model': 'Use when a backend task designs or reshapes a domain model.',
	'backend-use-cases': 'Use when writing or changing a backend application use case.',
	'web-forms': 'Use when building or modifying a form in apps/web.',
	'mobile-ui-components': 'Use when creating or modifying a screen in apps/mobile.',
};
const SAMPLE_PRE_COMMIT = [
	'pnpm harness:build',
	'git add .claude/agents .claude/agent-modes .claude/skills .claude/rules .claude/settings.json CLAUDE.md .codex AGENTS.md apps/web/AGENTS.md apps/mobile/AGENTS.md apps/backend/AGENTS.md openspec/config.yaml .gitattributes .gitignore .agent-factory',
	'',
].join('\n');
const SAMPLE_ROLES_OVERLAY_FILE = 'harness/overrides/roles.yaml';
const SAMPLE_ROLES_OVERLAY = ['leader:', '  skills:', '    - test-impact', '    - deliver-pr', ''].join('\n');
const SAMPLE_TESTS_WORKFLOW = {
	name: 'Tests',
	on: { pull_request: {} },
	jobs: {
		setup: {
			'runs-on': 'ubuntu-latest',
			steps: [
				{
					id: 'filter',
					uses: 'dorny/paths-filter@v3',
					with: {
						filters: stringifyYaml({
							harness: [
								'harness/**',
								'.agents/skills/**',
								'.agent-factory/**',
								'.claude/**',
								'.codex/**',
								'CLAUDE.md',
								'AGENTS.md',
								'apps/web/AGENTS.md',
								'apps/mobile/AGENTS.md',
								'apps/backend/AGENTS.md',
								'openspec/config.yaml',
								'.gitattributes',
								'.gitignore',
								'.husky/**',
							],
						}),
					},
				},
			],
		},
	},
};

function sampleBinding() {
	const binding = parseYaml(readFileSync(join(PACKAGE_ROOT, PROJECT_BINDING_FILE), 'utf8'));
	binding.schema_version = '1.0';
	binding.environments = structuredClone(SAMPLE_ENVIRONMENTS);
	binding.test_commands = structuredClone(SAMPLE_TEST_COMMANDS);
	for (const key of ENVIRONMENT_NAMED_VERIFICATION_KEYS) delete binding.tests.verification[key];
	binding.code = { ...binding.code, roots: binding.code?.roots ?? binding.code_roots };
	delete binding.code_roots;
	binding.tracker.scope_labels = structuredClone(SAMPLE_SCOPE_LABELS);
	binding.openspec.registry_files = [...SAMPLE_REGISTRY_FILES];
	binding.review_seal.excluded_paths = [...SAMPLE_EXCLUDED_PATHS];
	return binding;
}

function writeSampleFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function domainSkillText(name, description) {
	const asset = name === 'mobile-ui-components' ? 'Render {{asset}} as written.\n' : '';
	return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${asset}`;
}

function createSampleProject() {
	const root = mkdtempSync(join(tmpdir(), 'project-binding-sample-'));
	for (const entry of CORE_ENTRIES) cpSync(join(PACKAGE_ROOT, entry), join(root, entry), { recursive: true });
	writeSampleFile(root, PROJECT_BINDING_FILE, stringifyYaml(sampleBinding(), { lineWidth: 0 }));
	for (const app of SAMPLE_RULE_APPS) writeSampleFile(root, `harness/rules/${app}.md`, `---\npaths: apps/${app}/**\n---\n\n# ${app} rules\n\nFollow the ${app} conventions.\n`);
	for (const [name, description] of Object.entries(SAMPLE_DOMAIN_SKILLS)) writeSampleFile(root, `.agents/skills/${name}/SKILL.md`, domainSkillText(name, description));
	writeSampleFile(root, '.gitignore', 'node_modules/\n');
	writeSampleFile(root, '.gitattributes', '* text=auto\n');
	writeSampleFile(root, PRE_COMMIT_HOOK, SAMPLE_PRE_COMMIT);
	writeSampleFile(root, SAMPLE_ROLES_OVERLAY_FILE, SAMPLE_ROLES_OVERLAY);
	writeSampleFile(root, HARNESS_CI_WORKFLOW, stringifyYaml(SAMPLE_TESTS_WORKFLOW));
	outcome(() => writeManifest(root, buildManifestFrom(root, root)));
	return root;
}

const REPO_ROOT = createSampleProject();

function buildClaudeManifest(root) {
	return buildClaudeManifestFrom(root, loadProjectBinding(root), root);
}

function buildCodexManifest(root) {
	return buildCodexManifestFrom(root, loadProjectBinding(root), root);
}

function buildManifest(root) {
	return buildManifestFrom(root, root);
}

const roots = [REPO_ROOT];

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
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function createRepoCopy() {
	const root = tempDir('project-binding-repo-');
	for (const entry of [...CORE_ENTRIES, ...PROJECT_SOURCE_ENTRIES].filter((name) => existsSync(join(REPO_ROOT, name)))) {
		cpSync(join(REPO_ROOT, entry), join(root, entry), { recursive: true });
	}
	return root;
}

function createRunnableRepoCopy() {
	const root = createRepoCopy();
	symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return root;
}

function cliPath(root) {
	return join(root, 'bin', 'agent-factory.mjs');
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

function addIntegrationsEnvironment(binding) {
	const ranks = environmentsOf(binding)
		.map((entry) => entry.tasks_rank)
		.filter((rank) => Number.isFinite(rank));
	const clone = structuredClone(environmentById(binding, 'web'));
	clone.id = NEW_ENVIRONMENT;
	clone.label = NEW_ENVIRONMENT_LABEL;
	clone.agents_file = `apps/${NEW_ENVIRONMENT}/AGENTS.md`;
	clone.tasks_rank = ranks.length === 0 ? 0 : Math.max(...ranks) + 1;
	binding.environments.push(clone);
	return binding;
}

function withIntegrations(binding) {
	return addIntegrationsEnvironment(structuredClone(binding));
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
	writeFileSync(join(root, 'roles', `${name}.md`), content);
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

function testCommandLineIndex(lines, row) {
	return lines.findIndex((line) => line.startsWith('|') && line.includes(row.label) && line.includes(row.command));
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

function git(repo, ...args) {
	const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
		cwd: repo,
		env: GIT_ENV,
		encoding: 'utf8',
	});
	assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
	return result.stdout.trim();
}

const PACKAGE_MANAGER_STUB = ['#!/bin/sh', 'if [ "$1" = "harness:build" ]; then exec node bin/agent-factory.mjs build --project "$PWD"; fi', 'exit 0', ''].join('\n');

function packageManagerStubDir() {
	const bin = tempDir('project-binding-bin-');
	writeFileSync(join(bin, 'pnpm'), PACKAGE_MANAGER_STUB, { mode: 0o755 });
	return bin;
}

function runHook(root, hook) {
	const env = { ...GIT_ENV, PATH: `${packageManagerStubDir()}:${process.env.PATH ?? ''}` };
	return spawnSync('sh', ['-e', hook], { cwd: root, env, encoding: 'utf8' });
}

function createCommittedRunnableRepoCopy() {
	const root = createRunnableRepoCopy();
	cpSync(join(REPO_ROOT, '.husky'), join(root, '.husky'), { recursive: true });
	const build = spawnSync(process.execPath, [cliPath(root), 'build', '--project', root], { cwd: root, encoding: 'utf8' });
	assert.equal(build.status, 0, `build failed: ${build.stderr}`);
	git(root, 'init', '-q', '-b', 'main');
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'base');
	return root;
}

function workflowFilters(workflowFile) {
	const workflow = parseYaml(committed(workflowFile));
	const step = Object.values(workflow.jobs)
		.flatMap((job) => job.steps ?? [])
		.find((candidate) => candidate.id === 'filter');
	assert.ok(step, `${workflowFile} has no paths filter step`);
	return parseYaml(step.with.filters);
}

function filterMatches(patterns, file) {
	return patterns.some((pattern) => typeof pattern === 'string' && matchesGlob(file, pattern));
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
		const result = spawnSync(process.execPath, [cliPath(root), 'build', '--project', root], { cwd: root, encoding: 'utf8' });
		assert.notEqual(result.status, 0, `build succeeded: ${result.stdout}`);
		assert.ok(result.stderr.includes('paths'), result.stderr);
		assert.deepEqual(
			['CLAUDE.md', 'AGENTS.md', '.claude/agents', '.codex/agents', '.claude/skills'].filter((path) => existsSync(join(root, path))),
			[],
		);
	});
});

const FILE_RUN_TEMPLATES = [
	'pnpm --filter backend exec vitest run --config vitest.config.integration.mts --retry=0 <file>…',
	'pnpm test:backend:integration:debug <file>…',
];
const GUARD_RULE = { id: 'zz-wipe', pattern: 'zzdb wipe', reason: 'wipes the zz database' };
const GUARD_RULE_ALTERNATIVE = 'run `zzdb snapshot` and report what the wipe was for';

function bindingWithFileRuns(fileRuns) {
	const binding = rawRealBinding();
	const environment = environmentsOf(binding)[0];
	environment.verification = { ...(environment.verification ?? {}), file_runs: fileRuns };
	return { binding, id: environment.id };
}

function bindingWithGuardRule(rule) {
	const binding = rawRealBinding();
	binding.guard = { ...(binding.guard ?? {}), rules: [rule] };
	return binding;
}

describe('optional file runs and guard rule alternatives of the binding', () => {
	test('should accept an environment whose verification.file_runs is a list of command templates', () => {
		const { binding } = bindingWithFileRuns(FILE_RUN_TEMPLATES);
		assert.deepEqual(
			outcome(() => validateProjectBinding(binding)),
			{ value: undefined },
		);
	});

	test('should fail naming the environment and file_runs when verification.file_runs is not a list', () => {
		let id = '';
		const message = failureMessage(() => {
			const edited = bindingWithFileRuns(FILE_RUN_TEMPLATES[0]);
			id = edited.id;
			validateProjectBinding(edited.binding);
		});
		assertFailureNames(message, [id, 'verification.file_runs']);
	});

	test('should fail naming the environment and file_runs when a verification.file_runs item is not a string', () => {
		let id = '';
		const message = failureMessage(() => {
			const edited = bindingWithFileRuns([FILE_RUN_TEMPLATES[0], 42]);
			id = edited.id;
			validateProjectBinding(edited.binding);
		});
		assertFailureNames(message, [id, 'verification.file_runs']);
	});

	test('should accept a guard rule with an alternative string', () => {
		assert.deepEqual(
			outcome(() => validateProjectBinding(bindingWithGuardRule({ ...GUARD_RULE, alternative: GUARD_RULE_ALTERNATIVE }))),
			{ value: undefined },
		);
	});

	test('should fail naming the rule and alternative when a guard rule alternative is not a string', () => {
		const message = failureMessage(() => validateProjectBinding(bindingWithGuardRule({ ...GUARD_RULE, alternative: ['zzdb snapshot'] })));
		assertFailureNames(message, [`guard.rules[${GUARD_RULE.id}]`, 'alternative']);
	});

	test('should load a repository binding that declares neither file_runs nor a guard rule alternative', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.guard = { ...(binding.guard ?? {}), rules: [GUARD_RULE] };
		});
		const loaded = outcome(() => loadProjectBinding(root));
		assert.equal(loaded.error, undefined, loaded.error);
		assert.deepEqual(loaded.value.guard.rules, [GUARD_RULE]);
	});
});

function bindingWithGroupShapeKeys(edit) {
	const binding = rawRealBinding();
	binding.openspec.registry_files = ['apps/web/src/messages/**', 'apps/backend/src/infrastructure/di/ContainerNames.ts'];
	binding.openspec.group_shape_since = '2026-11-14';
	edit(binding.openspec);
	return binding;
}

describe('openspec group-shape keys of the binding', () => {
	test('should carry registry_files as a list of non-empty strings and group_shape_since as a YYYY-MM-DD date in the repository binding', () => {
		const { registry_files: registryFiles, group_shape_since: since } = loadProjectBinding(REPO_ROOT).openspec;
		assert.deepEqual(
			{
				registryFiles:
					Array.isArray(registryFiles) && registryFiles.length > 0 && registryFiles.every((glob) => typeof glob === 'string' && glob !== ''),
				since,
			},
			{ registryFiles: true, since: '2026-11-14' },
		);
	});

	test('should list neither the database schema nor a migration as a registry file in the repository binding', () => {
		const registryFiles = loadProjectBinding(REPO_ROOT).openspec.registry_files;
		assert.ok(Array.isArray(registryFiles), `registry_files is ${JSON.stringify(registryFiles)}`);
		assert.deepEqual(
			registryFiles.filter(
				(glob) =>
					matchesGlob('apps/backend/prisma/schema.prisma', glob) ||
					matchesGlob('apps/backend/prisma/migrations/20260101000000_add_order/migration.sql', glob),
			),
			[],
		);
	});

	test('should accept registry_files as a list of globs and group_shape_since as a YYYY-MM-DD date and reject the same binding once either value turns invalid', () => {
		const accepted = outcome(() => validateProjectBinding(bindingWithGroupShapeKeys(() => {})));
		const rejectedRegistryFiles = failureMessage(() =>
			validateProjectBinding(
				bindingWithGroupShapeKeys((openspec) => {
					openspec.registry_files = [...openspec.registry_files, ''];
				}),
			),
		);
		const rejectedSince = failureMessage(() =>
			validateProjectBinding(
				bindingWithGroupShapeKeys((openspec) => {
					openspec.group_shape_since = '2026-11-31';
				}),
			),
		);
		assert.deepEqual(accepted, { value: undefined });
		assertFailureNames(rejectedRegistryFiles, ['registry_files']);
		assertFailureNames(rejectedSince, ['group_shape_since']);
	});

	for (const [label, value] of [
		['a single string', 'apps/web/src/messages/**'],
		['a list with an empty string', ['apps/web/src/messages/**', '']],
		['a list with a number', ['apps/web/src/messages/**', 42]],
		['a mapping', { web: 'apps/web/src/messages/**' }],
		['null', null],
	]) {
		test(`should fail naming registry_files when it is ${label}`, () => {
			const message = failureMessage(() =>
				validateProjectBinding(
					bindingWithGroupShapeKeys((openspec) => {
						openspec.registry_files = value;
					}),
				),
			);
			assertFailureNames(message, ['registry_files']);
		});
	}

	for (const [label, value] of [
		['a slash-separated date', '2026/11/14'],
		['a day-first date', '14-11-2026'],
		['a timestamp', '2026-11-14T00:00:00Z'],
		['a number', 20261114],
		['an empty string', ''],
		['null', null],
	]) {
		test(`should fail naming group_shape_since when it is ${label}`, () => {
			const message = failureMessage(() =>
				validateProjectBinding(
					bindingWithGroupShapeKeys((openspec) => {
						openspec.group_shape_since = value;
					}),
				),
			);
			assertFailureNames(message, ['group_shape_since']);
		});
	}

	for (const value of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2027-02-29']) {
		test(`should fail naming group_shape_since when it is the impossible calendar date ${value}`, () => {
			const message = failureMessage(() =>
				validateProjectBinding(
					bindingWithGroupShapeKeys((openspec) => {
						openspec.group_shape_since = value;
					}),
				),
			);
			assertFailureNames(message, ['group_shape_since']);
		});
	}

	test('should accept group_shape_since on a leap day', () => {
		assert.deepEqual(
			outcome(() =>
				validateProjectBinding(
					bindingWithGroupShapeKeys((openspec) => {
						openspec.group_shape_since = '2028-02-29';
					}),
				),
			),
			{ value: undefined },
		);
	});

	for (const key of ['registry_files', 'group_shape_since']) {
		test(`should fail naming ${key} when it holds a project reference`, () => {
			const message = failureMessage(() => {
				const binding = rawRealBinding();
				if (key === 'registry_files') binding.openspec.registry_files = ['{{project:product.name}}'];
				else binding.openspec.group_shape_since = '{{project:product.name}}';
				parseProjectBinding(stringifyYaml(binding, { lineWidth: 0 }));
			});
			assertFailureNames(message, [key]);
		});
	}
});

describe('tasks binding read by the dependency-free reader', () => {
	test('should return the environments with their paths and the openspec group-shape keys of the repository binding', () => {
		const binding = loadProjectBinding(PACKAGE_ROOT);
		assert.deepEqual(loadRepositoryTasksBinding(), {
			environments: binding.environments.map(({ id, label, tasks_rank: rank, paths }) => ({ id, label, tasks_rank: rank, paths })),
			openspec: { registry_files: binding.openspec.registry_files, group_shape_since: binding.openspec.group_shape_since },
		});
	});

	test('should return the same cached binding when it loads the tasks binding twice', () => {
		assert.equal(loadRepositoryTasksBinding(), loadRepositoryTasksBinding());
	});

	test('should keep the repository environment binding to id, label and tasks_rank', () => {
		assert.deepEqual(loadRepositoryEnvironmentBinding(), {
			environments: loadProjectBinding(PACKAGE_ROOT).environments.map(({ id, label, tasks_rank: rank }) => ({ id, label, tasks_rank: rank })),
		});
	});

	test('should read a block list and a flow list of quoted and plain scalars under a mapping key', () => {
		const block = [
			'product:',
			'  name: x',
			'openspec:',
			'  schema: spec-driven',
			'  context: |',
			'    Some text: here',
			'  registry_files:',
			'    - apps/web/src/messages/** # translations',
			"    - 'apps/backend/src/app.ts'",
			'    - "packages/shared/src/i18n/*/**"',
			'  group_shape_since: 2026-11-14',
			'tests:',
			'  red: []',
		].join('\n');
		const flow = ['openspec:', '  schema: spec-driven', "  registry_files: [apps/web/src/messages/**, 'apps/backend/src/app.ts']"].join('\n');
		assert.deepEqual(
			[mappingScalarList(block, 'openspec', 'registry_files'), mappingScalarList(flow, 'openspec', 'registry_files')],
			[
				['apps/web/src/messages/**', 'apps/backend/src/app.ts', 'packages/shared/src/i18n/*/**'],
				['apps/web/src/messages/**', 'apps/backend/src/app.ts'],
			],
		);
	});

	test('should throw a BindingShapeError naming the field when the mapping key has no such list', () => {
		assert.throws(
			() => mappingScalarList('openspec:\n  schema: spec-driven\n', 'openspec', 'registry_files'),
			(error) => error instanceof BindingShapeError && /^registry_files missing, line 1$/.test(error.message),
		);
	});

	test('should throw a BindingShapeError when the mapping field holds a scalar instead of a list', () => {
		assert.throws(() => mappingScalarList('openspec:\n  registry_files: apps/web/\n', 'openspec', 'registry_files'), BindingShapeError);
	});

	test('should throw a BindingShapeError naming the section when the binding has no such mapping key', () => {
		assert.throws(
			() => mappingScalarList('product:\n  name: x\n', 'openspec', 'registry_files'),
			(error) => error instanceof BindingShapeError && error.message === 'no openspec section',
		);
	});
});

describe('mappingSequenceItemScalarsWithOptional', () => {
	const RULE_FIELDS = ['id', 'pattern', 'reason'];
	const OPTIONAL_RULE_FIELDS = ['alternative'];
	const rulesText = [
		'guard:',
		'  rules:',
		'    - id: zz-reset',
		'      pattern: zz reset',
		'      reason: drops the zz database',
		'    - id: zz-purge',
		'      pattern: zz purge',
		'      reason: purges the zz database',
		"      alternative: 'run zz snapshot first'",
		'      note: ignored field',
	].join('\n');

	test('should read a present optional field and omit an absent one when guard rules are read with optional fields', () => {
		assert.deepEqual(mappingSequenceItemScalarsWithOptional(rulesText, 'guard', 'rules', RULE_FIELDS, OPTIONAL_RULE_FIELDS), [
			{ id: 'zz-reset', pattern: 'zz reset', reason: 'drops the zz database' },
			{ id: 'zz-purge', pattern: 'zz purge', reason: 'purges the zz database', alternative: 'run zz snapshot first' },
		]);
	});

	test('should not read an optional field when the rules are read through mappingSequenceItemScalars', () => {
		assert.deepEqual(
			mappingSequenceItemScalars(rulesText, 'guard', 'rules', RULE_FIELDS).map((rule) => 'alternative' in rule),
			[false, false],
		);
	});

	test('should throw a BindingShapeError naming a missing required field when an item declares only the optional one', () => {
		const text = ['guard:', '  rules:', '    - id: zz-purge', '      pattern: zz purge', '      alternative: run zz snapshot first'].join('\n');
		assert.throws(
			() => mappingSequenceItemScalarsWithOptional(text, 'guard', 'rules', RULE_FIELDS, OPTIONAL_RULE_FIELDS),
			(error) => error instanceof BindingShapeError && /^reason missing, line 3$/.test(error.message),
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
			outcome(() => renderProjectTokens(text, binding, 'harness/roles/reviewer.md')),
			{ value: 'Issues ACME-123 and ACME-9 for Acme via {{explore}} and {{asset}}.\n' },
		);
	});

	test('should fail naming the file and the token when a project token names an unknown key', () => {
		assertFailureNames(
			failureMessage(() => renderProjectTokens('Paths {{project:enviroments.web.paths}}\n', binding, 'harness/roles/reviewer.md')),
			['harness/roles/reviewer.md', 'enviroments.web.paths'],
		);
	});

	test('should resolve tracker.issue_prefix to FLUX- in the repository binding', () => {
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
			outcome(() => renderProjectBlocks('Head\n{{project-block:demo}}\nTail\n', binding, renderers, 'harness/roles/leader.md')),
			{ value: 'Head\n| demo | one |\n| demo | two |\nTail\n' },
		);
	});

	test('should fail naming the file and the block when the block name is unknown', () => {
		assertFailureNames(
			failureMessage(() => renderProjectBlocks('Head\n{{project-block:no-such-block}}\n', binding, renderers, 'harness/roles/leader.md')),
			['harness/roles/leader.md', 'no-such-block'],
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
			failureMessage(() => assertTokensResolved('Left {{no-such-token}} here.\n', '.agents/skills/task/SKILL.md')),
			['.agents/skills/task/SKILL.md', '{{no-such-token}}'],
		);
	});

	test('should pass a text without tokens', () => {
		assert.deepEqual(
			outcome(() => assertTokensResolved('Plain text.\n', 'harness/roles/leader.md')),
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
		appendToFile(root, 'instructions.md', 'Prefijo de issue: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), 'CLAUDE.md').includes(`Prefijo de issue: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), 'AGENTS.md').includes(`Prefijo de issue: ${ISSUE_PREFIX}\n`));
	});

	test('should render a scalar token of a rule into its Claude rule and its app AGENTS.md', () => {
		const root = createRepoCopy();
		appendToFile(root, 'harness/rules/web.md', 'Issue prefix: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), '.claude/rules/web.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), 'apps/web/AGENTS.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
	});

	test('should render a scalar token of a process skill for every provider', () => {
		const root = createRepoCopy();
		appendToFile(root, 'skills/task/SKILL.md', 'Issue prefix: {{project:tracker.issue_prefix}}');
		assert.ok(fileOf(buildClaudeManifest(root), '.claude/skills/task/SKILL.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
		assert.ok(fileOf(buildCodexManifest(root), '.codex/skills/task/SKILL.md').includes(`Issue prefix: ${ISSUE_PREFIX}\n`));
	});

	test('should fail naming the role file and the token when a role names an unknown key', () => {
		const root = createRepoCopy();
		appendToFile(root, 'roles/reviewer.md', 'Paths: {{project:enviroments.web.paths}}');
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
		appendToFile(root, 'roles/reviewer.md', '{{project-block:no-such-block}}');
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
		appendToFile(root, 'roles/reviewer.md', 'Left over {{no-such-token}} here.');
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
		appendToFile(root, 'skills/task/SKILL.md', 'Paths: {{project:enviroments.web.paths}}');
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
		appendToFile(root, 'skills/deliver-pr/SKILL.md', 'Left over {{no-such-token}} here.');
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
		appendToFile(root, 'skills/task/SKILL.md', 'Write `{{include:review-core}}` on its own line.');
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			assertFailureNames(
				failureMessage(() => build(root)),
				['task/SKILL.md', '{{include:review-core}}'],
			);
		}
	});

	test('should copy the literal {{asset}} of the mobile-ui-components domain skill unchanged for every provider', () => {
		const source = committed('.agents/skills/mobile-ui-components/SKILL.md');
		assert.ok(source.includes('{{asset}}'));
		assert.equal(fileOf(buildClaudeManifest(REPO_ROOT), '.claude/skills/mobile-ui-components/SKILL.md'), source);
		assert.equal(fileOf(buildCodexManifest(REPO_ROOT), '.codex/skills/mobile-ui-components/SKILL.md'), source);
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
});

describe('environment and test-command blocks', () => {
	test('should give the Environment Config table of the regenerated leader one row per binding environment, then the harness row, with each value of the binding', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const expected = [...environmentsOf(binding), HARNESS_ENVIRONMENT].map((environment) => ({
			id: environment.id,
			docsPath: backticked(environment.docs.path),
			readInFull: environment.docs.read_in_full.join(', '),
			missingSkillParts: [],
			testCommand: backticked(environment.test_command),
			paths: environment.paths.map(backticked).join(', '),
		}));
		for (const leader of [CLAUDE_LEADER, CODEX_LEADER]) {
			const environments = [...environmentsOf(binding), HARNESS_ENVIRONMENT];
			const rows = generatedRows(regenerated(leader), ENVIRONMENT_CONFIG_HEADING).map((cells, index) => ({
				id: cells[0],
				docsPath: cells[1],
				readInFull: cells[2],
				missingSkillParts: (environments[index]?.skills ?? [])
					.flatMap(({ topic, names }) => [topic, ...names])
					.filter((part) => !cells[3].includes(part)),
				testCommand: cells[4],
				paths: cells[5],
			}));
			assert.deepEqual(rows, expected, `${leader} Environment Config does not follow the binding`);
		}
	});

	test('should give the Batch Strategies table of the regenerated leader one row per binding environment, then the harness row, with its batch values', () => {
		const binding = rawRealBinding();
		const expected = [...environmentsOf(binding), HARNESS_ENVIRONMENT].map(({ id, batch }) => [
			id,
			batch.green_batches,
			batch.strategy,
			batch.parallel,
		]);
		for (const leader of [CLAUDE_LEADER, CODEX_LEADER]) {
			assert.deepEqual(
				generatedRows(regenerated(leader), BATCH_STRATEGIES_HEADING),
				expected,
				`${leader} Batch Strategies does not follow the binding`,
			);
		}
	});

	test('should render the Batch Strategies block with exactly one header row', () => {
		assert.deepEqual(
			outcome(() => headerRows(renderBatchStrategiesBlock(loadProjectBinding(REPO_ROOT)).split('\n')).length),
			{ value: 1 },
		);
	});

	test('should give the Batch Strategies section of the regenerated leader exactly one header row for every provider', () => {
		assert.deepEqual(
			[CLAUDE_LEADER, CODEX_LEADER].map((path) => [path, headerRows(sectionLines(regenerated(path), BATCH_STRATEGIES_HEADING)).length]),
			[
				[CLAUDE_LEADER, 1],
				[CODEX_LEADER, 1],
			],
		);
	});

	test('should give the test-command table of the regenerated CLAUDE.md and AGENTS.md one row per binding test command in the binding order', () => {
		const expected = loadProjectBinding(REPO_ROOT).test_commands.map(({ label, command }) => [label, backticked(command)]);
		for (const output of ['CLAUDE.md', 'AGENTS.md']) {
			assert.deepEqual(generatedRows(regenerated(output), TEST_COMMANDS_HEADING), expected, `${output} test commands do not follow the binding`);
		}
	});

	test('should hold the test-command rows of the instructions as label and command in their order', () => {
		assert.deepEqual(
			outcome(() => loadProjectBinding(REPO_ROOT).test_commands.map((row) => row.label)),
			{
				value: [
					'Backend unit',
					'Backend integration',
					'Web',
					'Mobile',
					'Web/Mobile e2e lint',
					'Web/Mobile UI evidence test ids',
					'Shared',
					'Integration contract',
				],
			},
		);
	});

	test('should place a new environment row before the harness row in both leader tables for every provider', () => {
		const root = createRepoCopy();
		cpSync(join(root, 'harness', 'rules', 'web.md'), join(root, 'harness', 'rules', `${NEW_ENVIRONMENT}.md`));
		editBindingAt(root, addIntegrationsEnvironment);
		const leaders = [
			['Claude leader', fileOf(buildClaudeManifest(root), CLAUDE_LEADER)],
			['Codex leader', fileOf(buildCodexManifest(root), CODEX_LEADER)],
		];
		for (const [label, body] of leaders) {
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

	test('should render a package test-command row at its place in the binding order in CLAUDE.md and AGENTS.md', () => {
		const root = createRepoCopy();
		editBindingAt(root, (binding) => {
			binding.test_commands.splice(binding.test_commands.length - 1, 0, PACKAGE_ROW);
		});
		const loaded = loadProjectBinding(root).test_commands;
		const position = loaded.findIndex((row) => row.label === PACKAGE_ROW.label);
		assert.ok(position > 0 && position < loaded.length - 1, `the loaded binding does not hold ${PACKAGE_ROW.label} between two rows`);
		const previous = loaded[position - 1];
		const next = loaded[position + 1];
		const outputs = [
			['CLAUDE.md', fileOf(buildClaudeManifest(root), 'CLAUDE.md')],
			['AGENTS.md', fileOf(buildCodexManifest(root), 'AGENTS.md')],
		];
		for (const [label, text] of outputs) {
			const lines = text.split('\n');
			const added = testCommandLineIndex(lines, PACKAGE_ROW);
			assert.ok(added >= 0, `${label} has no row for ${PACKAGE_ROW.label}`);
			assert.equal(testCommandLineIndex(lines, previous), added - 1, `${label} does not place the row right after ${previous.label}`);
			assert.equal(testCommandLineIndex(lines, next), added + 1, `${label} does not place the row right before ${next.label}`);
		}
	});
});

describe('values derived from the binding', () => {
	test('should derive the rule apps in their current order', () => {
		assert.deepEqual(
			outcome(() => ruleAppsFromBinding(loadProjectBinding(REPO_ROOT))),
			{ value: ['web', 'mobile', 'backend'] },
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

	test('should name a process skill folder that exists for every process skill', () => {
		const skills = readdirSync(join(PACKAGE_ROOT, 'skills')).filter((name) => statSync(join(PACKAGE_ROOT, 'skills', name)).isDirectory());
		assert.deepEqual(
			PROCESS_SKILLS.filter((name) => !skills.includes(name)),
			[],
		);
		assert.deepEqual(
			skills.filter((name) => name.startsWith('openspec-') && !PROCESS_SKILLS.includes(name)),
			[],
		);
	});
});

describe('generated OpenSpec configuration', () => {
	test('should render openspec/config.yaml byte-identical to the committed file from the repository binding', () => {
		assert.deepEqual(
			outcome(() => renderOpenspecConfig(loadProjectBinding(REPO_ROOT))),
			{ value: committed(OPENSPEC_CONFIG) },
		);
	});

	test('should state the binding section order in the tasks rule when the binding gains an environment', () => {
		assert.deepEqual(
			outcome(() => renderOpenspecConfig(withIntegrations(loadProjectBinding(REPO_ROOT))).includes('Shared → Backend → Web / Mobile → Integrations')),
			{ value: true },
		);
	});

	for (const token of ['{{project:tracker.issue_prefix}}', '{{no-such-token}}']) {
		test(`should fail naming the binding file and ${token} when a binding rule carries it`, () => {
			const binding = loadProjectBinding(REPO_ROOT);
			const message = failureMessage(() => {
				const edited = structuredClone(binding);
				edited.openspec.rules.tasks.push(`Order ${token} here`);
				renderOpenspecConfig(edited);
			});
			assertFailureNames(message, [PROJECT_BINDING_FILE, token]);
		});
	}

	test('should write openspec/config.yaml in the manifest with the committed bytes', () => {
		assert.equal(fileOf(buildManifest(REPO_ROOT), OPENSPEC_CONFIG), committed(OPENSPEC_CONFIG));
	});

	test('should report openspec/config.yaml as differing when it is edited by hand', () => {
		const root = createRepoCopy();
		appendToFile(root, OPENSPEC_CONFIG, '# hand edit');
		assert.ok(checkManifest(root, buildManifest(root)).includes(`differs: ${OPENSPEC_CONFIG}`));
	});
});

describe('generated .gitattributes', () => {
	test('should mark openspec/config.yaml as generated in the regenerated .gitattributes', () => {
		assert.ok(
			regenerated(GITATTRIBUTES).split('\n').includes(OPENSPEC_CONFIG_GITATTRIBUTE),
			`the regenerated ${GITATTRIBUTES} lacks "${OPENSPEC_CONFIG_GITATTRIBUTE}"`,
		);
	});

	test('should mark openspec/config.yaml as generated in the committed .gitattributes', () => {
		assert.ok(
			committed(GITATTRIBUTES).split('\n').includes(OPENSPEC_CONFIG_GITATTRIBUTE),
			`the committed ${GITATTRIBUTES} lacks "${OPENSPEC_CONFIG_GITATTRIBUTE}"`,
		);
	});

	test('should mark both provider mode directories as generated in the regenerated and the committed .gitattributes', () => {
		const entries = ['.claude/agent-modes/** linguist-generated=true', '.codex/agent-modes/** linguist-generated=true'];
		const problems = [];
		for (const [label, text] of [
			['regenerated', regenerated(GITATTRIBUTES)],
			['committed', committed(GITATTRIBUTES)],
		]) {
			const lines = text.split('\n');
			for (const entry of entries) if (!lines.includes(entry)) problems.push(`the ${label} ${GITATTRIBUTES} lacks "${entry}"`);
		}
		assert.deepEqual(problems, []);
	});
});

describe('domain design skills of the binding', () => {
	test('should list the backend domain design skills', () => {
		assert.deepEqual(
			outcome(() => environmentById(rawRealBinding(), 'backend').domain_design_skills),
			{ value: DOMAIN_DESIGN_SKILLS.backend },
		);
	});

	test('should give every environment with domain design paths registered domain design skills that exist', () => {
		const problems = [];
		for (const environment of environmentsOf(rawRealBinding())) {
			const paths = environment.domain_design_paths ?? [];
			const skills = environment.domain_design_skills;
			if (!Array.isArray(skills)) {
				problems.push(`${environment.id}: no domain_design_skills list`);
				continue;
			}
			if (paths.length > 0 && skills.length === 0) problems.push(`${environment.id}: domain design paths without domain design skills`);
			const registered = environment.skills.flatMap(({ names }) => names);
			for (const skill of skills) {
				if (!registered.includes(skill)) problems.push(`${environment.id}: ${skill} is not in its skills`);
				if (!existsSync(join(REPO_ROOT, '.agents', 'skills', skill, 'SKILL.md'))) problems.push(`${environment.id}: ${skill} has no SKILL.md`);
			}
		}
		assert.deepEqual(problems, []);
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
			outcome(() => renderProjectBlocks('Head\n    {{project-block:demo}}\nTail\n', {}, renderers, 'harness/roles/leader.md')),
			{ value: 'Head\n    first\n\n      nested\n    last\nTail\n' },
		);
	});

	test('should keep a tab indentation of the block line on every non-empty rendered line', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('\t{{project-block:demo}}\n', {}, renderers, 'harness/roles/leader.md')),
			{ value: '\tfirst\n\n\t  nested\n\tlast\n' },
		);
	});

	test('should render a column-0 block line unchanged', () => {
		assert.deepEqual(
			outcome(() => renderProjectBlocks('{{project-block:demo}}\n', {}, renderers, 'harness/roles/leader.md')),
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
			{ value: '### N. <título corto> (<report y hallazgo, o fichero:línea y evidencia>)' },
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

	test('should render the follow-up template from the binding in the leader and deliver-pr for every provider', () => {
		const root = createRepoCopy();
		const marker = '### N. <follow-up marker from the binding>';
		editBindingAt(root, (binding) => {
			binding.reports.templates.follow_up = `${marker}\nQué: <one line>.`;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, CLAUDE_LEADER),
				fileOf(codex, CODEX_LEADER),
				fileOf(claude, '.claude/skills/deliver-pr/SKILL.md'),
				fileOf(codex, '.codex/skills/deliver-pr/SKILL.md'),
			].map((text) => text.includes(marker)),
			[true, true, true, true],
		);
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
				fileOf(claude, CLAUDE_LEADER).includes(summary),
				fileOf(codex, CODEX_LEADER).includes(summary),
				fileOf(claude, '.claude/skills/code-review-pr/SKILL.md').includes(coverage),
				fileOf(codex, '.codex/skills/code-review-pr/SKILL.md').includes(coverage),
			],
			[true, true, true, true],
		);
	});
});

describe('environment tables of the process skills', () => {
	function withNewEnvironment(binding) {
		const edited = withIntegrations(binding);
		const added = environmentById(edited, NEW_ENVIRONMENT);
		added.paths = [NEW_ENVIRONMENT_PATH];
		added.explore_signal = NEW_ENVIRONMENT_SIGNAL;
		return edited;
	}

	test('should render one openspec-environments row per environment in tasks_rank order and no harness row', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const expected = [...environmentsOf(binding)]
			.sort((first, second) => first.tasks_rank - second.tasks_rank)
			.map((environment) => [environment.explore_signal, `${environment.label} (\`${environment.paths[0].replace(/\/$/, '')}\`)`]);
		assert.deepEqual(
			outcome(() => dataRows(renderOpenspecEnvironmentsBlock(binding)).map(tableCells)),
			{ value: expected },
		);
	});

	test('should move an environment in the openspec-environments rows when its tasks_rank changes', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		const ranks = environmentsOf(binding).map((environment) => environment.tasks_rank);
		const first = [...environmentsOf(binding)].sort((one, other) => one.tasks_rank - other.tasks_rank)[0];
		first.tasks_rank = Math.max(...ranks) + 1;
		assert.deepEqual(
			outcome(() => tableCells(dataRows(renderOpenspecEnvironmentsBlock(binding)).at(-1))[0]),
			{ value: first.explore_signal },
		);
	});

	test('should render a new environment in the openspec-environments rows with its explore signal', () => {
		assert.deepEqual(
			outcome(() => dataRows(renderOpenspecEnvironmentsBlock(withNewEnvironment(loadProjectBinding(REPO_ROOT)))).at(-1)),
			{ value: `| ${NEW_ENVIRONMENT_SIGNAL} | ${NEW_ENVIRONMENT_LABEL} (\`apps/integrations\`) |` },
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

	test('should render the tracker-scope-labels rows from the binding scope labels and then the harness label', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		binding.tracker.scope_labels.push(NEW_SCOPE_LABEL);
		binding.tracker.labels.harness = 'agent-harness';
		assert.deepEqual(
			outcome(() => dataRows(renderTrackerScopeLabelsBlock(binding)).map(tableCells)),
			{ value: [...binding.tracker.scope_labels.map(({ section, labels }) => [section, labels]), ['"Harness"', '"agent-harness"']] },
		);
	});

	test('should fail naming tracker.scope_labels when the binding has no scope labels', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		delete binding.tracker.scope_labels;
		assertFailureNames(
			failureMessage(() => renderTrackerScopeLabelsBlock(binding)),
			['tracker.scope_labels'],
		);
	});

	test('should render the tracker-scope-labels header and the Shared row of the repository binding', () => {
		const block = renderTrackerScopeLabelsBlock(loadProjectBinding(REPO_ROOT)).split('\n');
		assert.deepEqual(
			[block[0], block.filter((row) => row.startsWith('| "Shared" |'))],
			['| Environment | Scope Label |', ['| "Shared" | "Backend" + "Frontend" |']],
		);
	});

	test('should render the binding group_shape_since date as the legacy cut-off of openspec-to-linear', () => {
		const repositoryCopy = createRepoCopy();
		const editedCopy = createRepoCopy();
		editBindingAt(editedCopy, (binding) => {
			binding.openspec.group_shape_since = '2027-01-05';
		});
		assert.deepEqual(
			[
				fileOf(buildClaudeManifest(repositoryCopy), '.claude/skills/openspec-to-linear/SKILL.md').includes('`created` date is before `2026-11-14`'),
				fileOf(buildClaudeManifest(editedCopy), '.claude/skills/openspec-to-linear/SKILL.md').includes('`created` date is before `2027-01-05`'),
			],
			[true, true],
		);
	});

	test('should render no Depends on subtask line of any environment into the generated openspec-to-linear and task skills', () => {
		const root = createRepoCopy();
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		const skills = [
			['.claude/skills/openspec-to-linear/SKILL.md', fileOf(claude, '.claude/skills/openspec-to-linear/SKILL.md')],
			['.claude/skills/task/SKILL.md', fileOf(claude, '.claude/skills/task/SKILL.md')],
			['.codex/skills/openspec-to-linear/SKILL.md', fileOf(codex, '.codex/skills/openspec-to-linear/SKILL.md')],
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

	test('should render a new environment and a new scope label into the generated process skills with no source edit', () => {
		const root = createRepoCopy();
		cpSync(join(root, 'harness', 'rules', 'web.md'), join(root, 'harness', 'rules', `${NEW_ENVIRONMENT}.md`));
		editBindingAt(root, (binding) => {
			const edited = withNewEnvironment(binding);
			binding.environments = edited.environments;
			binding.tracker.scope_labels.push(NEW_SCOPE_LABEL);
		});
		const claude = buildClaudeManifest(root);
		assert.deepEqual(
			[
				fileOf(claude, '.claude/skills/openspec-explore/SKILL.md').includes(
					`| ${NEW_ENVIRONMENT_SIGNAL} | ${NEW_ENVIRONMENT_LABEL} (\`apps/integrations\`) |`,
				),
				fileOf(claude, '.claude/skills/code-review-pr/SKILL.md').includes(`| \`${NEW_ENVIRONMENT_PATH}\` | ${NEW_ENVIRONMENT} |`),
				fileOf(claude, '.claude/skills/openspec-to-linear/SKILL.md').includes(`| ${NEW_SCOPE_LABEL.section} | ${NEW_SCOPE_LABEL.labels} |`),
			],
			[true, true, true],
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
			[header.length, header[3], header[5], header[6], header[7]],
			[8, 'Skills (by topic, loaded on demand)', 'Paths', 'Domain design (paths → skills)', 'Security lens'],
		);
	});

	test('should give every Environment Config row eight cells', () => {
		assert.deepEqual(
			configRows(loadProjectBinding(REPO_ROOT))
				.map(tableCells)
				.filter((cells) => cells.length !== 8),
			[],
		);
	});

	test('should render the backend skills, paths, domain design and security lens from the binding', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const backend = environmentById(binding, 'backend');
		const cells = configRow(binding, 'backend');
		assert.deepEqual(
			{
				skills: backend.skills.flatMap(({ topic, names }) => [topic, ...names]).filter((part) => !cells[3].includes(part)),
				paths: cells[5],
				domainDesign: cells[6],
				securityLens: cells[7],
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
		assert.deepEqual([cells[6], cells[7]], [EMPTY_CELL, EMPTY_CELL]);
	});

	test('should turn the security lens and domain design cells on when the binding turns them on', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		const web = environmentById(binding, 'web');
		web.security_review = true;
		web.domain_design_paths = ['apps/web/src/domain/**'];
		web.domain_design_skills = ['web-forms'];
		const cells = configRow(binding, 'web');
		assert.deepEqual([cells[6], cells[7]], ['`apps/web/src/domain/**` → web-forms', 'yes']);
	});

	test('should render the harness row with the harness sources as its paths and no domain design or security lens', () => {
		const cells = configRow(loadProjectBinding(REPO_ROOT), 'harness');
		assert.deepEqual(
			{
				sources: ['harness/', '.agents/skills/'].filter(
					(path) => !cells[5].split(', ').includes(`\`${path}\``),
				),
				paths: cells[5],
				domainDesign: cells[6],
				securityLens: cells[7],
			},
			{
				sources: [],
				paths: HARNESS_ENVIRONMENT.paths.map((path) => `\`${path}\``).join(', '),
				domainDesign: EMPTY_CELL,
				securityLens: EMPTY_CELL,
			},
		);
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

describe('harness issues section of the reports', () => {
	test('should carry the binding harness issues section in the committed leader and deliver-pr of every provider', () => {
		const section = resolveProjectKey(rawRealBinding(), 'reports.sections.harness_issues');
		for (const leader of [CLAUDE_LEADER, CODEX_LEADER]) {
			assert.ok(committed(leader).includes(`    - **${section}** — `), `${leader} has no step 10 **${section}** section`);
		}
		for (const skill of ['.claude/skills/deliver-pr/SKILL.md', '.codex/skills/deliver-pr/SKILL.md']) {
			assert.ok(committed(skill).includes(`under the heading \`## ${section}\``), `${skill} does not render the ## ${section} body section`);
			assert.ok(!committed(skill).includes('{{project:reports.sections.harness_issues}}'), `${skill} keeps the harness issues token unresolved`);
		}
	});

	test('should render a changed harness issues section into the generated leader and deliver-pr for every provider', () => {
		const root = createRepoCopy();
		const section = 'Tracker harness issues';
		editBindingAt(root, (binding) => {
			binding.reports.sections.harness_issues = section;
		});
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		for (const leader of [fileOf(claude, CLAUDE_LEADER), fileOf(codex, CODEX_LEADER)]) {
			assert.ok(leader.includes(`    - **${section}** — `), `a generated leader has no step 10 **${section}** section`);
			assert.ok(leader.includes(`the ${section} when the run has any`), `a generated leader step 13 does not list the ${section}`);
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
const SOURCE_DIRS = ['roles', 'modes', 'skills', '.agents/skills'];
const RULE_APP_GITATTRIBUTE = /^apps\/(.+)\/AGENTS\.md linguist-generated=true$/;
const CHANGED_PRODUCT = { name: 'Zzproduct', description: 'field operations platform for zz teams.', agents_title: 'Zzproduct Workspace' };
const CHANGED_CODE_ROOTS = ['zzsrc/', 'zzlib/'];
const CHANGED_MIGRATIONS_FOLDER = 'db/zz-migrations/';
const CHANGED_CONNECTORS = { perDeveloper: 'Zzconnector', tracker: 'zztracker-server', forge: 'zzforge' };
const CODE_ROOT_APPENDIX_OUTPUTS = [
	'.codex/agents/reviewer.toml',
	'.codex/agents/reviewer-correctness.toml',
	'.codex/agents/reviewer-conventions.toml',
	'.codex/agents/reviewer-security.toml',
	'.codex/agents/reviewer-tests.toml',
	'.codex/agents/finding-verifier.toml',
	'AGENTS.md',
];
const YAML_SPECIAL_RULES = [
	'`pnpm openspec:check` runs before the audit',
	'@scope/package holds the contracts',
	'*Every* section ends with its test-writer task',
	'Keep the order #1 of the sections',
	'# heading-like start',
	'Order: shared first',
	'"Quoted" start of a rule',
	"'Single' quoted start of a rule",
	'- dash start of a rule',
	'? question start of a rule',
	'[bracket] start of a rule',
	'{brace} start of a rule',
	'!bang start of a rule',
	'%percent start of a rule',
	'&anchor start of a rule',
	'| pipe start of a rule',
	'> greater start of a rule',
	'A rule ending in a colon:',
];

describe('a project value changed once', () => {
	test('should show a changed environment test command in every generated output that showed it, with no role or skill source edited', () => {
		const root = createRepoCopy();
		const sourcesBefore = SOURCE_DIRS.flatMap((dir) => snapshotFiles(root, dir));
		const regeneratedBefore = manifestTexts(buildManifest(root));
		let previous = '';
		editBindingAt(root, (binding) => {
			const backend = environmentById(binding, 'backend');
			previous = backend.test_command;
			backend.test_command = CHANGED_BACKEND_TEST_COMMAND;
		});
		const regeneratedAfter = manifestTexts(buildManifest(root));
		const showing = outputsShowingCommand(regeneratedBefore, previous);
		assert.ok(showing.includes(CLAUDE_LEADER), `the leader did not show ${previous} before the change`);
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
		const build = spawnSync(process.execPath, [cliPath(root), 'build', '--project', root], { cwd: root, encoding: 'utf8' });
		assert.equal(build.status, 0, `build failed: ${build.stderr}`);
		assert.deepEqual(checkManifest(root, buildManifest(root)), []);
		const regeneratedBefore = manifestTexts(buildManifest(root));
		editBindingAt(root, (binding) => {
			environmentById(binding, 'web').test_command = 'pnpm --filter web test:zz-drift';
			binding.openspec.rules.tasks.push('A rule added without regenerating.');
		});
		const regeneratedAfter = manifestTexts(buildManifest(root));
		const altered = [...regeneratedAfter.keys()].filter((path) => regeneratedAfter.get(path) !== regeneratedBefore.get(path)).sort();
		assert.deepEqual(
			[CLAUDE_LEADER, CODEX_LEADER, OPENSPEC_CONFIG].filter((path) => !altered.includes(path)),
			[],
		);
		assert.deepEqual(
			[...checkManifest(root, buildManifest(root))].sort(),
			altered.map((path) => `differs: ${path}`),
		);
		const check = spawnSync(process.execPath, [cliPath(root), 'check', '--project', root], { cwd: root, encoding: 'utf8' });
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
				otherApps: ['mobile', 'backend'].flatMap((app) => [`.claude/rules/${app}.md`, `apps/${app}/AGENTS.md`]).filter((path) => !texts.has(path)),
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
		assert.deepEqual(apps, ['mobile', 'backend', 'web']);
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

	test('should name the binding code roots in the read-only Codex appendices and the Codex leader bootstrap', () => {
		const root = createRepoCopy();
		let previous = [];
		editBindingAt(root, (binding) => {
			previous = binding.code.roots;
			binding.code.roots = CHANGED_CODE_ROOTS;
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

	test('should name the binding connectors in the Codex leader, implementer and AGENTS.md', () => {
		const root = createRepoCopy();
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
				leaderPerDeveloper: (texts.get(CODEX_LEADER) ?? '').includes(perDeveloper),
				leaderToolIds: (texts.get(CODEX_LEADER) ?? '').includes(`\`mcp__${CHANGED_CONNECTORS.tracker}__…\`, \`mcp__${CHANGED_CONNECTORS.forge}__…\``),
				implementerConnectors: (texts.get('.codex/agents/implementer.toml') ?? '').includes(named),
				agentsConnectors: (texts.get('AGENTS.md') ?? '').includes(named),
				agentsPerDeveloper: (texts.get('AGENTS.md') ?? '').includes(perDeveloper),
				staleOutputs: outputsContaining(texts, `${previousPerDeveloper} is configured per developer`),
			},
			{
				leaderPerDeveloper: true,
				leaderToolIds: true,
				implementerConnectors: true,
				agentsConnectors: true,
				agentsPerDeveloper: true,
				staleOutputs: [],
			},
		);
	});
});

describe('generated OpenSpec rules read back as written', () => {
	test('should parse the rules of the generated openspec/config.yaml back to the binding rules with the environment order filled in', () => {
		const binding = loadProjectBinding(REPO_ROOT);
		const order = 'Shared → Backend → Web / Mobile';
		const expected = Object.fromEntries(
			Object.entries(binding.openspec.rules).map(([artifact, rules]) => [
				artifact,
				rules.map((rule) => rule.split('{{environment-order}}').join(order)),
			]),
		);
		assert.deepEqual(parseYaml(renderOpenspecConfig(binding)).rules, expected);
	});

	for (const artifact of ['proposal', 'design', 'tasks']) {
		test(`should parse a ${artifact} rule that YAML reads specially back to the same string`, () => {
			const binding = structuredClone(loadProjectBinding(REPO_ROOT));
			binding.openspec.rules[artifact].push(...YAML_SPECIAL_RULES);
			const parsed = outcome(() => parseYaml(renderOpenspecConfig(binding)).rules[artifact].slice(-YAML_SPECIAL_RULES.length));
			assert.deepEqual(parsed, { value: YAML_SPECIAL_RULES });
		});
	}
});

describe('generated OpenSpec configuration reaches the commit and the CI', () => {
	test('should stage the regenerated openspec/config.yaml when the pre-commit hook runs on a staged binding change alone', () => {
		const root = createCommittedRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			binding.openspec.rules.tasks.push('A rule the hook carries into the generated config.');
		});
		git(root, 'add', PROJECT_BINDING_FILE);
		const hook = runHook(root, PRE_COMMIT_HOOK);
		const staged = git(root, 'diff', '--cached', '--name-only').split('\n');
		assert.ok(staged.includes(OPENSPEC_CONFIG), `the pre-commit hook left ${OPENSPEC_CONFIG} unstaged (exit ${hook.status}): ${hook.stderr}`);
	});

	test('should turn the harness output of the CI paths filter true for a diff touching only openspec/config.yaml', () => {
		const filters = workflowFilters(HARNESS_CI_WORKFLOW);
		assert.ok(Array.isArray(filters.harness), `${HARNESS_CI_WORKFLOW} has no harness paths filter`);
		assert.ok(
			filterMatches(filters.harness, OPENSPEC_CONFIG),
			`the harness paths filter of ${HARNESS_CI_WORKFLOW} does not match ${OPENSPEC_CONFIG}`,
		);
	});

	test('should turn the harness output of the CI paths filter true for a diff touching only the binding', () => {
		assert.ok(filterMatches(workflowFilters(HARNESS_CI_WORKFLOW).harness, PROJECT_BINDING_FILE));
	});
});

describe('generated mode files reach the commit', () => {
	test('should stage the regenerated mode file of both providers when the pre-commit hook runs on a staged mode source change alone', () => {
		const root = createCommittedRunnableRepoCopy();
		appendToFile(root, 'modes/test-writer/fix.md', 'A rule the hook carries into the generated mode files.');
		git(root, 'add', 'modes/test-writer/fix.md');
		const hook = runHook(root, PRE_COMMIT_HOOK);
		const staged = git(root, 'diff', '--cached', '--name-only').split('\n');
		assert.deepEqual(
			['.claude/agent-modes/test-writer/fix.md', '.codex/agent-modes/test-writer/fix.md'].filter((file) => !staged.includes(file)),
			[],
			`the pre-commit hook left a regenerated mode file unstaged (exit ${hook.status}): ${hook.stderr}`,
		);
	});
});

const PRE_COMMIT_STAGE_COMMAND = 'git add ';
const PROJECT_SKILLS_HEADING = '## Project skills (load on demand)';
const DELIVER_PR_SKILL_LINE = '- `deliver-pr` — ';
const UNRESOLVED_PROJECT_TOKEN = '{{project:';
const LITERAL_ONLY_FAILURE = 'must be a literal value, not a {{project:…}} reference: a dependency-free reader reads it';
const DEPENDENCY_FREE_KEYS = [
	{
		key: 'environments[backend].tasks_rank',
		edit: (binding) => {
			environmentById(binding, 'backend').tasks_rank = '{{project:environments.web.verification.e2e_port}}';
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
	{
		key: 'review_seal.excluded_paths[0]',
		edit: (binding) => {
			binding.review_seal.excluded_paths[0] = '{{project:product.name}}';
		},
	},
];

function runBuildAt(root) {
	const build = spawnSync(process.execPath, [cliPath(root), 'build', '--project', root], { cwd: root, encoding: 'utf8' });
	return { status: build.status, stderr: build.stderr };
}

function ruleAppInstructionFiles() {
	const files = ruleAppsFromBinding(loadProjectBinding(REPO_ROOT)).map((app) => `apps/${app}/AGENTS.md`);
	assert.ok(files.length > 0, 'the binding has no rule app');
	return files;
}

function preCommitStagedPaths() {
	const line = committed(PRE_COMMIT_HOOK)
		.split('\n')
		.find((candidate) => candidate.startsWith(PRE_COMMIT_STAGE_COMMAND));
	assert.ok(line !== undefined, `${PRE_COMMIT_HOOK} has no ${PRE_COMMIT_STAGE_COMMAND.trim()} line`);
	return line.slice(PRE_COMMIT_STAGE_COMMAND.length).trim().split(/\s+/);
}

describe('rule-app instructions reach the commit and the CI', () => {
	test('should stage every rule-app AGENTS.md of the binding in the git add line of the pre-commit hook', () => {
		const staged = preCommitStagedPaths();
		assert.deepEqual(
			ruleAppInstructionFiles().filter((file) => !staged.includes(file)),
			[],
		);
	});

	test('should turn the harness output of the CI paths filter true for a diff touching only a rule-app AGENTS.md of the binding', () => {
		const patterns = workflowFilters(HARNESS_CI_WORKFLOW).harness;
		assert.ok(Array.isArray(patterns), `${HARNESS_CI_WORKFLOW} has no harness paths filter`);
		assert.deepEqual(
			ruleAppInstructionFiles().filter((file) => !filterMatches(patterns, file)),
			[],
		);
	});
});

describe('in-binding references that cannot resolve', () => {
	test('should fail the build naming the referencing key when an in-binding reference names an unknown key', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			environmentById(binding, 'backend').verification.unit = '{{project:nope.key}}';
		});
		const build = runBuildAt(root);
		assert.notEqual(build.status, 0, 'the build passed on an unknown in-binding reference');
		assert.ok(
			build.stderr.includes(
				'harness/project.yaml: environments[backend].verification.unit cannot resolve {{project:nope.key}}: unknown project key "nope.key"',
			),
			build.stderr,
		);
	});

	test('should fail the build naming the chain when an in-binding reference forms a cycle', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			environmentById(binding, 'backend').verification.unit = '{{project:environments.backend.verification.unit}}';
		});
		const build = runBuildAt(root);
		assert.notEqual(build.status, 0, 'the build passed on a reference cycle');
		assert.ok(
			build.stderr.includes('in a cycle: environments.backend.verification.unit → environments.backend.verification.unit'),
			build.stderr,
		);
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

describe('test file globs of an environment', () => {
	const consumerBindingFile = join(PACKAGE_ROOT, 'fixtures', 'second-project', 'harness', 'project.yaml');
	const invalidGlobs = [
		{
			label: 'a scalar integration_files',
			edit: (binding) => {
				environmentById(binding, 'api').tests.integration_files = 'x';
			},
			failures: ['harness/project.yaml: environments[api].tests.integration_files must be a list'],
		},
		{
			label: 'a referenced e2e_files entry',
			edit: (binding) => {
				environmentById(binding, 'site').tests.e2e_files = ['{{project:product.name}}'];
			},
			failures: ['environments[site].tests.e2e_files[0]', 'must be a literal value'],
		},
	];

	for (const { label, edit, failures } of invalidGlobs) {
		test(`should fail naming the key when an environment declares ${label}`, () => {
			const root = mkdtempSync(join(tmpdir(), 'binding-test-globs-'));
			try {
				const binding = parseYaml(readFileSync(consumerBindingFile, 'utf8'));
				edit(binding);
				mkdirSync(join(root, 'harness'));
				writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
				assert.throws(
					() => loadProjectBinding(root),
					(error) => failures.every((failure) => String(error?.message).includes(failure)),
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}
});

describe('harness commands of an environment', () => {
	const consumerBindingFile = join(PACKAGE_ROOT, 'fixtures', 'second-project', 'harness', 'project.yaml');

	for (const name of ['build', 'check', 'test']) {
		test(`should fail naming environments[api].harness_commands.${name} when that dependency-free key holds an in-binding reference`, () => {
			const root = mkdtempSync(join(tmpdir(), 'binding-test-harness-commands-'));
			try {
				const binding = parseYaml(readFileSync(consumerBindingFile, 'utf8'));
				environmentById(binding, 'api').harness_commands = {
					build: 'pnpm harness:build',
					check: 'pnpm harness:check',
					test: 'pnpm harness:test',
					[name]: '{{project:product.name}}',
				};
				mkdirSync(join(root, 'harness'));
				writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
				assert.throws(
					() => loadProjectBinding(root),
					(error) => String(error?.message).includes(`harness/project.yaml: environments[api].harness_commands.${name} ${LITERAL_ONLY_FAILURE}`),
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}
});

describe('process-skill descriptions in the generated roles', () => {
	test('should render the deliver-pr line of the Project skills of the regenerated leader with Linear and Preflight and no project token', () => {
		for (const leader of [CLAUDE_LEADER, CODEX_LEADER]) {
			const line = sectionLines(regenerated(leader), PROJECT_SKILLS_HEADING).find((candidate) => candidate.startsWith(DELIVER_PR_SKILL_LINE));
			assert.ok(line !== undefined, `${leader} has no deliver-pr line under ${PROJECT_SKILLS_HEADING}`);
			assert.deepEqual(
				{ tracker: line.includes('Linear'), preflight: line.includes('Preflight'), unresolved: line.includes(UNRESOLVED_PROJECT_TOKEN) },
				{ tracker: true, preflight: true, unresolved: false },
				`${leader}: ${line}`,
			);
		}
	});

	test('should leave no project token in the Project skills section of any regenerated role', () => {
		const texts = manifestTexts(buildManifest(REPO_ROOT));
		const roles = [...texts.keys()].filter(
			(path) =>
				(path.startsWith('.claude/agents/') || path.startsWith('.codex/agents/')) && texts.get(path).split('\n').includes(PROJECT_SKILLS_HEADING),
		);
		assert.ok(roles.includes(CLAUDE_LEADER) && roles.includes(CODEX_LEADER), 'no regenerated leader has a Project skills section');
		assert.deepEqual(
			roles.filter((path) => sectionLines(texts.get(path), PROJECT_SKILLS_HEADING).some((line) => line.includes(UNRESOLVED_PROJECT_TOKEN))),
			[],
		);
	});
});

describe('environment paths read by the dependency-free reader', () => {
	test('should list the binding environments in tasks_rank order with their paths and then the harness row when it loads the repository environment paths', () => {
		const environments = environmentsByTasksRank(loadProjectBinding(PACKAGE_ROOT)).map(({ id, paths }) => ({ id, paths }));
		const declaresHarness = environments.some(({ id }) => id === 'harness');
		const expected = declaresHarness ? environments : [...environments, { id: 'harness', paths: HARNESS_ENVIRONMENT.paths }];
		assert.deepEqual(loadRepositoryEnvironmentPaths(), expected);
	});

	test('should return the same cached list when it loads the repository environment paths twice', () => {
		assert.equal(loadRepositoryEnvironmentPaths(), loadRepositoryEnvironmentPaths());
	});

	test('should give the build harness environment the paths of HARNESS_ENVIRONMENT_PATHS when the build defines the harness row', () => {
		assert.equal(HARNESS_ENVIRONMENT.paths, HARNESS_ENVIRONMENT_PATHS);
		assert.deepEqual(HARNESS_ENVIRONMENT_PATHS, ['harness/', '.agents/skills/']);
	});

	test('should read a block list and a flow list of quoted and plain scalars when each sequence item holds the field', () => {
		const text = [
			'product:',
			'  name: x',
			'environments:',
			'  - id: a',
			'    label: A',
			'    paths:',
			'      - apps/a/ # app',
			"      - 'packages/x/'",
			'    docs:',
			'      path: apps/a/docs/',
			'  - id: b',
			'    paths: [apps/b/, "packages/y/"]',
			'tests:',
			'  red: []',
		].join('\n');
		assert.deepEqual(sequenceItemScalarLists(text, 'environments', 'paths'), [
			['apps/a/', 'packages/x/'],
			['apps/b/', 'packages/y/'],
		]);
	});

	test('should throw a BindingShapeError naming the field when a sequence item holds it only in a nested mapping', () => {
		const text = ['environments:', '  - id: a', '    paths: [apps/a/]', '  - id: b', '    docs:', '      paths: [apps/b/docs/]'].join('\n');
		assert.throws(
			() => sequenceItemScalarLists(text, 'environments', 'paths'),
			(error) => error instanceof BindingShapeError && /^paths missing, line 4$/.test(error.message),
		);
	});

	test('should throw a BindingShapeError when the field holds a scalar instead of a list', () => {
		const text = ['environments:', '  - id: a', '    paths: apps/a/'].join('\n');
		assert.throws(() => sequenceItemScalarLists(text, 'environments', 'paths'), BindingShapeError);
	});

	test('should throw a BindingShapeError naming the section when the binding has no such top-level key', () => {
		assert.throws(
			() => sequenceItemScalarLists('product:\n  name: x\n', 'environments', 'paths'),
			(error) => error instanceof BindingShapeError && error.message === 'no environments section',
		);
	});
});

describe('telemetry cost budget of the binding', () => {
	function parsedWithCostBudget(costBudget) {
		const binding = rawRealBinding();
		if (costBudget === undefined) delete binding.telemetry.cost_budget;
		else binding.telemetry.cost_budget = costBudget;
		return () => parseProjectBinding(stringifyYaml(binding, { lineWidth: 0 }));
	}

	test('should reject a binding without telemetry.cost_budget naming the missing key', () => {
		assert.equal(failureMessage(parsedWithCostBudget(undefined)), 'harness/project.yaml: telemetry.cost_budget is missing');
	});

	test('should reject a binding whose size-S threshold is not a number naming the key', () => {
		assert.equal(
			failureMessage(parsedWithCostBudget({ S: 'fifty', M: 125, L: 250 })),
			'harness/project.yaml: telemetry.cost_budget.S must be a number',
		);
	});

	test('should reject a binding whose cost budget has no size-L threshold naming the key', () => {
		assert.equal(failureMessage(parsedWithCostBudget({ S: 50, M: 125 })), 'harness/project.yaml: telemetry.cost_budget.L is missing');
	});

	test('should accept a binding whose cost budget holds a number for each of S, M and L', () => {
		assert.deepEqual(outcome(parsedWithCostBudget({ S: 10, M: 20.5, L: 30 })).error, undefined);
	});

	test('should expose a cost budget of 50, 125 and 250 dollars for S, M and L in the repository binding', () => {
		assert.deepEqual(loadRepositoryBinding().telemetry.cost_budget, { S: 50, M: 125, L: 250 });
	});
});

const SCHEMA_VERSION_KEY = 'schema_version';
const SUPPORTED_SCHEMA_MAJOR = /(^|[^\d.])1(\.\d+)?([^\d.]|$)/;
const MIGRATION_WORD = /migrat/i;

function parsedBindingFailure(edit) {
	return failureMessage(() => {
		const binding = rawRealBinding();
		edit(binding);
		parseProjectBinding(stringifyYaml(binding, { lineWidth: 0 }));
	});
}

function assertNamesSupportedMajorAndMigration(message, bindingVersion) {
	assert.match(message.split(bindingVersion).join(''), SUPPORTED_SCHEMA_MAJOR, `failure "${message}" does not name the supported major version 1`);
	assert.match(message, MIGRATION_WORD, `failure "${message}" does not name the migration`);
}

describe('binding schema version', () => {
	for (const version of ['0.9', '2.0']) {
		test(`should fail naming ${version}, the supported major version and the migration when the binding declares schema ${version}`, () => {
			const message = parsedBindingFailure((binding) => {
				binding[SCHEMA_VERSION_KEY] = version;
			});
			assertFailureNames(message, [version]);
			assertNamesSupportedMajorAndMigration(message, version);
		});
	}

	test('should fail naming schema_version, the supported major version and the migration when the binding has no schema_version', () => {
		const message = parsedBindingFailure((binding) => {
			delete binding[SCHEMA_VERSION_KEY];
		});
		assertFailureNames(message, [SCHEMA_VERSION_KEY]);
		assertNamesSupportedMajorAndMigration(message, SCHEMA_VERSION_KEY);
	});

	test('should exit non-zero naming 0.9 and write no output when the build runs on a binding of schema 0.9', () => {
		const root = createRunnableRepoCopy();
		editBindingAt(root, (binding) => {
			binding[SCHEMA_VERSION_KEY] = '0.9';
		});
		const result = spawnSync(process.execPath, [cliPath(root), 'build', '--project', root], { cwd: root, encoding: 'utf8' });
		assert.notEqual(result.status, 0, `build succeeded on a schema 0.9 binding: ${result.stdout}`);
		assert.ok(result.stderr.includes('0.9'), result.stderr);
		assert.deepEqual(
			['CLAUDE.md', 'AGENTS.md', '.claude/agents', '.codex/agents', '.claude/skills', '.agent-factory'].filter((path) => existsSync(join(root, path))),
			[],
		);
	});
});

describe('environment-named verification keys', () => {
	const MOVED_KEYS = [
		{ key: 'backend_unit', value: 'pnpm --filter backend test', entry: /verification\.unit\b/ },
		{ key: 'e2e_backend_port', value: 3001, entry: /verification\.e2e_port\b/ },
	];

	for (const { key, value, entry } of MOVED_KEYS) {
		test(`should fail naming ${key} and the backend environment entry where it belongs when the binding holds a top-level ${key}`, () => {
			const message = parsedBindingFailure((binding) => {
				binding[SCHEMA_VERSION_KEY] = '1.0';
				binding.tests.verification[key] = value;
			});
			assertFailureNames(message, [key]);
			const rest = message.split(key).join('');
			assert.ok(rest.includes('backend'), `failure "${message}" does not name the backend environment entry`);
			assert.match(rest, entry, `failure "${message}" does not name the entry key`);
		});
	}
});

describe('guard patterns and metrics labels of the binding', () => {
	test('should reject a binding whose guard rule pattern does not compile naming the rule pattern key and the regular expression error', () => {
		const regExpError = failureMessage(() => new RegExp('('));
		const message = parsedBindingFailure((binding) => {
			binding.guard.rules = [{ id: 'zz', pattern: '(', reason: 'r' }];
		});
		assert.equal(message, `harness/project.yaml: guard.rules[zz].pattern is not a valid regular expression: ${regExpError}`);
	});

	test('should reject a binding whose metrics labels hold an unknown key naming the key and every metrics label', () => {
		const message = parsedBindingFailure((binding) => {
			binding.reports.texts.metrics = { zz: 'x' };
		});
		assert.equal(message, `harness/project.yaml: reports.texts.metrics.zz is not a metrics label (labels: ${Object.keys(DEFAULT_METRICS_LABELS).join(', ')})`);
	});
});
