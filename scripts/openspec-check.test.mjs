import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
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

const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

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
			outcome(() => rankGroups(environmentRanksFromBinding(loadProjectBinding(REPOSITORY_ROOT)))),
			{ value: [['Shared'], ['Backend'], ['Mobile', 'Web']] },
		);
	});

	test('should state the current order hint from the repository binding', () => {
		assert.deepEqual(
			outcome(() => orderHintFromBinding(loadProjectBinding(REPOSITORY_ROOT))),
			{ value: 'sections go Shared → Backend → Web / Mobile' },
		);
	});

	test('should rank a new binding environment after Web and Mobile when its tasks rank is the highest', () => {
		assert.deepEqual(
			outcome(() => rankGroups(environmentRanksFromBinding(bindingWithIntegrations(loadProjectBinding(REPOSITORY_ROOT))))),
			{ value: [['Shared'], ['Backend'], ['Mobile', 'Web'], ['Integrations']] },
		);
	});

	test('should name a new binding environment in the order hint', () => {
		assert.deepEqual(
			outcome(() => orderHintFromBinding(bindingWithIntegrations(loadProjectBinding(REPOSITORY_ROOT)))),
			{ value: 'sections go Shared → Backend → Web / Mobile → Integrations' },
		);
	});

	test('should order the sections by the binding of its own repository when the command runs from a directory with no binding', () => {
		const root = mkdtempSync(join(tmpdir(), 'openspec-check-cli-'));
		try {
			const changeDir = join(root, 'openspec', 'changes', 'order');
			mkdirSync(changeDir, { recursive: true });
			writeFileSync(join(changeDir, 'tasks.md'), '## 1. Mobile\n\n- [ ] 1.1 Screen\n\n## 2. Shared\n\n- [ ] 2.1 Schema\n');
			const result = spawnSync(process.execPath, [join(REPOSITORY_ROOT, 'scripts', 'harness', 'openspec-check.mjs'), 'order'], {
				cwd: root,
				encoding: 'utf8',
			});
			assert.deepEqual(
				{ status: result.status, binding: existsSync(join(root, 'harness', 'project.yaml')), stdout: result.stdout, stderr: result.stderr },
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
const MOBILE_THEN_SHARED = '## 1. Mobile\n\n- [ ] 1.1 Screen\n\n## 2. Shared\n\n- [ ] 2.1 Schema\n';
const SHARED_THEN_MOBILE = '## 1. Shared\n\n- [ ] 1.1 Schema\n\n## 2. Mobile\n\n- [ ] 2.1 Screen\n';

function reverseRanks(binding) {
	for (const environment of binding.environments) {
		assert.ok(Object.hasOwn(REVERSED_RANKS, environment.id), `the binding has an environment ${environment.id} this fixture does not rank`);
		environment.tasks_rank = REVERSED_RANKS[environment.id];
	}
	return binding;
}

function repositoryBinding() {
	return parseYaml(readFileSync(join(REPOSITORY_ROOT, BINDING_FILE), 'utf8'));
}

function harnessScriptsCopy({ installed, binding = repositoryBinding() }) {
	const root = mkdtempSync(join(tmpdir(), 'openspec-check-copy-'));
	cpSync(join(REPOSITORY_ROOT, 'scripts', 'harness'), join(root, 'scripts', 'harness'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, BINDING_FILE), stringifyYaml(binding, { lineWidth: 0 }));
	if (installed) symlinkSync(join(REPOSITORY_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return root;
}

function withoutGlobalModules() {
	const env = { ...process.env };
	delete env.NODE_PATH;
	return env;
}

function runCheckCopy(root, change, tasks) {
	const changeDir = join(root, 'openspec', 'changes', change);
	mkdirSync(changeDir, { recursive: true });
	writeFileSync(join(changeDir, 'tasks.md'), tasks);
	const result = spawnSync(process.execPath, [join(root, 'scripts', 'harness', 'openspec-check.mjs'), change], {
		cwd: root,
		env: withoutGlobalModules(),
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
});

describe('section order from a binding whose order differs from the repository one', () => {
	test('should accept Mobile before Shared when the binding ranks Mobile first', () => {
		assert.deepEqual(checkTasks(MOBILE_THEN_SHARED, 'tasks.md', reverseRanks(repositoryBinding())), []);
	});

	test('should report Mobile after Shared with the binding order hint when the binding ranks Mobile first', () => {
		assert.deepEqual(checkTasks(SHARED_THEN_MOBILE, 'tasks.md', reverseRanks(repositoryBinding())), [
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

describe('checkTasks', () => {
	test('should report nothing when tasks.md follows the single shape', () => {
		assert.deepEqual(checkTasks(wellFormedTasks), []);
	});

	test('should report the Backend header line when Backend follows Web', () => {
		const findings = checkTasks('## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 5);
		assert.match(findings[0].message, /Backend section after Web/);
	});

	test('should report Shared after Backend and accept Web next to Mobile in either order', () => {
		assert.deepEqual(lines(checkTasks('## 1. Backend\n## 2. Shared\n')), [2]);
		assert.deepEqual(checkTasks('## 1. Web\n## 2. Mobile\n## 3. Web\n'), []);
		assert.deepEqual(checkTasks('## 1. Mobile\n## 2. Web\n'), []);
	});

	test('should accept two sections of the same environment', () => {
		assert.deepEqual(checkTasks('## 1. Backend\n## 2. Backend\n'), []);
	});

	test('should report the production task line when it follows a test-writer task', () => {
		const findings = checkTasks('## 1. Backend\n\n- [ ] 1.1 Use case\n- [ ] 1.2 (test-writer) Tests\n- [ ] 1.3 Another use case\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 5);
		assert.match(findings[0].message, /production task after a \(test-writer\) task/);
	});

	test('should reset the test-writer state at the next section', () => {
		assert.deepEqual(checkTasks('## 1. Backend\n- [ ] 1.1 (test-writer) Tests\n## 2. Web\n- [ ] 2.1 Page\n'), []);
	});

	test('should report a Verification section header line', () => {
		const findings = checkTasks('## 1. Backend\n\n- [ ] 1.1 Use case\n\n## 2. Verification\n\n- [ ] 2.1 Run everything\n');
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
		const findings = checkTasks('## 1. Backend\n\n- [ ] 1.1 Use case. Verify with: `pnpm test:backend:integration`\n');
		assert.equal(findings.length, 1);
		assert.equal(findings[0].line, 3);
		assert.match(findings[0].message, /disallowed Verify with command `pnpm test:backend:integration`/);
	});

	test('should report every disallowed command named after the last Verify with', () => {
		const findings = checkTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm --filter backend ts-check` then `pnpm test`\n');
		assert.equal(findings.length, 1);
		assert.match(findings[0].message, /`pnpm test`/);
	});

	test('should ignore a prose Verify with mention before the real one', () => {
		const text = [
			'## 1. Backend',
			'- [ ] 1.1 Use case. A "Verify with" line is optional, so do not write Verify with `pnpm test` here. Verify with: `pnpm --filter backend ts-check`',
		].join('\n');
		assert.deepEqual(checkTasks(text), []);
	});

	test('should ignore backtick spans in a line without a Verify with', () => {
		assert.deepEqual(checkTasks('## 1. Backend\n- [ ] 1.1 Edit `src/a.ts` and `pnpm test`\n'), []);
	});

	test('should accept Verify with without a colon', () => {
		assert.deepEqual(checkTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with `pnpm --filter backend ts-check`\n'), []);
	});

	test('should accept harness commands in a Harness section and a harness test-writer task with harness:test', () => {
		const text = [
			'## 1. Harness: proposal audit [FLUX-5]',
			'',
			'- [ ] 1.1 Rewrite the skill. Verify with: `pnpm harness:build` then `pnpm harness:check`',
			'- [ ] 1.2 (test-writer) Add the script tests. Verify with: `pnpm harness:test`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(text), []);
	});

	test('should accept a Harness section with production tasks only when its change is prose with no (test-writer) task', () => {
		const text = [
			'## 1. Harness: reviewer wording [FLUX-6]',
			'',
			'- [ ] 1.1 Reword the reviewer role. Verify with: `pnpm harness:build` then `pnpm harness:check`',
			'- [ ] 1.2 Reword the leader step. Verify with: `pnpm harness:build`',
			'',
		].join('\n');
		assert.deepEqual(checkTasks(text), []);
	});

	test('should report harness:test on a harness production task', () => {
		const findings = checkTasks('## 1. Harness: area\n- [ ] 1.1 Rewrite. Verify with: `pnpm harness:test`\n');
		assert.deepEqual(lines(findings), [2]);
	});

	test('should report harness commands outside a Harness section', () => {
		const findings = checkTasks('## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm harness:build`\n');
		assert.deepEqual(lines(findings), [2]);
	});

	test('should skip lines inside code fences', () => {
		const text = ['## 1. Backend', '```', '## 2. Verification', '- [ ] 2.1 Run. Verify with: `pnpm test`', '```', '- [ ] 1.1 Use case', ''].join(
			'\n',
		);
		assert.deepEqual(checkTasks(text), []);
	});

	test('should anchor findings on the given artifact name', () => {
		const [finding] = checkTasks('## Notes\n', 'custom.md');
		assert.equal(finding.artifact, 'custom.md');
	});

	test('should never print a code path in a message', () => {
		const [finding] = checkTasks(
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
			const findings = checkTasks(`## 1. Backend\n${header}\n`);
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
			'## 1. Harness: area\n- [ ] 1.1 Rewrite. Verify with: `pnpm harness:build` (fails if a registered skill has no `SKILL.md`) then `pnpm harness:check`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should still report a command-like span after a prose span', () => {
		const text = '## 1. Backend\n- [ ] 1.1 Edit. Verify with: `src/a.ts` then `pnpm test`\n';
		assert.deepEqual(lines(checkTasks(text)), [2]);
	});

	test('should read a trailing test-writer marker as a test-writer task', () => {
		const text = '## 1. Harness: area\n- [ ] 1.1 Rewrite\n- [ ] 1.2 Add the script tests (test-writer). Verify with: `pnpm harness:test`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should read the bold test-writer marker as a test-writer task', () => {
		const text = '## 1. Harness: area\n- [ ] 1.1 Rewrite\n- [ ] 1.2 **(test-writer)** Add tests. Verify with: `pnpm harness:test`\n';
		assert.deepEqual(checkTasks(text), []);
	});

	test('should not read a marker only inside backticks as a test-writer task', () => {
		assert.deepEqual(
			lines(checkTasks('## 1. Harness: area\n- [ ] 1.1 Add tests with a `(test-writer)` marker. Verify with: `pnpm harness:test`\n')),
			[2],
		);
		assert.deepEqual(checkTasks('## 1. Backend\n- [ ] 1.1 Mention the `(test-writer)` marker\n- [ ] 1.2 Use case\n'), []);
	});

	test('should report a production task after a bold test-writer task', () => {
		const findings = checkTasks('## 1. Backend\n- [ ] 1.1 **(test-writer) Tests**\n- [ ] 1.2 Use case\n');
		assert.deepEqual(lines(findings), [3]);
		assert.match(findings[0].message, /production task after a \(test-writer\) task/);
	});

	test('should end a disallowed command finding with the reason and never print a slash', () => {
		const [finding] = checkTasks(
			'## 1. Backend\n- [ ] 1.1 Use case. Verify with: `pnpm --filter backend exec vitest run tests/integration/a/a.integration.test.ts`\n',
		);
		assert.match(finding.message, /^disallowed Verify with command `[^`]+`: not a unit test file$/);
		assert.doesNotMatch(finding.message, /\//);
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
		['pnpm --filter backend exec vitest run --coverage tests/application/a/A.test.ts', {}, 'flag not allowed'],
		['pnpm --filter backend exec vitest run --project=storybook src/A.test.tsx', {}, 'not a unit project'],
		['pnpm --filter backend exec vitest run --project storybook src/A.test.tsx', {}, 'not a unit project'],
		['pnpm --filter backend exec vitest run', {}, 'no test file'],
		['pnpm --filter backend exec vitest run --project=unit-fast', {}, 'no test file'],
		['pnpm --filter backend exec vitest run src/A.ts', {}, 'not a unit test file'],
		['pnpm --filter backend exec vitest run tests/integration/a/a.integration.test.ts', {}, 'not a unit test file'],
		['pnpm harness:build', {}, 'harness command outside a Harness section'],
		['pnpm harness:test', { testWriter: true }, 'harness command outside a Harness section'],
		['pnpm harness:test', { harness: true }, 'only a harness (test-writer) task may name it'],
	];
	for (const [command, options, reason] of rejections) {
		test(`should return "${reason}" for ${command} ${JSON.stringify(options)}`, () => {
			assert.equal(verifyCommandRejection(command, options), reason);
		});
	}

	const accepted = [
		['pnpm --filter backend ts-check', {}],
		['pnpm --filter backend exec vitest run --project=unit-fast tests/application/a/CreateA.test.ts', {}],
		['pnpm harness:build', { harness: true }],
		['pnpm harness:check', { harness: true }],
		['pnpm harness:test', { harness: true, testWriter: true }],
	];
	for (const [command, options] of accepted) {
		test(`should return null for ${command} ${JSON.stringify(options)}`, () => {
			assert.equal(verifyCommandRejection(command, options), null);
		});
	}

	test('should default to no options', () => {
		assert.equal(verifyCommandRejection('pnpm --filter web ts-check'), null);
		assert.equal(verifyCommandRejection('pnpm harness:check'), 'harness command outside a Harness section');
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
		'pnpm harness:build',
		'pnpm harness:test',
	];
	for (const command of disallowed) {
		test(`should reject ${command}`, () => {
			assert.equal(isAllowedVerifyCommand(command), false);
		});
	}

	test('should allow harness:build and harness:check only in a harness section', () => {
		assert.equal(isAllowedVerifyCommand('pnpm harness:build', { harness: true }), true);
		assert.equal(isAllowedVerifyCommand('pnpm harness:check', { harness: true }), true);
		assert.equal(isAllowedVerifyCommand('pnpm harness:check'), false);
	});

	test('should allow harness:test only on a harness test-writer task', () => {
		assert.equal(isAllowedVerifyCommand('pnpm harness:test', { harness: true, testWriter: true }), true);
		assert.equal(isAllowedVerifyCommand('pnpm harness:test', { harness: true }), false);
		assert.equal(isAllowedVerifyCommand('pnpm harness:test', { testWriter: true }), false);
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

	function writeChange(name, { tasks, specs = {} }) {
		const changeDir = join(root, 'openspec', 'changes', name);
		mkdirSync(changeDir, { recursive: true });
		if (tasks !== undefined) writeFileSync(join(changeDir, 'tasks.md'), tasks);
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
		writeChange('order', { tasks: '## 1. Web\n\n- [ ] 1.1 Page\n\n## 2. Backend\n\n- [ ] 2.1 Use case\n' });
		const { code, stdout } = captureMain(['order']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:5 Backend section after Web/);
	});

	test('should exit 1 for a production task after a test-writer task', () => {
		writeChange('late', { tasks: '## 1. Backend\n\n- [ ] 1.1 (test-writer) Tests\n- [ ] 1.2 Use case\n' });
		const { code, stdout } = captureMain(['late']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:4 production task after a \(test-writer\) task/);
	});

	test('should exit 1 for a Verification group', () => {
		writeChange('verification', { tasks: '## 1. Backend\n\n- [ ] 1.1 Use case\n\n## 2. Verification\n' });
		const { code, stdout } = captureMain(['verification']);
		assert.equal(code, 1);
		assert.match(stdout, /^tasks\.md:5 /);
	});

	test('should exit 1 for a disallowed Verify with command', () => {
		writeChange('verify', { tasks: '## 1. Backend\n\n- [ ] 1.1 Use case. Verify with: `pnpm test:backend:integration`\n' });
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
			'- [ ] 1.1 Rewrite the skill. Verify with: `pnpm harness:build` then `pnpm harness:check`',
			'- [ ] 1.2 (test-writer) Add tests. Verify with: `pnpm harness:test`',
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
			'- [x] 1.1 Rewrite `.agents/skills/openspec-explore/SKILL.md` for size tiers. Verify with: `pnpm harness:build` (fails if a registered skill has no `SKILL.md`) then `pnpm harness:check`',
			'',
			'## 2. Harness: proposal audit and reviewer',
			'',
			'- [x] 2.1 Create the script; production tasks after a `(test-writer)` task are reported. Verify with: `pnpm harness:check`',
			'- [x] 2.2 Rewrite the audit skill',
			'- [x] 2.3 (test-writer) Create the script tests. Verify with: `pnpm harness:test`',
			'',
			'## 3. Harness: qa-report routine',
			'',
			'- [x] 3.1 Mirror the flow in the routines',
			'- [x] 3.2 (test-writer) Update the rule tests. Verify with: `pnpm harness:test`',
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
});
