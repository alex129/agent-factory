import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	checkChange,
	checkSectionHeader,
	checkSpecDelta,
	checkTasks,
	environmentRanksFromBinding,
	formatFinding,
	isAllowedVerifyCommand,
	isTestWriterTask,
	main,
	orderHintFromBinding,
	verifyCommandRejection,
} from './openspec-check.mjs';
import { loadProjectBinding } from './project-binding.mjs';
import { projectRoot, resolveProjectRoot } from './project-root.mjs';
import { asOwnWorkTree } from './test-support/git-work-tree.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SYNTHETIC_ENVIRONMENTS = [
	{
		id: 'shared',
		label: 'Shared',
		tasks_rank: 0,
		paths: ['packages/shared/', 'packages/ui/'],
		scoped_checks: ['pnpm --filter @packages/shared exec vitest run <test-file-path>', 'pnpm --filter @packages/shared ts-check'],
		tests: { unit_projects: [] },
	},
	{
		id: 'backend',
		label: 'Backend',
		tasks_rank: 1,
		paths: ['apps/backend/'],
		scoped_checks: [
			'pnpm --filter backend exec vitest run --project=unit-fast <test-file-path>',
			'pnpm --filter backend exec vitest run --project unit-isolated <test-file-path>',
			'pnpm --filter backend exec vitest run <test-file-path>',
			'pnpm --filter backend ts-check',
		],
		tests: { unit_projects: [], integration_files: ['tests/integration/**'] },
	},
	{
		id: 'web',
		label: 'Web',
		tasks_rank: 2,
		paths: ['apps/web/'],
		scoped_checks: ['pnpm --filter web exec vitest run --project=unit <test-file-path>', 'pnpm --filter web ts-check', 'pnpm -F web ts-check'],
		tests: { unit_projects: [], e2e_files: ['e2e/**'] },
	},
	{
		id: 'mobile',
		label: 'Mobile',
		tasks_rank: 2,
		paths: ['apps/mobile/'],
		scoped_checks: ['pnpm --filter mobile exec vitest run <test-file-path>', 'pnpm --filter=mobile ts-check'],
		tests: { unit_projects: [], e2e_files: ['e2e/**'] },
	},
];
const PINNED_CLI = 'pnpm dlx github:example/agent-factory#$(cat .agent-factory/version)';
const HARNESS_BUILD = `${PINNED_CLI} build`;
const HARNESS_CHECK = `${PINNED_CLI} check`;
const HARNESS_TEST = `${PINNED_CLI} test`;
const SYNTHETIC_REGISTRY_FILES = ['apps/web/src/messages/**', 'apps/mobile/src/locales/**', 'packages/shared/src/i18n/*/**'];

function syntheticBinding() {
	const text = readFileSync(join(PACKAGE_ROOT, 'harness', 'project.yaml'), 'utf8').split('environments.harness.').join('environments.backend.');
	const binding = parseYaml(text);
	const [{ harness_commands: _packageHarnessCommands, ...template }] = binding.environments;
	binding.environments = SYNTHETIC_ENVIRONMENTS.map((environment) => ({ ...structuredClone(template), ...structuredClone(environment) }));
	binding.openspec.registry_files = SYNTHETIC_REGISTRY_FILES;
	return binding;
}

function writeProject(binding) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'openspec-check-project-')));
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	return asOwnWorkTree(root);
}

const SYNTHETIC_ROOT = writeProject(syntheticBinding());
mkdirSync(join(SYNTHETIC_ROOT, 'apps', 'web', 'src', 'messages'), { recursive: true });
process.env.CLAUDE_PROJECT_DIR = SYNTHETIC_ROOT;
process.chdir(SYNTHETIC_ROOT);
after(() => rmSync(SYNTHETIC_ROOT, { recursive: true, force: true }));

describe('the synthetic project root', () => {
	test('should resolve the project root to the synthetic project as its own git work tree whatever CLAUDE_PROJECT_DIR holds', () => {
		assert.deepEqual(
			{ cached: projectRoot(), withoutProjectDir: resolveProjectRoot({ cwd: SYNTHETIC_ROOT, env: {} }) },
			{ cached: SYNTHETIC_ROOT, withoutProjectDir: SYNTHETIC_ROOT },
		);
	});
});

function projectEnv(root) {
	return { ...process.env, CLAUDE_PROJECT_DIR: root };
}

function outcome(run) {
	try {
		return { value: run() };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	}
}

function rankGroups(ranks) {
	const byRank = new Map();
	for (const [label, rank] of ranks) byRank.set(rank, [...(byRank.get(rank) ?? []), label].sort());
	return [...byRank.entries()].sort(([left], [right]) => left - right).map(([, labels]) => labels);
}

function bindingWithIntegrations(binding) {
	const next = structuredClone(binding);
	const web = next.environments.find((environment) => environment.id === 'web');
	assert.ok(web, 'the binding has no web environment');
	const ranks = next.environments.map((environment) => environment.tasks_rank).filter((rank) => Number.isFinite(rank));
	next.environments.push({ ...structuredClone(web), id: 'integrations', label: 'Integrations', tasks_rank: Math.max(...ranks) + 1 });
	return next;
}

describe('environment order from the project binding', () => {
	test('should rank Shared, then Backend, then Web and Mobile together from the repository binding', () => {
		assert.deepEqual(
			outcome(() => rankGroups(environmentRanksFromBinding(loadProjectBinding(SYNTHETIC_ROOT)))),
			{ value: [['Shared'], ['Backend'], ['Mobile', 'Web']] },
		);
	});

	test('should state the current order hint from the repository binding', () => {
		assert.deepEqual(
			outcome(() => orderHintFromBinding(loadProjectBinding(SYNTHETIC_ROOT))),
			{ value: 'sections go Shared → Backend → Web / Mobile' },
		);
	});

	test('should rank a new binding environment after Web and Mobile when its tasks rank is the highest', () => {
		assert.deepEqual(
			outcome(() => rankGroups(environmentRanksFromBinding(bindingWithIntegrations(loadProjectBinding(SYNTHETIC_ROOT))))),
			{ value: [['Shared'], ['Backend'], ['Mobile', 'Web'], ['Integrations']] },
		);
	});

	test('should name a new binding environment in the order hint', () => {
		assert.deepEqual(
			outcome(() => orderHintFromBinding(bindingWithIntegrations(loadProjectBinding(SYNTHETIC_ROOT)))),
			{ value: 'sections go Shared → Backend → Web / Mobile → Integrations' },
		);
	});

	test('should order the sections by the binding of the resolved project root when the command runs from a directory with no binding', () => {
		const root = mkdtempSync(join(tmpdir(), 'openspec-check-cli-'));
		try {
			const changeDir = join(root, 'openspec', 'changes', 'order');
			const subdirectory = join(root, 'apps', 'mobile');
			mkdirSync(changeDir, { recursive: true });
			mkdirSync(subdirectory, { recursive: true });
			cpSync(join(SYNTHETIC_ROOT, 'harness'), join(root, 'harness'), { recursive: true });
			spawnSync('git', ['init', '-q', root], { encoding: 'utf8' });
			writeFileSync(join(changeDir, 'tasks.md'), '## 1. Mobile [FLUX-1]\n\n- [ ] 1.1 Screen\n\n## 2. Shared [FLUX-2]\n\n- [ ] 2.1 Schema\n');
			const result = spawnSync(process.execPath, [join(PACKAGE_ROOT, 'scripts', 'openspec-check.mjs'), 'order'], {
				cwd: subdirectory,
				env: projectEnv(root),
				encoding: 'utf8',
			});
			assert.deepEqual(
				{ status: result.status, binding: existsSync(join(subdirectory, 'harness', 'project.yaml')), stdout: result.stdout, stderr: result.stderr },
				{
					status: 1,
					binding: false,
					stdout: 'tasks.md:5 Shared section after Mobile: sections go Shared → Backend → Web / Mobile\n',
					stderr: '',
				},
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

const BINDING_FILE = join('harness', 'project.yaml');
const REVERSED_RANKS = { mobile: 0, web: 1, backend: 2, shared: 3 };
const MOBILE_THEN_SHARED = '## 1. Mobile [FLUX-1]\n\n- [ ] 1.1 Screen\n\n## 2. Shared [FLUX-2]\n\n- [ ] 2.1 Schema\n';
const SHARED_THEN_MOBILE = '## 1. Shared [FLUX-1]\n\n- [ ] 1.1 Schema\n\n## 2. Mobile [FLUX-2]\n\n- [ ] 2.1 Screen\n';

function reverseRanks(binding) {
	for (const environment of binding.environments) {
		assert.ok(Object.hasOwn(REVERSED_RANKS, environment.id), `the binding has an environment ${environment.id} this fixture does not rank`);
		environment.tasks_rank = REVERSED_RANKS[environment.id];
	}
	return binding;
}

function repositoryBinding() {
	return syntheticBinding();
}

function harnessScriptsCopy({ installed, binding = repositoryBinding() }) {
	const root = mkdtempSync(join(tmpdir(), 'openspec-check-copy-'));
	cpSync(join(PACKAGE_ROOT, 'scripts'), join(root, '.agent-factory', 'scripts'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, BINDING_FILE), stringifyYaml(binding, { lineWidth: 0 }));
	if (installed) symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return asOwnWorkTree(root);
}

function withoutGlobalModules(root) {
	const env = projectEnv(root);
	delete env.NODE_PATH;
	return env;
}

function runCheckCopy(root, change, tasks) {
	const changeDir = join(root, 'openspec', 'changes', change);
	mkdirSync(changeDir, { recursive: true });
	writeFileSync(join(changeDir, 'tasks.md'), tasks);
	const result = spawnSync(process.execPath, [join(root, '.agent-factory', 'scripts', 'openspec-check.mjs'), change], {
		cwd: root,
		env: withoutGlobalModules(root),
		encoding: 'utf8',
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('the proposal check outside an installed repository', () => {
	test('should check a change when it runs from a copy of the harness scripts with no installed dependencies', () => {
		const root = harnessScriptsCopy({ installed: false });
		try {
			assert.deepEqual(runCheckCopy(root, 'portable', SHARED_THEN_MOBILE), {
				status: 0,
				stdout: '',
				stderr: '',
			});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('the proposal check on a binding it cannot read', () => {
	test('should fail naming the file, the key and the line when an environment item has no tasks_rank', () => {
		const binding = repositoryBinding();
		const web = binding.environments.find((environment) => environment.id === 'web');
		assert.ok(web, 'the binding has no web environment');
		delete web.tasks_rank;
		const root = harnessScriptsCopy({ installed: false, binding });
		try {
			const itemLine = readFileSync(join(root, BINDING_FILE), 'utf8')
				.split('\n')
				.findIndex((line) => /^\s*- id: web$/.test(line));
			assert.notEqual(itemLine, -1, 'the written binding has no web item line');
			const result = runCheckCopy(root, 'unreadable', SHARED_THEN_MOBILE);
			assert.notEqual(result.status, 0, 'the check passed on a binding it cannot read');
			assert.ok(
				result.stderr.includes(
					`harness/project.yaml: environments is not a list of entries with id, label, tasks_rank (tasks_rank missing, line ${itemLine + 1})`,
				),
				result.stderr,
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	for (const key of ['registry_files', 'group_shape_since']) {
		test(`should fail naming the openspec group-shape keys, the missing ${key} and the openspec line when the binding has no ${key}`, () => {
			const binding = repositoryBinding();
			assert.ok(Object.hasOwn(binding.openspec ?? {}, key), `the repository binding has no openspec ${key}`);
			delete binding.openspec[key];
			const root = harnessScriptsCopy({ installed: false, binding });
			try {
				const openspecLine = readFileSync(join(root, BINDING_FILE), 'utf8').split('\n').indexOf('openspec:');
				assert.notEqual(openspecLine, -1, 'the written binding has no openspec line');
				const result = runCheckCopy(root, 'no-group-shape-keys', SHARED_THEN_MOBILE);
				assert.notEqual(result.status, 0, 'the check passed on a binding with no group-shape keys');
				assert.ok(
					result.stderr.includes(
						`harness/project.yaml: openspec has no registry_files list and group_shape_since date (${key} missing, line ${openspecLine + 1})`,
					),
					result.stderr,
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}
});

describe('section order from a binding whose order differs from the repository one', () => {
	test('should accept Mobile before Shared when the binding ranks Mobile first', () => {
		assert.deepEqual(checkTasks(MOBILE_THEN_SHARED, { binding: reverseRanks(repositoryBinding()) }), []);
	});

	test('should report Mobile after Shared with the binding order hint when the binding ranks Mobile first', () => {
		assert.deepEqual(checkTasks(SHARED_THEN_MOBILE, { binding: reverseRanks(repositoryBinding()) }), [
			{ artifact: 'tasks.md', line: 5, message: 'Mobile section after Shared: sections go Mobile → Web → Backend → Shared' },
		]);
	});

	test('should order the sections by the binding next to the script when the command runs from a copy whose binding ranks Mobile first', () => {
		const root = harnessScriptsCopy({ installed: true, binding: reverseRanks(repositoryBinding()) });
		try {
			assert.deepEqual(
				[runCheckCopy(root, 'accepted', MOBILE_THEN_SHARED), runCheckCopy(root, 'rejected', SHARED_THEN_MOBILE)],
				[
					{ status: 0, stdout: '', stderr: '' },
					{ status: 1, stdout: 'tasks.md:5 Mobile section after Shared: sections go Mobile → Web → Backend → Shared\n', stderr: '' },
				],
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

const wellFormedTasks = [
	'# Tasks',
	'',
	'## 1. Shared [FLUX-1]',
	'',
	'- [ ] 1.1 Add the contract schema',
	'  Verify with: `pnpm --filter @packages/shared ts-check`',
	'- [ ] 1.2 (test-writer) Add the contract mother',
	'',
	'## 2. Backend [FLUX-2]',
	'',
	'- [ ] 2.1 Add the use case. Verify with: `pnpm --filter backend exec vitest run --project=unit-fast tests/application/a/CreateA.test.ts`',
	'- [ ] 2.2 (test-writer) Add integration tests',
	'',
	'## 3. Web',
	'',
	'- [ ] 3.1 Add the page',
	'- [ ] 3.2 (test-writer) Add e2e tests',
	'',
	'## 4. Mobile',
	'',
	'- [ ] 4.1 Add the screen',
	'',
].join('\n');

const wellFormedSpec = [
	'## ADDED Requirements',
	'',
	'### Requirement: Something',
	'The system SHALL do something.',
	'',
	'#### Scenario: It works',
	'- **WHEN** a',
	'- **THEN** b',
	'',
	'## REMOVED Requirements',
	'',
	'### Requirement: Old thing',
	'**Reason**: gone',
	'',
].join('\n');

function lines(findings) {
	return findings.map(({ line }) => line);
}

const BEFORE_ANY_CUT_OFF = '2020-01-01';

function checkLegacyTasks(content, artifact = 'tasks.md') {
	return checkTasks(content, { artifact, created: BEFORE_ANY_CUT_OFF });
}

describe('checkTasks', () => {
	test('should report nothing when tasks.md follows the single shape', () => {
		assert.deepEqual(checkTasks(wellFormedTasks), []);
	});

	test('should report the Backend header line when Backend follows Web', () => {
		const findings = checkLegacyTasks('## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 5);
		assert.match(findings[0].message, /Backend section after Web/);
	});

	test('should report Shared after Backend and accept Web next to Mobile in either order', () => {
		assert.deepEqual(lines(checkLegacyTasks('## 1. Backend\n## 2. Shared\n')), [2]);
		assert.deepEqual(checkLegacyTasks('## 1. Web\n## 2. Mobile\n## 3. Web\n'), []);
		assert.deepEqual(checkLegacyTasks('## 1. Mobile\n## 2. Web\n'), []);
	});

	test('should accept two sections of the same environment', () => {
		assert.deepEqual(checkLegacyTasks('## 1. Backend\n## 2. Backend\n'), []);
	});

	test('should report the production task line when it follows a test-writer task', () => {
		const findings = checkLegacyTasks('## 1. Backend\n\n- [ ] 1.1 Use case\n- [ ] 1.2 (test-writer) Tests\n- [ ] 1.3 Another use case\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 5);
		assert.match(findings[0].message, /production task after a \(test-writer\) task/);
	});

	test('should reset the test-writer state at the next section', () => {
		assert.deepEqual(checkLegacyTasks('## 1. Backend\n- [ ] 1.1 (test-writer) Tests\n## 2. Web\n- [ ] 2.1 Page\n'), []);
	});

	test('should report a Verification section header line', () => {
		const findings = checkLegacyTasks('## 1. Backend\n\n- [ ] 1.1 Use case\n\n## 2. Verification\n\n- [ ] 2.1 Run everything\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 5);
		assert.match(findings[0].message, /group is not allowed/);
	});

	test('should report QA and final checks groups', () => {
		assert.deepEqual(lines(checkTasks('## 1. QA\n')), [1]);
		assert.deepEqual(lines(checkTasks('## 1. Final checks\n')), [1]);
		assert.deepEqual(lines(checkTasks('## 1. Verify\n')), [1]);
	});

	test('should report a malformed section header', () => {
		const findings = checkTasks('## Notes\n\n## 1 Backend\n');
		assert.deepEqual(lines(findings), [1, 3]);
		assert.match(findings[0].message, /malformed section header/);
	});

	test('should report no finding for an unknown well-formed section name', () => {
		assert.deepEqual(checkTasks('## 1. Backend\n## 2. Integrations hub [FLUX-2570]\n## 3. Infrastructure\n## 4. Web\n'), []);
	});

	test('should accept a section header with a description after an em dash', () => {
		assert.deepEqual(checkTasks('## 1. Backend — use cases\n## 2. Web — pages [FLUX-9]\n'), []);
	});

	test('should report the Verify with line naming an integration run', () => {
		const findings = checkLegacyTasks('## 1. Backend\n\n- [ ] 1.1 Use case. Verify with: `pnpm test:backend:integration`\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 3);
		assert.match(findings[0].message, /disallowed Verify with command `pnpm test:backend:integration`/);
	});

	test('should report every disallowed command named after the last Verify with', () => {
		const findings = checkLegacyTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm --filter backend ts-check` then `pnpm test`\n');
		assert.equal(findings.length, 1);
		assert.match(findings[0].message, /`pnpm test`/);
	});

	test('should ignore a prose Verify with mention before the real one', () => {
		const text = [
			'## 1. Backend',
			'- [ ] 1.1 Use case. A "Verify with" line is optional, so do not write Verify with `pnpm test` here. Verify with: `pnpm --filter backend ts-check`',
		].join('\n');
		assert.deepEqual(checkLegacyTasks(text), []);
	});

	test('should ignore backtick spans in a line without a Verify with', () => {
		assert.deepEqual(checkLegacyTasks('## 1. Backend\n- [ ] 1.1 Edit `src/a.ts` and `pnpm test`\n'), []);
	});

	test('should accept Verify with without a colon', () => {
		assert.deepEqual(checkLegacyTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with `pnpm --filter backend ts-check`\n'), []);
	});

	test('should accept harness commands in a Harness section and a harness test-writer task with harness:test', () => {
		const text = [
			'## 1. Harness: proposal audit [FLUX-5]',
			'',
			'- [ ] 1.1 Rewrite the skill. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
			'- [ ] 1.2 (test-writer) Add the script tests. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(text), []);
	});

	test('should accept a Harness section with production tasks only when its change is prose with no (test-writer) task', () => {
		const text = [
			'## 1. Harness: reviewer wording [FLUX-6]',
			'',
			'- [ ] 1.1 Reword the reviewer role. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
			'- [ ] 1.2 Reword the leader step. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(text), []);
	});

	test('should report harness:test on a harness production task', () => {
		const findings = checkTasks('## 1. Harness: area\n- [ ] 1.1 Rewrite. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`\n');
		assert.deepEqual(lines(findings), [2]);
	});

	test('should report harness commands outside a Harness section', () => {
		const findings = checkLegacyTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build`\n');
		assert.deepEqual(lines(findings), [2]);
	});

	test('should skip lines inside code fences', () => {
		const text = ['## 1. Backend', '```', '## 2. Verification', '- [ ] 2.1 Run. Verify with: `pnpm test`', '```', '- [ ] 1.1 Use case', ''].join(
			'\n',
		);
		assert.deepEqual(checkLegacyTasks(text), []);
	});

	test('should anchor findings on the given artifact name', () => {
		const [finding] = checkTasks('## Notes\n', { artifact: 'custom.md' });
		assert.equal(finding.artifact, 'custom.md');
	});

	test('should never print a code path in a message', () => {
		const [finding] = checkLegacyTasks(
			'## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm exec vitest run apps/backend/tests/integration/a.integration.test.ts`\n',
		);
		assert.doesNotMatch(finding.message, /apps\/|packages\/|src\/|tests\//);
	});

	test('should accept a Harness section whose area names QA or verification words', () => {
		assert.deepEqual(checkTasks('## 1. Harness: qa-report routine\n- [ ] 1.1 Edit\n'), []);
		assert.deepEqual(checkTasks('## 1. Harness: block-verification hook\n- [ ] 1.1 Edit\n'), []);
	});

	test('should report QA, Final checks and Verification groups with the group message', () => {
		for (const header of ['## 1. QA', '## 1. Final checks', '## 2. Verification']) {
			const findings = checkTasks(`${header}\n`);
			assert.equal(findings.length, 1, header);
			assert.match(findings[0].message, /group is not allowed: no Verification, QA or final-checks section/, header);
		}
	});

	test('should report a test group with the test-group message', () => {
		for (const header of ['## 3. Tests', '## 4. Unit Tests', '## 5. Integration Tests', '## 6. E2E Tests']) {
			const findings = checkTasks(`${header}\n`);
			assert.equal(findings.length, 1, header);
			assert.match(findings[0].message, /group is not allowed: tests go in each environment's \(test-writer\) task\(s\)/, header);
		}
	});

	test('should report a test group whose name carries an environment prefix or a qualifier on its header line', () => {
		const headers = [
			'## 4. Backend — Unit Tests',
			'## 3. Web — Tests',
			'## 7. Backend Unit Tests',
			'## 3. Integration Tests (backend)',
			'## 5. Backend integration tests',
		];
		for (const header of headers) {
			const findings = checkLegacyTasks(`## 1. Backend\n${header}\n`);
			assert.deepEqual(lines(findings), [2], header);
			assert.match(findings[0].message, /group is not allowed: tests go in each environment's \(test-writer\) task\(s\)/, header);
		}
	});

	test('should not report a test group for a Harness area that names tests', () => {
		assert.deepEqual(checkTasks('## 2. Harness: hooks tests\n'), []);
	});

	test('should not report a test group for names that only contain test-like words', () => {
		assert.deepEqual(checkTasks('## 1. Integrations hub\n## 2. Infrastructure\n'), []);
		assert.deepEqual(checkTasks('## 3. Integrations hub [FLUX-2570]\n## 4. Infrastructure\n'), []);
	});

	test('should ignore a prose code span after Verify with that is not a command', () => {
		const text =
			'## 1. Harness: area\n- [ ] 1.1 Rewrite. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` (fails if a registered skill has no `SKILL.md`) then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should still report a command-like span after a prose span', () => {
		const text = '## 1. Backend\n- [ ] 1.1 Edit. Verify with: `src/a.ts` then `pnpm test`\n';
		assert.deepEqual(lines(checkLegacyTasks(text)), [2]);
	});

	test('should read a trailing test-writer marker as a test-writer task', () => {
		const text = '## 1. Harness: area\n- [ ] 1.1 Rewrite\n- [ ] 1.2 Add the script tests (test-writer). Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should read the bold test-writer marker as a test-writer task', () => {
		const text = '## 1. Harness: area\n- [ ] 1.1 Rewrite\n- [ ] 1.2 **(test-writer)** Add tests. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should not read a marker only inside backticks as a test-writer task', () => {
		assert.deepEqual(
			lines(checkTasks('## 1. Harness: area\n- [ ] 1.1 Add tests with a `(test-writer)` marker. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`\n')),
			[2],
		);
		assert.deepEqual(checkLegacyTasks('## 1. Backend\n- [ ] 1.1 Mention the `(test-writer)` marker\n- [ ] 1.2 Use case\n'), []);
	});

	test('should report a production task after a bold test-writer task', () => {
		const findings = checkLegacyTasks('## 1. Backend\n- [ ] 1.1 **(test-writer) Tests**\n- [ ] 1.2 Use case\n');
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /production task after a \(test-writer\) task/);
	});

	test('should report a Backend production task whose Verify with names a scoped check of Web, naming the Backend environment', () => {
		const findings = checkLegacyTasks('## 1. Backend\n\n- [ ] 1.1 Use case. Verify with: `pnpm --filter web ts-check`\n');
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /`pnpm --filter web ts-check`/);
		assert.match(findings[0].message, /\bBackend\b/);
	});

	test('should report nothing when a (test-writer) task of a Backend section names a scoped check of Web in its Verify with', () => {
		assert.deepEqual(
			checkLegacyTasks('## 1. Backend\n\n- [ ] 1.1 Use case\n- [ ] 1.2 (test-writer) Unit tests. Verify with: `pnpm --filter web ts-check`\n'),
			[],
		);
	});

	test('should end a disallowed command finding with the reason and never print a slash', () => {
		const [finding] = checkLegacyTasks(
			'## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm --filter backend exec vitest run tests/integration/a/a.integration.test.ts`\n',
		);
		assert.match(finding.message, /^disallowed Verify with command `[^`]+`: not a unit test file$/);
		assert.doesNotMatch(finding.message, /\//);
	});
});

const GROUP_SHAPE_SINCE = '2026-11-14';
const DAY_BEFORE_CUT_OFF = '2026-11-13';
const WEB_MESSAGES_GLOB = 'apps/web/src/messages/**';
const WEB_MESSAGES_FILE = 'apps/web/src/messages/es/orders.json';
const ORDER_FILE = 'apps/backend/src/domain/order/Order.ts';

function groupShapeBinding({ registryFiles = [WEB_MESSAGES_GLOB], since = GROUP_SHAPE_SINCE } = {}) {
	const binding = structuredClone(loadProjectBinding(SYNTHETIC_ROOT));
	binding.openspec.registry_files = registryFiles;
	binding.openspec.group_shape_since = since;
	return binding;
}

const groupShapeTasks = [
	'## 1. Order export',
	'',
	'- [ ] 1.1 Add the contract in `packages/shared/src/domain/order/OrderExportResponse.ts`',
	'- [ ] 1.2 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`. Verify with: `pnpm --filter backend ts-check`',
	`- [ ] 1.3 Add the page in \`apps/web/src/features/order/OrderExportPage.tsx\` and its keys in \`${WEB_MESSAGES_FILE}\``,
	'- [ ] 1.4 Add the screen in `apps/mobile/src/features/order/OrderExportScreen.tsx`',
	'- [ ] 1.5 (test-writer) Add the unit tests in `apps/backend/tests/application/order/ExportOrders.test.ts`',
	'',
	'## 2. Invoice reminders',
	'',
	'- [ ] 2.1 Add the reminder use case in `apps/backend/src/application/invoice/SendInvoiceReminder.ts`',
	`- [ ] 2.2 Add the reminder banner in \`apps/web/src/features/invoice/InvoiceReminderBanner.tsx\` and its keys in \`${WEB_MESSAGES_FILE}\``,
	'- [ ] 2.3 (test-writer) Add the unit tests in `apps/backend/tests/application/invoice/SendInvoiceReminder.test.ts`',
	'',
].join('\n');

const sharedFileTasks = [
	'## 1. Order export',
	'',
	`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
	'',
	'## 2. Order archive',
	'',
	`- [ ] 2.1 Add the archive state to \`${ORDER_FILE}\``,
	'',
].join('\n');

function outcomeSections(count) {
	return Array.from({ length: count }, (_, index) => {
		const number = index + 1;
		return `## ${number}. Outcome ${number}\n\n- [ ] ${number}.1 Add \`apps/backend/src/application/outcome${number}/DoOutcome${number}.ts\`\n`;
	}).join('\n');
}

const legacyEnvironmentTasks = [
	'## 1. Shared',
	'',
	'- [ ] 1.1 Add the contract in `packages/shared/src/domain/order/OrderResponse.ts`',
	'',
	'## 2. Backend',
	'',
	`- [ ] 2.1 Add the export state to \`${ORDER_FILE}\``,
	'',
	'## 3. Web',
	'',
	`- [ ] 3.1 Show the export state read from \`${ORDER_FILE}\``,
	'',
	'## 4. Mobile',
	'',
	'- [ ] 4.1 Add the screen in `apps/mobile/src/features/order/OrderScreen.tsx`',
	'',
	'## 5. Web',
	'',
	'- [ ] 5.1 Add the page in `apps/web/src/features/order/OrderPage.tsx`',
	'',
].join('\n');

function tagged(content) {
	let issue = 0;
	return content
		.split('\n')
		.map((line) => {
			if (!/^## \d+\. /.test(line)) return line;
			issue++;
			return `${line} [FLUX-${issue}]`;
		})
		.join('\n');
}

const harnessTasks = [
	'## 1. Harness: spec flow',
	'',
	'- [ ] 1.1 Rewrite `.agents/skills/openspec-propose/SKILL.md`. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
	'- [ ] 1.2 (test-writer) Add the checker tests in `scripts/harness/openspec-check.test.mjs`. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`',
	'',
	'## 2. Harness: delivery',
	'',
	'- [ ] 2.1 Rewrite `.agents/skills/deliver-pr/SKILL.md`. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
	'',
].join('\n');

describe('checkTasks on a group-shape change', () => {
	test('should report nothing when independent outcome sections follow the environment order and share only a registry file', () => {
		assert.deepEqual(checkTasks(groupShapeTasks, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the later task line naming both sections when two sections name the same file', () => {
		const findings = checkTasks(sharedFileTasks, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [7]);
		assert.match(findings[0].message, /section/i);
		assert.match(findings[0].message, /\b1\b/);
		assert.match(findings[0].message, /\b2\b/);
	});

	test('should report a production task naming a Backend file whose Verify with names a scoped check of Web, naming the Backend environment', () => {
		const content = [
			'## 1. Order export',
			'',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`. Verify with: `pnpm --filter web ts-check`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /`pnpm --filter web ts-check`/);
		assert.match(findings[0].message, /\bBackend\b/);
	});

	test('should report a production task naming its Backend file on a continuation line before its Verify with names a scoped check of Web, naming the Backend environment', () => {
		const content = [
			'## 1. Order export',
			'',
			'- [ ] 1.1 Add the use case',
			'  in `apps/backend/src/application/order/ExportOrders.ts`.',
			'  Verify with: `pnpm --filter web ts-check`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /`pnpm --filter web ts-check`/);
		assert.match(findings[0].message, /\bBackend\b/);
	});

	test('should report a production task naming its Backend file on a continuation line after its Verify with names a scoped check of Web, naming the Backend environment', () => {
		const content = [
			'## 1. Order export',
			'',
			'- [ ] 1.1 Add the use case. Verify with: `pnpm --filter web ts-check`',
			'  The use case lives in `apps/backend/src/application/order/ExportOrders.ts`.',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /`pnpm --filter web ts-check`/);
		assert.match(findings[0].message, /\bBackend\b/);
	});

	test('should name the first and the third section when the third section names a file of the first', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add `apps/backend/src/application/invoice/SendInvoiceReminder.ts`',
			'## 3. Order archive',
			`- [ ] 3.1 Add the archive state to \`${ORDER_FILE}\``,
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [6]);
		assert.match(findings[0].message, /\b1\b/);
		assert.match(findings[0].message, /\b3\b/);
	});

	test('should report no shared-file finding when two sections name only a file matching a registry glob of the binding and report it when the only glob does not match it', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export keys to \`${WEB_MESSAGES_FILE}\``,
			'## 2. Order archive',
			`- [ ] 2.1 Add the archive keys to \`${WEB_MESSAGES_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(
			[
				checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }),
				lines(checkTasks(content, { binding: groupShapeBinding({ registryFiles: ['apps/mobile/src/messages/**'] }), created: GROUP_SHAPE_SINCE })),
			],
			[[], [4]],
		);
	});

	test('should report the shared registry file when the binding lists no registry glob', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export keys to \`${WEB_MESSAGES_FILE}\``,
			'## 2. Order archive',
			`- [ ] 2.1 Add the archive keys to \`${WEB_MESSAGES_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding({ registryFiles: [] }), created: GROUP_SHAPE_SINCE })), [4]);
	});

	test('should report the fifth section header line when a change has five sections', () => {
		const content = outcomeSections(5);
		const fifthHeader = content.split('\n').indexOf('## 5. Outcome 5') + 1;
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [fifthHeader]);
		assert.match(findings[0].message, /section/i);
		assert.match(findings[0].message, /\b4\b|\b5\b|four|five/i);
	});

	test('should accept four sections and report only the fifth header once the same sections grow to five', () => {
		const five = outcomeSections(5);
		const fifthHeader = five.split('\n').indexOf('## 5. Outcome 5') + 1;
		assert.deepEqual(
			[
				checkTasks(outcomeSections(4), { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }),
				lines(checkTasks(five, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })),
			],
			[[], [fifthHeader]],
		);
	});

	test('should report the Backend task line when a Web task comes before it inside one section', () => {
		const content = [
			'## 1. Order export',
			'',
			'- [ ] 1.1 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.2 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [4]);
	});

	test('should report the Shared task line when a Backend task comes before it inside one section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 Add the contract in `packages/shared/src/domain/order/OrderExportResponse.ts`',
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [3]);
	});

	test('should exempt a task naming only harness or unregistered paths from the order inside a section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.3 Document the export in `docs/orders/export.md`',
			'- [ ] 1.4 Register the check in `scripts/harness/openspec-check.mjs`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should accept tasks naming only harness or unregistered paths before and after higher-ranked tasks inside a section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 Register the check in `scripts/harness/openspec-check.mjs`',
			'- [ ] 1.3 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.4 Document the export in `docs/orders/export.md`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the task line when a task naming an unregistered path also names a lower-ranked registered path after a higher-ranked task', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 Register the check in `scripts/harness/openspec-check.mjs`',
			'- [ ] 1.3 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.4 Document the export in `docs/orders/export.md` next to `packages/shared/src/domain/order/OrderExportResponse.ts`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /Shared task after a Web task/);
	});

	test('should accept a Shared task first in a later section after an earlier section ends with a Web task', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add the contract in `packages/shared/src/domain/invoice/InvoiceReminderResponse.ts`',
			'- [ ] 2.2 Add the use case in `apps/backend/src/application/invoice/SendInvoiceReminder.ts`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the Shared task line when it follows a Web task of the same later section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add the banner in `apps/web/src/features/invoice/InvoiceReminderBanner.tsx`',
			'- [ ] 2.2 Add the contract in `packages/shared/src/domain/invoice/InvoiceReminderResponse.ts`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /Shared task after a Web task/);
	});

	test('should accept a (test-writer) task naming a Backend path after a Web task inside a section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.2 (test-writer) Add the unit tests in `apps/backend/tests/application/order/ExportOrders.test.ts`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the task line when a production task naming a Backend path follows a Web task inside a section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.2 Add the unit tests in `apps/backend/tests/application/order/ExportOrders.test.ts`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /Backend task after a Web task/);
	});

	test('should report the production task line when it follows a (test-writer) task in an outcome-named section', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 (test-writer) Add the unit tests in `apps/backend/tests/application/order/ExportOrders.test.ts`',
			'- [ ] 1.3 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(findings, [{ artifact: 'tasks.md', line: 4, message: 'production task after a (test-writer) task in the same section' }]);
	});

	test('should reset the (test-writer) state at the next outcome-named section and still report a production task after a later (test-writer) task', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the use case in `apps/backend/src/application/order/ExportOrders.ts`',
			'- [ ] 1.2 (test-writer) Add the unit tests in `apps/backend/tests/application/order/ExportOrders.test.ts`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add the banner in `apps/web/src/features/invoice/InvoiceReminderBanner.tsx`',
			'- [ ] 2.2 (test-writer) Add the unit tests in `apps/web/src/features/invoice/InvoiceReminderBanner.test.tsx`',
			'- [ ] 2.3 Add the banner keys in `apps/web/src/features/invoice/invoiceReminderKeys.ts`',
			'',
		].join('\n');
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(findings, [{ artifact: 'tasks.md', line: 7, message: 'production task after a (test-writer) task in the same section' }]);
	});

	for (const environment of ['Shared', 'Backend', 'Web', 'Mobile']) {
		test(`should report a ${environment} section header line in an untagged change created on the cut-off date`, () => {
			const content = `## 1. ${environment}\n\n- [ ] 1.1 Add the work\n`;
			assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [1]);
		});
	}

	test('should report a Backend section header line in an untagged change with no created date', () => {
		assert.deepEqual(lines(checkTasks('## 1. Backend\n\n- [ ] 1.1 Add the use case\n', { binding: groupShapeBinding() })), [1]);
	});

	test('should report a Backend section header line when the binding cut-off is before the created date', () => {
		const binding = groupShapeBinding({ since: '2026-11-01' });
		assert.deepEqual(lines(checkTasks('## 1. Backend\n\n- [ ] 1.1 Add the use case\n', { binding, created: DAY_BEFORE_CUT_OFF })), [1]);
	});

	test('should accept Harness sections in a group-shape change', () => {
		assert.deepEqual(checkTasks(harnessTasks, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});
});

describe('checkTasks on a legacy-shape change', () => {
	test('should report no environment-section, shared-file or section-count finding for an untagged change created before the cut-off', () => {
		assert.deepEqual(checkTasks(legacyEnvironmentTasks, { binding: groupShapeBinding(), created: DAY_BEFORE_CUT_OFF }), []);
	});

	test('should report no environment-section, shared-file or section-count finding for a tagged change created on the cut-off date', () => {
		assert.deepEqual(checkTasks(tagged(legacyEnvironmentTasks), { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the Backend header line when a tagged change has Web before Backend', () => {
		const findings = checkTasks(tagged('## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n'), {
			binding: groupShapeBinding(),
			created: GROUP_SHAPE_SINCE,
		});
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /Backend section after Web/);
	});

	test('should report no environment-section, shared-file or section-count finding for a change tagged with another tracker prefix created on the cut-off date', () => {
		const ghTagged = tagged(legacyEnvironmentTasks).replaceAll('[FLUX-', '[GH-1');
		assert.ok(ghTagged.includes('[GH-12]'), ghTagged);
		assert.deepEqual(checkTasks(ghTagged, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report the Backend header line when a change tagged [GH-12] has Web before Backend', () => {
		const findings = checkTasks('## 1. Web [GH-12]\n\n- [ ] 1.1 Page\n\n## 2. Backend [GH-13]\n\n- [ ] 2.1 Use case\n', {
			binding: groupShapeBinding(),
			created: GROUP_SHAPE_SINCE,
		});
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /Backend section after Web/);
	});

	test('should report the Backend header line when an untagged change created before the cut-off has Web before Backend', () => {
		const findings = checkTasks('## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n', {
			binding: groupShapeBinding(),
			created: DAY_BEFORE_CUT_OFF,
		});
		assert.deepEqual(lines(findings), [5]);
		assert.match(findings[0].message, /Backend section after Web/);
	});

	test('should accept Harness sections in a tagged change and in a change created before the cut-off', () => {
		assert.deepEqual(
			[
				checkTasks(tagged(harnessTasks), { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }),
				checkTasks(harnessTasks, { binding: groupShapeBinding(), created: DAY_BEFORE_CUT_OFF }),
			],
			[[], []],
		);
	});
});

describe('checkTasks group-shape edge cases', () => {
	test('should name the basename and both section numbers in the shared-file message and never the full path', () => {
		const [finding] = checkTasks(sharedFileTasks, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.ok(finding.message.includes('`Order.ts`'), finding.message);
		assert.match(finding.message, /\b1\b/);
		assert.match(finding.message, /\b2\b/);
		assert.doesNotMatch(finding.message, /apps\/|src\/|domain\//);
	});

	test('should report the shared file on the later task line when the later section names it only on a continuation line', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
			'## 2. Order archive',
			'- [ ] 2.1 Add the archive state',
			`  to \`${ORDER_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [4]);
	});

	test('should report the shared file when the earlier section names it only on a continuation line', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the export state',
			`  to \`${ORDER_FILE}\``,
			'## 2. Order archive',
			`- [ ] 2.1 Add the archive state to \`${ORDER_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [5]);
	});

	test('should report the Backend task line when its path is named only on a continuation line after a Web task', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.2 Add the use case',
			'  in `apps/backend/src/application/order/ExportOrders.ts`',
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [3]);
	});

	test('should report one shared-file finding when the same file is named by several tasks of the later section', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
			'## 2. Order archive',
			`- [ ] 2.1 Add the archive state to \`${ORDER_FILE}\``,
			`- [ ] 2.2 Add the archive date to \`${ORDER_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [4]);
	});

	test('should report no shared-file finding for a file named by two tasks of the same section', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
			`- [ ] 1.2 Add the export date to \`${ORDER_FILE}\``,
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});

	test('should report only the fifth section header when a change has six sections', () => {
		const content = outcomeSections(6);
		const fifthHeader = content.split('\n').indexOf('## 5. Outcome 5') + 1;
		assert.deepEqual(lines(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE })), [fifthHeader]);
	});

	test('should report both the section count and the environment name on the header of a fifth section named after an environment', () => {
		const content = `${outcomeSections(4)}\n## 5. Backend\n\n- [ ] 5.1 Add the work\n`;
		const fifthHeader = content.split('\n').indexOf('## 5. Backend') + 1;
		const findings = checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(findings), [fifthHeader, fifthHeader]);
		assert.ok(
			findings.some(({ message }) => /environment/i.test(message)),
			findings.map(({ message }) => message).join('\n'),
		);
		assert.ok(
			findings.some(({ message }) => /\b4\b/.test(message)),
			findings.map(({ message }) => message).join('\n'),
		);
	});

	test('should ignore a path named inside a code fence', () => {
		const content = [
			'## 1. Order export',
			`- [ ] 1.1 Add the export state to \`${ORDER_FILE}\``,
			'## 2. Order archive',
			'```',
			`- [ ] 2.1 Add the archive state to \`${ORDER_FILE}\``,
			'```',
			'- [ ] 2.2 Add the archive use case in `apps/backend/src/application/order/ArchiveOrder.ts`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: GROUP_SHAPE_SINCE }), []);
	});
});

describe('the group-shape shared-file check on spans that are not file paths', () => {
	for (const [label, first, second] of [
		[
			'the package name `@packages/shared`',
			'- [ ] 1.1 Add `packages/shared/src/domain/order/OrderExportResponse.ts` and import it from `@packages/shared`',
			'- [ ] 2.1 Add `packages/shared/src/domain/invoice/InvoiceReminderResponse.ts` and import it from `@packages/shared`',
		],
		[
			'the import alias `@/i18n/navigation`',
			'- [ ] 1.1 Add `apps/web/src/features/order/OrderExportPage.tsx` and navigate with `@/i18n/navigation`',
			'- [ ] 2.1 Add `apps/web/src/features/invoice/InvoiceReminderPage.tsx` and navigate with `@/i18n/navigation`',
		],
		[
			'the bare app root `apps/web`',
			'- [ ] 1.1 Add `apps/web/src/features/order/OrderExportPage.tsx` under `apps/web`',
			'- [ ] 2.1 Add `apps/web/src/features/invoice/InvoiceReminderPage.tsx` under `apps/web`',
		],
		[
			'the route `/me`',
			'- [ ] 1.1 Show the order export on `/me` in `apps/web/src/features/order/OrderExportPanel.tsx`',
			'- [ ] 2.1 Show the invoice reminders on `/me` in `apps/web/src/features/invoice/InvoiceReminderPanel.tsx`',
		],
		[
			'the registry folder `apps/web/src/messages` without a trailing slash',
			'- [ ] 1.1 Add `apps/web/src/features/order/OrderExportPage.tsx` and its keys under `apps/web/src/messages`',
			'- [ ] 2.1 Add `apps/web/src/features/invoice/InvoiceReminderPage.tsx` and its keys under `apps/web/src/messages`',
		],
	]) {
		test(`should report no shared-file finding when two independent sections both name ${label}`, () => {
			const content = ['## 1. Order export', first, '## 2. Invoice reminders', second, ''].join('\n');
			assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), []);
		});
	}

	test('should report the later task line when two sections both name the extensionless file `apps/web/Dockerfile`', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Copy the export assets in `apps/web/Dockerfile`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Copy the reminder assets in `apps/web/Dockerfile`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), [
			{ artifact: 'tasks.md', line: 4, message: '`Dockerfile` is also named by section 1: merge sections 1 and 2' },
		]);
	});

	test('should report the later task line when two sections both name the extensionless file `.husky/pre-commit`', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Run the export check from `.husky/pre-commit`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Run the reminder check from `.husky/pre-commit`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), [
			{ artifact: 'tasks.md', line: 4, message: '`pre-commit` is also named by section 1: merge sections 1 and 2' },
		]);
	});

	test('should report no shared-file finding when two sections both name the glob `apps/web/src/**`', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add `apps/web/src/features/order/OrderExportPage.tsx` and lint `apps/web/src/**`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add `apps/web/src/features/invoice/InvoiceReminderPage.tsx` and lint `apps/web/src/**`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), []);
	});

	test('should report the later task line when two sections both name a not-yet-existing folder without a trailing slash', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the export page under `apps/web/src/features/orderExportArchive`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Add the reminder page under `apps/web/src/features/orderExportArchive`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), [
			{ artifact: 'tasks.md', line: 4, message: '`orderExportArchive` is also named by section 1: merge sections 1 and 2' },
		]);
	});

	test('should report a file with an extension outside any environment path when two sections name it', () => {
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Document the export in `docs/orders/export.md`',
			'## 2. Invoice reminders',
			'- [ ] 2.1 Document the reminders in `docs/orders/export.md`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding: groupShapeBinding(), created: '2026-11-20' }), [
			{ artifact: 'tasks.md', line: 4, message: '`export.md` is also named by section 1: merge sections 1 and 2' },
		]);
	});

	test('should report the task line when a task naming only a Backend folder follows a Web task inside a section', () => {
		const binding = groupShapeBinding();
		const content = [
			'## 1. Order export',
			'- [ ] 1.1 Add the page in `apps/web/src/features/order/OrderExportPage.tsx`',
			'- [ ] 1.2 Add the export state under `apps/backend/src/domain/order/`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(content, { binding, created: '2026-11-20' }), [
			{
				artifact: 'tasks.md',
				line: 3,
				message: `Backend task after a Web task in the same section: ${orderHintFromBinding(binding).replace(/^sections go /, 'tasks go ')}`,
			},
		]);
	});
});

describe('the group-shape proposal check outside an installed repository', () => {
	test('should report a file shared by two sections of an undated untagged change from a copy with no installed dependencies', () => {
		const root = harnessScriptsCopy({ installed: false });
		try {
			const result = runCheckCopy(root, 'shared-file', sharedFileTasks);
			assert.deepEqual({ status: result.status, stderr: result.stderr }, { status: 1, stderr: '' });
			assert.match(result.stdout, /^tasks\.md:7 .*`Order\.ts`.*\n$/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should accept a registry file of the repository binding shared by two sections from a copy with no installed dependencies', () => {
		const root = harnessScriptsCopy({ installed: false });
		try {
			const tasks = [
				'## 1. Order export',
				`- [ ] 1.1 Add the export keys to \`${WEB_MESSAGES_FILE}\``,
				'## 2. Order archive',
				`- [ ] 2.1 Add the archive keys to \`${WEB_MESSAGES_FILE}\``,
				'',
			].join('\n');
			assert.deepEqual(runCheckCopy(root, 'registry', tasks), { status: 0, stdout: '', stderr: '' });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('isTestWriterTask', () => {
	test('should recognise the marker before, after and inside bold', () => {
		assert.equal(isTestWriterTask('(test-writer) Add tests'), true);
		assert.equal(isTestWriterTask('Add tests (test-writer).'), true);
		assert.equal(isTestWriterTask('**(test-writer)** Add tests'), true);
	});

	test('should not recognise a marker only inside backticks or no marker', () => {
		assert.equal(isTestWriterTask('Mention `(test-writer)` here'), false);
		assert.equal(isTestWriterTask('Add the use case'), false);
	});
});

describe('verifyCommandRejection', () => {
	const rejections = [
		['pnpm test', {}, 'not an allowed command'],
		['pnpm --filter backend exec vitest watch a.test.ts', {}, 'not an allowed command'],
		['pnpm --filter backend exec vitest run --coverage tests/application/a/A.test.ts', {}, 'not a unit test file'],
		['pnpm --filter backend exec vitest run --project=storybook src/A.test.tsx', {}, 'not a unit test file'],
		['pnpm --filter backend exec vitest run --project storybook src/A.test.tsx', {}, 'not a unit test file'],
		['pnpm --filter backend exec vitest run', {}, 'no test file'],
		['pnpm --filter backend exec vitest run --project=unit-fast', {}, 'no test file'],
		['pnpm --filter backend exec vitest run src/A.ts', {}, 'not a unit test file'],
		['pnpm --filter backend exec vitest run tests/integration/a/a.integration.test.ts', {}, 'not a unit test file'],
		[HARNESS_BUILD, {}, 'harness command outside a Harness section'],
		[HARNESS_TEST, { testWriter: true }, 'harness command outside a Harness section'],
		[HARNESS_TEST, { harness: true }, 'only a harness (test-writer) task may name it'],
	];
	for (const [command, options, reason] of rejections) {
		test(`should return "${reason}" for ${command} ${JSON.stringify(options)}`, () => {
			assert.equal(verifyCommandRejection(command, options), reason);
		});
	}

	const accepted = [
		['pnpm --filter backend ts-check', {}],
		['pnpm --filter backend exec vitest run --project=unit-fast tests/application/a/CreateA.test.ts', {}],
		[HARNESS_BUILD, { harness: true }],
		[HARNESS_CHECK, { harness: true }],
		[HARNESS_TEST, { harness: true, testWriter: true }],
	];
	for (const [command, options] of accepted) {
		test(`should return null for ${command} ${JSON.stringify(options)}`, () => {
			assert.equal(verifyCommandRejection(command, options), null);
		});
	}

	test('should accept the pinned CLI build in a Harness section when the binding declares no harness commands', () => {
		assert.equal(verifyCommandRejection('pnpm dlx github:x/y#$(cat .agent-factory/version) build', { harness: true, binding: { environments: [] } }), null);
	});

	test('should return "no test file" and "not a unit test file" against the scoped check and the integration globs of the given binding', () => {
		const scopedCheck = { id: 'backend', scoped_checks: ['pnpm --filter backend exec vitest run --project=unit-fast <test-file-path>'] };
		const withIntegrationGlob = { ...scopedCheck, tests: { integration_files: ['tests/integration/**/*.integration.test.ts'] } };
		assert.deepEqual(
			[
				verifyCommandRejection('pnpm --filter backend exec vitest run --project=unit-fast', { binding: { environments: [scopedCheck] } }),
				verifyCommandRejection('pnpm --filter backend exec vitest run --project=unit-fast tests/integration/a/a.integration.test.ts', {
					binding: { environments: [withIntegrationGlob] },
				}),
				verifyCommandRejection('pnpm --filter backend exec vitest run --project=unit-fast tests/integration/a/a.integration.test.ts', {
					binding: { environments: [scopedCheck] },
				}),
			],
			['no test file', 'not a unit test file', null],
		);
	});

	test('should default to no options', () => {
		assert.equal(verifyCommandRejection('pnpm --filter web ts-check'), null);
		assert.equal(verifyCommandRejection(HARNESS_CHECK), 'harness command outside a Harness section');
	});
});

const DECLARED_HARNESS_COMMANDS = { build: 'pnpm harness:build', check: 'pnpm harness:check', test: 'pnpm harness:test' };

function bindingWithDeclaredHarnessRow(binding = repositoryBinding()) {
	const [template] = binding.environments;
	binding.environments = [
		...binding.environments,
		{
			...structuredClone(template),
			id: 'harness',
			label: 'Harness',
			tasks_rank: Math.max(...binding.environments.map((environment) => environment.tasks_rank)) + 1,
			paths: ['harness/', '.agents/skills/'],
			scoped_checks: [],
			harness_commands: DECLARED_HARNESS_COMMANDS,
		},
	];
	return binding;
}

function declaredHarnessRowCopy() {
	return harnessScriptsCopy({ installed: true, binding: bindingWithDeclaredHarnessRow() });
}

describe('harness commands a declared harness row names', () => {
	test('should exit 0 when a Harness section names the declared harness commands and a (test-writer) task names the declared test command', () => {
		const tasks = [
			'## 1. Harness: term check [FLUX-7]',
			'',
			'- [ ] 1.1 Honour the project allow list. Verify with: `pnpm harness:build` then `pnpm harness:check`',
			'- [ ] 1.2 (test-writer) Add the term check tests. Verify with: `pnpm harness:test`',
			'',
		].join('\n');
		assert.deepEqual(runCheckCopy(declaredHarnessRowCopy(), 'harness-row', tasks), { status: 0, stdout: '', stderr: '' });
	});

	test('should report the declared test command on a Harness production task', () => {
		const tasks = '## 1. Harness: term check\n\n- [ ] 1.1 Honour the project allow list. Verify with: `pnpm harness:test`\n';
		const { status, stdout } = runCheckCopy(declaredHarnessRowCopy(), 'harness-row-production', tasks);
		assert.deepEqual({ status, stdout }, { status: 1, stdout: 'tasks.md:3 disallowed Verify with command `pnpm harness:test`: only a harness (test-writer) task may name it\n' });
	});

	test('should report the declared harness commands outside a Harness section', () => {
		const tasks = '## 1. Order export\n\n- [ ] 1.1 Use case. Verify with: `pnpm harness:build`\n';
		const { status, stdout } = runCheckCopy(declaredHarnessRowCopy(), 'harness-row-outside', tasks);
		assert.deepEqual({ status, stdout }, { status: 1, stdout: 'tasks.md:3 disallowed Verify with command `pnpm harness:build`: harness command outside a Harness section\n' });
	});

	test('should return the harness rejection reasons for the declared harness commands', () => {
		const binding = bindingWithDeclaredHarnessRow({ environments: [{ id: 'backend', tasks_rank: 0, scoped_checks: [] }] });
		assert.deepEqual(
			[
				verifyCommandRejection('pnpm harness:build', { harness: true, binding }),
				verifyCommandRejection('pnpm harness:check', { harness: true, binding }),
				verifyCommandRejection('pnpm harness:test', { harness: true, testWriter: true, binding }),
				verifyCommandRejection('pnpm harness:test', { harness: true, binding }),
				verifyCommandRejection('pnpm harness:check', { binding }),
			],
			[null, null, null, 'only a harness (test-writer) task may name it', 'harness command outside a Harness section'],
		);
	});
});

describe('checkSectionHeader', () => {
	test('should return the environment and no finding for a Backend header', () => {
		assert.deepEqual(checkSectionHeader('## 2. Backend'), { environment: 'Backend', harness: false, finding: null });
	});

	test('should flag a Harness area header as harness without a finding', () => {
		assert.deepEqual(checkSectionHeader('## 1. Harness: proposal audit'), { environment: 'Harness: proposal audit', harness: true, finding: null });
	});

	test('should strip the Linear id and the em dash description', () => {
		assert.deepEqual(checkSectionHeader('## 3. Web — pages [FLUX-12]'), { environment: 'Web', harness: false, finding: null });
		assert.deepEqual(checkSectionHeader('## 3. Web [FLUX-12]'), { environment: 'Web', harness: false, finding: null });
	});

	test('should return a malformed finding with an empty environment', () => {
		const result = checkSectionHeader('## Notes');
		assert.equal(result.environment, '');
		assert.equal(result.harness, false);
		assert.match(result.finding, /malformed section header/);
	});

	test('should return a group finding for a Verification header', () => {
		const result = checkSectionHeader('## 2. Verification');
		assert.equal(result.environment, 'Verification');
		assert.match(result.finding, /group is not allowed/);
	});
});

describe('isAllowedVerifyCommand', () => {
	const allowed = [
		'pnpm --filter backend ts-check',
		'pnpm -F web ts-check',
		'pnpm --filter=mobile ts-check',
		'pnpm --filter backend exec vitest run tests/application/a/CreateA.test.ts',
		'pnpm --filter backend exec vitest run --project=unit-fast tests/application/a/CreateA.test.ts tests/domain/a/A.test.ts',
		'pnpm --filter backend exec vitest run --project unit-isolated tests/infrastructure/a/B.test.ts',
		'pnpm   --filter web   exec vitest run --project=unit src/features/a/A.test.tsx',
	];
	for (const command of allowed) {
		test(`should allow ${command}`, () => {
			assert.equal(isAllowedVerifyCommand(command), true);
		});
	}

	const disallowed = [
		'pnpm test',
		'pnpm test:backend:integration',
		'pnpm --filter backend test',
		'pnpm --filter backend exec vitest run',
		'pnpm --filter backend exec vitest run --project=storybook src/A.test.tsx',
		'pnpm --filter backend exec vitest run --coverage tests/application/a/A.test.ts',
		'pnpm --filter backend exec vitest run tests/integration/a/a.integration.test.ts',
		'pnpm --filter web exec vitest run e2e/domain/a/flow.test.ts',
		'pnpm --filter web exec vitest run src/A.ts',
		'pnpm --filter exec vitest run a.test.ts',
		'npm test',
		HARNESS_BUILD,
		HARNESS_TEST,
	];
	for (const command of disallowed) {
		test(`should reject ${command}`, () => {
			assert.equal(isAllowedVerifyCommand(command), false);
		});
	}

	test('should allow harness:build and harness:check only in a harness section', () => {
		assert.equal(isAllowedVerifyCommand(HARNESS_BUILD, { harness: true }), true);
		assert.equal(isAllowedVerifyCommand(HARNESS_CHECK, { harness: true }), true);
		assert.equal(isAllowedVerifyCommand(HARNESS_CHECK), false);
	});

	test('should allow harness:test only on a harness test-writer task', () => {
		assert.equal(isAllowedVerifyCommand(HARNESS_TEST, { harness: true, testWriter: true }), true);
		assert.equal(isAllowedVerifyCommand(HARNESS_TEST, { harness: true }), false);
		assert.equal(isAllowedVerifyCommand(HARNESS_TEST, { testWriter: true }), false);
	});
});

describe('checkSpecDelta', () => {
	test('should report nothing for a well-formed delta', () => {
		assert.deepEqual(checkSpecDelta(wellFormedSpec, 'specs/a/spec.md'), []);
	});

	test('should report the requirement header line when an ADDED requirement has no scenario', () => {
		const findings = checkSpecDelta('## ADDED Requirements\n\n### Requirement: A\nText.\n', 'specs/a/spec.md');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].artifact, 'specs/a/spec.md');
		assert.equal(findings[0].line, 3);
		assert.match(findings[0].message, /has no `#### Scenario:` block/);
	});

	test('should report a MODIFIED requirement without scenario but not REMOVED or RENAMED ones', () => {
		const text = [
			'## MODIFIED Requirements',
			'### Requirement: M',
			'Text.',
			'## REMOVED Requirements',
			'### Requirement: R',
			'**Reason**: x',
			'## RENAMED Requirements',
			'### Requirement: N',
			'',
		].join('\n');
		assert.deepEqual(lines(checkSpecDelta(text, 'a')), [2]);
	});

	test('should count a scenario only inside its own requirement', () => {
		const text = ['## ADDED Requirements', '### Requirement: A', 'Text.', '### Requirement: B', 'Text.', '#### Scenario: S', '- **WHEN** x', ''].join(
			'\n',
		);
		assert.deepEqual(lines(checkSpecDelta(text, 'a')), [2]);
	});

	test('should report the Open Item marker line inside requirement text', () => {
		const text = [
			'## ADDED Requirements',
			'### Requirement: A',
			'Text.',
			'> **Open Item 1** decide this',
			'#### Scenario: S',
			'- **WHEN** x',
			'',
		].join('\n');
		const findings = checkSpecDelta(text, 'specs/a/spec.md');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 4);
		assert.match(findings[0].message, /Open Item marker/);
	});

	test('should report a plain Open Item marker without bold', () => {
		const text = ['## ADDED Requirements', '### Requirement: A', '> Open Item 2: pick', '#### Scenario: S', '- **WHEN** x', ''].join('\n');
		assert.deepEqual(lines(checkSpecDelta(text, 'a')), [3]);
	});

	test('should ignore an Open Item marker outside a requirement', () => {
		assert.deepEqual(checkSpecDelta('# Spec\n> Open Item 1 here\n', 'a'), []);
	});

	test('should skip lines inside code fences', () => {
		const text = ['## ADDED Requirements', '### Requirement: A', '```', '> Open Item 1', '```', '#### Scenario: S', '- **WHEN** x', ''].join('\n');
		assert.deepEqual(checkSpecDelta(text, 'a'), []);
	});
});

describe('formatFinding', () => {
	test('should format a finding as artifact:line message', () => {
		assert.equal(formatFinding({ artifact: 'tasks.md', line: 7, message: 'boom' }), 'tasks.md:7 boom');
	});
});

describe('checkChange and main', () => {
	let root;

	function writeChange(name, { tasks, specs = {}, created }) {
		const changeDir = join(root, 'openspec', 'changes', name);
		mkdirSync(changeDir, { recursive: true });
		if (tasks !== undefined) writeFileSync(join(changeDir, 'tasks.md'), tasks);
		if (created !== undefined) writeFileSync(join(changeDir, '.openspec.yaml'), `schema: spec-driven\ncreated: ${created}\n`);
		for (const [capability, content] of Object.entries(specs)) {
			mkdirSync(join(changeDir, 'specs', capability), { recursive: true });
			writeFileSync(join(changeDir, 'specs', capability, 'spec.md'), content);
		}
		return changeDir;
	}

	function captureMain(argv) {
		const stdout = [];
		const stderr = [];
		const originalOut = process.stdout.write;
		const originalErr = process.stderr.write;
		process.stdout.write = (chunk) => {
			stdout.push(String(chunk));
			return true;
		};
		process.stderr.write = (chunk) => {
			stderr.push(String(chunk));
			return true;
		};
		try {
			const code = main(argv, root);
			return { code, stdout: stdout.join(''), stderr: stderr.join('') };
		} finally {
			process.stdout.write = originalOut;
			process.stderr.write = originalErr;
		}
	}

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), 'openspec-check-'));
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test('should exit 0 with no output for a well-formed change', () => {
		writeChange('good', { tasks: wellFormedTasks, specs: { alpha: wellFormedSpec } });
		assert.deepEqual(captureMain(['good']), { code: 0, stdout: '', stderr: '' });
	});

	test('should exit 1 and print artifact:line for out-of-order sections', () => {
		writeChange('order', { tasks: '## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n', created: BEFORE_ANY_CUT_OFF });
		const { code, stdout } = captureMain(['order']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:5 Backend section after Web/);
	});

	test('should exit 1 for a production task after a test-writer task', () => {
		writeChange('late', { tasks: '## 1. Backend\n\n- [ ] 1.1 (test-writer) Tests\n- [ ] 1.2 Use case\n', created: BEFORE_ANY_CUT_OFF });
		const { code, stdout } = captureMain(['late']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:4 production task after a \(test-writer\) task/);
	});

	test('should exit 1 for a Verification group', () => {
		writeChange('verification', { tasks: '## 1. Backend\n\n- [ ] 1.1 Use case\n\n## 2. Verification\n', created: BEFORE_ANY_CUT_OFF });
		const { code, stdout } = captureMain(['verification']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:5 /);
	});

	test('should exit 1 for a disallowed Verify with command', () => {
		writeChange('verify', {
			tasks: '## 1. Backend\n\n- [ ] 1.1 Use case. Verify with: `pnpm test:backend:integration`\n',
			created: BEFORE_ANY_CUT_OFF,
		});
		const { code, stdout } = captureMain(['verify']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:3 disallowed Verify with command `pnpm test:backend:integration`/);
	});

	test('should exit 1 and anchor on the spec delta path for an Open Item marker', () => {
		const spec = ['## ADDED Requirements', '### Requirement: A', 'Text.', '> **Open Item 1** pick', '#### Scenario: S', '- **WHEN** x', ''].join(
			'\n',
		);
		writeChange('marker', { tasks: wellFormedTasks, specs: { alpha: spec } });
		const { code, stdout } = captureMain(['marker']);
		assert.equal(code, 1);
		assert.match(stdout, /^specs\/alpha\/spec\.md:4 Open Item marker/);
	});

	test('should exit 1 for a requirement without a scenario', () => {
		writeChange('noscenario', { tasks: wellFormedTasks, specs: { alpha: '## ADDED Requirements\n\n### Requirement: A\nText.\n' } });
		const { code, stdout } = captureMain(['noscenario']);
		assert.equal(code, 1);
		assert.match(stdout, /^specs\/alpha\/spec\.md:3 requirement has no `#### Scenario:` block/);
	});

	test('should pass harness sections and a harness test-writer task with harness commands', () => {
		const tasks = [
			'## 1. Harness: spec flow [FLUX-1]',
			'',
			'- [ ] 1.1 Rewrite the skill. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
			'- [ ] 1.2 (test-writer) Add tests. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`',
			'',
		].join('\n');
		writeChange('harness', { tasks });
		assert.deepEqual(captureMain(['harness']), { code: 0, stdout: '', stderr: '' });
	});

	test('should pass an unknown well-formed section name', () => {
		writeChange('hub', { tasks: '## 1. Backend\n- [ ] 1.1 A\n## 2. Integrations hub [FLUX-2570]\n- [ ] 2.1 B\n## 3. Infrastructure\n- [ ] 3.1 C\n' });
		assert.equal(captureMain(['hub']).code, 0);
	});

	test('should report a missing tasks.md', () => {
		const changeDir = writeChange('empty', {});
		assert.deepEqual(checkChange(changeDir), [{ artifact: 'tasks.md', line: 1, message: 'tasks.md is missing' }]);
	});

	test('should list spec deltas of several capabilities in sorted order', () => {
		const bad = '## ADDED Requirements\n\n### Requirement: A\nText.\n';
		const changeDir = writeChange('many', { tasks: wellFormedTasks, specs: { zeta: bad, alpha: bad } });
		assert.deepEqual(
			checkChange(changeDir).map(({ artifact }) => artifact),
			['specs/alpha/spec.md', 'specs/zeta/spec.md'],
		);
	});

	test('should return 2 when no change name is given', () => {
		const { code, stderr } = captureMain([]);
		assert.equal(code, 2);
		assert.match(stderr, /usage/);
	});

	test('should return 2 when the change folder is missing', () => {
		const { code, stderr } = captureMain(['nope']);
		assert.equal(code, 2);
		assert.match(stderr, /openspec\/changes\/nope\/ does not exist/);
	});

	test('should find nothing on a harness change that cites the test-writer marker and spans in prose', () => {
		const tasks = [
			'## 1. Harness: explore and propose',
			'',
			'- [x] 1.1 Rewrite `.agents/skills/openspec-explore/SKILL.md` for size tiers. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) build` (fails if a registered skill has no `SKILL.md`) then `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
			'',
			'## 2. Harness: proposal audit and reviewer',
			'',
			'- [x] 2.1 Create the script; production tasks after a `(test-writer)` task are reported. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) check`',
			'- [x] 2.2 Rewrite the audit skill',
			'- [x] 2.3 (test-writer) Create the script tests. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`',
			'',
			'## 3. Harness: qa-report routine',
			'',
			'- [x] 3.1 Mirror the flow in the routines',
			'- [x] 3.2 (test-writer) Update the rule tests. Verify with: `pnpm dlx github:example/agent-factory#$(cat .agent-factory/version) test`',
			'',
		].join('\n');
		const spec = [
			'## ADDED Requirements',
			'',
			'### Requirement: Deterministic proposal check script',
			'The system SHALL provide a checker.',
			'',
			'#### Scenario: A well-formed change exits 0',
			'- **WHEN** the checker runs',
			'- **THEN** it exits 0',
			'',
			'## MODIFIED Requirements',
			'',
			'### Requirement: Reviewer PROPOSAL mode inputs and exemptions',
			'The reviewer SHALL ignore a previous block.',
			'',
			'#### Scenario: Proposal delta re-review needs no test results',
			'- **WHEN** a delta is re-reviewed',
			'- **THEN** no test results are required',
			'',
		].join('\n');
		const changeDir = writeChange('fixture-real', { tasks, specs: { 'proposal-review': spec } });
		assert.deepEqual(checkChange(changeDir).map(formatFinding), []);
	});

	test('should report an environment-named section when the change .openspec.yaml is created on the cut-off date', () => {
		const changeDir = writeChange('group-shape', { tasks: '## 1. Backend\n\n- [ ] 1.1 Add the use case\n', created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(checkChange(changeDir, groupShapeBinding())), [1]);
	});

	test('should report no finding for environment sections when the change .openspec.yaml is created before the cut-off', () => {
		const changeDir = writeChange('legacy-shape', { tasks: legacyEnvironmentTasks, created: DAY_BEFORE_CUT_OFF });
		assert.deepEqual(checkChange(changeDir, groupShapeBinding()), []);
	});

	test('should read a quoted created date from .openspec.yaml', () => {
		const groupShape = writeChange('quoted-group', { tasks: '## 1. Backend\n\n- [ ] 1.1 Add the use case\n', created: `'${GROUP_SHAPE_SINCE}'` });
		const legacyShape = writeChange('quoted-legacy', { tasks: '## 1. Backend\n\n- [ ] 1.1 Add the use case\n', created: `"${DAY_BEFORE_CUT_OFF}"` });
		assert.deepEqual([lines(checkChange(groupShape, groupShapeBinding())), checkChange(legacyShape, groupShapeBinding())], [[1], []]);
	});

	test('should check an untagged change with no .openspec.yaml in the group shape', () => {
		const changeDir = writeChange('no-metadata', { tasks: '## 1. Backend\n\n- [ ] 1.1 Add the use case\n' });
		assert.deepEqual(lines(checkChange(changeDir, groupShapeBinding())), [1]);
	});

	test('should exit 1 from main for an environment-named section of a change created on the cut-off date of the repository binding', () => {
		writeChange('main-group', { tasks: '## 1. Backend\n\n- [ ] 1.1 Add the use case\n', created: GROUP_SHAPE_SINCE });
		const { code, stdout } = captureMain(['main-group']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:1 /);
	});

	test('should report a file shared by two sections of a change created on the cut-off date', () => {
		const changeDir = writeChange('shared-file', { tasks: sharedFileTasks, created: GROUP_SHAPE_SINCE });
		assert.deepEqual(lines(checkChange(changeDir, groupShapeBinding())), [7]);
	});
});
