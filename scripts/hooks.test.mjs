import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
	appendFileSync,
	chmodSync,
	copyFileSync,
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
	watch,
	writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { projectRoot, repositoryRoot } from '../hooks/lib/project-root.mjs';
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { allowedFormsMessage, decideScopedRun, loadAgentFactoryBinding } from '../hooks/lib/scoped-runs.mjs';
import {
	buildAgentFactoryBinding,
	buildClaudeManifest,
	buildCodexManifest,
	buildManifest,
	PROCESS_SKILLS,
	PROJECT_BLOCK_RENDERERS,
} from './build.mjs';
import { bundleEntryPoints } from './bundle.mjs';
import { createProjectWithoutCore, FIXTURE_DIR, PACKAGE_DIR } from './fixture-project.mjs';
import { loadProjectBinding, loadRepositoryBinding, renderProjectBlocks, renderProjectTokens } from './project-binding.mjs';

let bundledRunState;
function bundledRunStatePath() {
	if (bundledRunState === undefined) {
		const outDir = mkdtempSync(join(tmpdir(), 'run-state-bundle-'));
		bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir });
		bundledRunState = join(outDir, 'run-state.mjs');
	}
	return bundledRunState;
}

const SANDBOX_ENVIRONMENT_OVERLAY = {
	backend: { paths: ['apps/backend/'], unit_projects: ['unit-fast', 'unit-isolated'] },
	integrations: { paths: ['apps/integrations/'], unit_projects: ['unit'] },
	web: { paths: ['apps/web/'], unit_projects: ['unit'] },
	storefront: { paths: ['apps/storefront/'], unit_projects: [] },
	mobile: { paths: ['apps/mobile/'], unit_projects: [] },
	shared: { paths: ['packages/shared/', 'packages/ui/'], unit_projects: [] },
};
const SANDBOX_BUILD_PREREQUISITE = 'pnpm --filter @packages/shared --filter @packages/integration-contract --filter @packages/ui build';
const SANDBOX_TEST_KINDS = [
	{
		id: 'backend-integration',
		environment: 'backend',
		files: ['apps/backend/tests/integration/**/*.integration.test.ts'],
		skill: 'api-handlers',
		run: 'pnpm --filter backend exec vitest run --config vitest.config.integration.mts --retry=0 <file>…',
		dir: 'apps/backend',
		captures: false,
		in_session: false,
	},
	{
		id: 'integrations-integration',
		environment: 'integrations',
		files: ['apps/integrations/tests/integration/**/*.integration.test.ts'],
		skill: 'api-handlers',
		before: ['pnpm --filter integrations prisma:generate'],
		run: 'pnpm --filter integrations exec vitest run --config vitest.config.integration.mts --retry=0 <file>…',
		captures: false,
		in_session: false,
	},
	{
		id: 'web-e2e',
		environment: 'web',
		files: ['apps/web/e2e/**/*.integration.test.ts'],
		skill: 'web-views',
		before: [SANDBOX_BUILD_PREREQUISITE],
		checks: ['pnpm lint:e2e-stability --files <files>'],
		run: 'pnpm --filter web exec playwright test --retries=0 <file>…',
		captures: false,
		in_session: false,
	},
	{
		id: 'web-evidence',
		environment: 'web',
		files: ['apps/web/e2e/**/*.evidence.test.ts'],
		skill: 'web-views',
		before: [SANDBOX_BUILD_PREREQUISITE],
		checks: [
			'pnpm lint:e2e-stability --files <files>',
			'node scripts/ci/check-ui-evidence-coverage.mjs --spec-root apps/web/e2e --evidence-dir apps/web/ui-evidence --specs "<files>"',
		],
		run: "pnpm --filter web e2e:evidence [--retries=0] <file>… [-g '<title>']",
		dir: 'apps/web',
		captures: true,
		in_session: true,
	},
	{
		id: 'mobile-e2e',
		environment: 'mobile',
		files: ['apps/mobile/e2e/**/*.integration.test.ts'],
		skill: 'web-views',
		before: [SANDBOX_BUILD_PREREQUISITE],
		checks: ['pnpm lint:e2e-stability --files <files>'],
		run: 'pnpm --filter mobile exec playwright test --retries=0 <file>…',
		captures: false,
		in_session: false,
	},
	{
		id: 'mobile-evidence',
		environment: 'mobile',
		files: ['apps/mobile/e2e/**/*.evidence.test.ts'],
		skill: 'web-views',
		before: [SANDBOX_BUILD_PREREQUISITE],
		checks: [
			'pnpm lint:e2e-stability --files <files>',
			'node scripts/ci/check-ui-evidence-coverage.mjs --spec-root apps/mobile/e2e --evidence-dir apps/mobile/ui-evidence --specs "<files>"',
		],
		run: "pnpm --filter mobile e2e:evidence [--retries=0] <file>… [-g '<title>']",
		dir: 'apps/mobile',
		captures: true,
		in_session: true,
	},
];
const SANDBOX_TESTS_OVERLAY = {
	unit: {
		files: [
			'apps/backend/tests/{domain,application,infrastructure}/**',
			'apps/web/**/*.test.{ts,tsx}',
			'apps/mobile/**/*.test.{ts,tsx}',
			'packages/shared/tests/**',
			'apps/integrations/tests/unit/**',
			'packages/integration-contract/tests/**',
		],
		run_file: 'pnpm --filter <pkg> exec vitest run [--project=<unit project>] <file>',
	},
	support: [
		'packages/shared/tests/**',
		'packages/integration-contract/tests/**',
		'apps/backend/tests/**',
		'apps/integrations/tests/**',
		'apps/web/e2e/**',
		'apps/web/e2e/setup/**',
		'apps/web/src/test-utils/**',
		'apps/web/src/i18n/test/**',
		'apps/web/vitest.setup.ts',
		'apps/mobile/e2e/**',
		'apps/mobile/e2e/setup/**',
		'apps/mobile/tests/**',
		'apps/mobile/vitest.setup.ts',
		'ui-evidence/**',
	],
	ui_evidence_dir: 'ui-evidence/',
	services_check: 'docker info',
	kinds: SANDBOX_TEST_KINDS,
};

function overlaySandboxBinding(root) {
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	for (const environment of binding.environments) {
		const overlay = SANDBOX_ENVIRONMENT_OVERLAY[environment.id];
		environment.paths = overlay.paths;
		environment.tests = { ...environment.tests, unit_projects: overlay.unit_projects };
	}
	binding.tests = {
		...binding.tests,
		...SANDBOX_TESTS_OVERLAY,
		verification: { ...binding.tests.verification, package_typecheck: 'pnpm --filter <pkg> ts-check' },
	};
	binding.code_roots = ['apps/', 'packages/', 'src/', 'tests/'];
	binding.hooks = { session_start: ['start-docker'] };
	mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
	writeFileSync(join(root, 'harness', 'hooks', 'start-docker.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
}

function createSandboxProject() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'hooks-project-')));
	cpSync(join(FIXTURE_DIR, 'harness'), join(root, 'harness'), { recursive: true });
	overlaySandboxBinding(root);
	cpSync(join(FIXTURE_DIR, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	cpSync(join(FIXTURE_DIR, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(FIXTURE_DIR, '.gitattributes'), join(root, '.gitattributes'));
	cpSync(PACKAGE_DIR, join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
	symlinkSync(join(PACKAGE_DIR, 'node_modules'), join(root, 'agent-factory', 'node_modules'), 'dir');
	spawnSync('git', ['init', '--quiet'], { cwd: root });
	const updated = spawnSync(process.execPath, [join(root, 'agent-factory', 'bin', 'agent-factory.mjs'), 'update', '--from', 'agent-factory'], {
		cwd: root,
		encoding: 'utf8',
	});
	if (updated.status !== 0) throw new Error(`sandbox project update failed: ${updated.stderr}`);
	const built = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'build.mjs')], { cwd: root, encoding: 'utf8' });
	if (built.status !== 0) throw new Error(`sandbox project build failed: ${built.stderr}`);
	return root;
}

const repoRoot = createSandboxProject();
const hooksDir = join(repoRoot, 'agent-factory', 'hooks');
const realRepoRoot = realpathSync(repoRoot);

const { createReceiver, RECEIVER_HOST, RECEIVER_PORT_VARIABLE } = await import(
	pathToFileURL(join(repoRoot, 'agent-factory', 'scripts', 'otel-receiver.mjs')).href
);

const hookSandbox = realpathSync(mkdtempSync(join(tmpdir(), 'hook-sandbox-')));
mkdirSync(join(hookSandbox, '.agent-runs'), { recursive: true });
process.env.CLAUDE_PROJECT_DIR = hookSandbox;
const generatedBindingPath = join(repoRoot, '.agent-factory', 'binding.json');
if (existsSync(generatedBindingPath)) {
	mkdirSync(join(hookSandbox, '.agent-factory'), { recursive: true });
	copyFileSync(generatedBindingPath, join(hookSandbox, '.agent-factory', 'binding.json'));
}

after(() => {
	rmSync(hookSandbox, { recursive: true, force: true });
	rmSync(repoRoot, { recursive: true, force: true });
});

function isInsideRepository(path) {
	const absolute = resolve(path);
	const real = existsSync(absolute) ? realpathSync(absolute) : absolute;
	return real === realRepoRoot || real.startsWith(`${realRepoRoot}${sep}`);
}

function assertDisposableProjectRoot(payload, env) {
	const projectDir = env.CLAUDE_PROJECT_DIR;
	if (typeof projectDir === 'string' && projectDir !== '') {
		if (isInsideRepository(projectDir)) {
			throw new Error(`runHook: CLAUDE_PROJECT_DIR must be a disposable directory outside the repository, got ${projectDir}`);
		}
		return;
	}
	const cwd = payload?.cwd;
	const isDisposableDirectory = typeof cwd === 'string' && cwd !== '' && existsSync(cwd) && statSync(cwd).isDirectory() && !isInsideRepository(cwd);
	if (!isDisposableDirectory) {
		throw new Error(
			`runHook: without CLAUDE_PROJECT_DIR the hook records under the git top-level of the payload cwd, so the payload needs a directory outside the repository as cwd, got ${JSON.stringify(cwd)}`,
		);
	}
}

function isRepositoryRootRun(hook, payload, env) {
	return env === undefined && hook === 'block-test-writes.sh' && typeof payload?.cwd === 'string' && isInsideRepository(payload.cwd);
}

function runHook(hook, payload, env) {
	const repositoryRun = isRepositoryRootRun(hook, payload, env);
	const effectiveEnv = repositoryRun ? { ...process.env, CLAUDE_PROJECT_DIR: realRepoRoot } : env;
	if (!repositoryRun) assertDisposableProjectRoot(payload, env ?? process.env);
	const [script, ...args] = hook.split(' ');
	const result = spawnSync('bash', [join(hooksDir, script), ...args], {
		input: JSON.stringify(payload),
		encoding: 'utf8',
		...(effectiveEnv ? { env: effectiveEnv } : {}),
	});
	return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function bash(command) {
	return { tool_input: { command } };
}

function patch(body) {
	return { tool_input: { patch: body } };
}

function patchHeader(path) {
	return `*** Begin Patch\n*** Add File: ${path}\n+content\n*** End Patch`;
}

function patchBody(path) {
	return patch(patchHeader(path));
}

const BLOCK = 2;
const ALLOW = 0;
const DEVELOPER_RUNS = 'block-unscoped-runs.sh developer';
const RETIRED_ROLE_RUNS = ['block-unscoped-runs.sh implementer', 'block-unscoped-runs.sh test-writer'];

function assertExit(hook, payload, expected, label) {
	const { code, stderr } = runHook(hook, payload);
	assert.equal(code, expected, `${hook}: ${label}`);
	if (expected === BLOCK) {
		assert.match(stderr, /^Blocked:/, `${hook}: ${label} is denied by the hook, not by a crash`);
	}
}

test('block-verification blocks every measured bypass', () => {
	const blocked = [
		['tsc', 'tsc'],
		['root ts-check', 'pnpm ts-check'],
		['pnpm test', 'pnpm test'],
		['pnpm --filter test', 'pnpm --filter web test'],
		['-F test bypass', 'pnpm -F web test'],
		['--filter= test bypass', 'pnpm --filter=web test'],
		['run test bypass', 'pnpm run test'],
		['npm run test', 'npm run test'],
		['test:unit script', 'pnpm --filter web test:unit'],
		['npx vitest', 'npx vitest run x'],
		['node_modules/.bin/vitest bypass', './node_modules/.bin/vitest run x'],
		['node_modules/.bin/tsc bypass', 'node_modules/.bin/tsc'],
		['node_modules/.bin/eslint bypass', 'node_modules/.bin/eslint src'],
		['bare vitest', 'vitest run x'],
		['bare jest', 'jest'],
		['biome check read-only', 'pnpm biome check apps/web'],
		['eslint', 'eslint .'],
		['e2e bypass', 'pnpm --filter web e2e e2e/x/'],
		['integration', 'pnpm test:backend:integration:debug tests/integration/x/'],
		['cd wrapper', 'cd apps/mobile && npm test'],
		['env prefix', 'CI=true pnpm test'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-verification.sh', bash(command), BLOCK, label);
	}
});

test('block-verification allows biome --write and ordinary commands', () => {
	const allowed = [
		['biome write', 'pnpm biome check --write apps/web'],
		['git status', 'git status'],
		['ls', 'ls'],
		['rg', 'rg -n foo apps/web/src'],
		['cat', 'cat apps/web/docs/conventions.md'],
		['grep', 'grep -rn foo apps/backend/src'],
		['package build', 'pnpm --filter @packages/shared build'],
		['empty', ''],
	];
	for (const [label, command] of allowed) {
		assertExit('block-verification.sh', bash(command), ALLOW, label);
	}
});

const OPERATOR_AFTER_TEST = [
	['test piped without space', 'pnpm test|tail -50'],
	['filtered test then semicolon', 'pnpm --filter backend test;echo x'],
	['test redirected without space', 'pnpm test>out.log'],
	['test chained without space', 'pnpm test&&echo x'],
];

const PACKAGE_SCRIPT_SPELLINGS = [
	['run ts-check', 'pnpm run ts-check'],
	['multi-filter ts-check', 'pnpm --filter backend --filter web ts-check'],
	['multi-filter test', 'pnpm --filter backend --filter web test'],
	['recursive short', 'pnpm -r test'],
	['recursive long', 'pnpm --recursive test'],
	['-C dir', 'pnpm -C apps/backend test'],
	['--dir', 'pnpm --dir apps/backend test'],
	['workspace root ts-check', 'pnpm -w ts-check'],
	['test alias t', 'pnpm --filter web t'],
	['playwright test', 'pnpm --filter web exec playwright test'],
	['npx playwright', 'npx playwright test'],
	['npm prefix test', 'npm --prefix apps/mobile test'],
	['bash -c wrapper', 'bash -c "pnpm test"'],
	['command substitution', 'echo $(pnpm test)'],
	['quote-split word', "p''npm test"],
	['chained biome write', 'pnpm biome check --write apps/web; pnpm test'],
];

test('block-verification blocks an operator directly after test (C2) and every package-script spelling (C3)', () => {
	for (const [label, command] of [...OPERATOR_AFTER_TEST, ...PACKAGE_SCRIPT_SPELLINGS]) {
		assertExit('block-verification.sh', bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs developer blocks an operator directly after test (C2) and every package-script spelling (C3)', () => {
	for (const [label, command] of [...OPERATOR_AFTER_TEST, ...PACKAGE_SCRIPT_SPELLINGS]) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs should block the implementer and the test-writer as role arguments like any unknown role', () => {
	for (const hook of [...RETIRED_ROLE_RUNS, 'block-unscoped-runs.sh nobody']) {
		assertExit(hook, bash('pnpm --filter web exec vitest run --project=unit src/a.test.ts'), BLOCK, `${hook} scoped unit run`);
		assertExit(hook, bash('git status'), BLOCK, `${hook} git status`);
	}
});

const VERIFICATION_HOOKS = ['block-verification.sh', DEVELOPER_RUNS];

const E2E_READS = [
	['rg for e2e', 'rg -n e2e apps/web'],
	['ls e2e directory', 'ls e2e'],
	['ls nested e2e directory', 'ls apps/web/e2e'],
	['cat an e2e file', 'cat apps/web/e2e/x.ts'],
	['grep for e2e', 'grep -rn e2e apps/web/package.json'],
];

const E2E_RUNS = [
	['filtered e2e with path', 'pnpm --filter web e2e e2e/domain/x/'],
	['npm run e2e', 'npm run e2e'],
	['-C dir e2e', 'pnpm -C apps/web e2e'],
	['root e2e script', 'pnpm e2e'],
	['e2e:ui script', 'pnpm --filter web e2e:ui'],
	['playwright test', 'pnpm --filter web exec playwright test'],
	['e2e evidence script without file', 'pnpm --filter web e2e:evidence'],
	['mobile e2e evidence script without file', 'pnpm --filter mobile e2e:evidence'],
];

const E2E_EVIDENCE_FILE_RUNS = [
	['e2e evidence script', 'pnpm --filter web e2e:evidence e2e/domain/catalog/consumables.evidence.test.ts'],
	['mobile e2e evidence script', 'pnpm --filter mobile e2e:evidence e2e/domain/assistance/list.evidence.test.ts'],
];

test('verification hooks allow e2e reads and block e2e runs (W4)', () => {
	for (const hook of VERIFICATION_HOOKS) {
		for (const [label, command] of E2E_READS) {
			assertExit(hook, bash(command), ALLOW, label);
		}
		for (const [label, command] of E2E_RUNS) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

test('verification block hook blocks evidence runs with a file', () => {
	for (const [label, command] of E2E_EVIDENCE_FILE_RUNS) {
		assertExit('block-verification.sh', bash(command), BLOCK, label);
	}
});

const YARN_WORKSPACE_RUNS = [
	['yarn workspace e2e', 'yarn workspace web e2e'],
	['yarn workspace run test', 'yarn workspace backend run test'],
	['yarn workspaces foreach test', 'yarn workspaces foreach -A run test'],
];

test('verification hooks block yarn workspace test/e2e runs', () => {
	for (const hook of VERIFICATION_HOOKS) {
		for (const [label, command] of YARN_WORKSPACE_RUNS) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

test('verification hooks exempt only a real biome --write command', () => {
	const allowed = [
		['pnpm biome write', 'pnpm biome check --write apps/web'],
		['npx biome write', 'npx biome check --write x'],
		['pnpm exec biome write', 'pnpm exec biome format --write x'],
		['bare biome write', 'biome check --write x'],
		['env-prefixed biome write', 'CI=1 pnpm biome check --write x'],
		['npx biome format write', 'npx biome format --write x'],
		['node_modules biome write', 'node_modules/.bin/biome check --write x'],
		['dot node_modules biome write', './node_modules/.bin/biome check --write x'],
	];
	const blocked = [
		['path-qualified other biome', '/tmp/biome --write vitest run x'],
		['workspace-relative other biome', 'apps/web/biome --write pnpm test'],
		['pnpm exec of another biome', 'pnpm exec apps/web/biome --write tsc'],
		['npx of another biome', 'npx /tmp/biome --write vitest run x'],
		['npx exec is not biome', 'npx exec biome format --write vitest run x'],
		['biome and --write as substrings', 'pnpm --filter web test --testNamePattern=biome --outputFile=r--write.json'],
		['--write not standalone', 'pnpm biome check --write=x apps/web'],
		['biome as an argument', 'pnpm --filter web test biome --write'],
		['read-only biome', 'npx biome check x'],
	];
	for (const hook of VERIFICATION_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, label);
		}
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

const ROUTE_GROUP_TEST = 'src/app/[locale]/(dashboard)/account/page.test.tsx';

const UNIT_RUN_HOOKS = [DEVELOPER_RUNS];

function assertBlockedOnUnitRunHooks(blocked) {
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
}

test('unit-run hooks block an unquoted bracket or parenthesis path the shell would glob', () => {
	assertBlockedOnUnitRunHooks([
		['unquoted whole bracket segment with unit selector', 'pnpm --filter web exec vitest run --project=unit src/app/[ie]/x.test.ts'],
		['unquoted whole bracket segment without selector', 'pnpm --filter web exec vitest run src/app/[ie]/x.test.ts'],
		['unquoted route-group unit file', `pnpm --filter web exec vitest run --project=unit ${ROUTE_GROUP_TEST}`],
		['unquoted route-group file without selector', `pnpm --filter web exec vitest run ${ROUTE_GROUP_TEST}`],
		['unquoted parenthesis segment', 'pnpm --filter web exec vitest run --project=unit src/app/(dashboard)/x.test.tsx'],
		['unquoted bracket path next to a quoted one', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' src/app/[ie]/x.test.ts`],
	]);
});

test('unit-run hooks block a substitution inside the quotes the shell expands', () => {
	assertBlockedOnUnitRunHooks([
		['command substitution inside double quotes', 'pnpm --filter web exec vitest run --project=unit "src/app/$(id)/page.test.tsx"'],
		['whole path as command substitution inside double quotes', 'pnpm --filter web exec vitest run --project=unit "$(echo src/a.test.ts)"'],
		['variable inside double quotes', 'pnpm --filter web exec vitest run --project=unit "src/app/$x/page.test.tsx"'],
		['braced variable inside double quotes', `pnpm --filter web exec vitest run --project=unit "src/app/\${x}/page.test.tsx"`],
		['backtick inside double quotes', 'pnpm --filter web exec vitest run --project=unit "src/app/`id`/page.test.tsx"'],
		['backtick inside single quotes', "pnpm --filter web exec vitest run --project=unit 'src/app/`id`/page.test.tsx'"],
		['double-quoted route-group path with substitution', 'pnpm --filter web exec vitest run "src/app/[locale]/(dashboard)/$(id)/page.test.tsx"'],
	]);
});

test('unit-run hooks block control operators and unscoped runs around a route-group path', () => {
	assertBlockedOnUnitRunHooks([
		['command substitution around route-group path', `pnpm --filter web exec vitest run --project=unit $(echo '${ROUTE_GROUP_TEST}')`],
		['command substitution inside quoted path', "pnpm --filter web exec vitest run --project=unit '$(id)/page.test.tsx'"],
		['semicolon after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}'; rm -rf x`],
		['semicolon after double-quoted route-group path', `pnpm --filter web exec vitest run --project=unit "${ROUTE_GROUP_TEST}"; pnpm test`],
		['and-chain after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' && pnpm test`],
		['and-chain after double-quoted route-group path', `pnpm --filter web exec vitest run --project=unit "${ROUTE_GROUP_TEST}" && pnpm test`],
		['or-chain after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' || pnpm test`],
		['pipe after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' | cat`],
		['redirect after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' > out.txt`],
		['background after route-group path', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}' &`],
		['backticks around route-group path', `pnpm --filter web exec vitest run --project=unit \`echo '${ROUTE_GROUP_TEST}'\``],
		['subshell with route-group path', 'pnpm --filter web exec vitest run --project=unit (pnpm test)'],
		['unscoped vitest run', 'pnpm --filter web exec vitest run'],
		['unscoped vitest run with --project=unit', 'pnpm --filter web exec vitest run --project=unit'],
		['unscoped vitest run with --project unit', 'pnpm --filter web exec vitest run --project unit'],
		['unscoped backend unit-fast run', 'pnpm --filter backend exec vitest run --project=unit-fast'],
	]);
});

test('block-unscoped-runs developer allows the scoped shapes', () => {
	const allowed = [
		['scoped vitest with path', 'pnpm --filter web exec vitest run src/a.test.ts'],
		['--project=unit', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['multiple paths', 'pnpm --filter web exec vitest run src/a.test.ts src/b.test.ts'],
		['--project=unit, tsx', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts src/b.test.tsx'],
		['shared unit test', 'pnpm --filter @packages/shared exec vitest run tests/domain/x.test.ts'],
		['backend unit test', 'pnpm --filter backend exec vitest run tests/domain/a.test.ts'],
		['single-package ts-check', 'pnpm --filter web ts-check'],
		['package build', 'pnpm --filter @packages/shared build'],
		['biome write', 'pnpm biome check --write apps/web'],
		['git status', 'git status'],
		['ls', 'ls'],
		['rg', 'rg -n foo apps/web/src'],
		['cat', 'cat apps/web/src/a.ts'],
		['grep', 'grep -rn foo apps/web/src'],
		['green run of a unit file', 'pnpm --filter web exec vitest run --project=unit src/features/x/X.test.tsx'],
		['single-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}'`],
		['double-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit "${ROUTE_GROUP_TEST}"`],
		['route-group file without selector', `pnpm --filter web exec vitest run '${ROUTE_GROUP_TEST}'`],
	];
	for (const [label, command] of allowed) {
		assertExit(DEVELOPER_RUNS, bash(command), ALLOW, label);
	}
});

test('block-unscoped-runs developer accepts a unit project selector in the equals spelling', () => {
	const allowed = [
		['backend --project=unit-fast', 'pnpm --filter backend exec vitest run --project=unit-fast tests/domain/a.test.ts'],
		['backend --project=unit-isolated', 'pnpm --filter backend exec vitest run --project=unit-isolated tests/domain/a.test.ts'],
	];
	const blocked = [
		['space-separated browser', 'pnpm --filter web exec vitest run --project browser src/a.test.ts'],
		['--project without a name', 'pnpm --filter web exec vitest run --project src/a.test.ts'],
		['--project= empty', 'pnpm --filter web exec vitest run --project= src/a.test.ts'],
		['unit selector without a file', 'pnpm --filter backend exec vitest run --project=unit-fast'],
		['unit selector with a directory', 'pnpm --filter backend exec vitest run --project unit-fast tests/domain'],
		['unit selector on an integration path', 'pnpm --filter backend exec vitest run --project=unit-fast tests/integration/a.test.ts'],
		['two selectors', 'pnpm --filter backend exec vitest run --project=unit-fast --project=unit-isolated tests/a.test.ts'],
		['unit-prefixed lookalike', 'pnpm --filter web exec vitest run --project=units src/a.test.ts'],
		['glob project name', 'pnpm --filter web exec vitest run --project=unit* src/a.test.ts'],
	];
	for (const [label, command] of allowed) {
		assertExit(DEVELOPER_RUNS, bash(command), ALLOW, label);
	}
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs developer blocks near-misses and CI-tier runs', () => {
	const blocked = [
		['vitest run without path', 'pnpm --filter web exec vitest run'],
		['vitest watch without run', 'pnpm --filter web exec vitest'],
		['root ts-check', 'pnpm ts-check'],
		['package test with args', 'pnpm --filter backend test -- foo'],
		['test:unit script', 'pnpm --filter web test:unit'],
		['integration suite', 'pnpm test:backend:integration:debug tests/integration/x/'],
		['e2e suite', 'pnpm --filter web e2e e2e/domain/x/'],
		['npm test via cd', 'cd apps/mobile && npm test'],
		['node_modules runner', './node_modules/.bin/vitest run x'],
		['chained with root ts-check', 'pnpm --filter web exec vitest run src/a.test.ts && pnpm ts-check'],
	];
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs developer allows nothing wider than the scoped shapes (C1)', () => {
	const blocked = [
		[
			'trailing --config to the integration suite',
			'pnpm --filter backend exec vitest run tests/integration/a.test.ts --config vitest.config.integration.mts',
		],
		['trailing --project=browser', 'pnpm --filter web exec vitest run src/a.test.ts --project=browser'],
		['--project other than unit', 'pnpm --filter web exec vitest run --project=browser src/a.test.ts'],
		['dot directory', 'pnpm --filter web exec vitest run .'],
		['source directory', 'pnpm --filter web exec vitest run src'],
		['non-test file', 'pnpm --filter web exec vitest run src/a.ts'],
		['parent traversal', 'pnpm --filter web exec vitest run ../backend/tests/a.test.ts'],
		['glob path', 'pnpm --filter web exec vitest run src/*.test.ts'],
		['quoted glob filter', "pnpm --filter '*' exec vitest run src/a.test.ts"],
		['ellipsis filter', 'pnpm --filter ... exec vitest run src/a.test.ts'],
		['dependents filter', 'pnpm --filter web... exec vitest run src/a.test.ts'],
		['brace filter', 'pnpm --filter {apps/web} exec vitest run src/a.test.ts'],
		['caret filter', 'pnpm --filter web^... ts-check'],
		['dot filter', 'pnpm --filter . ts-check'],
		['multi-filter vitest', 'pnpm --filter web --filter backend exec vitest run src/a.test.ts'],
		['background then package test', 'pnpm --filter web exec vitest run src/a.test.ts & pnpm test'],
		['newline then package test', 'pnpm --filter web exec vitest run src/a.test.ts\npnpm test'],
		['newline then ts-check', 'pnpm --filter web ts-check\npnpm ts-check'],
		['command substitution path', 'pnpm --filter web exec vitest run $(echo src/a.test.ts)'],
		['backtick path', 'pnpm --filter web exec vitest run `echo src/a.test.ts`'],
		['variable path', 'pnpm --filter web exec vitest run $FILES'],
		['redirected', 'pnpm --filter web exec vitest run src/a.test.ts > out.log'],
		['piped', 'pnpm --filter web exec vitest run src/a.test.ts | tail'],
		['env prefix', 'VITEST_MODE=x pnpm --filter web exec vitest run src/a.test.ts'],
		['cd prefix', 'cd apps/web && pnpm --filter web exec vitest run src/a.test.ts'],
		['ts-check with extra args', 'pnpm --filter web ts-check --watch'],
		['run ts-check with filter', 'pnpm --filter web run ts-check'],
		['unmatched quotes', `pnpm --filter web exec vitest run 'src/a.test.ts"`],
		['route-group file with trailing flag', `pnpm --filter web exec vitest run '${ROUTE_GROUP_TEST}' --watch`],
		['unscoped run with selector only', 'pnpm --filter web exec vitest run --project=unit'],
		['unscoped run on a quoted directory', "pnpm --filter web exec vitest run 'src/app'"],
		['quoted route-group path on playwright', `pnpm --filter web exec playwright test '${ROUTE_GROUP_TEST}'`],
		['quoted route-group path on biome', `pnpm biome check '${ROUTE_GROUP_TEST}'`],
	];
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs developer allows the scoped shapes plus the lint and format checks', () => {
	const allowed = [
		['unit file', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['backend unit project selector', 'pnpm --filter backend exec vitest run --project=unit-fast tests/domain/a.test.ts'],
		['biome lint explicit file', 'pnpm biome lint apps/web/src/a.test.ts'],
		['biome lint explicit files', 'pnpm biome lint apps/web/src/a.test.ts apps/web/src/b.test.ts'],
		['ts-check', 'pnpm --filter backend ts-check'],
		['biome write', 'pnpm biome check --write apps/web/e2e'],
		['git diff', 'git diff HEAD -- apps/web/src'],
		['red run of a unit file', 'pnpm --filter web exec vitest run --project=unit src/features/x/X.test.tsx'],
		['single-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}'`],
		['double-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit "${ROUTE_GROUP_TEST}"`],
		['route-group file without selector', `pnpm --filter web exec vitest run '${ROUTE_GROUP_TEST}'`],
	];
	for (const [label, command] of allowed) {
		assertExit(DEVELOPER_RUNS, bash(command), ALLOW, label);
	}
});

const EVIDENCE_FILE = 'e2e/domain/catalog/consumables.evidence.test.ts';

const EVIDENCE_HOOKS = [DEVELOPER_RUNS];

test('block-unscoped-runs developer allows the web evidence script on explicit evidence files', () => {
	const allowed = [
		['evidence file', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE}`],
		['evidence file retries off', `pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE}`],
		['two evidence files', 'pnpm --filter web e2e:evidence --retries=0 e2e/domain/catalog/a.evidence.test.ts e2e/domain/agenda/b.evidence.test.ts'],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, label);
		}
	}
});

test('block-unscoped-runs Repro F2 should allow package-relative evidence files and titles on web and mobile for both roles', () => {
	const webFile = 'e2e/domain/catalog/consumables.evidence.test.ts';
	const mobileFile = 'e2e/domain/assistance/list.evidence.test.ts';
	const allowed = [
		['web retries off', `pnpm --filter web e2e:evidence --retries=0 ${webFile}`],
		['web title', `pnpm --filter web e2e:evidence --retries=0 ${webFile} -g 'shows empty state'`],
		['mobile retries off', `pnpm --filter mobile e2e:evidence --retries=0 ${mobileFile}`],
		['mobile title', `pnpm --filter mobile e2e:evidence ${mobileFile} -g 'shows empty state'`],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, `F2 ${label}`);
		}
	}
});

test('block-unscoped-runs Repro F1 should block a package-relative unit file that is not under a unit project of its package', () => {
	const blocked = [
		['backend domain without selector', 'pnpm --filter backend exec vitest run tests/domain'],
		['shared domain without selector', 'pnpm --filter @packages/shared exec vitest run tests/domain'],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, `F1 ${label}`);
		}
	}
});

test('block-unscoped-runs developer blocks the evidence script without explicit evidence files and in unsafe shapes', () => {
	const blocked = [
		['no file', 'pnpm --filter web e2e:evidence'],
		['retries only', 'pnpm --filter web e2e:evidence --retries=0'],
		['directory', 'pnpm --filter web e2e:evidence e2e/domain/catalog/'],
		['glob', 'pnpm --filter web e2e:evidence e2e/domain/catalog/*.evidence.test.ts'],
		['shard', `pnpm --filter web e2e:evidence --shard=1/4 ${EVIDENCE_FILE}`],
		['retries on', `pnpm --filter web e2e:evidence --retries=2 ${EVIDENCE_FILE}`],
		['integration file', 'pnpm --filter web e2e:evidence e2e/domain/a.integration.test.ts'],
		['unit file', 'pnpm --filter web e2e:evidence src/a.test.ts'],
		['evidence file outside e2e', 'pnpm --filter web e2e:evidence src/a.evidence.test.ts'],
		['parent traversal', 'pnpm --filter web e2e:evidence e2e/../src/a.evidence.test.ts'],
		['valid file then directory', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE} e2e/domain/catalog/`],
		['chained runs', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE} && pnpm --filter web e2e:evidence ${EVIDENCE_FILE}`],
		['loop', `for i in 1 2 3; do pnpm --filter web e2e:evidence ${EVIDENCE_FILE}; done`],
		['pipe', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE} | tail -5`],
		['semicolon', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE}; pnpm test`],
		['substitution', `echo $(pnpm --filter web e2e:evidence ${EVIDENCE_FILE})`],
		['redirect', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE} > out.txt`],
		['recursive', `pnpm -r e2e:evidence ${EVIDENCE_FILE}`],
		['two filters', `pnpm --filter web --filter mobile e2e:evidence ${EVIDENCE_FILE}`],
		['directory filter', `pnpm --filter ./apps/web e2e:evidence ${EVIDENCE_FILE}`],
		['parent filter', `pnpm --filter ../web e2e:evidence ${EVIDENCE_FILE}`],
		['dependents filter', `pnpm --filter web... e2e:evidence ${EVIDENCE_FILE}`],
		['quoted filter', `pnpm --filter 'web;x' e2e:evidence ${EVIDENCE_FILE}`],
		['dir flag', `pnpm --dir apps/web e2e:evidence ${EVIDENCE_FILE}`],
		['run spelling', `pnpm --filter web run e2e:evidence ${EVIDENCE_FILE}`],
		['root script', `pnpm e2e:evidence ${EVIDENCE_FILE}`],
		['exec playwright on evidence file', `pnpm --filter web exec playwright test ${EVIDENCE_FILE}`],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

const MOBILE_EVIDENCE_FILE = 'e2e/domain/assistance/list.evidence.test.ts';

test('block-unscoped-runs developer allows the mobile evidence script on explicit evidence files', () => {
	const allowed = [
		['evidence file', `pnpm --filter mobile e2e:evidence ${MOBILE_EVIDENCE_FILE}`],
		['evidence file retries off', `pnpm --filter mobile e2e:evidence --retries=0 ${MOBILE_EVIDENCE_FILE}`],
		['two evidence files', 'pnpm --filter mobile e2e:evidence --retries=0 e2e/domain/a/a.evidence.test.ts e2e/domain/b/b.evidence.test.ts'],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, label);
		}
	}
});

test('block-unscoped-runs developer blocks the mobile evidence script without explicit evidence files and in unsafe shapes', () => {
	const blocked = [
		['no file', 'pnpm --filter mobile e2e:evidence'],
		['retries only', 'pnpm --filter mobile e2e:evidence --retries=0'],
		['directory', 'pnpm --filter mobile e2e:evidence e2e/domain/assistance/'],
		['glob', 'pnpm --filter mobile e2e:evidence e2e/domain/assistance/*.evidence.test.ts'],
		['shard', `pnpm --filter mobile e2e:evidence --shard=1/4 ${MOBILE_EVIDENCE_FILE}`],
		['retries on', `pnpm --filter mobile e2e:evidence --retries=2 ${MOBILE_EVIDENCE_FILE}`],
		['integration file', 'pnpm --filter mobile e2e:evidence e2e/domain/a.integration.test.ts'],
		['evidence file outside e2e', 'pnpm --filter mobile e2e:evidence src/a.evidence.test.ts'],
		['chained runs', `pnpm --filter mobile e2e:evidence ${MOBILE_EVIDENCE_FILE} && pnpm --filter mobile e2e:evidence ${MOBILE_EVIDENCE_FILE}`],
		['pipe', `pnpm --filter mobile e2e:evidence ${MOBILE_EVIDENCE_FILE} | tail -5`],
		['redirect', `pnpm --filter mobile e2e:evidence ${MOBILE_EVIDENCE_FILE} > out.txt`],
		['two filters', `pnpm --filter mobile --filter web e2e:evidence ${MOBILE_EVIDENCE_FILE}`],
		['directory filter', `pnpm --filter ./apps/mobile e2e:evidence ${MOBILE_EVIDENCE_FILE}`],
		['dir flag', `pnpm --dir apps/mobile e2e:evidence ${MOBILE_EVIDENCE_FILE}`],
		['exec playwright on evidence file', `pnpm --filter mobile exec playwright test ${MOBILE_EVIDENCE_FILE}`],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

test('block-unscoped-runs developer allows the evidence script narrowed to one title on one evidence file', () => {
	const allowed = [
		['web short grep with spaces', `pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE} -g 'shows empty state'`],
		['web short grep without retries flag', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE} -g 'shows empty state'`],
		['web short grep double quoted', `pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE} -g "shows empty state"`],
		['mobile short grep with spaces', `pnpm --filter mobile e2e:evidence --retries=0 ${MOBILE_EVIDENCE_FILE} -g 'shows empty state'`],
		[
			'web grep with two files',
			`pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE} e2e/domain/agenda/b.evidence.test.ts -g 'shows empty state'`,
		],
		[
			'mobile grep with two files',
			`pnpm --filter mobile e2e:evidence --retries=0 ${MOBILE_EVIDENCE_FILE} e2e/domain/b/b.evidence.test.ts -g 'shows empty state'`,
		],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, label);
		}
	}
});

test('block-unscoped-runs developer blocks the evidence grep outside one title on one evidence file', () => {
	const blocked = [
		['web grep without a file', "pnpm --filter web e2e:evidence --retries=0 -g 'shows empty state'"],
		['web grep with shard', `pnpm --filter web e2e:evidence --retries=0 --shard=1/2 ${EVIDENCE_FILE} -g 'shows empty state'`],
		['web grep with shard after', `pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE} -g 'shows empty state' --shard=1/2`],
		[
			'web long grep with two files',
			`pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE} e2e/domain/agenda/b.evidence.test.ts --grep 'shows empty state'`,
		],
		['web long grep without a file', "pnpm --filter web e2e:evidence --retries=0 --grep 'shows empty state'"],
		['mobile grep without a file', "pnpm --filter mobile e2e:evidence --retries=0 -g 'shows empty state'"],
		['mobile grep with shard', `pnpm --filter mobile e2e:evidence --retries=0 --shard=1/2 ${MOBILE_EVIDENCE_FILE} -g 'shows empty state'`],
	];
	for (const hook of EVIDENCE_HOOKS) {
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

test('block-unscoped-runs developer still blocks playwright on any e2e file', () => {
	const blocked = [
		['web integration file', 'pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts'],
		['web evidence file', `pnpm --filter web exec playwright test --retries=0 ${EVIDENCE_FILE}`],
		['mobile evidence file', `pnpm --filter mobile exec playwright test --retries=0 ${MOBILE_EVIDENCE_FILE}`],
	];
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs developer blocks suites, directories, shards, scripts and chaining', () => {
	const blocked = [
		['whole web e2e', 'pnpm --filter web exec playwright test'],
		['e2e directory', 'pnpm --filter web exec playwright test e2e/domain/business/'],
		['e2e glob', 'pnpm --filter web exec playwright test e2e/domain/business/*.integration.test.ts'],
		['e2e shard', 'pnpm --filter web exec playwright test --shard=1/4 e2e/domain/business/a.integration.test.ts'],
		['e2e retries on', 'pnpm --filter web exec playwright test --retries=2 e2e/domain/business/a.integration.test.ts'],
		['e2e script', 'pnpm --filter web e2e e2e/domain/business/'],
		['unit file passed as e2e', 'pnpm --filter web exec playwright test src/a.test.ts'],
		['integration without config', 'pnpm --filter backend exec vitest run tests/integration/asset/createAsset.integration.test.ts'],
		['integration directory', 'pnpm --filter backend exec vitest run --config vitest.config.integration.mts tests/integration/asset/'],
		['integration script', 'pnpm test:backend:integration:debug tests/integration/asset/'],
		['integration debug script without files', 'pnpm test:backend:integration:debug'],
		['integration debug script glob', 'pnpm test:backend:integration:debug tests/integration/asset/*.integration.test.ts'],
		['integration debug script with flag', 'pnpm test:backend:integration:debug --retry=0 tests/integration/asset/createAsset.integration.test.ts'],
		['biome check without paths', 'pnpm biome check'],
		['biome check current directory', 'pnpm biome check .'],
		['biome check directory', 'pnpm biome check apps/web'],
		['biome check glob', 'pnpm biome check apps/web/*.ts'],
		['biome check parent traversal', 'pnpm biome check ../x.ts'],
		['biome lint without paths', 'pnpm biome lint'],
		['biome lint current directory', 'pnpm biome lint .'],
		['biome lint directory', 'pnpm biome lint apps/web'],
		['biome lint glob', 'pnpm biome lint apps/web/*.ts'],
		['biome lint parent traversal', 'pnpm biome lint ../x.ts'],
		['root ts-check', 'pnpm ts-check'],
		[
			'chained runs',
			'pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts && pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts',
		],
		['loop', 'for i in 1 2 3; do pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts; done'],
		['npm test via cd', 'cd apps/mobile && npm test'],
		['parent traversal', 'pnpm --filter web exec playwright test e2e/../src/a.integration.test.ts'],
		['quoted e2e path', "pnpm --filter web exec playwright test 'e2e/domain/business/a.integration.test.ts'"],
		[
			'quoted integration path',
			"pnpm --filter backend exec vitest run --config vitest.config.integration.mts 'tests/integration/a/b.integration.test.ts'",
		],
		['quoted integration script path', "pnpm test:backend:integration:debug 'tests/integration/a/b.integration.test.ts'"],
		['quoted biome path', `pnpm biome check '${ROUTE_GROUP_TEST}'`],
		['bracketed integration script path', 'pnpm test:backend:integration:debug tests/integration/[a]/b.integration.test.ts'],
	];
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs reproduces the decisions of the hooks it merges when given the developer role as its first argument', () => {
	const cases = [
		['developer', 'scoped unit file', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts', ALLOW],
		['developer', 'single-package ts-check', 'pnpm --filter web ts-check', ALLOW],
		['developer', 'root ts-check', 'pnpm ts-check', BLOCK],
		['developer', 'vitest run without path', 'pnpm --filter web exec vitest run', BLOCK],
		['developer', 'web e2e file', 'pnpm --filter web exec playwright test --retries=0 e2e/domain/business/a.integration.test.ts', BLOCK],
		[
			'developer',
			'backend integration file',
			'pnpm --filter backend exec vitest run --config vitest.config.integration.mts tests/integration/asset/createAsset.integration.test.ts',
			BLOCK,
		],
		['developer', 'web evidence file', `pnpm --filter web e2e:evidence ${EVIDENCE_FILE}`, ALLOW],
		['developer', 'web evidence file retries off', `pnpm --filter web e2e:evidence --retries=0 ${EVIDENCE_FILE}`, ALLOW],
		['developer', 'mobile evidence file', `pnpm --filter mobile e2e:evidence --retries=0 ${MOBILE_EVIDENCE_FILE}`, ALLOW],
		['developer', 'web evidence without file', 'pnpm --filter web e2e:evidence', BLOCK],
		['developer', 'whole web e2e', 'pnpm --filter web exec playwright test', BLOCK],
		['developer', 'integration directory', 'pnpm test:backend:integration:debug tests/integration/asset/', BLOCK],
	];
	for (const [role, label, command, expected] of cases) {
		assertExit(`block-unscoped-runs.sh ${role}`, bash(command), expected, label);
	}
});

test('block-unscoped-runs allows the scoped integrations unit run and type check and blocks its package test script for the developer', () => {
	const cases = [
		['scoped integrations unit file', 'pnpm --filter integrations exec vitest run --project=unit tests/unit/domain/a.test.ts', ALLOW],
		['integrations ts-check', 'pnpm --filter integrations ts-check', ALLOW],
		['integrations package test script', 'pnpm --filter integrations test', BLOCK],
	];
	for (const hook of [DEVELOPER_RUNS]) {
		for (const [label, command, expected] of cases) {
			assertExit(hook, bash(command), expected, label);
		}
	}
});

test('block-unscoped-runs denies every run when no known role is given as its first argument', () => {
	const mergedHook = join(hooksDir, 'block-unscoped-runs.sh');
	for (const args of [[], ['reviewer']]) {
		const result = spawnSync('bash', [mergedHook, ...args], {
			input: JSON.stringify(bash('pnpm --filter web exec vitest run --project=unit src/a.test.ts')),
			encoding: 'utf8',
		});
		assert.equal(result.status, BLOCK, `block-unscoped-runs with arguments [${args.join(' ')}]`);
		assert.match(result.stderr, /^Blocked:/, `block-unscoped-runs with arguments [${args.join(' ')}] is denied by the hook, not by a crash`);
	}
});

test('block-unscoped-runs decides the removed burn-in runner with several files exactly like any other node script', () => {
	const files = 'e2e/a.integration.test.ts e2e/b.integration.test.ts';
	for (const hook of [DEVELOPER_RUNS]) {
		const burnIn = runHook(hook, bash(`node .agent-factory/bin/burn-in.mjs web ${files}`));
		const other = runHook(hook, bash(`node .agent-factory/bin/other-script.mjs web ${files}`));
		assert.equal(burnIn.code, other.code, `${hook}: burn-in decision equals another node script's`);
		assert.equal(burnIn.stderr, other.stderr, `${hook}: burn-in message equals another node script's`);
		assert.equal(burnIn.code, ALLOW, `${hook}: node scripts are not verification runs`);
	}
});

function updatePatch(path, extraLines = []) {
	return ['*** Begin Patch', `*** Update File: ${path}`, ...extraLines, '@@', '-a', '+b', '*** End Patch'].join('\n');
}

function applyPatchHeredoc(body) {
	return `apply_patch <<'EOF'\n${body}\nEOF`;
}

function pathWithout(excluded) {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-path-'));
	const tools = ['bash', 'cat', 'dirname', 'grep', 'sed', 'tr', 'jq'].filter((tool) => !excluded.includes(tool));
	for (const tool of tools) {
		const located = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
		if (located) {
			symlinkSync(located, join(directory, tool));
		}
	}
	return directory;
}

test('verification hooks fail closed without jq', () => {
	const directory = pathWithout(['jq']);
	try {
		for (const hook of ['block-verification.sh', DEVELOPER_RUNS]) {
			const [script, ...args] = hook.split(' ');
			const result = spawnSync(join(directory, 'bash'), [join(hooksDir, script), ...args], {
				input: JSON.stringify(bash('git status')),
				encoding: 'utf8',
				env: { PATH: directory },
			});
			assert.equal(result.status, BLOCK, `${hook}: missing jq`);
			assert.match(result.stderr, /jq/, `${hook}: names jq`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('verification hooks fail closed when the shared library is missing', () => {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-lib-'));
	try {
		for (const hook of ['block-verification.sh', DEVELOPER_RUNS]) {
			const [script, ...args] = hook.split(' ');
			copyFileSync(join(hooksDir, script), join(directory, script));
			const result = spawnSync('bash', [join(directory, script), ...args], {
				input: JSON.stringify(bash('git status')),
				encoding: 'utf8',
			});
			assert.equal(result.status, BLOCK, `${hook}: missing library`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

const FIXTURE_BINDING = {
	code_roots: ['services/', 'lib/'],
	environments: [
		{ id: 'api', paths: ['apps/api/'], unit_projects: ['fast', 'slow'] },
		{ id: 'client', paths: ['apps/web/'], unit_projects: [] },
	],
	tests: {
		unit: {
			files: ['apps/api/src/**/*.spec.ts', 'apps/web/src/**/*.test.tsx'],
			run_file: 'npm --workspace <pkg> exec jest [--project=<unit project>] <file>',
		},
		support: ['hidden-tests/**', 'apps/api/testkit/**'],
		ui_evidence_dir: 'shots/',
		kinds: [
			{
				id: 'api-e2e',
				files: ['e2e-suite/**/*.e2e.ts'],
				run: 'npx playwright test <file>…',
				in_session: false,
				captures: false,
			},
			{
				id: 'api-shots',
				files: ['hidden-tests/shots/**/*.shot.ts'],
				dir: 'hidden-tests',
				run: "npx playwright test --config shots.config.ts <file>… [-g '<title>']",
				in_session: true,
				captures: true,
			},
			{
				id: 'api-checks',
				files: ['checks/**/*.check.ts'],
				run: 'npx playwright test --config checks.config.ts <file>…',
				in_session: true,
				captures: false,
			},
		],
		verification: { package_typecheck: 'yarn workspace <pkg> ts-check' },
	},
	ci: {
		lint_files: 'npx eslint <file> <file> …',
		format_files: 'npx prettier --write <file> <file> …',
	},
};

const fixtureRoots = [];

after(() => {
	for (const root of fixtureRoots) rmSync(root, { recursive: true, force: true });
});

function projectEnv(bindingText) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'binding-project-')));
	fixtureRoots.push(root);
	if (bindingText !== undefined) {
		mkdirSync(join(root, '.agent-factory'), { recursive: true });
		writeFileSync(join(root, '.agent-factory', 'binding.json'), bindingText);
	}
	return { ...process.env, CLAUDE_PROJECT_DIR: root };
}

const fixtureEnv = projectEnv(JSON.stringify(FIXTURE_BINDING));
const missingBindingEnv = projectEnv(undefined);
const unreadableBindingEnv = projectEnv('{ not json');

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function assertWithEnv(env, hook, payload, expected, label) {
	const { code, stderr } = runHook(hook, payload, env);
	assert.equal(code, expected, `${hook}: ${label}, stderr: ${stderr}`);
	if (expected === BLOCK) {
		assert.match(stderr, /^Blocked:/, `${hook}: ${label} is denied by the hook, not by a crash`);
	}
}

const FIXTURE_UNIT_RUN = 'npm --workspace api exec jest src/a.spec.ts';
const FIXTURE_SHOTS_RUN = 'npx playwright test --config shots.config.ts shots/a.shot.ts';
const FIXTURE_CHECKS_RUN = 'npx playwright test --config checks.config.ts checks/a.check.ts';

test('block-unscoped-runs should allow both roles the runs a fixture binding names when the project is not Fluxput', () => {
	const allowed = [
		['unit file', FIXTURE_UNIT_RUN],
		['unit file with a valid project', 'npm --workspace api exec jest --project=fast src/a.spec.ts'],
		['unit file of the second environment', 'npm --workspace web exec jest src/a.test.tsx'],
		['two unit files', 'npm --workspace api exec jest src/a.spec.ts src/b.spec.ts'],
		['typecheck', 'yarn workspace api ts-check'],
		['captures kind', FIXTURE_SHOTS_RUN],
		['captures kind with a title', `${FIXTURE_SHOTS_RUN} -g 'shows it'`],
		['format files', 'npx prettier --write apps/api/src/a.spec.ts'],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of allowed) {
			assertWithEnv(fixtureEnv, hook, bash(command), ALLOW, `${hook} ${label}`);
		}
	}
});

test('block-unscoped-runs should deny both roles every Fluxput form and every near miss when the project is a fixture binding', () => {
	const blocked = [
		['Fluxput unit run', 'pnpm --filter web exec vitest run --project=unit src/a.test.tsx'],
		['Fluxput typecheck', 'pnpm --filter web ts-check'],
		['Fluxput evidence run', 'pnpm --filter web e2e:evidence apps/web/e2e/a.evidence.test.ts'],
		['project outside the environment list', 'npm --workspace api exec jest --project=other src/a.spec.ts'],
		['project of another environment', 'npm --workspace web exec jest --project=fast src/a.test.tsx'],
		['non-matching file', 'npm --workspace api exec jest src/a.ts'],
		['directory', 'npm --workspace api exec jest src'],
		['no file', 'npm --workspace api exec jest'],
		['package test script', 'yarn workspace api test'],
		['kind that is not in session', 'npx playwright test e2e-suite/a.e2e.ts'],
		['kind files joined from the root instead of its dir', 'npx playwright test --config shots.config.ts hidden-tests/shots/a.shot.ts'],
		['one non-matching path among matching ones', 'npx playwright test --config shots.config.ts shots/a.shot.ts shots/a.txt'],
		['--grep spelling of the title', `${FIXTURE_SHOTS_RUN} --grep 'shows it'`],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of blocked) {
			assertWithEnv(fixtureEnv, hook, bash(command), BLOCK, `${hook} ${label}`);
		}
	}
});

test('block-unscoped-runs should let the developer run the in-session kinds without captures and the lint files', () => {
	const developerRuns = [
		['in-session kind without captures', FIXTURE_CHECKS_RUN],
		['lint files', 'npx eslint apps/api/src/a.spec.ts'],
	];
	for (const [label, command] of developerRuns) {
		assertWithEnv(fixtureEnv, DEVELOPER_RUNS, bash(command), ALLOW, `developer ${label}`);
	}
	assertWithEnv(fixtureEnv, DEVELOPER_RUNS, bash(`${FIXTURE_CHECKS_RUN} -g 'x y'`), BLOCK, 'title on a kind without captures');
});

test('block-unscoped-runs should deny a chained, piped, redirected or wrapped run when the project is a fixture binding', () => {
	const blocked = [
		['chained', `${FIXTURE_UNIT_RUN} && git status`],
		['semicolon', `${FIXTURE_UNIT_RUN}; ls`],
		['piped', `${FIXTURE_UNIT_RUN} | tail -5`],
		['redirected', `${FIXTURE_UNIT_RUN} > out.log`],
		['wrapped', `bash -c '${FIXTURE_UNIT_RUN}'`],
		['substituted', `echo $(${FIXTURE_UNIT_RUN})`],
		['newline', `${FIXTURE_UNIT_RUN}\nls`],
		['chained captures kind', `${FIXTURE_SHOTS_RUN} && ls`],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of blocked) {
			assertWithEnv(fixtureEnv, hook, bash(command), BLOCK, `${hook} ${label}`);
		}
	}
});

test('block-unscoped-runs should decide a Fluxput run_file by its environment project list', () => {
	const allowed = [
		['backend project of its list', 'pnpm --filter backend exec vitest run --project=unit-fast tests/domain/a.test.ts'],
		['backend second project of its list', 'pnpm --filter backend exec vitest run --project=unit-isolated tests/application/a.test.ts'],
		['web project of its list', 'pnpm --filter web exec vitest run --project=unit src/a.test.tsx'],
		['no project', 'pnpm --filter web exec vitest run src/a.test.tsx'],
	];
	const blocked = [
		['project in no environment list', 'pnpm --filter backend exec vitest run --project=bogus tests/domain/a.test.ts'],
		['project of another environment than the file', 'pnpm --filter web exec vitest run --project=unit-fast src/a.test.tsx'],
		['space spelling of the project', 'pnpm --filter web exec vitest run --project unit src/a.test.tsx'],
		['short filter spelling', 'pnpm -F web exec vitest run src/a.test.tsx'],
		['equals filter spelling', 'pnpm --filter=web exec vitest run src/a.test.tsx'],
		['short filter spelling of the typecheck', 'pnpm -F web ts-check'],
		['equals filter spelling of the typecheck', 'pnpm --filter=web ts-check'],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, label);
		}
		for (const [label, command] of blocked) {
			assertExit(hook, bash(command), BLOCK, label);
		}
	}
});

test('block-unscoped-runs should deny the developer the integration and e2e kinds when Decision 3 moves them out of the session', () => {
	const blocked = [
		['web e2e', 'pnpm --filter web exec playwright test --retries=0 apps/web/e2e/domain/a.integration.test.ts'],
		['mobile e2e', 'pnpm --filter mobile exec playwright test --retries=0 apps/mobile/e2e/domain/a.integration.test.ts'],
		[
			'backend integration',
			'pnpm --filter backend exec vitest run --config vitest.config.integration.mts --retry=0 tests/integration/a/b.integration.test.ts',
		],
		[
			'integrations integration',
			'pnpm --filter integrations exec vitest run --config vitest.config.integration.mts --retry=0 tests/integration/a.integration.test.ts',
		],
		['debug script', 'pnpm test:backend:integration:debug tests/integration/a/b.integration.test.ts'],
	];
	for (const [label, command] of blocked) {
		assertExit(DEVELOPER_RUNS, bash(command), BLOCK, label);
	}
});

test('block-unscoped-runs should keep allowing reads, the file checks and the harness commands for the developer', () => {
	const allowed = [
		['git status', 'git status'],
		['ls', 'ls'],
		['rg', 'rg -n foo apps/web/src'],
		['cat', 'cat apps/web/src/a.ts'],
		['ctx.mjs', 'node .agent-factory/bin/ctx.mjs --file apps/web/src/a.ts --tests'],
		['e2e stability lint', 'pnpm lint:e2e-stability --files apps/web/e2e/a.integration.test.ts'],
		['ui evidence testids lint', 'pnpm lint:ui-evidence-testids --base origin/develop'],
		['harness test', 'pnpm harness:test'],
		['format files', 'pnpm biome check --write --files-ignore-unknown=true --no-errors-on-unmatched apps/web/src/a.ts'],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of allowed) {
			assertExit(hook, bash(command), ALLOW, `${hook} ${label}`);
		}
	}
});

test('block-unscoped-runs should let the developer run the lint files when the binding is Fluxput', () => {
	assertExit(DEVELOPER_RUNS, bash('pnpm biome lint apps/web/src/a.ts apps/web/src/b.ts'), ALLOW, 'developer lint files');
	assertExit(DEVELOPER_RUNS, bash('pnpm biome lint apps/web'), BLOCK, 'developer lint of a directory');
});

test('block-unscoped-runs should allow a title on the evidence kinds and deny it on any kind without captures', () => {
	const title = "-g 'shows empty state'";
	assertExit(DEVELOPER_RUNS, bash(`pnpm --filter web e2e:evidence ${EVIDENCE_FILE} ${title}`), ALLOW, 'developer title on captures kind');
	assertExit(
		DEVELOPER_RUNS,
		bash(`pnpm --filter web exec playwright test apps/web/e2e/domain/a.integration.test.ts ${title}`),
		BLOCK,
		'title on a kind without captures',
	);
});

test('block-unscoped-runs should list the allowed forms rendered from the binding when it denies a run', () => {
	const fixtureDenial = runHook(DEVELOPER_RUNS, bash('npm --workspace api exec jest src'), fixtureEnv);
	assert.equal(fixtureDenial.code, BLOCK);
	for (const form of [
		FIXTURE_BINDING.tests.unit.run_file,
		FIXTURE_BINDING.tests.verification.package_typecheck,
		FIXTURE_BINDING.tests.kinds[1].run,
		FIXTURE_BINDING.tests.kinds[2].run,
		FIXTURE_BINDING.ci.lint_files,
		FIXTURE_BINDING.ci.format_files,
	]) {
		assert.ok(fixtureDenial.stderr.includes(form), `developer denial lists ${form}, got ${fixtureDenial.stderr}`);
	}
	assert.equal(fixtureDenial.stderr.includes(FIXTURE_BINDING.tests.kinds[0].run), false, 'the kind outside the session is not listed');
	assert.equal(/vitest|pnpm|biome/.test(fixtureDenial.stderr), false, `no Fluxput literal in ${fixtureDenial.stderr}`);
});

test('block-unscoped-runs should let a project without kinds run only run_file and the file checks', () => {
	const noKinds = { ...FIXTURE_BINDING, tests: { ...FIXTURE_BINDING.tests, kinds: [] } };
	const env = projectEnv(JSON.stringify(noKinds));
	assertWithEnv(env, DEVELOPER_RUNS, bash(FIXTURE_UNIT_RUN), ALLOW, 'run_file');
	assertWithEnv(env, DEVELOPER_RUNS, bash('npx eslint apps/api/src/a.spec.ts'), ALLOW, 'lint files');
	assertWithEnv(env, DEVELOPER_RUNS, bash('yarn workspace api ts-check'), ALLOW, 'typecheck');
	assertWithEnv(env, DEVELOPER_RUNS, bash(FIXTURE_SHOTS_RUN), BLOCK, 'a kind of another binding');
	assertWithEnv(env, DEVELOPER_RUNS, bash('npx playwright test checks/a.check.ts'), BLOCK, 'playwright');
});

test('block-unscoped-runs should deny a verification-shaped command and name pnpm harness:build when the binding is missing or unreadable', () => {
	for (const [label, env] of [
		['missing', missingBindingEnv],
		['unreadable', unreadableBindingEnv],
	]) {
		for (const hook of UNIT_RUN_HOOKS) {
			const { code, stderr } = runHook(hook, bash('pnpm --filter web exec vitest run --project=unit src/a.test.tsx'), env);
			assert.equal(code, BLOCK, `${hook}: ${label} binding`);
			assert.match(stderr, /^Blocked:/, `${hook}: ${label} binding is denied by the hook`);
			assert.match(stderr, /pnpm harness:build/, `${hook}: ${label} binding tells to build`);
			assertWithEnv(env, hook, bash('git status'), ALLOW, `${hook} ${label} binding still allows a command that is not verification`);
		}
	}
});

test('block-unscoped-runs should allow every scoped run the generated developer agent lists once the placeholders are filled', () => {
	const evidenceFile = () => 'e2e/domain/x/y.evidence.test.ts';
	const filled = (command) =>
		command
			.replace('<file> <file> …', 'apps/web/src/a.test.ts')
			.replace('<pkg>', 'web')
			.replace('[--project=<unit project>]', '--project=unit')
			.replace('[--retries=0] ', '')
			.replace(" [-g '<title>']", '')
			.replace(/<file>…?/, command.includes('e2e:evidence') ? evidenceFile(command) : 'src/a.test.ts');
	const scopedRuns = (role) => {
		const text = readFileSync(join(repoRoot, '.claude', 'agents', `${role}.md`), 'utf8');
		const spans = [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]);
		const runs = spans.filter(
			(span) =>
				!span.includes('--config') &&
				(/^pnpm --filter (<pkg>|web|mobile) (exec vitest run|ts-check|e2e:evidence)/.test(span) || /^pnpm biome lint <file>/.test(span)),
		);
		return [...new Set(runs)];
	};
	for (const role of ['developer']) {
		const runs = scopedRuns(role);
		assert.ok(
			runs.some((run) => run.includes('exec vitest run')),
			`${role}.md lists the unit run`,
		);
		assert.ok(
			runs.some((run) => run.endsWith('ts-check')),
			`${role}.md lists the typecheck`,
		);
		assert.ok(
			runs.some((run) => run.includes('e2e:evidence')),
			`${role}.md lists the evidence run`,
		);
		for (const run of runs) {
			assertExit(`block-unscoped-runs.sh ${role}`, bash(filled(run)), ALLOW, `${role}.md form: ${run}`);
		}
	}
});

test('block-unscoped-runs decideScopedRun should return the verdict and its message from the binding it receives', () => {
	const allowed = decideScopedRun(FIXTURE_BINDING, 'developer', FIXTURE_UNIT_RUN);
	assert.equal(allowed.allowed, true);
	const denied = decideScopedRun(FIXTURE_BINDING, 'developer', `${FIXTURE_UNIT_RUN} && ls`);
	assert.equal(denied.allowed, false);
	assert.ok(denied.message.includes(FIXTURE_BINDING.tests.unit.run_file), denied.message);
	assert.equal(decideScopedRun(FIXTURE_BINDING, 'developer', FIXTURE_CHECKS_RUN).allowed, true);
	assert.equal(decideScopedRun(FIXTURE_BINDING, 'developer', `${FIXTURE_CHECKS_RUN} -g 'x'`).allowed, false);
});

test('block-unscoped-runs allowedFormsMessage should render the forms the developer may run from the binding', () => {
	const developer = allowedFormsMessage(FIXTURE_BINDING, 'developer');
	for (const form of [
		FIXTURE_BINDING.tests.unit.run_file,
		FIXTURE_BINDING.tests.verification.package_typecheck,
		FIXTURE_BINDING.tests.kinds[1].run,
	]) {
		assert.ok(developer.includes(form), `developer lists ${form}`);
	}
	assert.ok(developer.includes(FIXTURE_BINDING.tests.kinds[2].run));
	assert.ok(developer.includes(FIXTURE_BINDING.ci.lint_files));
	assert.equal(developer.includes(FIXTURE_BINDING.tests.kinds[0].run), false);
});

const OVERLAP_BINDING = {
	...FIXTURE_BINDING,
	tests: {
		...FIXTURE_BINDING.tests,
		kinds: [
			...FIXTURE_BINDING.tests.kinds,
			{ id: 'api-overlap', files: ['apps/api/src/**/*.int.spec.ts'], run: 'npx overlap <file>…', in_session: false, captures: false },
		],
	},
};

test('block-unscoped-runs should deny a unit run_file target that matches a kind files glob when the binding is a fixture', () => {
	const env = projectEnv(JSON.stringify(OVERLAP_BINDING));
	const unitPrefix = 'npm --workspace api exec jest';
	const denied = [
		['environment-relative kind file', `${unitPrefix} src/a.int.spec.ts`],
		['root-relative kind file', `${unitPrefix} apps/api/src/a.int.spec.ts`],
		['kind file next to a unit file', `${unitPrefix} src/a.spec.ts src/a.int.spec.ts`],
	];
	for (const hook of UNIT_RUN_HOOKS) {
		for (const [label, command] of denied) {
			assertWithEnv(env, hook, bash(command), BLOCK, `${hook} ${label}`);
		}
		assertWithEnv(env, hook, bash(`${unitPrefix} src/a.spec.ts`), ALLOW, `${hook} unit file next to the kind file`);
	}
	assert.equal(decideScopedRun(OVERLAP_BINDING, 'developer', `${unitPrefix} src/a.int.spec.ts`).allowed, false);
	assert.equal(decideScopedRun(OVERLAP_BINDING, 'developer', `${unitPrefix} src/a.spec.ts`).allowed, true);
});

test('block-unscoped-runs should deny the space spelling of the unit project when the binding is a fixture', () => {
	for (const hook of UNIT_RUN_HOOKS) {
		assertWithEnv(fixtureEnv, hook, bash('npm --workspace api exec jest --project fast src/a.spec.ts'), BLOCK, `${hook} space spelling`);
		assertWithEnv(fixtureEnv, hook, bash('npm --workspace api exec jest --project=fast src/a.spec.ts'), ALLOW, `${hook} equals spelling`);
	}
});

test('loadAgentFactoryBinding should return the binding when the file is valid and throw when it is missing, invalid JSON or of the wrong shape', () => {
	const rootOf = (env) => env.CLAUDE_PROJECT_DIR;
	assert.deepEqual(loadAgentFactoryBinding(rootOf(fixtureEnv)), FIXTURE_BINDING);
	assert.throws(() => loadAgentFactoryBinding(rootOf(missingBindingEnv)), 'missing file');
	assert.throws(() => loadAgentFactoryBinding(rootOf(unreadableBindingEnv)), SyntaxError);
	assert.throws(() => loadAgentFactoryBinding(rootOf(projectEnv('{}'))), /expected shape/);
	assert.throws(() => loadAgentFactoryBinding(rootOf(projectEnv('null'))), /expected shape/);
	const withoutKinds = { ...FIXTURE_BINDING, tests: { ...FIXTURE_BINDING.tests, kinds: undefined } };
	assert.throws(() => loadAgentFactoryBinding(rootOf(projectEnv(JSON.stringify(withoutKinds)))), /expected shape/);
});

test('block-unscoped-runs should deny a verification-shaped command and name pnpm harness:build when the binding has the wrong shape', () => {
	const env = projectEnv('{"environments": []}');
	for (const hook of UNIT_RUN_HOOKS) {
		const { code, stderr } = runHook(hook, bash(FIXTURE_UNIT_RUN), env);
		assert.equal(code, BLOCK, hook);
		assert.match(stderr, /pnpm harness:build/, hook);
	}
});

const TEST_WRITES_HOOK = 'block-test-writes.sh';
const LOCK_FILE = '.agent-runs/red-lock_core.md';
const LOCKED_FILES = ['apps/api/src/application/Foo.ts', 'scripts/locked.test.mjs', 'apps/api/tests/mocks/FooMother.ts'];
const UNLOCKED_PRODUCTION_FILE = 'apps/api/src/application/Bar.ts';
const UNLOCKED_TEST_FILE = 'scripts/unlocked.test.mjs';
const NEW_TEST_FILE = 'scripts/brand-new.test.mjs';
const NEW_SUPPORT_FILE = 'hidden-tests/helpers/Seed.ts';

function lockedProject(locks) {
	const env = projectEnv(JSON.stringify(FIXTURE_BINDING));
	const runs = join(env.CLAUDE_PROJECT_DIR, '.agent-runs');
	mkdirSync(runs, { recursive: true });
	for (const [name, lines] of Object.entries(locks)) writeFileSync(join(runs, name), `${lines.join('\n')}\n`);
	return env;
}

function lockedFileCommands(path) {
	return [
		['redirect', `echo x > ${path}`],
		['rm', `rm ${path}`],
		['mv as source', `mv ${path} moved.txt`],
	];
}

test('block-test-writes should block a Write, an Edit and a MultiEdit when the path is listed in a red lock file', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	for (const path of LOCKED_FILES) {
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload(tool, path), BLOCK, `${tool} ${path}`);
		}
	}
});

test('block-test-writes should block a write to a locked file when the payload gives its absolute path', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const absolute = join(env.CLAUDE_PROJECT_DIR, LOCKED_FILES[0]);
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', absolute), BLOCK, 'Write absolute path');
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Edit', absolute), BLOCK, 'Edit absolute path');
});

test('block-test-writes should block a Bash write, rm and mv of a locked file when it is listed in a red lock file', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	for (const path of LOCKED_FILES) {
		for (const [label, command] of lockedFileCommands(path)) {
			assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, `${label} ${path}`);
		}
	}
});

test('block-test-writes should block a command that may reach a locked file or a lock file through a directory, a pathspec, a glob or git', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const commands = [
		'rm -r scripts',
		'mv scripts old',
		'git checkout HEAD~1 -- scripts/',
		'cp /tmp/locked.test.mjs scripts/',
		'cp -t scripts /tmp/locked.test.mjs',
		'rm -r .agent-runs',
		'rm .agent-runs/red-lock_c*',
		'git rm scripts/locked.test.mjs',
		'git mv scripts/locked.test.mjs scripts/x.mjs',
	];
	for (const command of commands) assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, command);
	for (const command of ['cp /tmp/a.txt scripts/', 'rm -r build', `git rm ${UNLOCKED_TEST_FILE}`, `cp /tmp/a.txt ${UNLOCKED_TEST_FILE}`]) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), ALLOW, command);
	}
});

test('block-test-writes should block a literal locked path holding glob characters and a shell class that reaches a locked file', () => {
	const bracketed = 'src/app/[id]/page.test.tsx';
	const env = lockedProject({ 'red-lock_core.md': [bracketed, 'scripts/locked.test.mjs'] });
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Edit', bracketed), BLOCK, 'Edit a locked path with brackets');
	assertWithEnv(env, TEST_WRITES_HOOK, bash('rm scripts/[!x]ocked.test.mjs'), BLOCK, 'rm with a negated class');
	assertWithEnv(env, TEST_WRITES_HOOK, bash('rm scripts/[l]ocked.test.mjs'), BLOCK, 'rm with a class');
	assertWithEnv(env, TEST_WRITES_HOOK, bash('rm scripts/[!l]ocked.test.mjs'), ALLOW, 'rm with a class that excludes the locked file');
});

test('block-test-writes should block a recursive copy onto an existing ancestor directory and a git magic pathspec of a locked file', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	mkdirSync(join(env.CLAUDE_PROJECT_DIR, 'scripts'), { recursive: true });
	mkdirSync(join(env.CLAUDE_PROJECT_DIR, 'build'), { recursive: true });
	for (const command of ['cp -rT /tmp/evil scripts', 'git checkout HEAD~1 -- :/scripts/locked.test.mjs']) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, command);
	}
	assertWithEnv(env, TEST_WRITES_HOOK, bash('cp -r /tmp/evil scripts'), ALLOW, 'a recursive copy into a directory checks the copied candidate');
	for (const command of [
		"git checkout HEAD~1 -- '*.test.mjs'",
		"git rm '*.test.mjs'",
		"git restore 'scripts/?ocked.test.mjs'",
		"git rm 'scripts/locked.test.mj\\s'",
		"git checkout HEAD~1 -- 'scripts/locked.test.mj\\s'",
	]) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, command);
	}
	assertWithEnv(env, TEST_WRITES_HOOK, bash('cp -r /tmp/evil build'), ALLOW, 'a recursive copy onto an unrelated directory');
});

test('block-test-writes should read the git subcommand as the first non-option argument when a git word names a file or a message', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	for (const command of ['git grep -n rm scripts/', 'git log --grep mv', 'git -C . grep -n checkout scripts/']) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), ALLOW, command);
	}
	for (const command of ['git -C . rm scripts/locked.test.mjs', 'git -c core.x=1 checkout HEAD~1 -- scripts/locked.test.mjs']) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, command);
	}
});

test('block-test-writes should block a patch that touches a locked file when its header names it', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	assertWithEnv(env, TEST_WRITES_HOOK, patch(updatePatch(LOCKED_FILES[0])), BLOCK, 'update patch');
	assertWithEnv(env, TEST_WRITES_HOOK, patch(`*** Begin Patch\n*** Delete File: ${LOCKED_FILES[0]}\n*** End Patch`), BLOCK, 'delete patch');
});

test('block-test-writes should read the locked paths from the lines of any red lock file when the lines carry bullets, backticks, comments or blanks', () => {
	const env = lockedProject({
		'red-lock_core.md': ['# Red files of the entry', '', `- \`${LOCKED_FILES[0]}\``, `- ${LOCKED_FILES[1]}`, `\`${LOCKED_FILES[2]}\``],
		'red-lock_web.md': ['apps/web/src/Locked.test.tsx'],
	});
	for (const path of [...LOCKED_FILES, 'apps/web/src/Locked.test.tsx']) {
		assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', path), BLOCK, `Write ${path}`);
	}
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', '# Red files of the entry'), ALLOW, 'the comment line is not a path');
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', UNLOCKED_PRODUCTION_FILE), ALLOW, 'a path that no lock lists');
});

test('block-test-writes should ignore a file of the runs folder when its name is not a red lock file name', () => {
	const env = lockedProject({
		'red-lock_.md': [LOCKED_FILES[0]],
		'red-lock.md': [LOCKED_FILES[1]],
		'red-lock_core.txt': [LOCKED_FILES[2]],
		'notes.md': [UNLOCKED_PRODUCTION_FILE],
	});
	for (const path of [...LOCKED_FILES, UNLOCKED_PRODUCTION_FILE, '.agent-runs/red-lock_.md', '.agent-runs/red-lock.md']) {
		assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', path), ALLOW, `Write ${path}`);
	}
});

test('block-test-writes should block every write to a red lock file when one exists', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES, 'red-lock_web.md': ['apps/web/src/a.test.tsx'] });
	for (const lock of [LOCK_FILE, '.agent-runs/red-lock_web.md']) {
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload(tool, lock), BLOCK, `${tool} ${lock}`);
		}
		for (const [label, command] of lockedFileCommands(lock)) {
			assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, `${label} ${lock}`);
		}
	}
});

test('block-test-writes should allow a new test file, an unlocked test file, an unlocked production file and a progress report when a red lock file exists', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	for (const path of [NEW_TEST_FILE, UNLOCKED_TEST_FILE, UNLOCKED_PRODUCTION_FILE, NEW_SUPPORT_FILE, '.agent-runs/dev_none_green.md']) {
		for (const tool of ['Write', 'Edit']) {
			assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload(tool, path), ALLOW, `${tool} ${path}`);
		}
		assertWithEnv(env, TEST_WRITES_HOOK, patchBody(path), ALLOW, `patch ${path}`);
		assertWithEnv(env, TEST_WRITES_HOOK, bash(`echo x > ${path}`), ALLOW, `redirect ${path}`);
	}
	assertWithEnv(env, TEST_WRITES_HOOK, bash(`cat ${LOCKED_FILES[0]}`), ALLOW, 'a read of a locked file');
	assertWithEnv(env, TEST_WRITES_HOOK, bash(`git diff -- ${LOCKED_FILES[1]}`), ALLOW, 'a diff of a locked file');
});

test('block-test-writes should allow every write when no red lock file exists', () => {
	const env = lockedProject({});
	for (const path of [...LOCKED_FILES, NEW_TEST_FILE, NEW_SUPPORT_FILE, 'apps/web/src/features/x/Foo.test.tsx', 'ui-evidence/EVAL-1/web-01.png']) {
		assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', path), ALLOW, `Write ${path}`);
		assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Edit', path), ALLOW, `Edit ${path}`);
		assertWithEnv(env, TEST_WRITES_HOOK, bash(`echo x > ${path}`), ALLOW, `redirect ${path}`);
		assertWithEnv(env, TEST_WRITES_HOOK, bash(`rm ${path}`), ALLOW, `rm ${path}`);
	}
});

test('block-test-writes should allow a write again when the red lock file is deleted', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', LOCKED_FILES[0]), BLOCK, 'locked');
	rmSync(join(env.CLAUDE_PROJECT_DIR, LOCK_FILE));
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', LOCKED_FILES[0]), ALLOW, 'lock deleted');
});

test('block-source-writes with the orchestrator argument should act only on calls whose agent_type is the orchestrator or missing', () => {
	const commands = [
		['redirect into a fixture root', 'echo x > services/a.ts'],
		['cp into a fixture root', 'cp a.ts services/a.ts'],
	];
	for (const [label, command] of commands) {
		for (const agentType of ['developer']) {
			assertWithEnv(
				fixtureEnv,
				'block-source-writes.sh orchestrator',
				{ ...bash(command), agent_type: agentType },
				ALLOW,
				`${label}: agent_type ${agentType}`,
			);
		}
		assertWithEnv(
			fixtureEnv,
			'block-source-writes.sh orchestrator',
			{ ...bash(command), agent_type: 'orchestrator' },
			BLOCK,
			`${label}: agent_type orchestrator`,
		);
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), BLOCK, `${label}: no agent_type`);
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', { ...bash(command), agent_type: '' }, BLOCK, `${label}: empty agent_type`);
	}
});

test('block-source-writes with the orchestrator argument should apply the agent_type rule to an apply_patch payload into a code root', () => {
	const payload = { tool_name: 'apply_patch', tool_input: { patch: updatePatch('services/a.ts') } };
	assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', { ...payload, agent_type: 'orchestrator' }, BLOCK, 'agent_type orchestrator');
	assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', { ...payload, agent_type: 'developer' }, ALLOW, 'agent_type developer');
});

test('block-source-writes without an argument should block whatever agent_type says', () => {
	const command = 'echo x > services/a.ts';
	for (const agentType of ['developer', 'orchestrator', '']) {
		assertWithEnv(
			fixtureEnv,
			'block-source-writes.sh',
			{ ...bash(command), agent_type: agentType },
			BLOCK,
			`agent_type ${JSON.stringify(agentType)}`,
		);
	}
	assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash(command), BLOCK, 'no agent_type');
});

test('block-source-writes should take its code roots from the binding when the project is a fixture', () => {
	const blocked = [
		['redirect into a fixture root', 'echo x > services/a.ts'],
		['sed -i into the second fixture root', 'sed -i s/a/b/ lib/a.ts'],
		['mv into a fixture root', 'mv a.ts services/a.ts'],
	];
	for (const [label, command] of blocked) {
		assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash(command), BLOCK, label);
	}
	const allowed = [
		['redirect into a Fluxput root that is no fixture root', 'echo x > apps/web/src/a.ts'],
		['read of a fixture root', 'cat services/a.ts'],
		['progress write', 'echo x > .agent-runs/report.md'],
		['git status', 'git status'],
	];
	for (const [label, command] of allowed) {
		assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash(command), ALLOW, label);
	}
	assertWithEnv(fixtureEnv, 'block-source-writes.sh', patch(patchHeader('services/a.ts')), BLOCK, 'patch into a fixture root');
	assertWithEnv(fixtureEnv, 'block-source-writes.sh', patch(patchHeader('apps/web/src/a.ts')), ALLOW, 'patch into a Fluxput root');
});

test('block-source-writes should deny only write-shaped commands when the binding is missing or unreadable', () => {
	for (const [label, env] of [
		['missing', missingBindingEnv],
		['unreadable', unreadableBindingEnv],
	]) {
		assertWithEnv(env, 'block-source-writes.sh', bash('pnpm harness:build'), ALLOW, `${label}: harness build`);
		assertWithEnv(env, 'block-source-writes.sh', bash('git status'), ALLOW, `${label}: git status`);
		assertWithEnv(env, 'block-source-writes.sh', bash('cat apps/web/src/a.ts'), ALLOW, `${label}: read`);
		assertWithEnv(env, 'block-source-writes.sh', bash('echo x > notes.md'), BLOCK, `${label}: redirect`);
		assertWithEnv(env, 'block-source-writes.sh', bash('echo x > apps/web/src/a.ts'), BLOCK, `${label}: redirect into source`);
		assertWithEnv(env, 'block-source-writes.sh', bash('sed -i s/a/b/ docs/a.md'), BLOCK, `${label}: sed -i`);
	}
});

test('block-source-writes should block writes anywhere when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	assertWithEnv(rootEnv, 'block-source-writes.sh', bash('echo x > apps/web/src/a.ts'), BLOCK, 'redirect into a nested path');
	assertWithEnv(rootEnv, 'block-source-writes.sh', patch(patchHeader('apps/web/src/a.ts')), BLOCK, 'patch into a nested path');
	assertWithEnv(rootEnv, 'block-source-writes.sh', bash('cat apps/web/src/a.ts'), ALLOW, 'read of a nested path');
	assertWithEnv(rootEnv, 'block-source-writes.sh', bash('echo x > docs/a.md'), BLOCK, 'redirect into docs');
	assertWithEnv(
		rootEnv,
		'block-source-writes.sh',
		bash('echo x > .agent-runs/a.md && echo y > src/b.ts'),
		BLOCK,
		'progress write chained with a source write',
	);
});

test('block-source-writes should allow progress writes when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	assertWithEnv(rootEnv, 'block-source-writes.sh', bash("printf '%s\\n' x >> .agent-runs/metrics_none.md"), ALLOW, 'shell append into .agent-runs');
});

test('block-source-writes should allow a write of one tasks file for the orchestrator under a source root', () => {
	const heredoc = "cat > tasks/EVAL-1.md <<'EOF'\nStatus: done\nEOF";
	for (const [label, command] of [
		['heredoc', heredoc],
		['redirection', 'echo x > tasks/EVAL-1.md'],
	]) {
		assertWithEnv(
			fixtureEnv,
			'block-source-writes.sh orchestrator',
			{ ...bash(command), agent_type: 'orchestrator' },
			ALLOW,
			`${label}: agent_type orchestrator`,
		);
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), ALLOW, `${label}: no agent_type`);
	}
});

test('block-source-writes should allow a write of one tasks file under a source root without an argument', () => {
	assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash("cat > tasks/EVAL-1.md <<'EOF'\nStatus: done\nEOF"), ALLOW, 'heredoc');
	assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash('echo x > tasks/EVAL-1.md'), ALLOW, 'redirection');
});

test('block-source-writes should allow a write of one tasks file when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	const heredoc = "cat > tasks/EVAL-1.md <<'EOF'\nStatus: done\nEOF";
	for (const script of ['block-source-writes.sh', 'block-source-writes.sh orchestrator']) {
		assertWithEnv(rootEnv, script, bash(heredoc), ALLOW, `${script}: heredoc`);
		assertWithEnv(rootEnv, script, bash('echo x > tasks/EVAL-1.md'), ALLOW, `${script}: redirection`);
	}
});

test('block-source-writes should allow a write of one tasks file whose command names a source root', () => {
	for (const [label, command] of [
		['heredoc', "cat > tasks/EVAL-1.md <<'EOF'\nTouch services/a.ts\nEOF"],
		['redirection', 'echo services/a.ts > tasks/EVAL-1.md'],
	]) {
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), ALLOW, `orchestrator: ${label}`);
		assertWithEnv(
			fixtureEnv,
			'block-source-writes.sh orchestrator',
			{ ...bash(command), agent_type: 'orchestrator' },
			ALLOW,
			`orchestrator agent_type: ${label}`,
		);
		assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash(command), ALLOW, `no argument: ${label}`);
	}
});

test('block-source-writes should block a tasks write that follows a change of directory into a source root', () => {
	for (const command of ['cd services/sub && echo x > tasks/a.md', 'pushd services/sub; echo x > tasks/a.md']) {
		assertWithEnv(fixtureEnv, 'block-source-writes.sh', bash(command), BLOCK, command);
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), BLOCK, `orchestrator: ${command}`);
	}
});

test('block-source-writes should keep blocking other code-root writes next to the tasks exception', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	for (const command of ['echo x > apps/web/src/a.ts', 'echo x > tasks/sub/EVAL-1.md', 'echo x > tasks/../x']) {
		assertWithEnv(rootEnv, 'block-source-writes.sh', bash(command), BLOCK, `root: ${command}`);
		assertWithEnv(rootEnv, 'block-source-writes.sh orchestrator', bash(command), BLOCK, `root orchestrator: ${command}`);
	}
	assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash('echo x > services/a.ts'), BLOCK, 'fixture root orchestrator');
});

test('block-source-writes should block an append to a tasks subpath and a tasks write chained with a code write when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	for (const command of ['echo x >> tasks/a/b.md', 'echo x > tasks/EVAL-1.md && echo y > src/a.ts', 'echo x > tasks/EVAL-1.md; echo y >> src/a.ts']) {
		assertWithEnv(rootEnv, 'block-source-writes.sh', bash(command), BLOCK, `root: ${command}`);
		assertWithEnv(rootEnv, 'block-source-writes.sh orchestrator', bash(command), BLOCK, `root orchestrator: ${command}`);
	}
});

test('block-source-writes should allow a patch into progress files when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	assertWithEnv(rootEnv, 'block-source-writes.sh', patch(patchHeader('.agent-runs/report.md')), ALLOW, 'patch into .agent-runs');
});

test('block-source-writes should block a patch mixing a progress target with a source target when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	const mixed = patch('*** Begin Patch\n*** Add File: .agent-runs/a.md\n+content\n*** Update File: src/b.ts\n+content\n*** End Patch');
	assertWithEnv(rootEnv, 'block-source-writes.sh', mixed, BLOCK, 'mixed patch');
});

test('block-source-writes should treat progress paths alike for the repository root and a source root', () => {
	for (const roots of [['./'], ['src/']]) {
		const env = projectEnv(JSON.stringify({ code_roots: roots }));
		const label = roots[0];
		assertWithEnv(env, 'block-source-writes.sh', patch(patchHeader('.agent-runs/explorations/idea.md')), ALLOW, `${label}: patch into explorations`);
	}
});

test('block-source-writes should treat a redirect into a progress subfolder alike for the repository root and a source root', () => {
	for (const roots of [['./'], ['src/']]) {
		const env = projectEnv(JSON.stringify({ code_roots: roots }));
		assertWithEnv(env, 'block-source-writes.sh', bash('echo x > .agent-runs/design_x/index.md'), ALLOW, `${roots[0]}: redirect into design folder`);
	}
});

test('block-source-writes should block progress paths that climb out of .agent-runs when the binding code root is the repository root', () => {
	const rootEnv = projectEnv(JSON.stringify({ code_roots: ['./'] }));
	assertWithEnv(rootEnv, 'block-source-writes.sh', patch(patchHeader('.agent-runs/../src/a.ts')), BLOCK, 'patch climbing out');
	assertWithEnv(rootEnv, 'block-source-writes.sh', bash('echo x > .agent-runs/../src/a.ts'), BLOCK, 'redirect climbing out');
});

test('block-source-writes should keep deciding from the generated binding in the Fluxput sandbox', () => {
	assertExit('block-source-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect');
	assertExit('block-source-writes.sh', bash('echo x > docs/foo.md'), ALLOW, 'redirect outside the code roots');
	assertExit('block-source-writes.sh', bash('pnpm harness:build'), ALLOW, 'harness build');
});

test('block-source-writes should resolve the binding from the git top-level when CLAUDE_PROJECT_DIR is unset', () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'binding-git-')));
	fixtureRoots.push(root);
	spawnSync('git', ['init', '-q', root], { encoding: 'utf8' });
	mkdirSync(join(root, '.agent-factory'), { recursive: true });
	writeFileSync(join(root, '.agent-factory', 'binding.json'), JSON.stringify(FIXTURE_BINDING));
	const env = { ...process.env };
	delete env.CLAUDE_PROJECT_DIR;
	const payload = { ...bash('echo x > services/a.ts'), cwd: root };
	assertWithEnv(env, 'block-source-writes.sh', payload, BLOCK, 'fixture root through the git top-level');
	assertWithEnv(env, 'block-source-writes.sh', { ...bash('echo x > apps/web/src/a.ts'), cwd: root }, ALLOW, 'Fluxput root is not a fixture root');
});

test('block-source-writes decisions are unchanged', () => {
	assertExit('block-source-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect');
	assertExit('block-source-writes.sh', bash('sed -i s/a/b/ packages/shared/src/x.ts'), BLOCK, 'sed source');
	assertExit('block-source-writes.sh', bash('echo x > .agent-runs/report.md'), ALLOW, 'progress write');
	assertExit('block-source-writes.sh', bash('git status'), ALLOW, 'git status');
	assertExit('block-source-writes.sh', patch(patchHeader('apps/web/src/foo.ts')), BLOCK, 'patch source');
	assertExit('block-source-writes.sh', patch(patchHeader('.agent-runs/report.md')), ALLOW, 'patch progress');
});

test('block-source-writes blocks a orchestrator Bash write or move under a code root and allows a progress write', () => {
	assertExit('block-source-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect');
	assertExit('block-source-writes.sh', bash('mv apps/web/src/a.ts apps/web/src/b.ts'), BLOCK, 'mv source');
	assertExit('block-source-writes.sh', bash('echo x > .agent-runs/report.md'), ALLOW, 'progress write');
	assertExit('block-source-writes.sh', bash('git status'), ALLOW, 'git status');
});

test('block-source-writes allows a quoted-heredoc cat write into a progress file whatever the body names', () => {
	const body = 'Read apps/backend/docs/architecture.md\nRead packages/shared/docs/conventions.md\nEOF';
	assertExit(
		'block-source-writes.sh',
		bash(`cat > .agent-runs/digest_none_backend.md <<'EOF'\n${body}`),
		ALLOW,
		'heredoc overwrite naming code roots',
	);
	assertExit('block-source-writes.sh', bash(`cat >> .agent-runs/digest_none_backend.md <<'EOF'\n${body}`), ALLOW, 'heredoc append naming code roots');
	assertExit(
		'block-source-writes.sh',
		bash(`cat > .agent-runs/digest_none_web.md <<'EOF'\nRead apps/web/docs/conventions.md\nUse \`FormField\` > \`FormItem\`\nEOF`),
		ALLOW,
		'heredoc body with spaced angle bracket',
	);
});

test('block-source-writes blocks a printf append into a progress file when the text names a code root', () => {
	assertExit(
		'block-source-writes.sh',
		bash("printf '%s\\n' 'apps/web/src/x.ts' >> .agent-runs/metrics_none.md"),
		BLOCK,
		'printf append naming a code root is not the heredoc exception',
	);
});

test('block-source-writes blocks a heredoc write whose file name carries a shell metacharacter', () => {
	const tail = "<<'EOF'\necho x > apps/web/src/x.ts\nEOF";
	const names = [
		['semicolon chain', `a.md;bash${'$'}{IFS}-s${'$'}{IFS}x.md`],
		['dollar', 'a$x.md'],
		['braces', 'a{b,c}.md'],
		['pipe', 'a.md|bash'],
	];
	for (const [label, name] of names) {
		assertExit('block-source-writes.sh', bash(`cat > .agent-runs/${name} ${tail}`), BLOCK, label);
	}
});

test('block-source-writes allows a read-only command whose quoted argument holds an angle bracket', () => {
	assertExit('block-source-writes.sh', bash("git log -S'Promise<void>' -- apps/backend/src"), ALLOW, 'git log pickaxe');
	assertExit('block-source-writes.sh', bash("git grep -n 'Nullable<string>' -- apps/backend/src"), ALLOW, 'git grep');
});

test('block-source-writes blocks a heredoc fed to a shell or any command that is not the progress cat write', () => {
	const cases = [
		['bash heredoc writing source', "bash <<'EOF'\necho x > apps/web/src/x.ts\nEOF"],
		['sh heredoc with sed -i', 'sh <<EOF\nsed -i s/a/b/ apps/web/src/x.ts\nEOF'],
		['heredoc piped to bash', "cat <<'EOF' | bash\necho x > apps/web/src/x.ts\nEOF"],
		['quoted heredoc into the old openspec/progress path', "cat > openspec/progress/x.md <<'EOF'\nRead apps/web/docs/a.md\nUse A > B\nEOF"],
		['unquoted delimiter', 'cat > .agent-runs/x.md <<EOF\nRead apps/web/docs/a.md\nUse A > B\nEOF'],
		[
			'command chained after the terminator',
			"cat > .agent-runs/x.md <<'EOF'\nRead apps/web/docs/a.md\nUse A > B\nEOF\ncp apps/web/src/a.ts apps/web/src/b.ts",
		],
		['pipe to bash after the terminator', "cat > .agent-runs/x.md <<'EOF'\nRead apps/web/docs/a.md\nUse A > B\nEOF | bash"],
		['chained command on the first line', "cat > .agent-runs/x.md <<'EOF' && echo y > apps/web/src/x.ts\nRead apps/web/docs/a.md\nEOF"],
		['name with a slash', "cat > .agent-runs/sub/x.md <<'EOF'\nRead apps/web/docs/a.md\nUse A > B\nEOF"],
		['name with a parent segment', "cat > .agent-runs/../x.md <<'EOF'\nRead apps/web/docs/a.md\nUse A > B\nEOF"],
	];
	for (const [label, command] of cases) {
		assertExit('block-source-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-source-writes still blocks a code-root-naming Bash command with a redirection or writer outside .agent-runs/', () => {
	const cases = [
		['mixed redirection targets', 'echo x > .agent-runs/x.md && echo y > apps/web/src/x.ts'],
		['parent-segment escape', 'echo x > .agent-runs/../../apps/web/src/x.ts'],
		['progress heredoc chained with tee', "cat > .agent-runs/x.md <<'EOF'\napps/web/src/x.ts\nEOF\necho y | tee apps/web/src/x.ts"],
		['redirect to tmp', 'pnpm --filter backend test apps/backend/tests/x.test.ts > /tmp/out.txt'],
	];
	for (const [label, command] of cases) {
		assertExit('block-source-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-source-writes keeps blocking other writers and non-progress targets next to a progress redirection', () => {
	const cases = [
		['append to progress plus dev null redirect', 'echo apps/web/src/x.ts >> .agent-runs/x.md && echo y > /dev/null'],
		['leading cp with progress redirect', 'cp apps/web/src/a.ts apps/web/src/b.ts && echo x > .agent-runs/x.md'],
		['leading mv with progress redirect', 'mv apps/web/src/a.ts apps/web/src/b.ts && echo x > .agent-runs/x.md'],
		['sed -i with progress redirect', 'sed -i s/a/b/ apps/web/src/x.ts && echo x > .agent-runs/x.md'],
		['progress append then code-root append', 'echo x >> .agent-runs/x.md && echo y >> packages/shared/src/x.ts'],
	];
	for (const [label, command] of cases) {
		assertExit('block-source-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-source-writes blocks progress redirections that are not the heredoc exception when the text names code roots', () => {
	assertExit(
		'block-source-writes.sh',
		bash('echo apps/web/src/x.ts > .agent-runs/a.md && echo packages/shared/src/y.ts >> .agent-runs/b.md'),
		BLOCK,
		'progress redirections outside the heredoc exception',
	);
});

test('block-source-writes allows a read-only command that names a code root without any redirection', () => {
	assertExit('block-source-writes.sh', bash('grep -rn foo apps/web/src'), ALLOW, 'read-only command');
});

test('block-source-writes blocks a redirection with no space after the operator next to a progress redirection', () => {
	assertExit('block-source-writes.sh', bash('echo y >apps/web/src/x.ts && echo x > .agent-runs/a.md'), BLOCK, 'unspaced redirect');
	assertExit('block-source-writes.sh', bash('echo y >>apps/web/src/x.ts && echo x > .agent-runs/a.md'), BLOCK, 'unspaced append');
});

test('block-source-writes blocks a heredoc whose command line redirects to a code root', () => {
	const body = 'Read apps/web/docs/conventions.md\nUse `FormField` > `FormItem`\nEOF';
	assertExit('block-source-writes.sh', bash(`cat <<'EOF' > apps/web/src/x.ts\n${body}`), BLOCK, 'heredoc with code-root redirect on command line');
	assertExit(
		'block-source-writes.sh',
		bash(`cat <<'EOF' > .agent-runs/a.md\n${body}\necho y > apps/web/src/x.ts`),
		BLOCK,
		'redirect after the heredoc terminator',
	);
});

test('block-source-writes keeps the base rule for a spaced redirection that also duplicates a fd', () => {
	assertExit(
		'block-source-writes.sh',
		bash('pnpm --filter backend test apps/backend/tests/x.test.ts > .agent-runs/out.md 2>&1'),
		BLOCK,
		'spaced redirect with fd duplication',
	);
});

test('block-source-writes allows a verify-runner final-run log redirecting stdout and stderr into .agent-runs/', () => {
	assertExit(
		'block-source-writes.sh',
		bash(
			'pnpm --dir apps/backend vitest run --config vitest.config.integration.mts --retry=0 tests/integration/foo/bar.integration.test.ts > .agent-runs/verify_none_final1_backend.log 2>&1',
		),
		ALLOW,
		'final-run log redirect',
	);
});

test('block-source-writes still blocks a source-naming redirection whose target leaves .agent-runs/', () => {
	const cases = [
		['log redirect into a code root', 'pnpm --dir apps/backend vitest run tests/integration/foo/bar.integration.test.ts > apps/backend/x.log 2>&1'],
		[
			'log redirect escaping by parent segment',
			'pnpm --dir apps/backend vitest run tests/integration/foo/bar.integration.test.ts > .agent-runs/../apps/x 2>&1',
		],
	];
	for (const [label, command] of cases) {
		assertExit('block-source-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-non-progress-writes denies a Write or Edit tool call whose file_path is outside .agent-runs/', () => {
	const outside = [
		'apps/web/src/x.ts',
		'harness/roles/orchestrator.md',
		'openspec/progress/review_x.md',
		join(repoRoot, 'apps', 'web', 'src', 'x.ts'),
	];
	for (const filePath of outside) {
		assertExit('block-non-progress-writes.sh', { tool_name: 'Write', tool_input: { file_path: filePath, content: 'x' } }, BLOCK, `Write ${filePath}`);
		assertExit(
			'block-non-progress-writes.sh',
			{ tool_name: 'Edit', tool_input: { file_path: filePath, old_string: 'a', new_string: 'b' } },
			BLOCK,
			`Edit ${filePath}`,
		);
	}
});

test('block-non-progress-writes allows a Write or Edit tool call whose file_path is a report under .agent-runs/', () => {
	const filePath = '.agent-runs/review_x.md';
	assertExit('block-non-progress-writes.sh', { tool_name: 'Write', tool_input: { file_path: filePath, content: 'x' } }, ALLOW, `Write ${filePath}`);
	assertExit(
		'block-non-progress-writes.sh',
		{ tool_name: 'Edit', tool_input: { file_path: filePath, old_string: 'a', new_string: 'b' } },
		ALLOW,
		`Edit ${filePath}`,
	);
});

const REVERT_HOOK = 'block-non-progress-writes.sh';
const REVERT_REPORT = '.agent-runs/revert_pr-rollback-assessment.md';

test('block-non-progress-writes allows writes and patches of a progress report and the revert-planner read workflow', () => {
	const allowed = [
		['report redirect', `echo x > ${REVERT_REPORT}`],
		['report append', `echo x >> ${REVERT_REPORT}`],
		['dot-slash report redirect', `echo x > ./${REVERT_REPORT}`],
		['absolute repo report redirect', `echo x > ${join(repoRoot, REVERT_REPORT)}`],
		['report tee', `echo x | tee ${REVERT_REPORT}`],
		['report tee append', `echo x | tee -a ${REVERT_REPORT}`],
		['report heredoc', `cat > ${REVERT_REPORT} <<'EOF'\nrollback $(none)\nEOF`],
		['patch new report', patchBody(REVERT_REPORT)],
		['patch existing report', patch(updatePatch(REVERT_REPORT))],
		['dot-slash patch report', patchBody(`./${REVERT_REPORT}`)],
		['absolute patch report', patchBody(join(repoRoot, REVERT_REPORT))],
		['apply_patch heredoc report', applyPatchHeredoc(updatePatch(REVERT_REPORT))],
		['rm report', `rm ${REVERT_REPORT}`],
		['changed migrations', 'git diff --name-only --diff-filter=AM abc1234...HEAD -- apps/backend/prisma/migrations'],
		['migrations at a sha', 'git ls-tree abc1234 apps/backend/prisma/migrations/'],
		['merge base', 'git merge-base origin/develop HEAD'],
		['schema at a sha', 'git show abc1234:apps/backend/prisma/schema.prisma'],
		['cat migrations', 'cat apps/backend/prisma/migrations/20260101000000_x/migration.sql'],
		['rg migrations', 'rg -n "DROP COLUMN" apps/backend/prisma/migrations'],
		['graph unpack', 'pnpm graph:unpack'],
		['graphify explain', 'graphify explain WorkOrder'],
		['graphify path', 'graphify path "WorkOrder" "Asset"'],
		['pinned graphify install', "uv tool install 'graphifyy[sql,terraform]==0.9.62'"],
		['stderr to dev null', 'cat apps/backend/prisma/schema.prisma 2>/dev/null'],
	];
	for (const [label, payloadOrCommand] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit(REVERT_HOOK, payload, ALLOW, label);
	}
});

test('block-non-progress-writes denies a patch whose target is outside .agent-runs/', () => {
	const blocked = [
		['patch outside progress through a parent segment', patchBody('.agent-runs/../../docs/learnings/cursor.md')],
		['learnings patch', patchBody('docs/learnings/cursor.md')],
		['migration sql patch', patch(updatePatch('apps/backend/prisma/migrations/20260101000000_x/migration.sql'))],
		['patch source', patchBody('apps/backend/src/a.ts')],
		['apply_patch heredoc source', bash(applyPatchHeredoc(updatePatch('apps/backend/src/a.ts')))],
	];
	for (const [label, payload] of blocked) {
		assertExit(REVERT_HOOK, payload, BLOCK, label);
	}
	assertExit(REVERT_HOOK, patchBody('.agent-runs/impl_x_batch1.md'), ALLOW, 'patch another progress report');
});

function runDispatch(agentType, payload) {
	const result = spawnSync('bash', [join(hooksDir, 'codex-dispatch.sh')], {
		input: JSON.stringify({ agent_type: agentType, ...payload }),
		encoding: 'utf8',
		cwd: repoRoot,
		env: { ...process.env, CLAUDE_PROJECT_DIR: hookSandbox },
	});
	return { code: result.status, stderr: result.stderr };
}

test('codex-dispatch revert-planner arm allows its report and blocks source writes, a learnings patch and verification', () => {
	const allowed = [
		['report redirect', bash(`echo x > ${REVERT_REPORT}`)],
		['report patch', patchBody(REVERT_REPORT)],
		['read workflow', bash('git merge-base origin/develop HEAD')],
	];
	for (const [label, payload] of allowed) {
		assert.equal(runDispatch('revert-planner', payload).code, ALLOW, `revert-planner: ${label}`);
	}
	const blocked = [
		['source redirect', bash('echo x > apps/backend/src/a.ts')],
		['source patch', patchBody('apps/backend/src/a.ts')],
		['learnings patch', patchBody('docs/learnings/cursor.md')],
		['backend test', bash('pnpm --filter backend test')],
		['ts-check', bash('pnpm ts-check')],
	];
	for (const [label, payload] of blocked) {
		const { code, stderr } = runDispatch('revert-planner', payload);
		assert.equal(code, BLOCK, `revert-planner: ${label}`);
		assert.match(stderr, /^Blocked:/, `revert-planner: ${label} is denied by a hook, not by a crash`);
	}
});

const DELIVERER_HOOKS = ['block-source-writes.sh', 'block-non-progress-writes.sh', 'block-verification.sh'];
const DELIVERER_REPORT = '.agent-runs/deliver_flux-2764.md';

test('codex-dispatch deliverer arm allows its report and blocks source writes, a learnings patch and verification', () => {
	const allowed = [
		['report redirect', bash(`echo x > ${DELIVERER_REPORT}`)],
		['report patch', patchBody(DELIVERER_REPORT)],
		['read workflow', bash('git merge-base origin/develop HEAD')],
	];
	for (const [label, payload] of allowed) {
		assert.equal(runDispatch('deliverer', payload).code, ALLOW, `deliverer: ${label}`);
	}
	const blocked = [
		['source redirect', bash('echo x > apps/backend/src/a.ts')],
		['source patch', patchBody('apps/backend/src/a.ts')],
		['learnings patch', patchBody('docs/learnings/cursor.md')],
		['backend test', bash('pnpm --filter backend test')],
		['ts-check', bash('pnpm ts-check')],
	];
	for (const [label, payload] of blocked) {
		const { code, stderr } = runDispatch('deliverer', payload);
		assert.equal(code, BLOCK, `deliverer: ${label}`);
		assert.match(stderr, /^Blocked:/, `deliverer: ${label} is denied by a hook, not by a crash`);
	}
});

const DELIVERER_COMMANDS = [
	['git add a path', 'git add apps/web/src/x.ts'],
	['git commit with a message', 'git commit -m "feat(web): deliver x"'],
	['git commit concluding a merge', 'git commit --no-edit'],
	['git log of the block', 'git log --oneline origin/develop..HEAD'],
	['git status', 'git status --short'],
	['current branch', 'git rev-parse --abbrev-ref HEAD'],
	['head sha', 'git rev-parse HEAD'],
	['remote head of the push target', 'git ls-remote origin feature/EVAL-2764-deliverer'],
	['fetch the base', 'git fetch --no-tags origin develop'],
	['base ancestor check', 'git merge-base --is-ancestor origin/develop HEAD'],
	['base merge', 'git merge --no-commit --no-edit origin/develop'],
	['staged merge paths', 'git diff --name-only --cached'],
	['client generation after a base merge', 'pnpm --filter backend prisma:generate'],
	['diff stat of the block', 'git diff --stat origin/develop...HEAD'],
	['git push setting upstream', 'git push -u origin feature/EVAL-2764-deliverer'],
	['git push to the harness-wired branch', 'git push origin HEAD:claude/deliver-x'],
	['watch-run tests', 'node .agent-factory/bin/watch-run.mjs tests --repo acme/app --sha abc1234 --deadline-minutes 9'],
	['run jobs listing', `gh api "repos/{owner}/{repo}/actions/runs/123/jobs?per_page=100" --jq '.jobs[] | {name,conclusion,id}'`],
	[
		'nightly runs listing',
		`gh api "repos/{owner}/{repo}/actions/workflows/nightly-burn-in.yml/runs?event=workflow_dispatch&branch=develop&status=completed&per_page=1" --jq '.workflow_runs[] | {id,head_sha,html_url}'`,
	],
	[
		'open repair pull requests',
		`gh api "repos/{owner}/{repo}/issues?labels=nightly-repair&state=open&per_page=10" --jq '.[] | select(.pull_request) | {number,html_url}'`,
	],
	[
		'pull request create',
		`gh api -X POST repos/{owner}/{repo}/pulls -f title='feat(web): deliver x (EVAL-2764)' -f head=feature/EVAL-2764-deliverer -f base=develop -f body='Summary'`,
	],
	['pull request body update', `gh api -X PATCH repos/{owner}/{repo}/pulls/42 -f body='Summary'`],
	['pull request state', `gh api repos/{owner}/{repo}/pulls/42 --jq '{draft, head: .head.sha, mergeable_state}'`],
	['pull request ready for review', 'gh pr ready 42'],
	['pull request back to draft', 'gh pr ready --undo 42'],
	['copilot code review ready for review', 'gh api -X POST repos/{owner}/{repo}/pulls/42/ccr/ready_for_review'],
	['copilot code review convert to draft', 'gh api -X POST repos/{owner}/{repo}/pulls/42/ccr/convert_to_draft'],
	['rerun failed jobs', 'gh api -X POST repos/{owner}/{repo}/actions/runs/123/rerun-failed-jobs'],
	['visual baselines label', `gh api -X POST repos/{owner}/{repo}/issues/42/labels -f 'labels[]=update-visual-baselines'`],
	['ui evidence sticky comment', `gh api repos/{owner}/{repo}/issues/42/comments --jq '.[] | {url: .html_url, body: .body}'`],
	[
		'fetch and extract the ui evidence captures',
		'git fetch --depth 1 origin ui-evidence && git archive --format=tar origin/ui-evidence pr-42/abc1234 | tar -x -C /tmp/ui-evidence-scratch',
	],
	[
		'run metrics section',
		'node .agent-factory/bin/run-metrics.mjs section ~/.cache/fluxput/otel-events.jsonl .agent-runs/metrics_none.md --base origin/develop',
	],
	['progress cleanup', 'pnpm progress:clean'],
];

test('the deliverer hooks let through the delivery commands the deliverer runs', () => {
	for (const hook of DELIVERER_HOOKS) {
		for (const [label, command] of DELIVERER_COMMANDS) {
			assertExit(hook, bash(command), ALLOW, label);
		}
	}
});

test('codex-dispatch deliverer arm lets through the delivery commands the deliverer runs', () => {
	for (const [label, command] of DELIVERER_COMMANDS) {
		assert.equal(runDispatch('deliverer', bash(command)).code, ALLOW, `deliverer: ${label}`);
	}
});

function claudeTierModel(tier) {
	const match = new RegExp(`^ {2}${tier}: (.+)$`, 'm').exec(readFileSync(join(repoRoot, 'agent-factory', 'providers', 'claude.yaml'), 'utf8'));
	assert.notEqual(match, null, `claude provider maps the ${tier} tier`);
	return match[1];
}

test('the claude build renders the deliverer agent on the light tier model with the three read-only hooks', () => {
	const agent = builtAgent(repoRoot, 'deliverer');
	assert.match(agent, new RegExp(`^model: ${claudeTierModel('light')}$`, 'm'), 'deliverer model is the light tier model');
	assert.match(agent, /^effort: medium$/m, 'deliverer effort is balanced');
	assert.deepEqual(
		frontmatterHookCommands(agent),
		DELIVERER_HOOKS.map((hook) => `$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/${hook}`),
	);
});

test('should render the finding-verifier agent on the support tier model when the claude build runs', () => {
	const supportModel = /^ {2}support: (.+)$/m.exec(readFileSync(join(repoRoot, 'agent-factory', 'providers', 'claude.yaml'), 'utf8'));
	assert.notEqual(supportModel, null, 'claude provider maps the support tier');
	assert.match(builtAgent(repoRoot, 'finding-verifier'), new RegExp(`^model: ${supportModel[1]}$`, 'm'));
});

test('should render the revert-planner agent on the light tier model when the claude build runs', () => {
	assert.match(builtAgent(repoRoot, 'revert-planner'), new RegExp(`^model: ${claudeTierModel('light')}$`, 'm'));
});

const VERIFY_RUNNER_REPORT = '.agent-runs/verify_none_run1.md';

test('should render the verify-runner agent on the light tier model with the source and progress write fences and without block-verification when the claude build runs', () => {
	const agent = builtAgent(repoRoot, 'verify-runner');
	assert.match(agent, new RegExp(`^model: ${claudeTierModel('light')}$`, 'm'), 'verify-runner model is the light tier model');
	const commands = frontmatterHookCommands(agent);
	assert.ok(commands.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-source-writes.sh'), `verify-runner hooks: ${commands.join(', ')}`);
	assert.ok(
		commands.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-non-progress-writes.sh'),
		`verify-runner hooks: ${commands.join(', ')}`,
	);
	assert.equal(
		commands.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-verification.sh'),
		false,
		`verify-runner hooks: ${commands.join(', ')}`,
	);
});

test('should let the verify-runner run verification and write its report, and block source writes and writes outside .agent-runs/, when codex-dispatch runs its arm', () => {
	const allowed = [
		['wrapped declared check', bash('node .agent-factory/bin/run-state.mjs verify gate -- pnpm test')],
		['harness test', bash('pnpm harness:test')],
		['ui evidence coverage check', bash('node scripts/ci/check-ui-evidence-coverage.mjs --base origin/develop')],
		['report Write', { tool_name: 'Write', tool_input: { file_path: VERIFY_RUNNER_REPORT, content: 'x' } }],
		['report patch', patchBody(VERIFY_RUNNER_REPORT)],
	];
	for (const [label, payload] of allowed) {
		assert.equal(runDispatch('verify-runner', payload).code, ALLOW, `verify-runner: ${label}`);
	}
	const blocked = [
		['unwrapped declared check', bash('pnpm test')],
		['source redirect', bash('echo x > apps/backend/src/a.ts')],
		['source patch', patchBody('apps/backend/src/a.ts')],
		['Write outside progress', { tool_name: 'Write', tool_input: { file_path: 'docs/learnings/cursor.md', content: 'x' } }],
		['patch outside progress', patchBody('docs/learnings/cursor.md')],
	];
	for (const [label, payload] of blocked) {
		const { code, stderr } = runDispatch('verify-runner', payload);
		assert.equal(code, BLOCK, `verify-runner: ${label}`);
		assert.match(stderr, /^Blocked:/, `verify-runner: ${label} is denied by a hook, not by a crash`);
	}
});

test('the codex build renders the deliverer agent', () => {
	assert.ok(
		buildCodexManifest(repoRoot).files.some((entry) => entry.path === '.codex/agents/deliverer.toml'),
		'.codex/agents/deliverer.toml is not built',
	);
});

test('should run the codex deliverer agent in the workspace-write sandbox when it commits and pushes', () => {
	const file = buildCodexManifest(repoRoot).files.find((entry) => entry.path === '.codex/agents/deliverer.toml');
	assert.notEqual(file, undefined, '.codex/agents/deliverer.toml is not built');
	assert.match(file.content.toString('utf8'), /^sandbox_mode = "workspace-write"$/m);
});

test('should give only the codex deliverer agent network access in its workspace-write sandbox when it pushes and calls the forge', () => {
	const agents = buildCodexManifest(repoRoot).files.filter((entry) => /^\.codex\/agents\/[^/]+\.toml$/.test(entry.path));
	const deliverer = agents.find((entry) => entry.path === '.codex/agents/deliverer.toml');
	assert.notEqual(deliverer, undefined, '.codex/agents/deliverer.toml is not built');
	assert.match(deliverer.content.toString('utf8'), /\n\[sandbox_workspace_write\]\nnetwork_access = true\n*$/);
	for (const agent of agents.filter((entry) => entry !== deliverer)) {
		assert.doesNotMatch(agent.content.toString('utf8'), /sandbox_workspace_write|network_access/, `${agent.path} carries a sandbox network setting`);
	}
});

test('block-non-progress-writes denies a file-tool or patch target that leaves .agent-runs/ through a parent segment, .git or an absolute path outside the repository', () => {
	const escaping = [
		['parent segment', '.agent-runs/../../apps/web/src/x.ts'],
		['parent segment back into progress', '.agent-runs/../.agent-runs/x.md'],
		['git directory under progress', '.agent-runs/.git/config'],
		['nested git directory under progress', '.agent-runs/sub/.git/hooks/pre-commit'],
		['absolute path outside the repository', '/etc/.agent-runs/x.md'],
		['absolute temp path outside the repository', join(hookSandbox, '.agent-runs', 'x.md')],
	];
	for (const [label, target] of escaping) {
		assertExit(REVERT_HOOK, { tool_name: 'Write', tool_input: { file_path: target, content: 'x' } }, BLOCK, `Write ${label}`);
		assertExit(REVERT_HOOK, { tool_name: 'Edit', tool_input: { file_path: target, old_string: 'a', new_string: 'b' } }, BLOCK, `Edit ${label}`);
		assertExit(REVERT_HOOK, { tool_name: 'NotebookEdit', tool_input: { notebook_path: target, new_source: 'x' } }, BLOCK, `NotebookEdit ${label}`);
		assertExit(REVERT_HOOK, patchBody(target), BLOCK, `patch ${label}`);
	}
});

test('block-non-progress-writes allows a file-tool or patch target given as an absolute path under the repository .agent-runs/', () => {
	const target = join(realRepoRoot, '.agent-runs', 'review_x.md');
	assertExit(REVERT_HOOK, { tool_name: 'Write', tool_input: { file_path: target, content: 'x' } }, ALLOW, 'Write absolute progress report');
	assertExit(
		REVERT_HOOK,
		{ tool_name: 'Edit', tool_input: { file_path: target, old_string: 'a', new_string: 'b' } },
		ALLOW,
		'Edit absolute progress report',
	);
	assertExit(REVERT_HOOK, patchBody(target), ALLOW, 'patch absolute progress report');
	assertExit(REVERT_HOOK, patchBody('./.agent-runs/review_x.md'), ALLOW, 'patch dot-slash progress report');
});

test('codex-dispatch passes the developer role to block-unscoped-runs so the developer gets its own decisions', () => {
	const scopedUnitRun = bash('pnpm --filter web exec vitest run src/a.test.ts');
	const scopedLintRun = bash('pnpm biome lint apps/web/src/a.test.ts');
	const unscopedRun = bash('pnpm --filter web exec vitest run');

	assert.equal(runDispatch('developer', scopedUnitRun).code, ALLOW, 'developer: scoped unit run');
	assert.equal(runDispatch('developer', scopedLintRun).code, ALLOW, 'developer: scoped lint run');
	const unscoped = runDispatch('developer', unscopedRun);
	assert.equal(unscoped.code, BLOCK, 'developer: unscoped run');
	assert.match(unscoped.stderr, /^Blocked:/, 'developer: unscoped run is denied by a hook, not by a crash');
});

const SHELL_ONLY_AGENT_HOOKS = [DEVELOPER_RUNS, 'block-source-writes.sh', 'block-verification.sh'];

test('the shell-only agent hooks let a Write or Edit file-tool payload through silently now that the agent matcher sends them the file tools', () => {
	const payloads = [
		['Write', { tool_name: 'Write', agent_type: 'developer', tool_input: { file_path: 'apps/web/src/x.ts', content: 'x' } }],
		['Edit', { tool_name: 'Edit', agent_type: 'developer', tool_input: { file_path: 'apps/web/src/x.ts', old_string: 'a', new_string: 'b' } }],
	];
	for (const hook of SHELL_ONLY_AGENT_HOOKS) {
		for (const [label, payload] of payloads) {
			const result = runHook(hook, payload);
			assert.equal(result.code, ALLOW, `${hook}: ${label} apps/web/src/x.ts: exit`);
			assert.equal(result.stdout, '', `${hook}: ${label} apps/web/src/x.ts: stdout`);
			assert.equal(result.stderr, '', `${hook}: ${label} apps/web/src/x.ts: stderr`);
		}
	}
});

test('block-non-progress-writes fails closed naming jq when jq is missing', () => {
	const directory = pathWithout(['jq']);
	try {
		const result = spawnSync(join(directory, 'bash'), [join(hooksDir, REVERT_HOOK)], {
			input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: '.agent-runs/review_x.md', content: 'x' } }),
			encoding: 'utf8',
			env: { PATH: directory },
		});
		assert.equal(result.status, BLOCK, 'missing jq exit');
		assert.match(result.stderr, /^Blocked:.*jq/, 'missing jq names jq');
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

const PROGRESS_FENCED_CLAUDE_AGENTS = ['reviewer', 'proposal-reviewer', 'reviewer-security', 'design-reviewer', 'finding-verifier'];
const PROGRESS_FENCED_CODEX_TYPES = [...PROGRESS_FENCED_CLAUDE_AGENTS, 'explore'];
const NON_SOURCE_OUTSIDE_PROGRESS = 'docs/learnings/cursor.md';

test('the claude build wires block-non-progress-writes into the reviewer, the proposal reviewer, the security reviewer and the finding-verifier', () => {
	for (const role of PROGRESS_FENCED_CLAUDE_AGENTS) {
		assert.ok(
			frontmatterHookCommands(builtAgent(repoRoot, role)).includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-non-progress-writes.sh'),
			`${role}: block-non-progress-writes is not among its hook commands`,
		);
	}
});

test('codex-dispatch runs block-non-progress-writes for the reviewer, the proposal reviewer, the security reviewer, the finding-verifier and explore', () => {
	assertExit('block-source-writes.sh', patchBody(NON_SOURCE_OUTSIDE_PROGRESS), ALLOW, 'a non-source patch outside progress passes the source fence');
	for (const agentType of PROGRESS_FENCED_CODEX_TYPES) {
		const outside = runDispatch(agentType, patchBody(NON_SOURCE_OUTSIDE_PROGRESS));
		assert.equal(outside.code, BLOCK, `${agentType}: patch ${NON_SOURCE_OUTSIDE_PROGRESS}`);
		assert.match(outside.stderr, /^Blocked:/, `${agentType}: denied by a hook, not by a crash`);
		assert.equal(runDispatch(agentType, patchBody('.agent-runs/review_x.md')).code, ALLOW, `${agentType}: progress patch`);
	}
});

test('block-verification blocks the verification commands the revert-planner must never run', () => {
	for (const command of ['pnpm --filter backend test', 'pnpm ts-check', 'pnpm test']) {
		assertExit('block-verification.sh', bash(command), BLOCK, command);
	}
	assertExit('block-verification.sh', bash('git merge-base origin/develop HEAD'), ALLOW, 'read workflow');
});

const GUARD_HOOK = 'danger-guard.sh';
const guardTmp = realpathSync(mkdtempSync(join(tmpdir(), 'danger-guard-')));
const guardHome = join(guardTmp, 'home', 'dev');
const guardRepo = join(guardHome, 'code', 'fluxput-app');
const guardBackend = join(guardRepo, 'apps', 'backend');
mkdirSync(guardBackend, { recursive: true });
mkdirSync(join(guardRepo, '.agent-runs'), { recursive: true });
spawnSync('git', ['init', '--quiet', guardRepo], { encoding: 'utf8' });

after(() => {
	rmSync(guardTmp, { recursive: true, force: true });
});

function guardEnvWithoutProjectDir(extra) {
	const env = { ...process.env };
	delete env.CLAUDE_CODE_REMOTE;
	delete env.CLAUDE_CODE_SESSION_ATTENDED;
	delete env.HARNESS_PROVIDER;
	delete env.CLAUDE_PROJECT_DIR;
	return { ...env, HOME: guardHome, ...extra };
}

function guardEnv(extra) {
	return guardEnvWithoutProjectDir({ CLAUDE_PROJECT_DIR: hookSandbox, ...extra });
}

function guardPayload(command, cwd) {
	return { tool_input: { command }, cwd };
}

function runGuard(command, cwd, extra) {
	return runHook(GUARD_HOOK, guardPayload(command, cwd), guardEnv(extra));
}

function decisionOf(result) {
	assert.equal(result.code, ALLOW, 'guard exits 0 on a Claude decision');
	assert.notEqual(result.stdout, '', 'guard writes a decision');
	return JSON.parse(result.stdout).hookSpecificOutput;
}

const guardFlagged = [
	['git-reset-hard', 'git reset --hard', guardRepo],
	['git-reset-hard', 'git -C repo reset --hard', guardRepo],
	['git-reset-hard', 'env X=1 git -C r reset --hard', guardRepo],
	['git-push-force', 'git push origin +main', guardRepo],
	['git-push-force', "bash -c 'git push -f'", guardRepo],
	['git-push-force', 'git push --force-with-lease', guardRepo],
	['git-push-delete', 'git push origin --delete feat', guardRepo],
	['git-clean', 'git clean -fd', guardRepo],
	['git-discard-all', 'git checkout -- .', guardRepo],
	['git-discard-all', 'git restore .', guardRepo],
	['git-branch-force-delete', 'git branch -D old', guardRepo],
	['recursive-delete-dangerous', 'rm -rf .', guardRepo],
	['recursive-delete-dangerous', `rm -rf ${join(guardHome, 'code')}`, guardRepo],
	['recursive-delete-dangerous', `rm -rf ${guardHome}`, guardRepo],
	['recursive-delete-dangerous', 'rm -rf "$HOME"', guardRepo],
	['recursive-delete-dangerous', 'rm -rf ~/code', guardRepo],
	['recursive-delete-dangerous', 'rm -rf ~/..', guardRepo],
	['recursive-delete-dangerous', 'rm -r ~/code', guardRepo],
	['recursive-delete-dangerous', `rm -R ${guardHome}`, guardRepo],
	['recursive-delete-dangerous', 'rm -rf ../../..', guardBackend],
	['recursive-delete-dangerous', 'find . -delete', guardRepo],
	['recursive-delete-dangerous', 'find .agent-runs -exec rm -rf ~ {} + -delete', guardRepo],
	['recursive-delete-dangerous', 'find . -name x -exec rm -rf {} ;', guardRepo],
	['recursive-delete-dangerous', 'find . -name x -exec rm -rf {} \\;', guardRepo],
	['recursive-delete-dangerous', "find . -name x -exec rm -rf {} ';' -print", guardRepo],
	['recursive-delete-dangerous', "find . -exec echo {} ';' -exec rm -rf ~ ';'", guardRepo],
	['recursive-delete-dangerous', 'find . -exec echo {} \\; -exec rm -rf ~ \\;', guardRepo],
	['recursive-delete-dangerous', 'find . -exec echo {} + -exec rm -rf ~ +', guardRepo],
	['sql-drop', 'psql -c "DROP TABLE t"', guardRepo],
	['sql-drop', 'dropdb fluxput_dev', guardRepo],
	['prisma-reset', 'npx prisma migrate reset', guardRepo],
	['prisma-reset', 'cd apps/backend && npx prisma migrate reset --force', guardRepo],
	['prisma-reset', 'pnpm --filter backend exec prisma migrate reset', guardRepo],
	['infra-destroy', 'terraform destroy', guardRepo],
	['infra-destroy', 'docker compose down -v', guardRepo],
	['git-reset-hard', '(cd apps/backend && git reset --hard)', guardRepo],
	['git-branch-force-delete', 'for b in a b; do git branch -D "$b"; done', guardRepo],
	['recursive-delete-dangerous', 'if true; then rm -rf .; fi', guardRepo],
	['git-push-force', '{ git push -f; }', guardRepo],
	['git-push-force', '! git push -f', guardRepo],
	['prisma-reset', 'pnpm prisma migrate reset', guardRepo],
	['prisma-reset', 'pnpm --filter backend prisma migrate reset', guardRepo],
	['git-reset-hard', 'timeout 60 git reset --hard', guardRepo],
	['git-discard-all', 'git restore --staged --worktree .', guardRepo],
	['git-discard-all', 'git restore -W .', guardRepo],
	['git-reset-hard', 'function f { git reset --hard; }; f', guardRepo],
	['git-reset-hard', 'time { git reset --hard; }', guardRepo],
	['git-reset-hard', 'coproc git reset --hard', guardRepo],
	['git-reset-hard', 'case $x in a) git reset --hard;; esac', guardRepo],
	['recursive-delete-dangerous', 'rm -rf $S ~', guardRepo],
	['recursive-delete-dangerous', 'rm -rf $S && rm -rf .', guardRepo],
];

test('danger-guard asks for a flagged command when the session is not remote', () => {
	for (const [rule, command, cwd] of guardFlagged) {
		const decision = decisionOf(runGuard(command, cwd));
		assert.equal(decision.hookEventName, 'PreToolUse', `${command}: event`);
		assert.equal(decision.permissionDecision, 'ask', `${command}: ask`);
		assert.ok(decision.permissionDecisionReason.startsWith(`${rule}:`), `${command}: reason names ${rule}`);
	}
});

test('danger-guard asks for a flagged command when the remote session is attended', () => {
	for (const [rule, command, cwd] of guardFlagged) {
		const decision = decisionOf(runGuard(command, cwd, { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_SESSION_ATTENDED: '1' }));
		assert.equal(decision.permissionDecision, 'ask', `${command}: ask`);
		assert.ok(decision.permissionDecisionReason.startsWith(`${rule}:`), `${command}: reason names ${rule}`);
	}
});

test('danger-guard denies a flagged command when the remote session is unattended', () => {
	for (const [rule, command, cwd] of guardFlagged) {
		const decision = decisionOf(runGuard(command, cwd, { CLAUDE_CODE_REMOTE: 'true' }));
		assert.equal(decision.permissionDecision, 'deny', `${command}: deny`);
		assert.ok(decision.permissionDecisionReason.startsWith(`${rule}:`), `${command}: reason names ${rule}`);
		assert.match(decision.permissionDecisionReason, /Safe alternative:/, `${command}: safe alternative`);
	}
});

test('danger-guard exits 2 with a stderr reason under the codex provider', () => {
	for (const [rule, command, cwd] of guardFlagged) {
		const result = runGuard(command, cwd, { HARNESS_PROVIDER: 'codex' });
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.equal(result.stdout, '', `${command}: no stdout`);
		assert.ok(result.stderr.startsWith(`${rule}:`), `${command}: stderr names ${rule}`);
		assert.match(result.stderr, /ask the person in chat/, `${command}: asks the person`);
	}
});

const guardDeniedAlways = [
	['recursive-delete-unprovable', 'rm -rf "$W"'],
	['recursive-delete-unprovable', 'rm -rf $S'],
	['recursive-delete-unprovable', 'rm -rf $S/*'],
	['recursive-delete-unprovable', 'rm -rf `pwd`/x'],
	['recursive-delete-unprovable', 'find "$W" -delete'],
	['recursive-delete-unprovable', 'find . -print0 | xargs -0 rm -rf'],
	['recursive-delete-unprovable', 'ls | xargs rm -rf'],
	['recursive-delete-unprovable', 'S=/tmp/x; rm -rf $S && cd apps && cp a b 2>&1 | tail -3'],
	['cd-with-redirection', 'cd apps/mobile && npm test > out.log'],
	['cd-with-redirection', 'cd apps/mobile && npm test >> out.log'],
	['cd-with-redirection', 'cd apps/mobile && npm test 2> err.log'],
	['cd-with-redirection', 'cd apps/mobile && npm test &> out.log'],
	['cd-with-redirection', 'cd apps/mobile && npm test 2>&1 | tail -3'],
	['cd-with-redirection', 'cd apps/mobile && npm test >/dev/null'],
	['cd-with-redirection', 'cd apps/mobile && npm test 2>/dev/null'],
	['cd-with-redirection', 'ls > out.log; cd apps'],
	['cd-with-redirection', '(cd apps && ls) > out.log'],
];

const DENY_ALWAYS_SESSIONS = [
	['not remote', {}],
	['attended remote', { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_SESSION_ATTENDED: '1' }],
	['unattended remote', { CLAUDE_CODE_REMOTE: 'true' }],
];

const RETRY_REASON = /\. Do not ask the person; rewrite the command and run it again: .+\.$/;
const ASKS_THE_PERSON = /the person confirms|ask the person in chat|Report this denial as an incident/;

test('danger-guard denies a deny-always command with a retry reason in every Claude session', () => {
	for (const [rule, command] of guardDeniedAlways) {
		for (const [session, extra] of DENY_ALWAYS_SESSIONS) {
			const decision = decisionOf(runGuard(command, guardRepo, extra));
			assert.equal(decision.hookEventName, 'PreToolUse', `${session}: ${command}: event`);
			assert.equal(decision.permissionDecision, 'deny', `${session}: ${command}: deny`);
			assert.ok(decision.permissionDecisionReason.startsWith(`${rule}: this command `), `${session}: ${command}: reason names ${rule}`);
			assert.match(decision.permissionDecisionReason, RETRY_REASON, `${session}: ${command}: rewrite and retry`);
			assert.doesNotMatch(decision.permissionDecisionReason, ASKS_THE_PERSON, `${session}: ${command}: never asks the person`);
		}
	}
});

test('danger-guard exits 2 with the retry reason for a deny-always command under the codex provider', () => {
	for (const [rule, command] of guardDeniedAlways) {
		for (const [session, extra] of DENY_ALWAYS_SESSIONS) {
			const result = runGuard(command, guardRepo, { ...extra, HARNESS_PROVIDER: 'codex' });
			assert.equal(result.code, BLOCK, `${session}: ${command}: exit 2`);
			assert.equal(result.stdout, '', `${session}: ${command}: no stdout`);
			assert.ok(result.stderr.startsWith(`${rule}: this command `), `${session}: ${command}: stderr names ${rule}`);
			assert.match(result.stderr.trim(), RETRY_REASON, `${session}: ${command}: rewrite and retry`);
			assert.doesNotMatch(result.stderr, ASKS_THE_PERSON, `${session}: ${command}: never asks the person`);
		}
	}
});

test('danger-guard stays silent on commands that must pass', () => {
	const silent = [
		'echo "git reset --hard"',
		'grep -rn "DROP TABLE" .',
		'git clean -n',
		'rm -rf .agent-runs/*',
		'rm -rf node_modules',
		"find .agent-runs -name '*.md' -delete",
		"find .agent-runs -name '*.md' -exec rm -f {} +",
		'git worktree remove --force /tmp/x',
		'git checkout -- src/a.ts',
		'git reset HEAD~1',
		'git checkout -B develop origin/develop',
		'git restore --staged --worktree -- graphify-out/',
		'echo "(git reset --hard)"',
		'(cd apps/backend && git status)',
		'git restore --staged .',
		'git restore -S .',
		'pnpm install',
		'pnpm --filter backend test',
		'pnpm harness:build',
		'timeout 60 git status',
		'ls | xargs echo',
		'time pnpm --filter backend test',
		'function f { echo hi; }',
		'diff <(ls) <(ls)',
		'cd apps/mobile && npm test',
		'cd apps && echo "a > b"',
		"cd apps && echo 'a > b'",
		'cd apps && echo a \\> b',
		'cd x && diff <(ls) >(cat)',
		'ls > out.log',
		'pnpm --filter backend test 2>&1 | tail -3',
		'rm -rf /tmp/claude-0/x/scratchpad/y',
		'rm -rf .agent-runs/x',
	];
	for (const command of silent) {
		for (const extra of [{}, { CLAUDE_CODE_REMOTE: 'true' }, { HARNESS_PROVIDER: 'codex' }]) {
			const result = runGuard(command, guardRepo, extra);
			assert.equal(result.code, ALLOW, `${command}: exit 0`);
			assert.equal(result.stdout, '', `${command}: no stdout`);
			assert.equal(result.stderr, '', `${command}: no stderr`);
		}
	}
});

const GUARD_BINARIES = new Set([
	'git',
	'rm',
	'find',
	'prisma',
	'npx',
	'pnpm',
	'psql',
	'mysql',
	'dropdb',
	'terraform',
	'docker',
	'docker-compose',
	'xargs',
]);

function markdownFiles(dir) {
	const found = [];
	for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			found.push(...markdownFiles(path));
		} else if (entry.name.endsWith('.md')) {
			found.push(path);
		}
	}
	return found;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function inlineSpans(line) {
	const spans = [];
	let index = 0;
	while (index < line.length) {
		if (line[index] !== '`') {
			index += 1;
			continue;
		}
		let end = index;
		while (line[end] === '`') {
			end += 1;
		}
		const length = end - index;
		let close = -1;
		let cursor = end;
		while (cursor < line.length) {
			if (line[cursor] !== '`') {
				cursor += 1;
				continue;
			}
			let runEnd = cursor;
			while (line[runEnd] === '`') {
				runEnd += 1;
			}
			if (runEnd - cursor === length) {
				close = cursor;
				break;
			}
			cursor = runEnd;
		}
		if (close === -1) {
			index = end;
			continue;
		}
		let content = line.slice(end, close);
		if (content.length > 2 && content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '') {
			content = content.slice(1, -1);
		}
		spans.push(content.trim());
		index = close + length;
	}
	return spans;
}

function commandSpans(text) {
	const spans = [];
	let fence = null;
	for (const line of text.split('\n')) {
		const trimmed = line.trim();
		const run = trimmed.match(/^(`{3,}|~{3,})/);
		if (fence === null && run) {
			fence = { char: run[1][0], length: run[1].length };
		} else if (fence !== null) {
			const closing = trimmed.match(/^(`{3,}|~{3,})\s*$/);
			if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
				fence = null;
			} else {
				spans.push(trimmed.replace(/^\$ /, ''));
			}
		} else {
			spans.push(...inlineSpans(line));
		}
	}
	return spans;
}

function resolvePlaceholders(span) {
	return span.replace(/<[A-Za-z][^<>\s|]*>/g, 'x').replace(/(?<!\$)\{[A-Za-z_][^{}\s]*\}/g, 'x');
}

function rendersProjectTokens(relativePath) {
	if (/^agent-factory\/roles\/[^/]+\.md$/.test(relativePath)) return true;
	const skill = relativePath.match(/^(?:\.agents|agent-factory)\/skills\/([^/]+)\/SKILL\.md$/);
	return skill !== null && PROCESS_SKILLS.includes(skill[1]);
}

function prescribedText(relativePath, text) {
	if (!rendersProjectTokens(relativePath)) return text;
	const binding = loadRepositoryBinding();
	return renderProjectTokens(renderProjectBlocks(text, binding, PROJECT_BLOCK_RENDERERS, relativePath), binding, relativePath);
}

function prescribedCommands() {
	const files = [
		...markdownFiles(join(repoRoot, 'agent-factory', 'roles')),
		...markdownFiles(join(repoRoot, 'agent-factory', 'skills')),
		...markdownFiles(join(repoRoot, '.agents', 'skills')),
		...(existsSync(join(repoRoot, '.claude', 'routines')) ? markdownFiles(join(repoRoot, '.claude', 'routines')) : []),
	];
	const commands = [];
	for (const file of files) {
		const seen = new Set();
		const relativePath = file.slice(repoRoot.length + 1);
		for (const span of commandSpans(prescribedText(relativePath, readFileSync(file, 'utf8')))) {
			const containsGuardedBinary = span.split(/[\s;&|(){}'"`]+/).some((token) => GUARD_BINARIES.has(token));
			if (!containsGuardedBinary || seen.has(span)) {
				continue;
			}
			seen.add(span);
			commands.push({ file: file.slice(repoRoot.length + 1), span, command: resolvePlaceholders(span) });
		}
	}
	return commands;
}

test('commandSpans extracts multi-backtick spans, nested fences and tilde fences', () => {
	assert.deepEqual(commandSpans('run ``pnpm a `b` c`` now'), ['pnpm a `b` c']);
	assert.deepEqual(commandSpans('run `` `pnpm x` `` now'), ['`pnpm x`']);
	assert.deepEqual(commandSpans('run `pnpm build` and `pnpm dev`'), ['pnpm build', 'pnpm dev']);
	assert.deepEqual(commandSpans('a ``` b'), []);
	assert.deepEqual(commandSpans('````markdown\n```bash\npnpm in\n```\n````\n`pnpm after`'), ['```bash', 'pnpm in', '```', 'pnpm after']);
	assert.deepEqual(commandSpans('~~~\n```\n$ pnpm in\n~~~\n`pnpm out`'), ['```', 'pnpm in', 'pnpm out']);
});

test('prescribed commands of roles and process skills are scanned with their project tokens rendered', () => {
	const prefix = loadRepositoryBinding().tracker.issue_prefix;
	const text = 'Run `git log --grep {{project:tracker.issue_prefix}}1`.\n';
	assert.deepEqual(commandSpans(prescribedText('agent-factory/roles/orchestrator.md', text)), [`git log --grep ${prefix}1`]);
	assert.deepEqual(commandSpans(prescribedText('agent-factory/skills/deliver-pr/SKILL.md', text)), [`git log --grep ${prefix}1`]);
	assert.deepEqual(commandSpans(prescribedText('.agents/skills/web-e2e-tests/SKILL.md', text)), ['git log --grep {{project:tracker.issue_prefix}}1']);
	assert.deepEqual(commandSpans(prescribedText('.claude/routines/nightly-repair.md', text)), ['git log --grep {{project:tracker.issue_prefix}}1']);
});

test('danger-guard stays silent on every command the roles, skills and routines prescribe', () => {
	const commands = prescribedCommands();
	assert.ok(commands.length > 50, `extracted ${commands.length} prescribed commands`);
	const judged = new Set();
	for (const { file, span, command } of commands) {
		if (judged.has(command)) {
			continue;
		}
		judged.add(command);
		const result = runGuard(command, repoRoot);
		assert.equal(result.code, ALLOW, `${file}: \`${span}\` exit 0`);
		assert.equal(result.stdout, '', `${file}: \`${span}\` flagged by the guard: ${result.stdout}`);
		assert.equal(result.stderr, '', `${file}: \`${span}\` flagged by the guard: ${result.stderr}`);
	}
});

const documentedLimits = [
	['command substitution $(…)', 'echo $(git reset --hard)'],
	['command substitution in a variable', 'x=$(rm -rf .)'],
	['backticks', 'echo `git reset --hard`'],
	['process substitution <(…)', 'cat <(git reset --hard)'],
	['process substitution >(…)', 'tee >(git reset --hard)'],
	['alias invoked later', "alias nuke='git reset --hard'; nuke"],
	['call to a shell function', 'f() { git reset "$@"; }; f --hard'],
	['heredoc body fed to bash', "bash <<'EOF'\ngit reset --hard\nEOF"],
	['heredoc body fed to psql', "psql <<'SQL'\nTRUNCATE users;\nSQL"],
	['xargs with a literal operand', 'ls | xargs rm -rf x'],
	['xargs in -I mode', 'ls | xargs -I{} rm -rf {}'],
	['xargs in --replace mode', 'ls | xargs --replace rm -rf {}'],
	['earlier cd in the same command', 'cd .. && rm -rf fluxput-app'],
	['git restore --staged only unstages', 'git restore --staged .'],
	['cd with a redirection quoted inside bash -c', "cd apps && bash -c 'ls > out.log'"],
];

test('danger-guard stays silent on one example of each documented limit', () => {
	for (const [limit, command] of documentedLimits) {
		for (const extra of [{}, { CLAUDE_CODE_REMOTE: 'true' }, { HARNESS_PROVIDER: 'codex' }]) {
			const result = runGuard(command, guardRepo, extra);
			assert.equal(result.code, ALLOW, `${limit}: ${command}: exit 0`);
			assert.equal(result.stdout, '', `${limit}: ${command}: no stdout`);
			assert.equal(result.stderr, '', `${limit}: ${command}: no stderr`);
		}
	}
});

const GUARD_CRASH_MESSAGE = /^danger-guard could not inspect the command: \S/;

test('danger-guard fails closed with a message on malformed stdin', () => {
	for (const extra of [{}, { HARNESS_PROVIDER: 'codex' }]) {
		const result = spawnSync('bash', [join(hooksDir, GUARD_HOOK)], {
			input: 'not json',
			encoding: 'utf8',
			env: guardEnv(extra),
		});
		assert.equal(result.status, BLOCK, `malformed stdin exit ${JSON.stringify(extra)}`);
		assert.equal(result.stdout, '', 'malformed stdin stdout');
		assert.match(result.stderr, GUARD_CRASH_MESSAGE, `malformed stdin stderr ${JSON.stringify(extra)}`);
	}
});

test('danger-guard fails closed with a message when node is missing from PATH', () => {
	for (const extra of [{}, { HARNESS_PROVIDER: 'codex' }]) {
		const result = spawnSync('/bin/bash', [join(hooksDir, GUARD_HOOK)], {
			input: JSON.stringify(guardPayload('git reset --hard', guardRepo)),
			encoding: 'utf8',
			env: guardEnv({ PATH: '/nonexistent', ...extra }),
		});
		assert.equal(result.status, BLOCK, 'missing node exit');
		assert.equal(result.stdout, '', 'missing node stdout');
		assert.equal(result.stderr, 'Blocked: node is not available, so this hook cannot inspect the command. Install node.\n', 'missing node stderr');
	}
});

test('danger-guard fails closed with a message when node exits with a status other than 0 or 2', () => {
	const directory = mkdtempSync(join(guardTmp, 'failing-node-'));
	writeFileSync(join(directory, 'node'), '#!/bin/sh\necho boom >&2\nexit 1\n');
	chmodSync(join(directory, 'node'), 0o755);
	const result = spawnSync('/bin/bash', [join(hooksDir, GUARD_HOOK)], {
		input: JSON.stringify(guardPayload('git status', guardRepo)),
		encoding: 'utf8',
		env: guardEnv({ PATH: `${directory}:/usr/bin:/bin` }),
	});
	assert.equal(result.status, BLOCK, 'failing node exit');
	assert.equal(result.stdout, '', 'failing node stdout');
	assert.match(result.stderr, GUARD_CRASH_MESSAGE, 'failing node stderr');
});

const GUARD_BASE = 'develop';
const GUARD_MAIN = 'trunk';

function guardProject(branch, branches = { base_branch: GUARD_BASE, main_branch: GUARD_MAIN }) {
	const directory = realpathSync(mkdtempSync(join(guardTmp, 'push-project-')));
	const git = (...args) => {
		const result = spawnSync('git', ['-c', 'user.name=tester', '-c', 'user.email=tester@example.test', '-c', 'commit.gpgsign=false', ...args], {
			cwd: directory,
			encoding: 'utf8',
		});
		assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	};
	git('init', '-q', '-b', branch);
	git('commit', '-q', '--allow-empty', '-m', 'initial');
	if (branches !== null) {
		const generated = JSON.parse(readFileSync(generatedBindingPath, 'utf8'));
		mkdirSync(join(directory, '.agent-factory'), { recursive: true });
		writeFileSync(join(directory, '.agent-factory', 'binding.json'), JSON.stringify({ ...generated, ci: { ...generated.ci, ...branches } }));
	}
	return directory;
}

function runProjectGuard(command, directory, extra) {
	return runHook(GUARD_HOOK, guardPayload(command, directory), guardEnv({ CLAUDE_PROJECT_DIR: directory, ...extra }));
}

const WORK_BRANCH = 'fre-12';

const guardNewRules = [
	['pr-merge', 'gh pr merge 12', WORK_BRANCH],
	['pr-merge', 'gh pr merge --squash --auto', WORK_BRANCH],
	['pr-merge', 'glab mr merge 3', WORK_BRANCH],
	['pr-merge', 'gh api -X PUT repos/o/r/pulls/1/merge', WORK_BRANCH],
	['pr-merge', 'gh api repos/o/r/pulls/1/merge --method PUT -f merge_method=squash', WORK_BRANCH],
	['pr-merge', 'gh api "repos/o/r/pulls/1/merge?x=1" -X PUT', WORK_BRANCH],
	['pr-merge', 'gh api -X PUT repos/o/r/pulls/1/auto_merge', WORK_BRANCH],
	['pr-merge', `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`, WORK_BRANCH],
	['pr-merge', `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "x"}) { clientMutationId } }'`, WORK_BRANCH],
	['git-commit-amend', 'git commit --amend', WORK_BRANCH],
	['git-commit-amend', 'git commit -a --amend --no-edit', WORK_BRANCH],
	['git-stash-drop', 'git stash drop', WORK_BRANCH],
	['git-stash-drop', 'git stash drop stash@{1}', WORK_BRANCH],
	['git-stash-drop', 'git stash clear', WORK_BRANCH],
	['git-push-protected', `git push origin ${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', `git push origin ${GUARD_MAIN}`, WORK_BRANCH],
	['git-push-protected', `git push -u origin ${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', `git push origin refs/heads/${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', `git push origin HEAD:${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', `git push origin ${WORK_BRANCH}:${GUARD_MAIN}`, WORK_BRANCH],
	['git-push-protected', `git push origin HEAD:refs/heads/${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', `git push origin @:${GUARD_BASE}`, WORK_BRANCH],
	['git-push-protected', 'git push --all', WORK_BRANCH],
	['git-push-protected', 'git push --mirror origin', WORK_BRANCH],
	['git-push-protected', 'git push', GUARD_BASE],
	['git-push-protected', 'git push', GUARD_MAIN],
	['git-push-protected', 'git push origin', GUARD_BASE],
	['git-push-protected', 'git push origin HEAD', GUARD_BASE],
	['git-push-protected', 'git push -u origin HEAD', GUARD_MAIN],
	['git-push-protected', 'git push origin @', GUARD_BASE],
];

const guardNewRulesSilent = [
	['gh api repos/o/r/pulls/1 --jq .merged', WORK_BRANCH],
	['gh api repos/o/r/pulls/1 --jq .mergeable_state', WORK_BRANCH],
	['gh api repos/o/r/pulls/1/merge', WORK_BRANCH],
	['gh api repos/o/r/pulls/1/merge -X GET', WORK_BRANCH],
	['gh api -X POST repos/o/r/pulls -f title=x', WORK_BRANCH],
	['gh pr view 1', WORK_BRANCH],
	['gh pr create --fill', WORK_BRANCH],
	['glab mr view 3', WORK_BRANCH],
	['git commit -m x', WORK_BRANCH],
	['git commit -a -m "amend the docs"', WORK_BRANCH],
	['git stash', WORK_BRANCH],
	['git stash create', WORK_BRANCH],
	['git stash list', WORK_BRANCH],
	['git stash push -m x', WORK_BRANCH],
	['git stash pop', WORK_BRANCH],
	['git stash show', WORK_BRANCH],
	[`git push -u origin ${WORK_BRANCH}`, WORK_BRANCH],
	['git push', WORK_BRANCH],
	['git push origin', WORK_BRANCH],
	['git push origin HEAD', WORK_BRANCH],
	['git push origin @', WORK_BRANCH],
	[`git push origin HEAD:${WORK_BRANCH}`, WORK_BRANCH],
	[`git push origin ${WORK_BRANCH}:${WORK_BRANCH}`, WORK_BRANCH],
	[`git push origin ${GUARD_BASE}-backup`, WORK_BRANCH],
	[`git push origin feature/${GUARD_MAIN}`, WORK_BRANCH],
	['git push origin HEAD:claude/deliver-x', WORK_BRANCH],
	['git push -u origin HEAD', WORK_BRANCH],
	[`git pull origin ${GUARD_BASE}`, WORK_BRANCH],
	[`git fetch origin ${GUARD_BASE}`, WORK_BRANCH],
	[`git merge origin/${GUARD_BASE}`, WORK_BRANCH],
];

test('danger-guard asks for each new rule when the session is attended and denies it with a safe alternative when it is unattended', () => {
	for (const [rule, command, branch] of guardNewRules) {
		const directory = guardProject(branch);
		for (const extra of [{}, { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_SESSION_ATTENDED: '1' }]) {
			const decision = decisionOf(runProjectGuard(command, directory, extra));
			assert.equal(decision.permissionDecision, 'ask', `${command} on ${branch}: ask`);
			assert.ok(decision.permissionDecisionReason.startsWith(`${rule}:`), `${command} on ${branch}: reason names ${rule}`);
		}
		const denied = decisionOf(runProjectGuard(command, directory, { CLAUDE_CODE_REMOTE: 'true' }));
		assert.equal(denied.permissionDecision, 'deny', `${command} on ${branch}: deny`);
		assert.ok(denied.permissionDecisionReason.startsWith(`${rule}:`), `${command} on ${branch}: deny reason names ${rule}`);
		assert.match(denied.permissionDecisionReason, /Safe alternative:/, `${command} on ${branch}: safe alternative`);
	}
});

test('danger-guard exits 2 with the rule on stderr for each new rule under the codex provider', () => {
	for (const [rule, command, branch] of guardNewRules) {
		const result = runProjectGuard(command, guardProject(branch), { HARNESS_PROVIDER: 'codex' });
		assert.equal(result.code, BLOCK, `${command} on ${branch}: exit 2`);
		assert.equal(result.stdout, '', `${command} on ${branch}: no stdout`);
		assert.ok(result.stderr.startsWith(`${rule}:`), `${command} on ${branch}: stderr names ${rule}`);
	}
});

test('danger-guard stays silent on the read-only and work-branch shapes the new rules must not match', () => {
	for (const [command, branch] of guardNewRulesSilent) {
		const directory = guardProject(branch);
		for (const extra of [{}, { CLAUDE_CODE_REMOTE: 'true' }, { HARNESS_PROVIDER: 'codex' }]) {
			const result = runProjectGuard(command, directory, extra);
			assert.equal(result.code, ALLOW, `${command} on ${branch}: exit 0`);
			assert.equal(result.stdout, '', `${command} on ${branch}: no stdout`);
			assert.equal(result.stderr, '', `${command} on ${branch}: no stderr`);
		}
	}
});

test('danger-guard never matches git-push-protected when the binding names no base or main branch', () => {
	const commands = [`git push origin ${GUARD_BASE}`, 'git push origin main', 'git push', 'git push origin HEAD', 'git push --all'];
	for (const [label, branches] of [
		['binding without ci branches', { base_branch: undefined, main_branch: undefined }],
		['no binding file', null],
	]) {
		const directory = guardProject('main', branches);
		for (const command of commands) {
			const result = runProjectGuard(command, directory, {});
			assert.equal(result.code, ALLOW, `${label}: ${command}: exit 0`);
			assert.equal(result.stdout, '', `${label}: ${command}: no decision`);
		}
	}
});

test('danger-guard matches a bare push on main when only main_branch is bound and never when the pushed branch is a work branch', () => {
	const mainOnly = guardProject('main', { main_branch: 'main' });
	assert.ok(decisionOf(runProjectGuard('git push', mainOnly, {})).permissionDecisionReason.startsWith('git-push-protected:'));
	assert.ok(
		decisionOf(runProjectGuard('git push origin main', guardProject(WORK_BRANCH, { main_branch: 'main' }), {})).permissionDecisionReason.startsWith(
			'git-push-protected:',
		),
	);
	assert.equal(runProjectGuard('git push -u origin fre-12', guardProject(WORK_BRANCH, { main_branch: 'main' }), {}).stdout, '');
});

const guardWrapperPrefix = 'node .agent-factory/bin/run-state.mjs';

const guardWrapped = [
	['git-reset-hard', `${guardWrapperPrefix} verify gate -- git reset --hard`],
	['git-reset-hard', `node /abs/path/.agent-factory/bin/run-state.mjs verify final -- git reset --hard`],
	['git-reset-hard', `${guardWrapperPrefix} verify gate -- 'git reset --hard'`],
	['git-reset-hard', `${guardWrapperPrefix} verify gate -- "git reset --hard"`],
	['pr-merge', `${guardWrapperPrefix} verify gate -- gh pr merge 1`],
	['git-push-protected', `${guardWrapperPrefix} verify gate -- git push origin ${GUARD_BASE}`],
	['git-commit-amend', `${guardWrapperPrefix} verify final -- git commit --amend`],
	['sql-drop', `${guardWrapperPrefix} verify gate -- psql -c "DROP TABLE t"`],
];

test('danger-guard matches the command after -- of a run-state verify call', () => {
	const directory = guardProject(WORK_BRANCH);
	for (const [rule, command] of guardWrapped) {
		const decision = decisionOf(runProjectGuard(command, directory, {}));
		assert.equal(decision.permissionDecision, 'ask', `${command}: ask`);
		assert.ok(decision.permissionDecisionReason.startsWith(`${rule}:`), `${command}: reason names ${rule}`);
		const denied = decisionOf(runProjectGuard(command, directory, { CLAUDE_CODE_REMOTE: 'true' }));
		assert.equal(denied.permissionDecision, 'deny', `${command}: deny`);
	}
});

test('danger-guard stays silent on a run-state verify call whose inner command is harmless', () => {
	const directory = guardProject(WORK_BRANCH);
	for (const command of [
		`${guardWrapperPrefix} verify gate -- pnpm test`,
		`${guardWrapperPrefix} verify final -- node bin/agent-factory.mjs build`,
	]) {
		const result = runProjectGuard(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0`);
		assert.equal(result.stdout, '', `${command}: no decision`);
	}
});

const WRAPPER_HOOK = 'require-verify-wrapper.sh';
const WRAPPER_RUN_STATE = 'node .agent-factory/bin/run-state.mjs';
const WRAPPER_SHAPE_TEXT = `${WRAPPER_RUN_STATE} verify <gate|final> -- <command>`;

function wrapperProject(overrides = {}) {
	const directory = realpathSync(mkdtempSync(join(guardTmp, 'wrapper-project-')));
	const generated = JSON.parse(readFileSync(generatedBindingPath, 'utf8'));
	mkdirSync(join(directory, '.agent-factory'), { recursive: true });
	writeFileSync(
		join(directory, '.agent-factory', 'binding.json'),
		JSON.stringify({
			...generated,
			harness_checks: overrides.harness_checks ?? [],
			environments: [
				{
					id: 'core',
					paths: ['scripts/'],
					unit_projects: [],
					checks: ['node bin/agent-factory.mjs build', 'node bin/agent-factory.mjs check', 'pnpm test', 'pnpm fixture:build'],
				},
			],
			tests: {
				...generated.tests,
				unit: { ...generated.tests.unit, ...overrides.unit },
				kinds: overrides.kinds ?? [
					{
						id: 'web-e2e',
						files: ['e2e/**'],
						run: 'pnpm e2e --retries=0 <file>',
						in_session: false,
						captures: false,
						checks: ['pnpm lint:e2e --files <files>'],
					},
				],
			},
		}),
	);
	return directory;
}

function runWrapper(command, directory, extra) {
	return runHook(WRAPPER_HOOK, bash(command), guardEnv({ CLAUDE_PROJECT_DIR: directory, ...extra }));
}

test('require-verify-wrapper refuses a declared check or kind run command that is not wrapped, with the wrapper shape to use', () => {
	const directory = wrapperProject();
	for (const command of [
		'node bin/agent-factory.mjs build',
		'node bin/agent-factory.mjs check',
		'pnpm test',
		'pnpm fixture:build',
		'pnpm e2e --retries=0 e2e/a.test.ts',
		'pnpm lint:e2e --files e2e/a.test.ts',
		'cd scripts && pnpm test',
		'pnpm test | tail -5',
		'echo start; node bin/agent-factory.mjs build',
		'pnpm test && echo done',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /^Blocked:/, `${command}: blocked by the hook`);
		assert.match(result.stderr, /run-state\.mjs verify <gate\|final> -- /, `${command}: names the wrapper shape`);
	}
});

test('require-verify-wrapper refuses a command of the verification patterns that is not wrapped', () => {
	const directory = wrapperProject();
	for (const command of ['pnpm --filter backend test', 'pnpm ts-check', 'npx vitest run a.test.ts']) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /^Blocked:/, `${command}: blocked by the hook`);
	}
});

test('require-verify-wrapper allows a wrapped declared command and the commands that are no verification', () => {
	const directory = wrapperProject();
	for (const command of [
		`${WRAPPER_RUN_STATE} verify gate -- pnpm test`,
		`${WRAPPER_RUN_STATE} verify gate -- node bin/agent-factory.mjs build`,
		`${WRAPPER_RUN_STATE} verify gate -- pnpm lint:e2e --files e2e/a.test.ts`,
		`${WRAPPER_RUN_STATE} verify final -- pnpm e2e --retries=0 e2e/a.test.ts`,
		`node /abs/project/.agent-factory/bin/run-state.mjs verify gate -- pnpm fixture:build`,
		'git status',
		'git grep -n TODO -- scripts',
		'ls .agent-runs',
		'echo done',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper refuses a verify call whose command no declared template matches', () => {
	const directory = wrapperProject();
	for (const command of [`${WRAPPER_RUN_STATE} verify gate -- true`, `${WRAPPER_RUN_STATE} verify gate -- echo ok`]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /^Blocked:/, `${command}: blocked by the hook`);
	}
});

test('require-verify-wrapper Repro F1 should allow the wrapped harness row checks, the composite command included, when the binding declares harness_checks', () => {
	const directory = wrapperProject({
		harness_checks: ['node bin/agent-factory.mjs build && node bin/agent-factory.mjs check && pnpm test', 'pnpm biome lint harness scripts'],
	});
	for (const command of [
		`${WRAPPER_RUN_STATE} verify gate -- pnpm biome lint harness scripts`,
		`${WRAPPER_RUN_STATE} verify gate -- 'node bin/agent-factory.mjs build && node bin/agent-factory.mjs check && pnpm test'`,
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
	const unwrapped = runWrapper('pnpm biome lint harness scripts', directory, {});
	assert.equal(unwrapped.code, BLOCK, 'the unwrapped harness lint is still refused');
});

test('require-verify-wrapper Repro F2 should let the scoped solo re-run of a unit file run unwrapped and keep refusing the whole check', () => {
	const directory = wrapperProject({ unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' } });
	const solo = runWrapper('pnpm --filter api exec vitest run apps/api/src/a.test.ts', directory, {});
	assert.equal(solo.code, ALLOW, `solo re-run exit 0, stderr: ${solo.stderr}`);
	assert.equal(runWrapper('pnpm test', directory, {}).code, BLOCK, 'the whole check stays wrapped');
	assert.equal(runWrapper('npx vitest run a.test.ts', directory, {}).code, BLOCK, 'an undeclared runner stays refused');
});

test('require-verify-wrapper Repro F4 should match a kind run with an optional group and a quoted placeholder', () => {
	const directory = wrapperProject({
		kinds: [
			{
				id: 'web-evidence',
				files: ['apps/web/e2e/**'],
				run: "pnpm --filter web e2e:evidence [--retries=0] <file>… [-g '<title>']",
				in_session: true,
				captures: true,
				checks: [],
			},
		],
	});
	for (const command of [
		`${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence --retries=0 apps/web/e2e/a.evidence.test.ts`,
		`${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence apps/web/e2e/a.evidence.test.ts`,
		`${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence --retries=0 apps/web/e2e/a.evidence.test.ts -g 'a title'`,
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
	const refused = runWrapper(
		`${WRAPPER_RUN_STATE} verify final -- 'pnpm --filter web e2e:evidence --retries=0 apps/web/e2e/a.evidence.test.ts; rm -rf x'`,
		directory,
		{},
	);
	assert.equal(refused.code, BLOCK, 'a chained command matches no template');
});

const EVIDENCE_KIND = {
	id: 'web-evidence',
	files: ['apps/web/e2e/**'],
	run: 'pnpm --filter web e2e:evidence <file>…',
	in_session: true,
	captures: true,
	checks: [],
};

test('require-verify-wrapper Repro F8 should allow a wrapped kind run with trailing redirections and keep refusing a substituted command', () => {
	const directory = wrapperProject({ kinds: [EVIDENCE_KIND] });
	const base = `${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence apps/web/e2e/a.evidence.test.ts`;
	for (const redirection of [
		'> .agent-runs/verify_x_final1_web.log 2>&1',
		'>> .agent-runs/x.log',
		'2> .agent-runs/x.err',
		'>.agent-runs/x.log 2>&1',
	]) {
		const result = runWrapper(`${base} ${redirection}`, directory, {});
		assert.equal(result.code, ALLOW, `${redirection}: exit 0, stderr: ${result.stderr}`);
	}
	for (const tail of ['$(rm -rf x)', '`rm -rf x`', '> x $(rm -rf x)']) {
		const result = runWrapper(`${base} ${tail}`, directory, {});
		assert.equal(result.code, BLOCK, `${tail}: exit 2`);
	}
});

test('require-verify-wrapper Repro F9 should allow a quoted file path holding brackets or parentheses and keep refusing an unquoted glob', () => {
	const directory = wrapperProject({ kinds: [EVIDENCE_KIND] });
	const base = `${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence`;
	for (const file of ["'apps/web/app/[id]/a.evidence.test.ts'", "'apps/web/app/(group)/a.evidence.test.ts'"]) {
		const result = runWrapper(`${base} ${file}`, directory, {});
		assert.equal(result.code, ALLOW, `${file}: exit 0, stderr: ${result.stderr}`);
	}
	const glob = runWrapper(`${base} apps/web/e2e/*.test.ts`, directory, {});
	assert.equal(glob.code, BLOCK, 'an unquoted glob stays refused');
});

test('require-verify-wrapper Repro F10 should refuse unquoted expansions in the raw command text and keep the quoted and redirected forms', () => {
	const unit = { run_file: 'pnpm --filter <pkg> exec vitest run <file>' };
	const directory = wrapperProject({
		unit,
		kinds: [{ ...EVIDENCE_KIND, run: "pnpm --filter web e2e:evidence [--retries=0] <file>… [-g '<title>']" }],
	});
	const wrapped = `${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence`;
	for (const command of [
		`${wrapped} apps/web/e2e/a.test.ts -g $(pnpm test)`,
		`${wrapped} apps/web/e2e/a.test.ts -g \`pnpm test\``,
		`${wrapped} apps/web/e2e/a.test.ts -g "$(pnpm test)"`,
		`${wrapped} apps/web/e2e/a.test.ts -g "\`pnpm test\`"`,
		`${wrapped} apps/web/e2e/a.test.ts > x $(pnpm test)`,
		'pnpm --filter $(pnpm test) exec vitest run a.test.ts',
		'pnpm --filter `pnpm test` exec vitest run a.test.ts',
		'pnpm --filter "$(pnpm test)" exec vitest run a.test.ts',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
	}
	for (const command of [
		`${wrapped} 'apps/web/app/[id]/a.test.ts'`,
		`${wrapped} 'apps/web/app/(group)/a.test.ts'`,
		`${wrapped} apps/web/e2e/a.test.ts -g 'a title'`,
		`${wrapped} apps/web/e2e/a.test.ts > .agent-runs/x.log 2>&1`,
		`${wrapped} apps/web/e2e/a.test.ts 2> .agent-runs/x.err`,
		`${wrapped} apps/web/e2e/a.test.ts >> .agent-runs/x.log`,
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper Repro F11 F12 F13 should accept only plain characters and single-quoted spans outside the wrapper or the solo run', () => {
	const directory = wrapperProject({
		unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' },
		kinds: [{ ...EVIDENCE_KIND, run: "pnpm --filter web e2e:evidence [--retries=0] <file>… [-g '<title>']" }],
	});
	const wrapped = `${WRAPPER_RUN_STATE} verify final -- pnpm --filter web e2e:evidence`;
	for (const command of [
		`${wrapped} apps/web/e2e/a.test.ts -g \\'$(pnpm test)\\'`,
		`${wrapped} apps/web/e2e/a.test.ts > \\'$(pnpm test)\\'`,
		`${wrapped} apps/web/e2e/a.test.ts -g "$(pnpm test)"`,
		`${WRAPPER_RUN_STATE} verify $(pnpm\${IFS}test) -- pnpm test`,
		`\`pnpm\${IFS}test\`/node .agent-factory/bin/run-state.mjs verify gate -- pnpm test`,
		`${wrapped} apps/web/e2e/a.test.ts\\ b`,
		`${wrapped} ~/a.test.ts`,
		`${wrapped} apps/web/e2e/a.test.ts #x`,
		`${wrapped} !a.test.ts`,
		`pnpm --filter \\'$(pnpm test)\\' exec vitest run a.test.ts`,
		'pnpm --filter "$(pnpm test)" exec vitest run a.test.ts',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
	}
	for (const command of [
		`${wrapped} 'apps/web/app/[id]/a.test.ts' -g 'a (title)'`,
		`${wrapped} --retries=0 apps/web/e2e/a.test.ts >.agent-runs/x.log 2>&1`,
		'pnpm --filter api exec vitest run apps/api/src/a.test.ts',
		"pnpm --filter api exec vitest run 'apps/api/src/[id]/a.test.ts'",
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper Repro F14 should refuse any command carrying a heredoc operator and keep the other cases', () => {
	const directory = wrapperProject({ unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' } });
	for (const command of [
		`${WRAPPER_RUN_STATE} verify gate -- pnpm test <<EOF\n$(pnpm test)\nEOF`,
		'cat <<EOF\n$(pnpm test)\nEOF',
		"bash <<'EOF'\npnpm test\nEOF",
		"bash <<< 'pnpm test'",
		'cat <<-EOF\nx\nEOF',
		"echo 'a <<EOF b'",
		"echo $'\\'' <<EOF\n$(pnpm test)\nEOF",
		"echo x # '\ncat <<EOF\n$(pnpm test)\nEOF",
		'echo "$(echo \'"\')" <<EOF\n$(pnpm test)\nEOF',
		'echo "$(bash <<EOF\npnpm test\nEOF\n)"',
		"bash -s $'\\'' <<EOF\npnpm test\nEOF",
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /file tool/, 'the message names the file tool');
	}
	for (const command of [`${WRAPPER_RUN_STATE} verify gate -- pnpm test`, 'pnpm --filter api exec vitest run apps/api/src/a.test.ts', 'git status']) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper Repro F17 should refuse any command carrying a backslash-newline and keep the allowed cases', () => {
	const directory = wrapperProject({ unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' } });
	for (const command of ['pnpm te\\\nst', 'bash -c "pnpm te\\\nst"', "bash -c 'pnpm te\\\nst'"]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /one line/, 'the message asks for one line');
	}
	for (const command of [`${WRAPPER_RUN_STATE} verify gate -- pnpm test`, 'pnpm --filter api exec vitest run apps/api/src/a.test.ts', 'git status']) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper Repro F20 should refuse any command carrying a shell expansion character and keep the plain cases', () => {
	const directory = wrapperProject({ unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' } });
	for (const command of [
		"pnpm $'test'",
		'c=test; pnpm $c',
		'pnpm "$(echo test)"',
		'pnpm {test,}',
		'pnpm te\\st',
		"pnpm t''est",
		'pnpm "te"st',
		'eval pnpm test',
		'env pnpm test',
		'command pnpm test',
		'exec pnpm test',
		'echo `pnpm test`',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
	}
	for (const command of ['pnpm $c', 'echo {a}', 'echo a\\b']) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, BLOCK, `${command}: exit 2`);
		assert.match(result.stderr, /plain, on one line/, 'the message names the plain wrapper shape');
		assert.ok(result.stderr.includes(WRAPPER_SHAPE_TEXT), result.stderr);
	}
	for (const command of [
		`${WRAPPER_RUN_STATE} verify gate -- pnpm test`,
		'pnpm --filter api exec vitest run apps/api/src/a.test.ts',
		'git status',
		'for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do docker info >/dev/null 2>&1 && break; sleep 1; done',
	]) {
		const result = runWrapper(command, directory, {});
		assert.equal(result.code, ALLOW, `${command}: exit 0, stderr: ${result.stderr}`);
	}
});

test('require-verify-wrapper names the scoped unit run shape when it refuses a command that looks like one', () => {
	const directory = wrapperProject({ unit: { run_file: 'pnpm --filter <pkg> exec vitest run <file>' } });
	const result = runWrapper('pnpm --filter api test', directory, {});
	assert.equal(result.code, BLOCK);
	assert.ok(result.stderr.includes('pnpm --filter <pkg> exec vitest run <file>'), result.stderr);
});

test('require-verify-wrapper fails closed when node is missing or the stdin is malformed', () => {
	const directory = wrapperProject();
	const missingNode = spawnSync('/bin/bash', [join(hooksDir, WRAPPER_HOOK)], {
		input: JSON.stringify(bash('git status')),
		encoding: 'utf8',
		env: guardEnv({ CLAUDE_PROJECT_DIR: directory, PATH: '/nonexistent' }),
	});
	assert.equal(missingNode.status, BLOCK, 'missing node exit');
	assert.match(missingNode.stderr, /^Blocked:/, 'missing node stderr');
	const malformed = spawnSync('bash', [join(hooksDir, WRAPPER_HOOK)], {
		input: 'not json',
		encoding: 'utf8',
		env: guardEnv({ CLAUDE_PROJECT_DIR: directory }),
	});
	assert.equal(malformed.status, BLOCK, 'malformed stdin exit');
	assert.match(malformed.stderr, /^Blocked:/, 'malformed stdin stderr');
});

test('require-verify-wrapper is wired into the verify-runner of the claude build and of codex-dispatch', () => {
	const commands = frontmatterHookCommands(builtAgent(repoRoot, 'verify-runner'));
	assert.ok(
		commands.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/require-verify-wrapper.sh'),
		`verify-runner hooks: ${commands.join(', ')}`,
	);
	const dispatched = runDispatch('verify-runner', bash('pnpm test'));
	assert.equal(dispatched.code, BLOCK, 'unwrapped pattern command through codex-dispatch');
	assert.match(dispatched.stderr, /^Blocked:/);
	assert.equal(runDispatch('developer', bash('git status')).code, ALLOW, 'other roles are not fenced by the wrapper hook');
});

const REVIEW_PANEL_TYPES = ['reviewer', 'proposal-reviewer', 'reviewer-security', 'design-reviewer', 'finding-verifier'];
const GUARD_AGENT_TYPES = ['orchestrator', 'developer', 'explore', 'revert-planner', 'deliverer', 'verify-runner', ...REVIEW_PANEL_TYPES];
const PROGRESS_COMPOUND = 'rm -rf .agent-runs/x && git reset --hard';
const GUARD_DENY_REASON = /^git-reset-hard: irreversible; ask the person in chat/;

test('codex-dispatch runs the danger-guard first and denies with exit 2 for every agent type', () => {
	for (const agentType of GUARD_AGENT_TYPES) {
		const { code, stderr } = runDispatch(agentType, bash('git reset --hard'));
		assert.equal(code, BLOCK, `${agentType}: exit 2`);
		assert.match(stderr, GUARD_DENY_REASON, `${agentType}: reason comes from the guard`);
	}
});

test('codex-dispatch lets a harmless command through for every agent type', () => {
	for (const agentType of GUARD_AGENT_TYPES) {
		assert.equal(runDispatch(agentType, bash('git status')).code, ALLOW, `${agentType}: git status`);
	}
});

test('codex-dispatch ends a progress cleanup compound in the guard deny', () => {
	for (const agentType of GUARD_AGENT_TYPES) {
		const { code, stderr } = runDispatch(agentType, bash(PROGRESS_COMPOUND));
		assert.equal(code, BLOCK, `${agentType}: exit 2`);
		assert.match(stderr, GUARD_DENY_REASON, `${agentType}: guard reason`);
	}
});

test('codex-dispatch review-panel arms deny source writes and verification and allow a progress report', () => {
	for (const agentType of REVIEW_PANEL_TYPES) {
		const sourceWrite = runDispatch(agentType, bash('echo x > apps/backend/src/a.ts'));
		assert.equal(sourceWrite.code, BLOCK, `${agentType}: source write`);
		assert.match(sourceWrite.stderr, /^Blocked:/, `${agentType}: source write is denied by a hook`);
		const verification = runDispatch(agentType, bash('pnpm test'));
		assert.equal(verification.code, BLOCK, `${agentType}: pnpm test`);
		assert.match(verification.stderr, /^Blocked:/, `${agentType}: pnpm test is denied by a hook`);
		assert.equal(runDispatch(agentType, bash('echo x > .agent-runs/review_x.md')).code, ALLOW, `${agentType}: progress write`);
	}
});

test('codex-dispatch gives an unknown agent type the orchestrator policy', () => {
	assert.equal(runDispatch('reviewer-unknown', bash('pnpm test')).code, ALLOW, 'orchestrator policy runs verification');
	assert.equal(runDispatch('reviewer-unknown', bash('echo x > apps/backend/src/a.ts')).code, BLOCK, 'orchestrator policy blocks source writes');
	assert.equal(runDispatch('reviewer-unknown', bash('git reset --hard')).code, BLOCK, 'guard still applies');
});

const CONSOLIDATE_COMMANDS = [
	'node .agent-factory/bin/review-consolidate.mjs check --change x --round 1',
	'node .agent-factory/bin/review-consolidate.mjs finalize --change x --round 1',
];

test('the orchestrator claude hooks allow the review-consolidate check and finalize commands', () => {
	for (const command of CONSOLIDATE_COMMANDS) {
		assertExit('block-source-writes.sh', bash(command), ALLOW, `block-source-writes: ${command}`);
		const guard = runGuard(command, repoRoot);
		assert.equal(guard.code, ALLOW, `danger-guard: ${command}: exit 0`);
		assert.equal(guard.stdout.trim(), '', `danger-guard: ${command}: no decision`);
	}
});

test('codex-dispatch gives the orchestrator the review-consolidate check and finalize commands', () => {
	for (const command of CONSOLIDATE_COMMANDS) {
		assert.equal(runDispatch('orchestrator', bash(command)).code, ALLOW, `orchestrator: ${command}`);
		assert.equal(runDispatch(undefined, bash(command)).code, ALLOW, `no agent_type: ${command}`);
	}
});

test('the orchestrator hooks allow the progress cleanup run at run start', () => {
	assertExit('block-source-writes.sh', bash('pnpm progress:clean'), ALLOW, 'block-source-writes: pnpm progress:clean');
	assert.equal(runDispatch('orchestrator', bash('pnpm progress:clean')).code, ALLOW, 'orchestrator: pnpm progress:clean');
	const guard = runGuard('pnpm progress:clean', repoRoot);
	assert.equal(guard.code, ALLOW, 'danger-guard: pnpm progress:clean: exit 0');
	assert.equal(guard.stdout.trim(), '', 'danger-guard: pnpm progress:clean: no decision');
});

test('codex-dispatch ends an out-of-folder cleanup operand in the guard deny', () => {
	const dangerous = ['rm -rf .agent-runs/x ~', 'find .agent-runs -exec rm -rf ~ {} + -delete'];
	for (const command of dangerous) {
		const { code, stderr } = runDispatch('orchestrator', bash(command));
		assert.equal(code, BLOCK, `${command}: exit 2`);
		assert.match(stderr, /^recursive-delete-dangerous:/, `${command}: guard reason`);
	}
	assert.equal(runDispatch('orchestrator', bash('rm -rf .agent-runs/x')).code, ALLOW, 'pure cleanup passes dispatch');
});

test('the claude build throws when global_hooks names a hook with no script', () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'global-hooks-')));
	try {
		cpSync(join(repoRoot, 'harness'), join(root, 'harness'), { recursive: true });
		cpSync(join(repoRoot, 'agent-factory'), join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
		cpSync(join(repoRoot, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
		copyFileSync(join(repoRoot, '.gitattributes'), join(root, '.gitattributes'));
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		assert.ok(roles.includes('global_hooks: [danger-guard]'), 'fixture roles declares the guard');
		assert.doesNotThrow(() => buildClaudeManifest(root), 'the real global hook builds');
		writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]', 'global_hooks: [no-such-hook]'));
		assert.throws(() => buildClaudeManifest(root), /global hook "no-such-hook"/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the build throws when global_hooks names a hook the codex dispatch does not run', () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'global-hooks-codex-')));
	try {
		cpSync(join(repoRoot, 'harness'), join(root, 'harness'), { recursive: true });
		cpSync(join(repoRoot, 'agent-factory'), join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
		cpSync(join(repoRoot, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
		copyFileSync(join(repoRoot, '.gitattributes'), join(root, '.gitattributes'));
		copyFileSync(join(repoRoot, '.gitignore'), join(root, '.gitignore'));
		const dispatchPath = join(root, 'agent-factory', 'hooks', 'codex-dispatch.sh');
		const dispatch = readFileSync(dispatchPath, 'utf8');
		const guardLine = 'HARNESS_PROVIDER=codex run_hook danger-guard.sh\n';
		assert.ok(dispatch.includes(guardLine), 'fixture dispatch wires the guard');
		assert.doesNotThrow(() => buildManifest(root), 'the wired global hook builds');
		writeFileSync(dispatchPath, dispatch.replace(guardLine, ''));
		assert.throws(
			() => buildManifest(root),
			(error) => /danger-guard/.test(error.message) && /codex-dispatch/.test(error.message),
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the danger-guard shim is executable', () => {
	assert.notEqual(statSync(join(hooksDir, GUARD_HOOK)).mode & 0o111, 0);
});

const projectsTmp = realpathSync(mkdtempSync(join(tmpdir(), 'hook-projects-')));

after(() => {
	rmSync(projectsTmp, { recursive: true, force: true });
});

function disposableProject({ progress = true, git = false } = {}) {
	const root = mkdtempSync(join(projectsTmp, 'project-'));
	if (progress) mkdirSync(join(root, '.agent-runs'), { recursive: true });
	if (git) spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8', env: gitFreeEnv() });
	return root;
}

function gitFreeEnv() {
	return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
}

function toolPayload(command, { id = 'toolu_1', session = 'session-1', cwd = guardRepo } = {}) {
	return {
		...(id === null ? {} : { tool_use_id: id }),
		...(session === null ? {} : { session_id: session }),
		tool_input: { command },
		cwd,
	};
}

function runGuardInProject(command, root, extra = {}, payloadOptions = {}) {
	return runHook(GUARD_HOOK, toolPayload(command, payloadOptions), guardEnv({ CLAUDE_PROJECT_DIR: root, ...extra }));
}

test('danger-guard writes nothing, creates no directory and keeps its decision when the project has no .agent-runs', () => {
	const root = disposableProject({ progress: false });

	const decision = decisionOf(runGuardInProject('git reset --hard', root));
	const codex = runGuardInProject('git reset --hard', root, { HARNESS_PROVIDER: 'codex' });

	assert.equal(decision.permissionDecision, 'ask');
	assert.equal(codex.code, BLOCK);
	assert.match(codex.stderr, /^git-reset-hard: irreversible; ask the person in chat/);
	assert.deepEqual(readdirSync(root), []);
});

function assertSilentExit(result, label) {
	assert.equal(result.code, ALLOW, `${label}: exit 0`);
	assert.equal(result.stdout, '', `${label}: no stdout`);
	assert.equal(result.stderr, '', `${label}: no stderr`);
}

function runHookWithNodeStub(env, { hook = SESSION_HOOK, payload = toolPayload('git reset --hard', { cwd: hookSandbox }) } = {}) {
	const directory = pathWithout([]);
	const marker = join(directory, 'node-started');
	writeFileSync(join(directory, 'node'), `#!/bin/sh\nprintf started > '${marker}'\nexit 0\n`);
	chmodSync(join(directory, 'node'), 0o755);
	try {
		const result = spawnSync(join(directory, 'bash'), [join(hooksDir, hook)], {
			input: JSON.stringify(payload),
			encoding: 'utf8',
			cwd: hookSandbox,
			env: { PATH: directory, HOME: guardHome, ...env },
		});
		return { code: result.status, stdout: result.stdout, stderr: result.stderr, nodeStarted: existsSync(marker) };
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

function uniqueAskCommand() {
	return `git branch -D hooks-test-${randomUUID().slice(0, 8)}`;
}

const SESSION_MODE_KEYS = ['CLAUDE_CODE_REMOTE', 'CLAUDE_CODE_SESSION_ATTENDED', 'HARNESS_PROVIDER'];

function inAttendedClaudeSession(run) {
	const saved = SESSION_MODE_KEYS.map((key) => [key, process.env[key]]);
	for (const key of SESSION_MODE_KEYS) delete process.env[key];
	try {
		return run();
	} finally {
		for (const [key, value] of saved) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

test('runHook throws before spawning when the project root of the hook would be the real repository', () => {
	inAttendedClaudeSession(() => {
		const attempts = [
			['guardEnvWithoutProjectDir with no payload cwd', (command) => runHook(GUARD_HOOK, bash(command), guardEnvWithoutProjectDir({}))],
			[
				'guardEnvWithoutProjectDir with the repository as payload cwd',
				(command) => runHook(GUARD_HOOK, toolPayload(command, { cwd: repoRoot }), guardEnvWithoutProjectDir({})),
			],
			[
				'guardEnvWithoutProjectDir with a payload cwd inside the repository',
				(command) => runHook(GUARD_HOOK, toolPayload(command, { cwd: join(repoRoot, 'apps') }), guardEnvWithoutProjectDir({})),
			],
			[
				'guardEnvWithoutProjectDir with a relative payload cwd',
				(command) =>
					runHook(GUARD_HOOK, toolPayload(command, { cwd: relative(process.cwd(), join(repoRoot, 'apps')) }), guardEnvWithoutProjectDir({})),
			],
			['a wrapper passing the repository as its root', (command) => runGuardInProject(command, repoRoot)],
		];

		for (const [label, attempt] of attempts) {
			const command = uniqueAskCommand();

			assert.throws(() => attempt(command), /outside the repository/, `${label}: throws before spawning`);
		}
	});
});

test('projectRoot takes CLAUDE_PROJECT_DIR first and else the git top-level of the payload cwd', () => {
	const root = disposableProject({ git: true });
	const subdirectory = join(root, 'apps', 'mobile');
	mkdirSync(subdirectory, { recursive: true });

	assert.equal(projectRoot({ cwd: subdirectory }, { CLAUDE_PROJECT_DIR: '/srv/project' }), '/srv/project');
	assert.equal(projectRoot({ cwd: subdirectory }, {}), root);
});

test('repositoryRoot returns the git top-level of a cwd inside a repository, the cwd itself outside one, and resolves an empty cwd from the process cwd', () => {
	const root = disposableProject({ progress: false, git: true });
	const subdirectory = join(root, 'apps', 'mobile');
	mkdirSync(subdirectory, { recursive: true });
	const outside = disposableProject({ progress: false });

	assert.equal(repositoryRoot(subdirectory), root);
	assert.equal(repositoryRoot(root), root);
	assert.equal(repositoryRoot(outside), outside);
	assert.equal(repositoryRoot(''), repositoryRoot(process.cwd()));
	assert.equal(repositoryRoot(undefined), repositoryRoot(process.cwd()));
});

test('danger-guard takes the repository of a target check from the payload cwd, so CLAUDE_PROJECT_DIR never changes which paths count as dangerous', () => {
	const repository = disposableProject({ progress: false, git: true });
	const cwd = join(repository, 'apps', 'backend');
	mkdirSync(cwd, { recursive: true });
	const elsewhere = disposableProject({ progress: false });
	const environments = [
		['CLAUDE_PROJECT_DIR elsewhere', guardEnv({ CLAUDE_PROJECT_DIR: elsewhere })],
		['CLAUDE_PROJECT_DIR unset', guardEnvWithoutProjectDir({})],
	];

	for (const [label, env] of environments) {
		const rootDelete = decisionOf(runHook(GUARD_HOOK, guardPayload(`rm -rf ${repository}`, cwd), env));
		assert.equal(rootDelete.permissionDecision, 'ask', `${label}: deleting the repository root is asked`);
		assert.ok(rootDelete.permissionDecisionReason.startsWith('recursive-delete-dangerous:'), `${label}: the repository root delete names its rule`);
		assertSilentExit(
			runHook(GUARD_HOOK, guardPayload(`rm -rf ${elsewhere}`, cwd), env),
			`${label}: deleting the CLAUDE_PROJECT_DIR directory outside the repository`,
		);
		assertSilentExit(runHook(GUARD_HOOK, guardPayload('rm -rf ../web/*', cwd), env), `${label}: a glob strictly inside the repository`);
	}
});

test('danger-guard resolves its target-check root through the exported repositoryRoot and never through a fabricated projectRoot payload', () => {
	const resolvesThroughRepositoryRoot = (source) =>
		/import \{[^}]*\brepositoryRoot\b[^}]*\} from '\.\/project-root\.mjs';/.test(source) &&
		source.includes('root = root ?? canonical(repositoryRoot(cwd));') &&
		!source.includes('WITHOUT_PROJECT_DIR') &&
		!/projectRoot\(\{ cwd \}/.test(source);
	const guard = readFileSync(join(hooksDir, 'lib', 'danger-guard.mjs'), 'utf8');
	const previous = guard.replace('canonical(repositoryRoot(cwd))', 'canonical(projectRoot({ cwd }, WITHOUT_PROJECT_DIR))');

	assert.equal(resolvesThroughRepositoryRoot(guard), true, 'danger-guard does not resolve its target-check root through repositoryRoot(cwd)');
	assert.notEqual(previous, guard, 'the target-check root line moved, so the reverted shape below is not exercised');
	assert.equal(resolvesThroughRepositoryRoot(previous), false, 'the pin still passes once the fabricated projectRoot payload returns');
});

const POST_HOOKS_LINE = /^global_post_hooks:.*\n/m;

function harnessFixture(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	cpSync(join(repoRoot, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(join(repoRoot, 'agent-factory'), join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
	cpSync(join(repoRoot, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	copyFileSync(join(repoRoot, '.gitattributes'), join(root, '.gitattributes'));
	copyFileSync(join(repoRoot, '.gitignore'), join(root, '.gitignore'));
	return root;
}

function withPostHooks(root, line) {
	const rolesPath = join(root, 'agent-factory', 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(POST_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

function builtSettings(root) {
	const file = buildClaudeManifest(root).files.find((entry) => entry.path === '.claude/settings.json');
	return JSON.parse(file.content.toString('utf8'));
}

test('the claude build renders global_post_hooks as one PostToolUse entry and keeps the PreToolUse list', () => {
	const root = harnessFixture('global-post-hooks-');
	try {
		writeFileSync(join(root, 'agent-factory', 'hooks', 'post-hook-probe.sh'), '#!/bin/bash\nexit 0\n');
		withPostHooks(root, 'global_post_hooks: [post-hook-probe]');
		withSessionHooks(root, null);

		const settings = builtSettings(root);

		assert.deepEqual(settings.hooks.PostToolUse, [
			{ matcher: 'Bash', hooks: [{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/post-hook-probe.sh' }] },
		]);
		assert.deepEqual(
			settings.hooks.PreToolUse[0].hooks.map((hook) => hook.command),
			['$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/danger-guard.sh'],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no PostToolUse key when global_post_hooks and global_session_hooks are both empty or missing', () => {
	const root = harnessFixture('global-post-hooks-empty-');
	try {
		for (const line of ['global_post_hooks: []', null]) {
			for (const sessionLine of ['global_session_hooks: []', null]) {
				withPostHooks(root, line);
				withSessionHooks(root, sessionLine);

				assert.equal('PostToolUse' in builtSettings(root).hooks, false, `${line} / ${sessionLine}: PostToolUse rendered`);
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build appends the global_session_hooks to the PostToolUse Bash entry after the global_post_hooks', () => {
	const root = harnessFixture('global-post-session-hooks-');
	try {
		writeFileSync(join(root, 'agent-factory', 'hooks', 'post-hook-probe.sh'), '#!/bin/bash\nexit 0\n');
		withPostHooks(root, 'global_post_hooks: [post-hook-probe]');
		withSessionHooks(root, 'global_session_hooks: [record-agent-session]');

		assert.deepEqual(builtSettings(root).hooks.PostToolUse, [
			{
				matcher: 'Bash',
				hooks: [
					{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/post-hook-probe.sh' },
					{ type: 'command', command: SESSION_HOOK_COMMAND },
				],
			},
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders a PostToolUse Bash entry with only the session hooks when global_post_hooks is empty or missing', () => {
	const root = harnessFixture('global-session-post-only-');
	try {
		for (const line of ['global_post_hooks: []', null]) {
			withPostHooks(root, line);
			withSessionHooks(root, 'global_session_hooks: [record-agent-session]');

			assert.deepEqual(
				builtSettings(root).hooks.PostToolUse,
				[{ matcher: 'Bash', hooks: [{ type: 'command', command: SESSION_HOOK_COMMAND }] }],
				`${line}: PostToolUse`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build keeps the UserPromptSubmit, Stop, SubagentStart and SubagentStop entries when it adds the session hooks to PostToolUse', () => {
	const root = harnessFixture('global-session-post-events-');
	try {
		const settings = builtSettings(root);

		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
		assertSessionEntries(settings);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws when global_post_hooks names a hook with no script or is not a list of names', () => {
	const root = harnessFixture('global-post-hooks-missing-');
	try {
		withPostHooks(root, 'global_post_hooks: [no-such-hook]');
		assert.throws(
			() => buildClaudeManifest(root),
			(error) => /no-such-hook/.test(error.message) && /\.agent-factory\/core\/hooks\/no-such-hook\.sh/.test(error.message),
		);

		withPostHooks(root, 'global_post_hooks: post-hook-probe');
		assert.throws(() => buildClaudeManifest(root), /global_post_hooks/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming global_post_hooks when an entry is blank or not a string', () => {
	const root = harnessFixture('global-post-hooks-entries-');
	try {
		for (const line of ["global_post_hooks: ['']", "global_post_hooks: ['  ']", 'global_post_hooks: [1]', 'global_post_hooks: [[post-hook-probe]]']) {
			withPostHooks(root, line);

			assert.throws(() => buildClaudeManifest(root), /`global_post_hooks` must be a list of hook names/, `${line}: accepted`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build names a missing global post hook as a global post hook and a missing global hook as a global hook', () => {
	const root = harnessFixture('global-post-hooks-label-');
	try {
		withPostHooks(root, 'global_post_hooks: [no-such-hook]');
		assert.throws(() => buildClaudeManifest(root), /lists global post hook "no-such-hook"/);

		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		withPostHooks(root, null);
		writeFileSync(
			rolesPath,
			readFileSync(rolesPath, 'utf8').replace('global_hooks: [danger-guard]\n', 'global_hooks: [danger-guard, no-such-guard]\n'),
		);
		assert.throws(() => buildClaudeManifest(root), /lists global hook "no-such-guard"/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the build does not require the codex dispatch to run a global post hook', () => {
	const root = harnessFixture('global-post-hooks-codex-');
	try {
		writeFileSync(join(root, 'agent-factory', 'hooks', 'post-hook-probe.sh'), '#!/bin/bash\nexit 0\n');
		withPostHooks(root, 'global_post_hooks: [post-hook-probe]');

		assert.doesNotThrow(() => buildManifest(root));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run record-agent-session after every Bash call', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));

	assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
});

const TELEMETRY_VARIABLES = [
	'CLAUDE_CODE_ENABLE_TELEMETRY',
	'OTEL_LOGS_EXPORTER',
	'OTEL_METRICS_EXPORTER',
	'OTEL_EXPORTER_OTLP_PROTOCOL',
	'OTEL_EXPORTER_OTLP_ENDPOINT',
	'OTEL_LOG_USER_PROMPTS',
];

const TELEMETRY_TEXT = /CLAUDE_CODE_ENABLE_TELEMETRY|OTEL_/;

const CLAUDE_SETTINGS_ENV = {
	CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
	TESTCONTAINERS_RYUK_DISABLED: 'true',
};

test('the claude build from the real harness renders exactly the settings env and none of the telemetry variables', () => {
	const root = harnessFixture('telemetry-env-');
	try {
		const file = buildClaudeManifest(root).files.find((entry) => entry.path === '.claude/settings.json');
		const content = file.content.toString('utf8');

		assert.deepEqual(JSON.parse(content).env, CLAUDE_SETTINGS_ENV);
		assert.doesNotMatch(content, TELEMETRY_TEXT);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the generated claude settings carry exactly the settings env and none of the telemetry variables', () => {
	const content = readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8');

	assert.deepEqual(JSON.parse(content).env, CLAUDE_SETTINGS_ENV);
	assert.doesNotMatch(content, TELEMETRY_TEXT);
});

test('the claude build keeps the PreToolUse and PostToolUse entries next to the settings env block', () => {
	const root = harnessFixture('telemetry-env-hooks-');
	try {
		const settings = builtSettings(root);

		assert.deepEqual(settings.env, CLAUDE_SETTINGS_ENV);
		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
		assert.deepEqual(
			settings.hooks.PreToolUse[0].hooks.map((hook) => hook.command),
			['$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/danger-guard.sh'],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const CLAUDE_ENV_BLOCK = /^env:.*\n(?: {2}.*\n)*/m;

function withClaudeEnv(root, block) {
	const provider = readFileSync(join(repoRoot, 'agent-factory', 'providers', 'claude.yaml'), 'utf8').replace(CLAUDE_ENV_BLOCK, '');
	writeFileSync(join(root, 'agent-factory', 'providers', 'claude.yaml'), block === null ? provider : `${provider.trimEnd()}\n${block}\n`);
}

test('the claude build renders a non-empty env mapping of the provider file', () => {
	const root = harnessFixture('telemetry-env-rendered-');
	try {
		withClaudeEnv(root, 'env:\n  FLUXPUT_SAMPLE_VARIABLE: "1"');

		const settings = builtSettings(root);

		assert.deepEqual(settings.env, { FLUXPUT_SAMPLE_VARIABLE: '1' });
		assert.ok(settings.hooks.PreToolUse.length > 0, 'PreToolUse kept');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no env key when env is missing or empty', () => {
	const root = harnessFixture('telemetry-env-empty-');
	try {
		for (const block of [null, 'env: {}']) {
			withClaudeEnv(root, block);

			const settings = builtSettings(root);

			assert.equal('env' in settings, false, `${block}: env rendered`);
			assert.equal(settings.agent, 'orchestrator', `${block}: agent kept`);
			assert.ok(settings.hooks.PreToolUse.length > 0, `${block}: PreToolUse kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming env when env is not a mapping of string values', () => {
	const root = harnessFixture('telemetry-env-invalid-');
	try {
		for (const block of [
			'env: [CLAUDE_CODE_ENABLE_TELEMETRY]',
			'env: otlp',
			'env:\n  CLAUDE_CODE_ENABLE_TELEMETRY: 1',
			'env:\n  OTEL_LOGS_EXPORTER: true',
			'env:\n  OTEL_LOGS_EXPORTER:\n    nested: otlp',
		]) {
			withClaudeEnv(root, block);

			assert.throws(
				() => buildClaudeManifest(root),
				/\.agent-factory\/core\/providers\/claude\.yaml `env` must be a mapping of variable names to string values/,
				`${block}: accepted`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the codex build carries none of the telemetry variables', () => {
	const root = harnessFixture('telemetry-env-codex-');
	try {
		const configFiles = buildCodexManifest(root).files.filter(
			(entry) => entry.path === '.codex/config.toml' || entry.path === '.codex/hooks.json' || entry.path.startsWith('.codex/agents/'),
		);

		assert.ok(
			configFiles.some((entry) => entry.path === '.codex/config.toml'),
			'codex config rendered',
		);
		for (const entry of configFiles) {
			const content = entry.content.toString('utf8');
			for (const name of TELEMETRY_VARIABLES) {
				assert.equal(content.includes(name), false, `${entry.path}: carries ${name}`);
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const CLAUDE_PERMISSIONS_ALLOW_BLOCK = /^permissions_allow:.*\n(?: {2}.*\n)*/m;
const DEVELOPER_ROLE_HOOK = '"block-unscoped-runs developer"';
const FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

function withPermissionsAllow(root, block) {
	const provider = readFileSync(join(repoRoot, 'agent-factory', 'providers', 'claude.yaml'), 'utf8').replace(CLAUDE_PERMISSIONS_ALLOW_BLOCK, '');
	writeFileSync(join(root, 'agent-factory', 'providers', 'claude.yaml'), block === null ? provider : `${provider.trimEnd()}\n${block}\n`);
}

function builtAgent(root, role) {
	const file = buildClaudeManifest(root).files.find((entry) => entry.path === `.claude/agents/${role}.md`);
	assert.notEqual(file, undefined, `.claude/agents/${role}.md not built`);
	return file.content.toString('utf8');
}

function frontmatterHookCommands(agent) {
	return [...agent.matchAll(/^ {10}command: "(.*)"$/gm)].map((match) => match[1]);
}

test('the claude build renders a role hook entry with arguments as the script path followed by its arguments', () => {
	const root = harnessFixture('role-hook-arguments-');
	try {
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		const developerHooks = `"require-run-record", ${DEVELOPER_ROLE_HOOK}, "block-test-writes", "block-convention-writes"`;
		assert.ok(roles.includes(`hooks: [${developerHooks}]`), 'fixture roles gives the developer its role hooks');
		writeFileSync(rolesPath, roles.replace(`hooks: [${developerHooks}]`, `hooks: [${developerHooks}, "block-verification  extra second"]`));

		assert.deepEqual(frontmatterHookCommands(builtAgent(root, 'developer')), [
			'$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/require-run-record.sh',
			'$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-unscoped-runs.sh developer',
			'$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-test-writes.sh',
			'$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-convention-writes.sh',
			'$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-verification.sh extra second',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming the script when a role hook entry with arguments names a hook with no script', () => {
	const root = harnessFixture('role-hook-missing-');
	try {
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		assert.ok(roles.includes(DEVELOPER_ROLE_HOOK), 'fixture roles gives the developer its role hook');
		assert.doesNotThrow(() => buildClaudeManifest(root), 'the real role hooks build');
		writeFileSync(rolesPath, roles.replace(DEVELOPER_ROLE_HOOK, '"no-such-role-hook developer"'));

		assert.throws(
			() => buildClaudeManifest(root),
			(error) => /"no-such-role-hook"/.test(error.message) && /\.agent-factory\/core\/hooks\/no-such-role-hook\.sh/.test(error.message),
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build gives every agent with PreToolUse hooks a matcher covering Bash and the file tools', () => {
	const root = harnessFixture('agent-hook-matcher-');
	try {
		const agents = buildClaudeManifest(root).files.filter((entry) => entry.path.startsWith('.claude/agents/'));
		const withHooks = agents.filter((entry) => entry.content.toString('utf8').includes('  PreToolUse:\n'));
		assert.ok(
			withHooks.some((entry) => entry.path === '.claude/agents/revert-planner.md'),
			'the revert-planner agent carries PreToolUse hooks',
		);
		for (const entry of withHooks) {
			const match = /^ {4}- matcher: "(.*)"$/m.exec(entry.content.toString('utf8'));
			assert.notEqual(match, null, `${entry.path}: no matcher`);
			const tools = match[1].split('|');
			for (const tool of ['Bash', ...FILE_TOOLS]) {
				assert.ok(tools.includes(tool), `${entry.path}: matcher ${match[1]} lacks ${tool}`);
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const SUBAGENT_TOOLS = {
	developer: 'Read, Grep, Glob, Bash, Edit, Write',
	reviewer: 'Read, Grep, Glob, Bash, Write',
	'proposal-reviewer': 'Read, Grep, Glob, Bash, Write',
	'reviewer-security': 'Read, Grep, Glob, Bash, Write',
	'design-reviewer': 'Read, Grep, Glob, Bash, Write',
	'finding-verifier': 'Read, Grep, Glob, Bash, Write',
	'revert-planner': 'Read, Grep, Glob, Bash, Write',
	'verify-runner': 'Read, Grep, Glob, Bash, Write',
};

function builtAgentFrontmatter(root, role) {
	const block = /^---\n([\s\S]*?)\n---\n/.exec(builtAgent(root, role));
	assert.notEqual(block, null, `.claude/agents/${role}.md: no frontmatter`);
	return block[1].split('\n');
}

test('should write the closed tools list of claude.yaml into the frontmatter when the agent is a subagent role', () => {
	const root = harnessFixture('agent-tools-');
	try {
		for (const [role, tools] of Object.entries(SUBAGENT_TOOLS)) {
			const lines = builtAgentFrontmatter(root, role);
			assert.deepEqual(
				lines.filter((line) => line.startsWith('tools:')),
				[`tools: ${tools}`],
				`${role}: tools line`,
			);
			assert.deepEqual(
				lines.filter((line) => line.startsWith('disallowedTools:')),
				[],
				`${role}: the closed tools list replaces disallowedTools`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('should keep the orchestrator and deliverer frontmatter without a tools line when the claude build runs', () => {
	const root = harnessFixture('agent-tools-kept-');
	try {
		const orchestrator = builtAgentFrontmatter(root, 'orchestrator');
		const deliverer = builtAgentFrontmatter(root, 'deliverer');
		assert.deepEqual(
			orchestrator.filter((line) => line.startsWith('tools:')),
			[],
		);
		assert.deepEqual(
			orchestrator.filter((line) => line.startsWith('disallowedTools:')),
			['disallowedTools: Write, Edit'],
		);
		assert.deepEqual(
			deliverer.filter((line) => line.startsWith('tools:') || line.startsWith('disallowedTools:')),
			[],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('should read the tools line from the per-role tools key of claude.yaml when a role declares one', () => {
	const root = harnessFixture('agent-tools-source-');
	try {
		const providerPath = join(root, 'agent-factory', 'providers', 'claude.yaml');
		const provider = readFileSync(providerPath, 'utf8');
		const toolsLine = /^ {4}tools: .*\n/m;
		const finderBlock = /( {2}finding-verifier:\n(?: {4}.*\n)*)/;
		const block = finderBlock.exec(provider);
		assert.notEqual(block, null, 'claude.yaml has a finding-verifier role');
		assert.match(block[1], toolsLine, 'claude.yaml declares a tools key for finding-verifier');
		writeFileSync(providerPath, provider.replace(finderBlock, block[1].replace(toolsLine, '    tools: "Read, Grep"\n')));

		const lines = builtAgentFrontmatter(root, 'finding-verifier');

		assert.deepEqual(
			lines.filter((line) => line.startsWith('tools:')),
			['tools: Read, Grep'],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const TEST_WRITES_HOOK_COMMAND_SUFFIX = '.agent-factory/core/hooks/block-test-writes.sh';

function fileToolPayload(tool, path) {
	if (tool === 'NotebookEdit') return { tool_name: tool, tool_input: { notebook_path: path, new_source: 'x' } };
	if (tool === 'Write') return { tool_name: tool, tool_input: { file_path: path, content: 'x' } };
	if (tool === 'MultiEdit') return { tool_name: tool, tool_input: { file_path: path, edits: [{ old_string: 'a', new_string: 'b' }] } };
	return { tool_name: tool, tool_input: { file_path: path, old_string: 'a', new_string: 'b' } };
}

function withDispatchLock(lines, check) {
	const lock = join(hookSandbox, '.agent-runs', 'red-lock_dispatch.md');
	writeFileSync(lock, `${lines.join('\n')}\n`);
	try {
		check();
	} finally {
		rmSync(lock, { force: true });
	}
}

test('codex-dispatch should route the developer through block-test-writes so a locked file is blocked and a new test file is allowed', () => {
	withDispatchLock(['apps/web/src/features/x/Locked.test.tsx'], () => {
		const locked = runDispatch('developer', fileToolPayload('Write', 'apps/web/src/features/x/Locked.test.tsx'));
		assert.equal(locked.code, BLOCK, 'developer: Write locked file');
		assert.match(locked.stderr, /^Blocked:/, 'developer: Write locked file is denied by a hook, not by a crash');
		assert.equal(
			runDispatch('developer', fileToolPayload('Write', 'apps/web/src/features/x/New.test.tsx')).code,
			ALLOW,
			'developer: Write new test file',
		);
		assert.equal(
			runDispatch('developer', fileToolPayload('Write', 'apps/web/src/features/x/Foo.tsx')).code,
			ALLOW,
			'developer: Write production file',
		);
		assert.equal(runDispatch('developer', fileToolPayload('Write', '.agent-runs/red-lock_dispatch.md')).code, BLOCK, 'developer: Write lock file');
	});
});

test('the claude build should wire block-test-writes into the developer frontmatter', () => {
	const commands = frontmatterHookCommands(builtAgent(repoRoot, 'developer'));
	assert.ok(
		commands.some((command) => command.endsWith(TEST_WRITES_HOOK_COMMAND_SUFFIX)),
		`developer hook commands lack ${TEST_WRITES_HOOK_COMMAND_SUFFIX}: ${commands.join(', ')}`,
	);
});

test('the claude build should generate a developer agent and no implementer or test-writer agent', () => {
	const paths = buildClaudeManifest(repoRoot).files.map((entry) => entry.path);
	assert.ok(paths.includes('.claude/agents/developer.md'), 'developer agent is built');
	assert.equal(paths.includes('.claude/agents/implementer.md'), false, 'no implementer agent');
	assert.equal(paths.includes('.claude/agents/test-writer.md'), false, 'no test-writer agent');
});

test('the claude build should wire require-run-record into the developer frontmatter', () => {
	const commands = frontmatterHookCommands(builtAgent(repoRoot, 'developer'));
	assert.ok(
		commands.some((command) => command.endsWith('.agent-factory/core/hooks/require-run-record.sh')),
		`developer hook commands lack require-run-record.sh: ${commands.join(', ')}`,
	);
});

const RUN_RECORD_BLOCK_MESSAGE =
	'Blocked: no run record for this branch (.agent-runs/metrics_none.md is missing or belongs to another branch), so no code can be written. Reply blocked naming the missing run record; the orchestrator starts it with node .agent-factory/bin/run-state.mjs init (orchestrator step 1) and relaunches you.';

function gitIn(root, ...args) {
	const result = spawnSync('git', ['-c', 'user.name=tester', '-c', 'user.email=tester@example.test', '-c', 'commit.gpgsign=false', ...args], {
		cwd: root,
		encoding: 'utf8',
	});
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
}

function runRecordProject({ record = 'none', branch = 'feature-x' } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'run-record-')));
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	mkdirSync(join(root, '.agent-factory', 'bin'), { recursive: true });
	copyFileSync(bundledRunStatePath(), join(root, '.agent-factory', 'bin', 'run-state.mjs'));
	const fullBinding = JSON.parse(readFileSync(generatedBindingPath, 'utf8'));
	writeFileSync(join(root, '.agent-factory', 'binding.json'), JSON.stringify({ ...fullBinding, code_roots: ['apps/'] }));
	gitIn(root, 'init', '-q');
	gitIn(root, 'commit', '-q', '--allow-empty', '-m', 'initial');
	gitIn(root, 'checkout', '-q', '-b', branch);
	if (record !== 'none') {
		const recorded = record === 'current' ? branch : 'other-branch';
		writeFileSync(join(root, '.agent-runs', 'metrics_none.md'), `issue FRE-66\nbranch ${recorded}\n`);
	}
	return { root };
}

function withRunRecordProject(options, check) {
	const project = runRecordProject(options);
	try {
		check(project);
	} finally {
		rmSync(project.root, { recursive: true, force: true });
	}
}

function runRunRecord(project, payload) {
	return runHook('require-run-record.sh', { cwd: project.root, ...payload }, { ...process.env, CLAUDE_PROJECT_DIR: project.root });
}

function runRecordWrites(root) {
	return [
		['Write apps/x.ts', fileToolPayload('Write', 'apps/x.ts')],
		['Write README.md', fileToolPayload('Write', 'README.md')],
		['NotebookEdit outside .agent-runs', fileToolPayload('NotebookEdit', 'notes/n.ipynb')],
		['Edit with an absolute path under apps', fileToolPayload('Edit', join(root, 'apps', 'x.ts'))],
		['Bash redirect into apps', { tool_name: 'Bash', ...bash('printf x > apps/x.ts') }],
		['apply_patch update of apps/x.ts', { tool_name: 'apply_patch', ...patch(updatePatch('apps/x.ts')) }],
	];
}

const RUN_RECORD_READS = () => [
	['Write under .agent-runs', fileToolPayload('Write', '.agent-runs/impl_x.md')],
	['Bash read of apps/x.ts', { tool_name: 'Bash', ...bash('cat apps/x.ts') }],
];

test('require-run-record should block every write outside .agent-runs with the run-state init message when the project has no run record', () => {
	withRunRecordProject({ record: 'none' }, (project) => {
		for (const [label, payload] of runRecordWrites(project.root)) {
			const result = runRunRecord(project, payload);

			assert.equal(result.code, BLOCK, label);
			assert.equal(result.stderr.trim(), RUN_RECORD_BLOCK_MESSAGE, label);
		}
	});
});

test('require-run-record should allow a write under .agent-runs and a Bash read when the project has no run record', () => {
	withRunRecordProject({ record: 'none' }, (project) => {
		for (const [label, payload] of RUN_RECORD_READS()) {
			assert.equal(runRunRecord(project, payload).code, ALLOW, label);
		}
	});
});

test('require-run-record should allow every write when the run record belongs to the current branch', () => {
	withRunRecordProject({ record: 'current' }, (project) => {
		for (const [label, payload] of [...runRecordWrites(project.root), ...RUN_RECORD_READS()]) {
			const result = runRunRecord(project, payload);

			assert.equal(result.code, ALLOW, label);
			assert.equal(result.stderr, '', label);
		}
	});
});

test('require-run-record should block every write outside .agent-runs when the run record belongs to another branch', () => {
	withRunRecordProject({ record: 'other' }, (project) => {
		for (const [label, payload] of runRecordWrites(project.root)) {
			const result = runRunRecord(project, payload);

			assert.equal(result.code, BLOCK, label);
			assert.match(result.stderr, /run-state\.mjs init/, label);
		}
	});
});

function installedRunRecordProject({ record = 'none', branch = 'feature-x' } = {}) {
	const project = runRecordProject({ record, branch });
	const installedHooks = join(project.root, '.agent-factory', 'core', 'hooks');
	mkdirSync(installedHooks, { recursive: true });
	for (const hook of ['require-run-record.sh', 'block-non-progress-writes.sh', 'block-source-writes.sh']) {
		copyFileSync(join(hooksDir, hook), join(installedHooks, hook));
	}
	return { ...project, installedHooks };
}

function runInstalledRunRecord(project, payload) {
	const result = spawnSync('bash', [join(project.installedHooks, 'require-run-record.sh')], {
		input: JSON.stringify({ cwd: project.root, ...payload }),
		encoding: 'utf8',
		env: { ...process.env, CLAUDE_PROJECT_DIR: project.root },
	});
	return { code: result.status, stderr: result.stderr };
}

test('require-run-record should allow an absolute write under .agent-runs and block an absolute write under apps when the hook is installed under .agent-factory/core/hooks and the project has no current run record', () => {
	for (const record of ['none', 'other']) {
		const project = installedRunRecordProject({ record });
		try {
			const progress = runInstalledRunRecord(project, fileToolPayload('Write', join(project.root, '.agent-runs', 'impl_x.md')));
			const source = runInstalledRunRecord(project, fileToolPayload('Write', join(project.root, 'apps', 'x.ts')));

			assert.equal(progress.code, ALLOW, `${record}: .agent-runs write`);
			assert.equal(source.code, BLOCK, `${record}: apps write`);
			assert.equal(source.stderr.trim(), RUN_RECORD_BLOCK_MESSAGE, record);
		} finally {
			rmSync(project.root, { recursive: true, force: true });
		}
	}
});

function runRecordDispatch(project, agentType, payload) {
	const result = spawnSync('bash', [join(hooksDir, 'codex-dispatch.sh')], {
		input: JSON.stringify({ agent_type: agentType, cwd: project.root, ...payload }),
		encoding: 'utf8',
		cwd: project.root,
		env: { ...process.env, CLAUDE_PROJECT_DIR: project.root },
	});
	return { code: result.status, stderr: result.stderr };
}

test('codex-dispatch should run require-run-record for the developer', () => {
	const write = fileToolPayload('Write', 'apps/x.ts');
	withRunRecordProject({ record: 'none' }, (project) => {
		for (const role of ['developer']) {
			const result = runRecordDispatch(project, role, write);

			assert.equal(result.code, BLOCK, `${role}: no record`);
			assert.match(result.stderr, /run-state\.mjs init/, `${role}: no record`);
		}
	});
	withRunRecordProject({ record: 'current' }, (project) => {
		for (const role of ['developer']) {
			assert.equal(runRecordDispatch(project, role, write).code, ALLOW, `${role}: current record`);
		}
	});
});

const CONVENTION_WRITES_HOOK = 'block-convention-writes.sh';
const CONVENTION_WRITES_COMMAND_SUFFIX = '.agent-factory/core/hooks/block-convention-writes.sh';
const API_CONVENTIONS = 'apps/api/docs/conventions.md';
const SKILL_FILE = '.agents/skills/x/SKILL.md';

function withConventionProject(conventionsLine, check) {
	withRunRecordProject({ record: 'current' }, (project) => {
		if (conventionsLine !== undefined) {
			appendFileSync(join(project.root, '.agent-runs', 'metrics_none.md'), `conventions ${conventionsLine}\n`);
		}
		check(project);
	});
}

function runConventionWrites(project, payload) {
	return runHook(CONVENTION_WRITES_HOOK, { cwd: project.root, ...payload }, { ...process.env, CLAUDE_PROJECT_DIR: project.root });
}

function conventionWritePayloads(path) {
	return [
		[`Write ${path}`, fileToolPayload('Write', path)],
		[`Edit ${path}`, fileToolPayload('Edit', path)],
		[`Bash redirect ${path}`, { tool_name: 'Bash', ...bash(`echo x > ${path}`) }],
		[`apply_patch ${path}`, { tool_name: 'apply_patch', ...patchBody(path) }],
	];
}

function assertConventionWrites(project, path, expected) {
	for (const [label, payload] of conventionWritePayloads(path)) {
		const result = runConventionWrites(project, payload);
		assert.equal(result.code, expected, label);
		if (expected === BLOCK) assert.match(result.stderr, /^Blocked:/, `${label} is denied by the hook, not by a crash`);
	}
}

test('block-convention-writes should block a Write, an Edit, a Bash redirect and an apply_patch when the path is a conventions doc or a skill', () => {
	withConventionProject(undefined, (project) => {
		for (const path of [API_CONVENTIONS, SKILL_FILE, join(project.root, API_CONVENTIONS)]) {
			assertConventionWrites(project, path, BLOCK);
		}
	});
});

test('block-convention-writes should block a conventions doc write when the conventions line lists another path', () => {
	withConventionProject('apps/web/docs/conventions.md', (project) => {
		assertConventionWrites(project, API_CONVENTIONS, BLOCK);
	});
});

test('block-convention-writes should allow the write when the conventions line lists the path', () => {
	withConventionProject(API_CONVENTIONS, (project) => {
		assertConventionWrites(project, API_CONVENTIONS, ALLOW);
	});
});

test('block-convention-writes should allow the write when the conventions line lists several paths and one is the target', () => {
	withConventionProject(`apps/web/docs/conventions.md,${SKILL_FILE}`, (project) => {
		assertConventionWrites(project, SKILL_FILE, ALLOW);
	});
});

test('block-convention-writes should allow a file under a listed directory when the conventions line lists the directory', () => {
	withConventionProject('.agents/skills/', (project) => {
		assertConventionWrites(project, SKILL_FILE, ALLOW);
	});
	withConventionProject('apps/api/docs/', (project) => {
		assertConventionWrites(project, API_CONVENTIONS, ALLOW);
	});
});

test('block-convention-writes should allow a write to another docs file when it is not a conventions doc', () => {
	withConventionProject(undefined, (project) => {
		assertConventionWrites(project, 'apps/api/docs/overview.md', ALLOW);
		assertConventionWrites(project, 'apps/api/src/x.ts', ALLOW);
	});
});

test('block-convention-writes should block a generated copy and harness/project.yaml when the conventions line lists them', () => {
	const generated = ['.claude/skills/x/SKILL.md', '.codex/skills/x/SKILL.md', '.claude/rules/x.md', 'CLAUDE.md', 'AGENTS.md', 'harness/project.yaml'];
	withConventionProject(`${generated.join(',')},.claude/skills/,.claude/rules/,.codex/skills/,harness/`, (project) => {
		for (const path of generated) {
			assertConventionWrites(project, path, BLOCK);
		}
	});
});

const GENERATED_PATHS = ['harness/project.yaml', '.claude/skills/x/SKILL.md'];

function withGeneratedProject({ issue, conventionsLine }, check) {
	withRunRecordProject({ record: 'current' }, (project) => {
		const lines = [`issue ${issue}`, 'branch feature-x'];
		if (conventionsLine !== undefined) lines.push(`conventions ${conventionsLine}`);
		writeFileSync(join(project.root, '.agent-runs', 'metrics_none.md'), `${lines.join('\n')}\n`);
		check(project);
	});
}

test('block-convention-writes should allow a generated path when the run is the setup issue and its conventions line lists the path', () => {
	withGeneratedProject({ issue: 'setup', conventionsLine: GENERATED_PATHS.join(',') }, (project) => {
		for (const path of GENERATED_PATHS) assertConventionWrites(project, path, ALLOW);
	});
});

test('block-convention-writes should block a generated path when the conventions line lists it but the issue is not setup', () => {
	withGeneratedProject({ issue: 'FRE-66', conventionsLine: GENERATED_PATHS.join(',') }, (project) => {
		for (const path of GENERATED_PATHS) assertConventionWrites(project, path, BLOCK);
	});
});

test('block-convention-writes should block a generated path when the run is the setup issue and its conventions line does not list the path', () => {
	withGeneratedProject({ issue: 'setup', conventionsLine: 'apps/api/docs/conventions.md' }, (project) => {
		for (const path of GENERATED_PATHS) assertConventionWrites(project, path, BLOCK);
	});
	withGeneratedProject({ issue: 'setup' }, (project) => {
		for (const path of GENERATED_PATHS) assertConventionWrites(project, path, BLOCK);
	});
});

const LINT_CONFIG = 'biome.json';

function withLintConfigProject({ issue, conventionsLine }, check) {
	const binding = loadProjectBinding(FIXTURE_DIR);
	binding.ci.lint_config = [LINT_CONFIG];
	const { conventions } = JSON.parse(buildAgentFactoryBinding(binding));
	withGeneratedProject({ issue, conventionsLine }, (project) => {
		const bindingFile = join(project.root, '.agent-factory', 'binding.json');
		writeFileSync(bindingFile, JSON.stringify({ ...JSON.parse(readFileSync(bindingFile, 'utf8')), conventions }));
		check(project);
	});
}

test('block-convention-writes should block a linter config of ci.lint_config when the conventions line does not list it', () => {
	for (const issue of ['FRE-66', 'setup']) {
		withLintConfigProject({ issue }, (project) => {
			assertConventionWrites(project, LINT_CONFIG, BLOCK);
		});
	}
});

test('block-convention-writes should allow a linter config of ci.lint_config when the conventions line lists it', () => {
	for (const issue of ['FRE-66', 'setup']) {
		withLintConfigProject({ issue, conventionsLine: LINT_CONFIG }, (project) => {
			assertConventionWrites(project, LINT_CONFIG, ALLOW);
		});
	}
});

test('block-convention-writes should keep guarding the run record and run-state when the binding has no conventions key', () => {
	withConventionProject(undefined, (project) => {
		const bindingFile = join(project.root, '.agent-factory', 'binding.json');
		const { conventions, ...withoutConventions } = JSON.parse(readFileSync(bindingFile, 'utf8'));
		writeFileSync(bindingFile, JSON.stringify(withoutConventions));
		assertConventionWrites(project, API_CONVENTIONS, ALLOW);
		assertConventionWrites(project, 'harness/project.yaml', ALLOW);
		assertConventionWrites(project, '.agent-runs/metrics_none.md', BLOCK);
		const result = runConventionWrites(project, { tool_name: 'Bash', ...bash('node .agent-factory/bin/run-state.mjs phase end plan') });
		assert.equal(result.code, BLOCK);
		assert.match(result.stderr, /^Blocked:/);
	});
});

test('block-convention-writes should block a write to the run record and a Bash command that runs run-state when the role is any', () => {
	withConventionProject(undefined, (project) => {
		assertConventionWrites(project, '.agent-runs/metrics_none.md', BLOCK);
		const commands = [
			'node .agent-factory/bin/run-state.mjs init issue=FRE-1 conventions=apps/api/docs/conventions.md',
			'node .agent-factory/bin/run-state.mjs phase end plan',
		];
		for (const command of commands) {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
			assert.match(result.stderr, /the `reply` op of run-state\.mjs write the run record/, command);
		}
	});
});

test('block-convention-writes should allow a write to a progress report and a Bash read of the run record', () => {
	withConventionProject(undefined, (project) => {
		assertConventionWrites(project, '.agent-runs/impl_none_batch1.md', ALLOW);
		assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash('cat .agent-runs/metrics_none.md') }).code, ALLOW);
	});
});

test('block-convention-writes should block a destructive Bash command over a conventions doc, the run records or the tree when the conventions line is absent', () => {
	withConventionProject(undefined, (project) => {
		for (const command of ['git checkout HEAD~1 -- apps/api/docs', 'rm -r apps/api/docs', 'git restore .', 'rm -r .agent-runs']) {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
		}
	});
});

const BLOCKED_BASH_TARGETS = [
	['F1', 'cp /tmp/conventions.md apps/api/docs/'],
	['F1', 'cp -t apps/api/docs /tmp/conventions.md'],
	['F1', 'cp -a /tmp/docs apps/api/'],
	['F1', 'cp /tmp/metrics_none.md .agent-runs/'],
	['F1', 'cp /tmp/CLAUDE.md .'],
	['F7', "git checkout HEAD~1 -- 'apps/*'"],
	['F7', "git checkout HEAD~1 -- '*.md'"],
	['F7', "git checkout HEAD~1 -- ':(glob)**/conventions.md'"],
	['F7', 'rm apps/api/docs/*'],
	['F9', 'cp -rT /tmp/evil apps/api/docs'],
	['F9', 'cp --no-target-directory -r /tmp/evil apps/api/docs'],
	['F9', 'cp -rt apps/api/docs /tmp/conventions.md'],
	['F9', 'cp -vt apps/api/docs /tmp/conventions.md'],
	['F10', 'rm apps/api/docs/{conventions,guide}.md'],
	['F10', 'rm -r apps/api/{docs,src}'],
	['F10', 'git checkout HEAD~1 -- apps/api/docs/{conventions,guide}.md'],
];

for (const [finding, command] of BLOCKED_BASH_TARGETS) {
	test(`block-convention-writes Repro ${finding} should block \`${command}\` when the conventions line is absent`, () => {
		withConventionProject(undefined, (project) => {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
		});
	});
}

const BLOCKED_BASH_TARGETS_WITH_DOCS_DIRECTORY = [
	['F11', 'cp -rT /tmp/evil apps/api/docs'],
	['F11', 'cp --no-target-directory -r /tmp/evil apps/api/docs'],
	['F12', 'cp -r --no-target /tmp/evil apps/api/docs'],
	['F12', 'cp -S.txt /tmp/conventions.md apps/api/docs/conventions.md'],
	['F12', 'cp -S .txt /tmp/conventions.md apps/api/docs/conventions.md'],
	['F12', 'cp --target=apps/api/docs /tmp/conventions.md'],
	['F12', 'cp --target apps/api/docs /tmp/conventions.md'],
	['F12', 'mv -t apps/api/docs /tmp/conventions.md'],
	['F12', 'mv --suffix=.bak /tmp/conventions.md apps/api/docs/conventions.md'],
];

function withDocsDirectoryProject(check) {
	withConventionProject(undefined, (project) => {
		mkdirSync(join(project.root, 'apps', 'api', 'docs'), { recursive: true });
		writeFileSync(join(project.root, API_CONVENTIONS), 'x\n');
		check(project);
	});
}

for (const [finding, command] of BLOCKED_BASH_TARGETS_WITH_DOCS_DIRECTORY) {
	test(`block-convention-writes Repro ${finding} should block \`${command}\` when apps/api/docs exists and the conventions line is absent`, () => {
		withDocsDirectoryProject((project) => {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
		});
	});
}

for (const command of ['cp --parents docs/conventions.md apps/api', 'cp --par docs/conventions.md apps/api']) {
	test(`block-convention-writes Repro F13 should block \`${command}\` when apps/api/docs/conventions.md exists and the conventions line is absent`, () => {
		withDocsDirectoryProject((project) => {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
		});
	});
}

test('block-convention-writes Repro F13 should allow `cp --parents src/a.ts apps/api` when it writes no protected path', () => {
	withDocsDirectoryProject((project) => {
		assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash('cp --parents src/a.ts apps/api') }).code, ALLOW);
	});
});

for (const command of ['cp -S.txt /tmp/guide.md apps/api/docs/guide.md', 'mv /tmp/guide.md apps/api/docs/', 'cp /tmp/guide.md apps/api/docs/']) {
	test(`block-convention-writes Repro F12 should allow \`${command}\` when apps/api/docs exists and it writes no protected path`, () => {
		withDocsDirectoryProject((project) => {
			assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash(command) }).code, ALLOW, command);
		});
	});
}

for (const command of ['mv /tmp/guide.md apps/api/docs/', 'cp /tmp/guide.md apps/api/docs/', 'mv src/a.ts .', 'rm apps/api/src/{a,b}.ts']) {
	test(`block-convention-writes Repro F8 should allow \`${command}\` when it writes no protected path`, () => {
		withConventionProject(undefined, (project) => {
			assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash(command) }).code, ALLOW, command);
		});
	});
}

test('block-convention-writes should allow a Bash command that only names run-state.mjs as a path argument when it does not run it', () => {
	withConventionProject(undefined, (project) => {
		for (const command of ['git diff abc1234 -- scripts/run-state.mjs', 'sed -n 1,20p scripts/run-state.mjs']) {
			assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash(command) }).code, ALLOW, command);
		}
	});
});

const ORCHESTRATE = 'node .agent-factory/bin/orchestrate.mjs';

test('block-convention-writes should allow the developer to run the red op of orchestrate.mjs', () => {
	withConventionProject(undefined, (project) => {
		const command = `${ORCHESTRATE} red backend --contract apps/api/src/x.ts --red apps/api/src/x.test.ts`;
		assert.equal(runConventionWrites(project, { tool_name: 'Bash', ...bash(command) }).code, ALLOW, command);
	});
});

test('block-convention-writes should block every other orchestrate.mjs subcommand of the developer', () => {
	withConventionProject(undefined, (project) => {
		for (const command of [
			`${ORCHESTRATE} next --modes .claude/agent-modes`,
			`${ORCHESTRATE} panel --change none --round 1 --base HEAD`,
			`cd apps && ${ORCHESTRATE} next`,
		]) {
			const result = runConventionWrites(project, { tool_name: 'Bash', ...bash(command) });
			assert.equal(result.code, BLOCK, command);
			assert.match(result.stderr, /^Blocked:/, command);
		}
	});
});

test('should let the reply op of run-state.mjs through the hooks of each role when the role declares its reply', () => {
	const command = 'node .agent-factory/bin/run-state.mjs reply .agent-runs/x.md done --record .agent-runs/metrics_none.md';
	withRunRecordProject({ record: 'current' }, (project) => {
		const env = { ...process.env, CLAUDE_PROJECT_DIR: project.root };
		for (const role of ['developer', 'reviewer', 'verify-runner', 'deliverer']) {
			const hooks = frontmatterHookCommands(builtAgent(repoRoot, role));
			assert.ok(hooks.length > 0, `${role} has no hook`);
			for (const hook of hooks) {
				const name = hook.split('/').at(-1);
				const result = runHook(name, { cwd: project.root, tool_name: 'Bash', ...bash(command) }, env);
				assert.equal(result.code, ALLOW, `${role}: ${name}: ${result.stderr}`);
			}
		}
	});
});

test('block-test-writes should block the red files and the lock after the red op of orchestrate.mjs', () => {
	const root = createProjectWithoutCore();
	fixtureRoots.push(root);
	for (const args of [
		['config', 'user.email', 'test@example.com'],
		['config', 'user.name', 'Test'],
		['config', 'commit.gpgsign', 'false'],
		['add', '-A'],
		['commit', '--quiet', '-m', 'base'],
	])
		assert.equal(spawnSync('git', args, { cwd: root }).status, 0, args.join(' '));
	const production = 'apps/api/src/orders/total.ts';
	const redFile = 'apps/api/src/orders/total.test.ts';
	mkdirSync(join(root, 'apps', 'api', 'src', 'orders'), { recursive: true });
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	for (const file of [production, redFile]) writeFileSync(join(root, file), 'export const value = 1;\n');
	const entry = { env: 'backend', exempt: false, red: ['total'], green: [{ tasks: ['total'], risk: 'normal' }], close: [], ui: false };
	const plan = {
		issue: 'EVAL-1',
		size: 'S',
		environments: ['backend'],
		entries: [{ id: 'EVAL-1', title: 'Total', type: 'feat', scope: 'orders', summary: 'total', envs: [entry] }],
	};
	writeFileSync(join(root, '.agent-runs', 'plan_none.md'), `\`\`\`json plan\n${JSON.stringify(plan)}\n\`\`\`\n`);
	writeFileSync(join(root, '.agent-runs', 'metrics_none.md'), 'issue EVAL-1\n');

	const op = spawnSync(
		process.execPath,
		[join(repoRoot, 'agent-factory', 'scripts', 'orchestrate.mjs'), 'red', 'backend', '--contract', production, '--red', redFile],
		{ cwd: root, encoding: 'utf8' },
	);

	assert.equal(op.status, 0, op.stderr);
	const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
	for (const path of [redFile, '.agent-runs/red-lock_backend.md']) assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', path), BLOCK, path);
	assertWithEnv(env, TEST_WRITES_HOOK, fileToolPayload('Write', production), ALLOW, production);
});

test('the claude build should wire block-convention-writes into the developer and not into the orchestrator or the deliverer', () => {
	for (const role of ['developer']) {
		const commands = frontmatterHookCommands(builtAgent(repoRoot, role));
		assert.ok(
			commands.some((command) => command.endsWith(CONVENTION_WRITES_COMMAND_SUFFIX)),
			`${role} hook commands lack ${CONVENTION_WRITES_COMMAND_SUFFIX}: ${commands.join(', ')}`,
		);
	}
	for (const role of ['orchestrator', 'deliverer']) {
		const commands = frontmatterHookCommands(builtAgent(repoRoot, role));
		assert.equal(
			commands.some((command) => command.endsWith(CONVENTION_WRITES_COMMAND_SUFFIX)),
			false,
			`${role} hook commands carry ${CONVENTION_WRITES_COMMAND_SUFFIX}`,
		);
	}
});

test('codex-dispatch should block a developer write to a conventions path and allow its production files', () => {
	withConventionProject(undefined, (project) => {
		for (const path of [API_CONVENTIONS, SKILL_FILE]) {
			for (const role of ['developer']) {
				const result = runRecordDispatch(project, role, fileToolPayload('Write', path));
				assert.equal(result.code, BLOCK, `${role}: Write ${path}`);
				assert.match(result.stderr, /^Blocked:/, `${role}: Write ${path} is denied by a hook, not by a crash`);
			}
		}
		for (const role of ['developer']) {
			assert.equal(runRecordDispatch(project, role, fileToolPayload('Write', 'apps/api/src/x.ts')).code, ALLOW, `${role}: Write production file`);
		}
	});
});

test('codex-dispatch should allow a developer write to a conventions path when the conventions line lists it', () => {
	withConventionProject(API_CONVENTIONS, (project) => {
		for (const role of ['developer']) {
			assert.equal(runRecordDispatch(project, role, fileToolPayload('Write', API_CONVENTIONS)).code, ALLOW, role);
		}
	});
});

test('block-test-writes should resolve a relative path against the payload cwd when it decides whether a path is locked', () => {
	const env = lockedProject({ 'red-lock_core.md': ['apps/backend/tests/mocks/x/FooMother.ts'] });
	const root = env.CLAUDE_PROJECT_DIR;
	mkdirSync(join(root, 'apps', 'backend'), { recursive: true });
	const fromBackend = (payload) => ({ ...payload, cwd: join(root, 'apps', 'backend') });
	assertWithEnv(env, TEST_WRITES_HOOK, fromBackend(fileToolPayload('Write', 'tests/mocks/x/FooMother.ts')), BLOCK, 'Write from apps/backend');
	assertWithEnv(env, TEST_WRITES_HOOK, fromBackend(bash('echo x > tests/mocks/x/FooMother.ts')), BLOCK, 'redirect from apps/backend');
	assertWithEnv(env, TEST_WRITES_HOOK, fromBackend(fileToolPayload('Write', 'tests/mocks/x/Other.ts')), ALLOW, 'another file from apps/backend');
	assertWithEnv(
		env,
		TEST_WRITES_HOOK,
		{ ...fileToolPayload('Write', 'tests/mocks/x/FooMother.ts'), cwd: root },
		ALLOW,
		'same relative path from the root',
	);
});

test('block-test-writes should block a locked file when a cd precedes its relative path', () => {
	const env = lockedProject({ 'red-lock_core.md': ['apps/backend/tests/mocks/x/FooMother.ts'] });
	const fromRoot = (command) => ({ ...bash(command), cwd: env.CLAUDE_PROJECT_DIR });
	assertWithEnv(env, TEST_WRITES_HOOK, fromRoot('cd apps/backend && echo x > tests/mocks/x/FooMother.ts'), BLOCK, 'cd then redirect');
	assertWithEnv(env, TEST_WRITES_HOOK, fromRoot('cd apps/backend && rm tests/mocks/x/FooMother.ts'), BLOCK, 'cd then rm');
	assertWithEnv(env, TEST_WRITES_HOOK, fromRoot('cd apps/backend && echo x > tests/mocks/x/Other.ts'), ALLOW, 'cd then another file');
});

test('block-test-writes should block a locked file when the payload reaches it through a symlinked project directory', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const linkParent = realpathSync(mkdtempSync(join(tmpdir(), 'test-writes-link-')));
	const link = join(linkParent, 'project');
	try {
		symlinkSync(env.CLAUDE_PROJECT_DIR, link, 'dir');
		const withCwd = (payload) => ({ ...payload, cwd: link });
		assertWithEnv(env, TEST_WRITES_HOOK, withCwd(fileToolPayload('Write', join(link, LOCKED_FILES[0]))), BLOCK, 'absolute Write through the link');
		assertWithEnv(env, TEST_WRITES_HOOK, withCwd(fileToolPayload('Write', LOCKED_FILES[0])), BLOCK, 'relative Write from the link');
		assertWithEnv(
			env,
			TEST_WRITES_HOOK,
			withCwd(fileToolPayload('Write', join(link, UNLOCKED_PRODUCTION_FILE))),
			ALLOW,
			'unlocked Write through the link',
		);
	} finally {
		rmSync(linkParent, { recursive: true, force: true });
	}
});

test('block-test-writes should fail closed when node is missing or the payload cannot be read', () => {
	const directory = pathWithout([]);
	try {
		const result = spawnSync(join(directory, 'bash'), [join(hooksDir, TEST_WRITES_HOOK)], {
			input: JSON.stringify(fileToolPayload('Write', 'apps/web/src/features/x/Foo.tsx')),
			encoding: 'utf8',
			env: { PATH: directory },
		});
		assert.equal(result.status, BLOCK, 'missing node');
		assert.match(result.stderr, /^Blocked:/, 'missing node is denied by the hook');
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
	const unreadable = spawnSync('bash', [join(hooksDir, TEST_WRITES_HOOK)], { input: 'not json', encoding: 'utf8' });
	assert.equal(unreadable.status, BLOCK, 'unreadable payload');
});

const FRONTMATTER_HOOK_SCRIPT = /^\$CLAUDE_PROJECT_DIR\/(\.agent-factory\/core\/hooks\/[^ ]+\.sh)(?: |$)/;

test('every hook script a generated claude agent frontmatter runs directly should be executable', () => {
	const agents = buildClaudeManifest(repoRoot).files.filter((entry) => entry.path.startsWith('.claude/agents/'));
	const scripts = new Set(
		agents.flatMap((entry) =>
			frontmatterHookCommands(entry.content.toString('utf8')).flatMap((command) => {
				const match = FRONTMATTER_HOOK_SCRIPT.exec(command);
				return match ? [match[1]] : [];
			}),
		),
	);
	assert.ok(scripts.has(TEST_WRITES_HOOK_COMMAND_SUFFIX), `no agent frontmatter runs ${TEST_WRITES_HOOK_COMMAND_SUFFIX}`);
	const notExecutable = [...scripts].filter((script) => (statSync(join(repoRoot, script)).mode & 0o111) === 0);
	assert.deepEqual(notExecutable, []);
});

test('block-test-writes should run from the developer frontmatter command the way claude does and block a locked file', () => {
	const command = frontmatterHookCommands(builtAgent(repoRoot, 'developer')).find((entry) => entry.endsWith(TEST_WRITES_HOOK_COMMAND_SUFFIX));
	assert.notEqual(command, undefined, `developer frontmatter lacks ${TEST_WRITES_HOOK_COMMAND_SUFFIX}`);
	const lock = join(realRepoRoot, '.agent-runs', 'red-lock_frontmatter.md');
	mkdirSync(dirname(lock), { recursive: true });
	writeFileSync(lock, `${LOCKED_FILES.join('\n')}\n`);
	try {
		const run = (path) =>
			spawnSync('sh', ['-c', command], {
				input: JSON.stringify(fileToolPayload('Write', path)),
				encoding: 'utf8',
				env: { ...process.env, CLAUDE_PROJECT_DIR: realRepoRoot },
			});
		const locked = run(LOCKED_FILES[0]);
		assert.equal(locked.status, BLOCK, `frontmatter command exit, stderr: ${locked.stderr}`);
		assert.match(locked.stderr, /^Blocked:/);
		assert.equal(run(NEW_TEST_FILE).status, ALLOW, 'a new test file');
	} finally {
		rmSync(lock, { force: true });
	}
});

test('block-test-writes should block a locked file when a Bash write reaches it through cp, tee, sed -i or a wrapper', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const path = LOCKED_FILES[0];
	const blocked = [
		['cp onto a locked file', `cp other.ts ${path}`],
		['tee onto a locked file', `echo x | tee ${path}`],
		['sed -i of a locked file', `sed -i s/a/b/ ${path}`],
		['append redirect', `echo x >> ${path}`],
		['bash -c redirect', `bash -c "echo x > ${path}"`],
		['chained after a read', `cat a.ts && echo x > ${path}`],
		['unlink', `unlink ${path}`],
		['apply_patch heredoc', applyPatchHeredoc(updatePatch(path))],
	];
	for (const [label, command] of blocked) {
		assertWithEnv(env, TEST_WRITES_HOOK, bash(command), BLOCK, label);
	}
});

test('block-test-writes should block a patch that moves a locked file away and allow one that moves an unlocked file', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const move = (from, to) => ['*** Begin Patch', `*** Update File: ${from}`, `*** Move to: ${to}`, '@@', '-a', '+b', '*** End Patch'].join('\n');
	assertWithEnv(env, TEST_WRITES_HOOK, patch(move(LOCKED_FILES[0], 'apps/api/src/application/Moved.ts')), BLOCK, 'move of a locked file');
	assertWithEnv(env, TEST_WRITES_HOOK, patch(move(UNLOCKED_PRODUCTION_FILE, 'apps/api/src/application/Moved.ts')), ALLOW, 'move of an unlocked file');
});

test('block-test-writes should decide a locked relative write after 24 chained cds within a small time budget', () => {
	const env = lockedProject({ 'red-lock_core.md': ['apps/backend/Locked.ts'] });
	const fromRoot = (command) => ({ ...bash(command), cwd: env.CLAUDE_PROJECT_DIR });
	const nested = Array.from({ length: 22 }, (_, index) => `d${index + 1}`);
	const cds = ['apps', 'backend', ...nested].map((directory) => `cd ${directory}`).join(' && ');
	const backUp = nested.map(() => '..').join('/');
	const budgetMs = 2000;
	const start = Date.now();
	const verdict = runHook(TEST_WRITES_HOOK, fromRoot(`${cds} && echo x > ${backUp}/Locked.ts`), env);
	const elapsed = Date.now() - start;
	assert.equal(verdict.code, BLOCK, `locked write after 24 cds, stderr: ${verdict.stderr.slice(0, 300)}`);
	assert.match(verdict.stderr, /^Blocked:/);
	assert.ok(elapsed < budgetMs, `locked write after 24 cds took ${elapsed} ms`);
});

test('block-test-writes should fail closed when a relative write target has more readings than the bound', () => {
	const env = lockedProject({ 'red-lock_core.md': LOCKED_FILES });
	const chainedCds = (count) => Array.from({ length: count }, (_, index) => `cd c${index + 1}`).join(' && ');
	const fromRoot = (command) => ({ ...bash(command), cwd: env.CLAUDE_PROJECT_DIR });
	const overBound = runHook(TEST_WRITES_HOOK, fromRoot(`${chainedCds(7)} && echo x > src/x.ts`), env);
	assert.equal(overBound.code, BLOCK, `seven cds then a relative write, stderr: ${overBound.stderr}`);
	assert.match(overBound.stderr, /^Blocked:/);
	assertWithEnv(env, TEST_WRITES_HOOK, fromRoot(`${chainedCds(6)} && echo x > src/x.ts`), ALLOW, 'six cds then a relative unlocked write');
});

test('the claude build renders permissions_allow of the provider file as permissions.allow of the settings', () => {
	const root = harnessFixture('permissions-allow-rendered-');
	try {
		withPermissionsAllow(root, 'permissions_allow:\n  - "Bash(rm .agent-runs/*)"\n  - "Bash(ls)"');

		const settings = builtSettings(root);

		assert.deepEqual(settings.permissions.allow, ['Bash(rm .agent-runs/*)', 'Bash(ls)']);
		assert.equal(settings.agent, 'orchestrator', 'agent kept');
		assert.ok(settings.hooks.PreToolUse.length > 0, 'PreToolUse kept');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no permissions.allow key when permissions_allow is missing or empty', () => {
	const root = harnessFixture('permissions-allow-empty-');
	try {
		for (const block of [null, 'permissions_allow: []']) {
			withPermissionsAllow(root, block);

			const settings = builtSettings(root);

			assert.equal(settings.permissions?.allow, undefined, `${block}: permissions.allow rendered`);
			assert.equal(settings.agent, 'orchestrator', `${block}: agent kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming permissions_allow when it is not a list of permission rules', () => {
	const root = harnessFixture('permissions-allow-invalid-');
	try {
		for (const block of [
			'permissions_allow: "Bash(ls)"',
			'permissions_allow:\n  allow: "Bash(ls)"',
			'permissions_allow: [1]',
			"permissions_allow: ['  ']",
		]) {
			withPermissionsAllow(root, block);

			assert.throws(
				() => buildClaudeManifest(root),
				/\.agent-factory\/core\/providers\/claude\.yaml `permissions_allow` must be a list of permission rules/,
				`${block}: accepted`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const CLAUDE_PERMISSIONS_DENY_BLOCK = /^permissions_deny:.*\n(?: {2}.*\n)*/m;
const CORE_DENY_RULES = [
	'Edit(/.agent-factory/**)',
	'Edit(/.claude/settings.json)',
	'Edit(/.claude/agents/**)',
	'Edit(/.claude/agent-modes/**)',
	'Edit(/.claude/skills/**)',
	'Edit(/.claude/rules/**)',
	'Edit(/.codex/**)',
	'Edit(/CLAUDE.md)',
	'Edit(/AGENTS.md)',
	'Edit(/apps/*/AGENTS.md)',
	'Read(.env)',
	'Read(.env.local)',
	'Read(.env.*.local)',
];

function withPermissionsDeny(root, block) {
	const file = join(root, 'agent-factory', 'providers', 'claude.yaml');
	const provider = readFileSync(file, 'utf8').replace(CLAUDE_PERMISSIONS_DENY_BLOCK, '');
	writeFileSync(file, block === null ? provider : `${provider.trimEnd()}\n${block}\n`);
}

function withProjectBinding(root, change) {
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	change(binding);
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
}

function withForge(root, forge, connector = 'github') {
	withProjectBinding(root, (binding) => {
		binding.ci.forge = forge;
		binding.ci.forge_connector = connector;
	});
}

test('the claude build renders permissions_deny of the provider file as permissions.deny of the settings', () => {
	const root = harnessFixture('permissions-deny-rendered-');
	try {
		withPermissionsDeny(root, 'permissions_deny:\n  - "Edit(/x/**)"\n  - "Read(.env)"');
		withForge(root, 'gitlab', 'gitlab');

		const settings = builtSettings(root);

		assert.deepEqual(settings.permissions.deny, ['Edit(/x/**)', 'Read(.env)']);
		assert.ok(Array.isArray(settings.permissions.allow), 'allow kept');
		assert.equal(settings.agent, 'orchestrator', 'agent kept');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no permissions.deny key when permissions_deny is missing or empty and nothing else adds a rule', () => {
	const root = harnessFixture('permissions-deny-empty-');
	try {
		withForge(root, 'gitlab', 'gitlab');
		for (const block of [null, 'permissions_deny: []']) {
			withPermissionsDeny(root, block);

			const settings = builtSettings(root);

			assert.equal(settings.permissions?.deny, undefined, `${block}: permissions.deny rendered`);
			assert.equal(settings.agent, 'orchestrator', `${block}: agent kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming permissions_deny when it is not a list of permission rules', () => {
	const root = harnessFixture('permissions-deny-invalid-');
	try {
		for (const block of [
			'permissions_deny: "Read(.env)"',
			'permissions_deny:\n  deny: "Read(.env)"',
			'permissions_deny: [1]',
			"permissions_deny: ['  ']",
		]) {
			withPermissionsDeny(root, block);

			assert.throws(
				() => buildClaudeManifest(root),
				/\.agent-factory\/core\/providers\/claude\.yaml `permissions_deny` must be a list of permission rules/,
				`${block}: accepted`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build of the package sources denies edits of the generated copies and reads of the env files, then the forge merge connector tool', () => {
	const settings = builtSettings(repoRoot);

	assert.deepEqual(settings.permissions.deny, [...CORE_DENY_RULES, 'mcp__github__merge_pull_request']);
	assert.equal(settings.permissions.deny.includes('Read(.env.example)'), false, '.env.example stays readable');
	assert.equal(
		settings.permissions.deny.some((rule) => rule.includes('.claude/plans') || rule.includes('settings.local.json')),
		false,
		'plans and local settings stay editable',
	);
});

test('the claude build appends the project permissions.deny list after the provider list', () => {
	const root = harnessFixture('permissions-deny-project-');
	try {
		withPermissionsDeny(root, 'permissions_deny:\n  - "Read(.env)"');
		withProjectBinding(root, (binding) => {
			binding.permissions = { deny: ['Bash(rm -rf *)', 'Read(secrets/**)'] };
		});
		withForge(root, 'gitlab', 'gitlab');

		assert.deepEqual(builtSettings(root).permissions.deny, ['Read(.env)', 'Bash(rm -rf *)', 'Read(secrets/**)']);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the project binding rejects permissions.deny when it is not a list of non-empty strings', () => {
	const root = harnessFixture('permissions-deny-project-invalid-');
	try {
		for (const deny of ['Read(.env)', [1], ['  ', 'Read(.env)'], { rule: 'Read(.env)' }]) {
			withProjectBinding(root, (binding) => {
				binding.permissions = { deny };
			});

			assert.throws(() => loadProjectBinding(root), /permissions\.deny/, `${JSON.stringify(deny)}: accepted`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build adds the forge connector merge tool to permissions.deny only when the forge is GitHub, whatever its case', () => {
	const root = harnessFixture('permissions-deny-forge-');
	try {
		withPermissionsDeny(root, 'permissions_deny:\n  - "Read(.env)"');
		for (const [forge, connector, expected] of [
			['GitHub', 'github', ['Read(.env)', 'mcp__github__merge_pull_request']],
			['github', 'github', ['Read(.env)', 'mcp__github__merge_pull_request']],
			['GITHUB', 'gh-connector', ['Read(.env)', 'mcp__gh-connector__merge_pull_request']],
			['GitLab', 'gitlab', ['Read(.env)']],
		]) {
			withForge(root, forge, connector);

			assert.deepEqual(builtSettings(root).permissions.deny, expected, `${forge}/${connector}`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the codex build renders no deny rule', () => {
	const files = buildCodexManifest(repoRoot).files;
	for (const entry of files) {
		const content = entry.content.toString('utf8');
		assert.equal(content.includes('merge_pull_request'), false, `${entry.path}: names the merge tool`);
		assert.equal(content.includes('Edit(/.agent-factory/**)'), false, `${entry.path}: carries a Claude deny rule`);
	}
});

test('the agent factory binding exports the base and main branches, each environment checks and each test kind checks', () => {
	const root = harnessFixture('binding-export-');
	try {
		withProjectBinding(root, (binding) => {
			binding.ci.base_branch = 'develop';
			binding.ci.main_branch = 'trunk';
		});

		const exported = JSON.parse(buildAgentFactoryBinding(loadProjectBinding(root)));
		const backend = exported.environments.find((environment) => environment.id === 'backend');
		const web = exported.environments.find((environment) => environment.id === 'web');
		const e2e = exported.tests.kinds.find((kind) => kind.id === 'web-e2e');

		assert.equal(exported.ci.base_branch, 'develop');
		assert.equal(exported.ci.main_branch, 'trunk');
		assert.deepEqual(backend.checks, ['pnpm test', 'pnpm biome lint apps/api/']);
		assert.deepEqual(web.checks, ['pnpm biome check apps/web', 'pnpm test']);
		assert.deepEqual(e2e.checks, ['pnpm lint:e2e-stability --files <files>']);
		assert.equal(e2e.run, 'pnpm --filter web exec playwright test --retries=0 <file>…');
		assert.ok(exported.ci.lint_files, 'lint_files kept');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build of the package sources allows editing harness and wires the orchestrator source-write hook with its role', () => {
	const root = harnessFixture('harness-edit-allow-');
	try {
		const settings = builtSettings(root);
		const orchestratorHooks = frontmatterHookCommands(builtAgent(root, 'orchestrator'));

		assert.ok(settings.permissions.allow.includes('Edit(/harness/**)'), `allow: ${settings.permissions.allow.join(', ')}`);
		assert.equal(
			settings.permissions.allow.some((rule) => rule.startsWith('Write(')),
			false,
			'no Write rule is allowed',
		);
		assert.ok(
			orchestratorHooks.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/block-source-writes.sh orchestrator'),
			`orchestrator hooks: ${orchestratorHooks.join(', ')}`,
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const SETTINGS_ALLOW = ['Bash(pnpm progress:clean)', 'Edit(/harness/**)'];
test('the built claude settings allow exactly the progress cleanup command and harness edits', () => {
	const committed = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));
	const built = builtSettings(repoRoot);

	assert.deepEqual(committed.permissions.allow, SETTINGS_ALLOW);
	assert.deepEqual(built.permissions.allow, SETTINGS_ALLOW);
});

const SESSION_HOOK = 'record-agent-session.sh';
const SESSION_HOOK_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/record-agent-session.sh';

function tokensFile(root) {
	return join(root, '.agent-runs', 'tokens.md');
}

function tokensRecords(root) {
	return readFileSync(tokensFile(root), 'utf8')
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => JSON.parse(line));
}

function tokensProject() {
	const root = disposableProject();
	writeFileSync(tokensFile(root), '');
	return root;
}

function stopPayload(session, root) {
	return {
		session_id: session,
		transcript_path: join(root, `${session}.jsonl`),
		cwd: root,
		hook_event_name: 'Stop',
		stop_hook_active: false,
	};
}

function subagentStopPayload(session, agentId, agentType, root) {
	return {
		...stopPayload(session, root),
		hook_event_name: 'SubagentStop',
		agent_id: agentId,
		agent_type: agentType,
		agent_transcript_path: join(root, `${agentId}.jsonl`),
	};
}

function subagentStartPayload(session, agentId, agentType, root) {
	return {
		session_id: session,
		transcript_path: join(root, `${session}.jsonl`),
		cwd: root,
		hook_event_name: 'SubagentStart',
		agent_id: agentId,
		agent_type: agentType,
	};
}

function assertSessionHookExists() {
	assert.equal(existsSync(join(hooksDir, SESSION_HOOK)), true, `harness/hooks/${SESSION_HOOK} exists`);
}

function runSessionHook(input, root) {
	assertSessionHookExists();
	const result = spawnSync('bash', [join(hooksDir, SESSION_HOOK)], {
		input: typeof input === 'string' ? input : JSON.stringify(input),
		encoding: 'utf8',
		env: guardEnv({ CLAUDE_PROJECT_DIR: root }),
	});
	return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function hookCommands(entries) {
	return (entries ?? []).flatMap((entry) => entry.hooks.map((hook) => [hook.type, hook.command]));
}

test('record-agent-session exits 0 and creates no tokens log when the project has none', () => {
	for (const progress of [true, false]) {
		const root = disposableProject({ progress });

		for (const payload of [stopPayload('session-a', root), subagentStopPayload('session-a', 'agent-1', 'implementer', root)]) {
			assertSilentExit(runSessionHook(payload, root), `progress ${progress} ${payload.hook_event_name}`);
		}

		assert.equal(existsSync(tokensFile(root)), false, `progress ${progress}: no tokens log`);
	}
});

test('record-agent-session exits before starting node when CLAUDE_PROJECT_DIR has no tokens log and starts it when it has one', () => {
	assertSessionHookExists();
	const withoutLog = disposableProject();
	const withLog = tokensProject();

	const skipped = runHookWithNodeStub({ CLAUDE_PROJECT_DIR: withoutLog }, { hook: SESSION_HOOK, payload: stopPayload('session-a', withoutLog) });
	const started = runHookWithNodeStub({ CLAUDE_PROJECT_DIR: withLog }, { hook: SESSION_HOOK, payload: stopPayload('session-a', withLog) });

	assertSilentExit(skipped, 'no tokens log');
	assert.equal(skipped.nodeStarted, false, 'no tokens log: node is not started');
	assertSilentExit(started, 'tokens log present');
	assert.equal(started.nodeStarted, true, 'tokens log present: node is started');
});

test('record-agent-session records a Stop session once even when the payload is sent twice', () => {
	const root = tokensProject();

	assertSilentExit(runSessionHook(stopPayload('session-a', root), root), 'first Stop');
	assertSilentExit(runSessionHook(stopPayload('session-a', root), root), 'second Stop');

	assert.deepEqual(tokensRecords(root), [{ event: 'session', session: 'session-a' }]);
});

test('record-agent-session records the session and the agent_id to agent_type pair of a SubagentStop payload', () => {
	const root = tokensProject();

	assertSilentExit(runSessionHook(subagentStopPayload('session-a', 'agent-7f3', 'test-writer', root), root), 'SubagentStop');

	assert.deepEqual(tokensRecords(root), [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-7f3', agentType: 'test-writer' },
	]);
});

test('record-agent-session records the session and the agent_id to agent_type pair of a SubagentStart payload, and the later SubagentStop of that agent adds nothing', () => {
	const root = tokensProject();

	assertSilentExit(runSessionHook(subagentStartPayload('session-a', 'agent-7f3', 'deliverer', root), root), 'SubagentStart');
	const afterStart = tokensRecords(root);
	assertSilentExit(runSessionHook(subagentStopPayload('session-a', 'agent-7f3', 'deliverer', root), root), 'SubagentStop');

	const expected = [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-7f3', agentType: 'deliverer' },
	];
	assert.deepEqual(afterStart, expected, 'after SubagentStart');
	assert.deepEqual(tokensRecords(root), expected, 'after SubagentStop');
});

test('record-agent-session appends the session of a resumed run next to the first one', () => {
	const root = tokensProject();

	assertSilentExit(runSessionHook(subagentStopPayload('session-a', 'agent-1', 'implementer', root), root), 'first session');
	assertSilentExit(runSessionHook(stopPayload('session-a', root), root), 'first session stop');
	assertSilentExit(runSessionHook(stopPayload('session-b', root), root), 'resumed session stop');
	assertSilentExit(runSessionHook(subagentStopPayload('session-b', 'agent-2', 'reviewer', root), root), 'resumed session sub-agent');

	assert.deepEqual(tokensRecords(root), [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-1', agentType: 'implementer' },
		{ event: 'session', session: 'session-b' },
		{ event: 'agent', session: 'session-b', agentId: 'agent-2', agentType: 'reviewer' },
	]);
});

test('record-agent-session exits 0 silently and writes nothing on malformed stdin or a payload without a session', () => {
	for (const [label, input] of [
		['garbage stdin', 'not json'],
		['empty stdin', ''],
		['payload without session_id', { hook_event_name: 'Stop', cwd: hookSandbox }],
	]) {
		const root = tokensProject();

		assertSilentExit(runSessionHook(input, root), label);
		assert.equal(readFileSync(tokensFile(root), 'utf8'), '', `${label}: tokens log unchanged`);
	}
});

test('the record-agent-session shim is executable', () => {
	assertSessionHookExists();
	assert.notEqual(statSync(join(hooksDir, SESSION_HOOK)).mode & 0o111, 0);
});

const SESSION_HOOK_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStart', 'SubagentStop'];

const SESSION_HOOK_ENTRIES = [{ hooks: [{ type: 'command', command: SESSION_HOOK_COMMAND }] }];

const BASH_POST_TOOL_ENTRIES = [{ matcher: 'Bash', hooks: [{ type: 'command', command: SESSION_HOOK_COMMAND }] }];

const REQUIRE_REPORT_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/require-report.sh';

const REQUIRE_REPORT_ENTRIES = [{ matcher: 'SubagentHandback', hooks: [{ type: 'command', command: REQUIRE_REPORT_COMMAND }] }];

function assertHandbackEntry(settings, label) {
	assert.equal(settings.hooks.PreToolUse.length >= 2, true, `${label}: PreToolUse has the main entry and the handback entry`);
	assert.deepEqual(settings.hooks.PreToolUse.slice(1), REQUIRE_REPORT_ENTRIES, `${label}: SubagentHandback entry after the main entry`);
	assert.equal(JSON.stringify(settings.hooks.SubagentStop ?? []).includes('require-report'), false, `${label}: no require-report under SubagentStop`);
}

const SESSION_ONLY_EVENTS = SESSION_HOOK_EVENTS.filter((event) => event !== 'SubagentStop' && event !== 'Stop');

const REQUIRE_END_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/require-end.sh';

const REQUIRE_END_ENTRY = { hooks: [{ type: 'command', command: REQUIRE_END_COMMAND }] };

function assertSessionEntries(settings) {
	for (const event of SESSION_ONLY_EVENTS) {
		assert.deepEqual(settings.hooks[event], SESSION_HOOK_ENTRIES, `${event} hooks`);
	}
	assert.deepEqual(settings.hooks.Stop, [...SESSION_HOOK_ENTRIES, REQUIRE_END_ENTRY], 'Stop hooks');
	assert.deepEqual(settings.hooks.SubagentStop, SESSION_HOOK_ENTRIES, 'SubagentStop hooks');
	assertHandbackEntry(settings, 'built settings');
}

test('record-agent-session records the session of a PostToolUse Bash payload once in an existing tokens log and prints nothing', () => {
	const root = tokensProject();
	const payload = { ...toolPayload('git status', { session: 'session-a', cwd: root }), hook_event_name: 'PostToolUse', tool_name: 'Bash' };

	assertSilentExit(runSessionHook(payload, root), 'first PostToolUse');
	assertSilentExit(runSessionHook(payload, root), 'second PostToolUse');

	assert.deepEqual(tokensRecords(root), [{ event: 'session', session: 'session-a' }]);
});

test('the claude build registers record-agent-session under the UserPromptSubmit, Stop, SubagentStart and SubagentStop events', () => {
	const root = harnessFixture('global-session-hooks-');
	try {
		const settings = builtSettings(root);

		assertSessionEntries(settings);
		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run record-agent-session on UserPromptSubmit, Stop, SubagentStart and SubagentStop, each as one entry with no matcher', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));

	for (const event of SESSION_ONLY_EVENTS) {
		assert.deepEqual(hookCommands(settings.hooks[event]), [['command', SESSION_HOOK_COMMAND]], `${event} hooks`);
		assert.deepEqual(settings.hooks[event], SESSION_HOOK_ENTRIES, `${event}: one entry with no matcher`);
	}
	assert.deepEqual(settings.hooks.Stop, [...SESSION_HOOK_ENTRIES, REQUIRE_END_ENTRY], 'Stop: the session entry, then the require-end entry');
	assert.deepEqual(hookCommands(settings.hooks.SubagentStop), [['command', SESSION_HOOK_COMMAND]], 'SubagentStop hooks');
	assert.deepEqual(settings.hooks.SubagentStop, SESSION_HOOK_ENTRIES, 'SubagentStop: one entry with no matcher');
	assertHandbackEntry(settings, 'committed settings');
});

test('record-agent-session records the session of a UserPromptSubmit payload once in an existing tokens log and prints nothing', () => {
	const root = tokensProject();
	const payload = {
		session_id: 'session-a',
		transcript_path: join(root, 'session-a.jsonl'),
		cwd: root,
		hook_event_name: 'UserPromptSubmit',
		prompt: '/task EVAL-1234',
	};

	assertSilentExit(runSessionHook(payload, root), 'first UserPromptSubmit');
	assertSilentExit(runSessionHook(payload, root), 'second UserPromptSubmit');
	assertSilentExit(runSessionHook(stopPayload('session-a', root), root), 'Stop of the same session');

	assert.deepEqual(tokensRecords(root), [{ event: 'session', session: 'session-a' }]);
});

test('record-agent-session adds no second agent line when the same sub-agent of a session stops again', () => {
	const root = tokensProject();

	assertSilentExit(runSessionHook(subagentStopPayload('session-a', 'agent-1', 'implementer', root), root), 'first SubagentStop');
	assertSilentExit(runSessionHook(subagentStopPayload('session-a', 'agent-1', 'implementer', root), root), 'repeated SubagentStop');
	assertSilentExit(runSessionHook(subagentStopPayload('session-b', 'agent-1', 'implementer', root), root), 'same agent id in another session');

	assert.deepEqual(tokensRecords(root), [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-1', agentType: 'implementer' },
		{ event: 'session', session: 'session-b' },
		{ event: 'agent', session: 'session-b', agentId: 'agent-1', agentType: 'implementer' },
	]);
});

test('record-agent-session writes only the session line when a SubagentStop has an empty or missing agent_id or agent_type', () => {
	for (const [label, change] of [
		['empty agent_id', { agent_id: '' }],
		['empty agent_type', { agent_type: '' }],
		['missing agent_id', { agent_id: undefined }],
		['missing agent_type', { agent_type: undefined }],
		['non-string agent_id', { agent_id: 7 }],
	]) {
		const root = tokensProject();
		const payload = { ...subagentStopPayload('session-a', 'agent-1', 'implementer', root), ...change };

		assertSilentExit(runSessionHook(payload, root), label);
		assert.deepEqual(tokensRecords(root), [{ event: 'session', session: 'session-a' }], `${label}: records`);
	}
});

test('record-agent-session records under the git top-level of the payload cwd when CLAUDE_PROJECT_DIR is unset', () => {
	const root = disposableProject({ git: true });
	writeFileSync(tokensFile(root), '');
	const subdirectory = join(root, 'apps', 'mobile');
	mkdirSync(subdirectory, { recursive: true });

	const result = runHook(SESSION_HOOK, subagentStopPayload('session-a', 'agent-1', 'reviewer', subdirectory), guardEnvWithoutProjectDir());

	assertSilentExit(result, 'CLAUDE_PROJECT_DIR unset');
	assert.deepEqual(tokensRecords(root), [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-1', agentType: 'reviewer' },
	]);
	assert.equal(existsSync(tokensFile(subdirectory)), false, 'no tokens log under the cwd');
});

test('record-agent-session creates no tokens log when CLAUDE_PROJECT_DIR is unset and the project of the payload cwd has none', () => {
	for (const git of [true, false]) {
		const root = disposableProject({ git });

		const result = runHook(SESSION_HOOK, subagentStopPayload('session-a', 'agent-1', 'reviewer', root), guardEnvWithoutProjectDir());

		assertSilentExit(result, `git ${git}`);
		assert.equal(existsSync(tokensFile(root)), false, `git ${git}: no tokens log`);
	}
});

test('parseJsonLines returns the JSON objects of a log in order and skips blank, malformed and non-object lines', () => {
	const text = [
		'{"event":"session","session":"session-a"}',
		'',
		'   ',
		'{not json',
		'42',
		'"text"',
		'null',
		'{"event":"agent","session":"session-a","agentId":"agent-1","agentType":"implementer"}',
		'{"event":"session","session":"session-b"',
		'',
	].join('\n');

	assert.deepEqual(parseJsonLines(text), [
		{ event: 'session', session: 'session-a' },
		{ event: 'agent', session: 'session-a', agentId: 'agent-1', agentType: 'implementer' },
	]);
	assert.deepEqual(parseJsonLines(''), []);
});

const SESSION_HOOKS_LINE = /^global_session_hooks:.*\n/m;

function withSessionHooks(root, line) {
	const rolesPath = join(root, 'agent-factory', 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(SESSION_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

test('the claude build throws when global_session_hooks names a hook with no script or is not a list of names', () => {
	const root = harnessFixture('global-session-hooks-missing-');
	try {
		withSessionHooks(root, 'global_session_hooks: [no-such-hook]');
		assert.throws(
			() => buildClaudeManifest(root),
			(error) =>
				/lists global session hook "no-such-hook"/.test(error.message) && /\.agent-factory\/core\/hooks\/no-such-hook\.sh/.test(error.message),
		);

		for (const line of ['global_session_hooks: record-agent-session', "global_session_hooks: ['']", 'global_session_hooks: [1]']) {
			withSessionHooks(root, line);

			assert.throws(
				() => buildClaudeManifest(root),
				(error) => error.message.includes('.agent-factory/core/roles.yaml `global_session_hooks` must be a list of hook names'),
				`${line}: accepted`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders only the require-end Stop entry and no UserPromptSubmit, SubagentStart or SubagentStop key when global_session_hooks is empty or missing', () => {
	const root = harnessFixture('global-session-hooks-empty-');
	try {
		for (const line of ['global_session_hooks: []', null]) {
			withSessionHooks(root, line);

			const settings = builtSettings(root);

			for (const event of SESSION_ONLY_EVENTS) {
				assert.equal(event in settings.hooks, false, `${line}: ${event} rendered`);
			}
			assert.equal('SubagentStop' in settings.hooks, false, `${line}: SubagentStop rendered`);
			assert.deepEqual(settings.hooks.Stop, [REQUIRE_END_ENTRY], `${line}: Stop holds only the require-end entry`);
			assertHandbackEntry(settings, line);
			assert.equal('PostToolUse' in settings.hooks, false, `${line}: PostToolUse rendered`);
			assert.ok(settings.hooks.PreToolUse.length > 0, `${line}: PreToolUse kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const REQUIRE_END_CODEX_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.agent-factory/core/hooks/require-end.sh"';

test('the claude build puts require-end before the project stop hooks in one Stop entry after the session entry', () => {
	const root = harnessFixture('require-end-stop-order-');
	try {
		writeFileSync(join(root, 'harness', 'hooks', 'probe-stop.sh'), '#!/bin/bash\nexit 0\n');
		const projectFile = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(projectFile, 'utf8'));
		binding.hooks = { ...binding.hooks, stop: ['probe-stop'] };
		writeFileSync(projectFile, stringifyYaml(binding, { lineWidth: 0 }));

		const settings = builtSettings(root);

		assert.deepEqual(settings.hooks.Stop, [
			...SESSION_HOOK_ENTRIES,
			{
				hooks: [
					{ type: 'command', command: REQUIRE_END_COMMAND },
					{ type: 'command', command: '$CLAUDE_PROJECT_DIR/harness/hooks/probe-stop.sh' },
				],
			},
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the codex build runs require-end under a Stop entry of hooks.json', () => {
	const root = harnessFixture('require-end-codex-');
	try {
		const hooksJson = buildCodexManifest(root).files.find((entry) => entry.path === '.codex/hooks.json');

		assert.ok(hooksJson, 'codex hooks.json rendered');
		const stop = JSON.parse(hooksJson.content.toString('utf8')).hooks.Stop;
		assert.ok(Array.isArray(stop), 'Stop entry rendered');
		assert.deepEqual(
			stop.flatMap((entry) => entry.hooks.map((hook) => hook.command)),
			[REQUIRE_END_CODEX_COMMAND],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the codex build carries no record-agent-session wiring and only the require-end Stop event', () => {
	const root = harnessFixture('global-session-hooks-codex-');
	try {
		const codexFiles = buildCodexManifest(root).files.filter((entry) => entry.path.startsWith('.codex/'));
		const hooksJson = codexFiles.find((entry) => entry.path === '.codex/hooks.json');

		assert.ok(hooksJson, 'codex hooks.json rendered');
		assert.deepEqual(Object.keys(JSON.parse(hooksJson.content.toString('utf8')).hooks), ['PreToolUse', 'Stop']);
		for (const entry of codexFiles) {
			assert.equal(entry.content.toString('utf8').includes('record-agent-session'), false, `${entry.path}: wires record-agent-session`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const START_HOOK = 'start-otel-receiver.sh';
const START_HOOK_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/start-otel-receiver.sh';
const DOCKER_HOOK_COMMAND = '$CLAUDE_PROJECT_DIR/harness/hooks/start-docker.sh';
const START_HOOK_ENTRIES = [{ hooks: [{ type: 'command', command: START_HOOK_COMMAND }] }];
const ALL_START_HOOK_ENTRIES = [
	{
		hooks: [
			{ type: 'command', command: START_HOOK_COMMAND },
			{ type: 'command', command: DOCKER_HOOK_COMMAND },
		],
	},
];
const START_HOOKS_LINE = /^global_start_hooks:.*\n/m;
const HARNESS_SCRIPTS = ['agent-factory', 'scripts'];
const RECEIVER_EXPORT = 'export function createReceiver(';
const RECEIVER_ID_LINE = /^\s+receiver_id:\s*(\S+)\s*$/m;
const START_HOOK_RETURN_MS = 5000;
const START_HOOK_KILL_MS = 15000;
const RECEIVER_START_WAIT_MS = 5000;
const NO_START_WINDOW_MS = 3000;
const PROBE_GIVE_UP_MS = 5000;
const FAKE_RECEIVER_LIFETIME_SECONDS = 30;
const SIGHUP_MASK = 1n;

function withStartHooks(root, line) {
	const rolesPath = join(root, 'agent-factory', 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(START_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

const PROJECT_HOOKS_BLOCK = 'hooks:\n  session_start:\n    - start-docker\n';

function withoutProjectHooks(root) {
	const bindingPath = join(root, 'harness', 'project.yaml');
	const binding = readFileSync(bindingPath, 'utf8');
	assert.ok(binding.includes(PROJECT_HOOKS_BLOCK), 'fixture binding declares the start-docker session hook');
	writeFileSync(bindingPath, binding.replace(PROJECT_HOOKS_BLOCK, ''));
}

test('the claude build renders global_start_hooks as one SessionStart entry with no matcher', () => {
	const root = harnessFixture('global-start-hooks-');
	try {
		withoutProjectHooks(root);
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver]');

		assert.deepEqual(builtSettings(root).hooks.SessionStart, START_HOOK_ENTRIES);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no SessionStart key when global_start_hooks is empty or missing', () => {
	const root = harnessFixture('global-start-hooks-empty-');
	try {
		withoutProjectHooks(root);
		for (const line of ['global_start_hooks: []', null]) {
			withStartHooks(root, line);

			const settings = builtSettings(root);

			assert.equal('SessionStart' in settings.hooks, false, `${line}: SessionStart rendered`);
			assert.ok(settings.hooks.PreToolUse.length > 0, `${line}: PreToolUse kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws when global_start_hooks names a hook with no script or is not a list of names', () => {
	const root = harnessFixture('global-start-hooks-missing-');
	try {
		withStartHooks(root, 'global_start_hooks: [no-such-hook]');
		assert.throws(
			() => buildClaudeManifest(root),
			(error) => /no-such-hook/.test(error.message) && /\.agent-factory\/core\/hooks\/no-such-hook\.sh/.test(error.message),
		);

		withStartHooks(root, 'global_start_hooks: start-otel-receiver');
		assert.throws(() => buildClaudeManifest(root), /global_start_hooks/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming global_start_hooks when an entry is blank or not a string', () => {
	const root = harnessFixture('global-start-hooks-entries-');
	try {
		for (const line of [
			"global_start_hooks: ['']",
			"global_start_hooks: ['  ']",
			'global_start_hooks: [1]',
			'global_start_hooks: [[start-otel-receiver]]',
		]) {
			withStartHooks(root, line);

			assert.throws(() => buildClaudeManifest(root), /`global_start_hooks` must be a list of hook names/, `${line}: accepted`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the build does not require the codex dispatch to run a global start hook', () => {
	const root = harnessFixture('global-start-hooks-codex-');
	try {
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver]');

		assert.doesNotThrow(() => buildManifest(root));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run start-otel-receiver then start-docker on SessionStart as one entry with no matcher', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));

	assert.deepEqual(settings.hooks.SessionStart, ALL_START_HOOK_ENTRIES);
});

test('the claude build renders several global_start_hooks in order in one SessionStart entry', () => {
	const root = harnessFixture('global-start-hooks-two-');
	try {
		withoutProjectHooks(root);
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver, record-agent-session]');

		assert.deepEqual(builtSettings(root).hooks.SessionStart, [
			{
				hooks: [
					{ type: 'command', command: START_HOOK_COMMAND },
					{ type: 'command', command: SESSION_HOOK_COMMAND },
				],
			},
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders the binding session_start hooks after the global_start_hooks in one SessionStart entry', () => {
	const root = harnessFixture('project-start-hooks-');
	try {
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver]');

		assert.deepEqual(builtSettings(root).hooks.SessionStart, ALL_START_HOOK_ENTRIES);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the start-otel-receiver hook is executable', () => {
	assert.equal(existsSync(join(hooksDir, START_HOOK)), true, `harness/hooks/${START_HOOK} exists`);
	assert.notEqual(statSync(join(hooksDir, START_HOOK)).mode & 0o111, 0);
});

function receiverProject({ git = false, scripts = true } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'start-otel-receiver-')));
	mkdirSync(join(root, 'harness'), { recursive: true });
	copyFileSync(join(repoRoot, 'harness', 'project.yaml'), join(root, 'harness', 'project.yaml'));
	if (scripts) cpSync(join(repoRoot, ...HARNESS_SCRIPTS), join(root, ...HARNESS_SCRIPTS), { recursive: true });
	if (git) spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8' });
	return root;
}

function sessionStartPayload(cwd) {
	return { session_id: 'session-a', transcript_path: join(cwd, 'session-a.jsonl'), cwd, hook_event_name: 'SessionStart', source: 'startup' };
}

function locatedTool(tool) {
	return spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
}

function pathWithoutNode(excluded = []) {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), 'start-hook-path-')));
	const linked = new Set();
	for (const source of (process.env.PATH ?? '').split(':')) {
		if (!source.startsWith('/') || !existsSync(source) || !statSync(source).isDirectory()) continue;
		for (const name of readdirSync(source)) {
			if (name === 'node' || excluded.includes(name) || linked.has(name)) continue;
			linked.add(name);
			symlinkSync(join(source, name), join(directory, name));
		}
	}
	return directory;
}

function installFakeNode(directory, { probeAnswers = true, rootExit = null } = {}) {
	const record = join(directory, 'receiver-started');
	const script = [
		'#!/bin/sh',
		'case "$*" in',
		...(rootExit === null ? [] : [`*receiver-health.mjs\\ root*) exit ${rootExit} ;;`]),
		...(probeAnswers ? [] : ['*receiver-health.mjs\\ answers*) exit 1 ;;']),
		`*receiver-health.mjs*) exec '${process.execPath}' "$@" ;;`,
		'esac',
		`printf '%s\\n' "$$" "$@" > '${record}.tmp'`,
		`'${locatedTool('mv')}' '${record}.tmp' '${record}'`,
		`exec '${locatedTool('sleep')}' ${FAKE_RECEIVER_LIFETIME_SECONDS}`,
	];
	writeFileSync(join(directory, 'node'), `${script.join('\n')}\n`);
	chmodSync(join(directory, 'node'), 0o755);
	return record;
}

function runStartHook({ shell, env, payload, cwd, input = JSON.stringify(payload) }) {
	return new Promise((resolveRun) => {
		const startedAt = Date.now();
		const child = spawn(shell, [join(hooksDir, START_HOOK)], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
		let stdout = '';
		let stderr = '';
		child.stdout.on('data', (chunk) => {
			stdout += chunk;
		});
		child.stderr.on('data', (chunk) => {
			stderr += chunk;
		});
		child.stdin.on('error', () => {});
		child.stdin.end(input);
		const killer = setTimeout(() => child.kill('SIGKILL'), START_HOOK_KILL_MS);
		child.on('close', (code) => {
			clearTimeout(killer);
			resolveRun({ code, stdout, stderr, elapsed: Date.now() - startedAt });
		});
	});
}

function fileAppears(file, timeoutMs) {
	return new Promise((resolveWait) => {
		let settled = false;
		const finish = (found) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			watcher.close();
			resolveWait(found);
		};
		const watcher = watch(dirname(file), () => {
			if (existsSync(file)) finish(true);
		});
		const timer = setTimeout(() => finish(existsSync(file)), timeoutMs);
		if (existsSync(file)) finish(true);
	});
}

function startedReceiver(record) {
	const [pid, ...argv] = readFileSync(record, 'utf8')
		.split('\n')
		.filter((line) => line !== '');
	return { pid: Number(pid), argv };
}

function stopFakeReceiver(record) {
	if (!existsSync(record)) return;
	try {
		process.kill(startedReceiver(record).pid, 'SIGKILL');
	} catch (error) {
		if (error.code !== 'ESRCH') throw error;
	}
}

function isAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function sessionOf(pid) {
	const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
	const [, , , session] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
	return Number(session);
}

function ignoresHangup(pid) {
	const ignored = readFileSync(`/proc/${pid}/status`, 'utf8')
		.split('\n')
		.find((line) => line.startsWith('SigIgn:'));
	assert.ok(ignored, `/proc/${pid}/status lists SigIgn`);
	return (BigInt(`0x${ignored.split(/\s+/)[1]}`) & SIGHUP_MASK) === SIGHUP_MASK;
}

function assertReceiverArgv(argv, root, port, label) {
	const [script, ...options] = argv;
	assert.equal(dirname(script ?? ''), join(root, ...HARNESS_SCRIPTS), `${label}: receiver script directory`);
	assert.ok(
		existsSync(script) && readFileSync(script, 'utf8').includes(RECEIVER_EXPORT),
		`${label}: ${script} is not the receiver module of the project`,
	);
	assert.deepEqual(options, port === null ? [] : ['--port', String(port)], `${label}: receiver options`);
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
async function assertReceiverStartedDetached(result, record, root, label, detachment, port) {
	assertSilentExit(result, label);
	assert.ok(result.elapsed < START_HOOK_RETURN_MS, `${label}: hook returned after ${result.elapsed}ms`);
	assert.equal(await fileAppears(record, RECEIVER_START_WAIT_MS), true, `${label}: receiver started`);
	const receiver = startedReceiver(record);
	assertReceiverArgv(receiver.argv, root, port, label);
	assert.equal(isAlive(receiver.pid), true, `${label}: receiver outlives the hook`);
	if (detachment === 'session') {
		assert.equal(sessionOf(receiver.pid), receiver.pid, `${label}: receiver leads its own session`);
	} else {
		assert.equal(ignoresHangup(receiver.pid), true, `${label}: receiver ignores SIGHUP`);
	}
}

async function assertNoReceiverStarted(result, record, label) {
	assertSilentExit(result, label);
	assert.equal(await fileAppears(record, NO_START_WINDOW_MS), false, `${label}: no receiver is started`);
}

function listenOn(server) {
	return new Promise((resolveListen, rejectListen) => {
		server.once('error', rejectListen);
		server.listen(0, RECEIVER_HOST, () => resolveListen(server.address().port));
	});
}

function closeServer(server) {
	server.closeAllConnections();
	return new Promise((resolveClose) => server.close(resolveClose));
}

async function freePort() {
	const server = createServer();
	const port = await listenOn(server);
	await closeServer(server);
	return port;
}

async function listeningServer(server) {
	const port = await listenOn(server);
	return { port, close: () => closeServer(server) };
}

function startHookEnv(directory, port, extra = {}) {
	return { PATH: directory, HOME: guardHome, [RECEIVER_PORT_VARIABLE]: String(port), ...extra };
}

test('start-otel-receiver starts node on the receiver of CLAUDE_PROJECT_DIR in its own session, returns promptly and prints nothing when no receiver answers', async () => {
	const root = receiverProject();
	const directory = pathWithoutNode();
	const record = installFakeNode(directory);
	const port = await freePort();
	try {
		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, port, { CLAUDE_PROJECT_DIR: root }),
			payload: sessionStartPayload(root),
			cwd: root,
		});

		await assertReceiverStartedDetached(result, record, root, 'CLAUDE_PROJECT_DIR', 'session', port);
	} finally {
		stopFakeReceiver(record);
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts the receiver of the git top-level of the payload cwd when CLAUDE_PROJECT_DIR is unset and the process cwd is elsewhere', async () => {
	const root = receiverProject({ git: true });
	const subdirectory = join(root, 'apps', 'web');
	mkdirSync(subdirectory, { recursive: true });
	const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'start-hook-cwd-')));
	const directory = pathWithoutNode();
	const record = installFakeNode(directory);
	const port = await freePort();
	try {
		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, port),
			payload: sessionStartPayload(subdirectory),
			cwd: elsewhere,
		});

		await assertReceiverStartedDetached(result, record, root, 'CLAUDE_PROJECT_DIR unset', 'session', port);
	} finally {
		stopFakeReceiver(record);
		rmSync(directory, { recursive: true, force: true });
		rmSync(elsewhere, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver exits 0 silently when node is missing', async () => {
	assert.equal(existsSync(join(hooksDir, START_HOOK)), true, `harness/hooks/${START_HOOK} exists`);
	const root = receiverProject();
	const directory = pathWithout([]);
	try {
		for (const [label, shell, path] of [
			['tools without node', join(directory, 'bash'), directory],
			['empty PATH', '/bin/bash', '/nonexistent'],
		]) {
			const result = await runStartHook({
				shell,
				env: { PATH: path, HOME: guardHome, CLAUDE_PROJECT_DIR: root },
				payload: sessionStartPayload(root),
				cwd: root,
			});

			assertSilentExit(result, label);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

function answeringReceiver(logPath) {
	return listeningServer(createReceiver({ logPath }));
}

function silentListener() {
	return listeningServer(createServer(() => {}));
}

test('start-otel-receiver starts nothing and prints nothing when the receiver of the project already answers its health probe', async () => {
	const root = receiverProject();
	const receiver = await answeringReceiver(join(root, 'otel-events.jsonl'));
	const directory = pathWithoutNode();
	const record = installFakeNode(directory);
	try {
		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, receiver.port, { CLAUDE_PROJECT_DIR: root }),
			payload: sessionStartPayload(root),
			cwd: root,
		});

		await assertNoReceiverStarted(result, record, 'receiver answering');
	} finally {
		stopFakeReceiver(record);
		await receiver.close();
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts nothing and prints nothing when the project has no otel receiver script', async () => {
	const root = receiverProject({ scripts: false });
	const directory = pathWithoutNode();
	const record = installFakeNode(directory);
	try {
		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, await freePort(), { CLAUDE_PROJECT_DIR: root }),
			payload: sessionStartPayload(root),
			cwd: root,
		});

		await assertNoReceiverStarted(result, record, 'no receiver script');
	} finally {
		stopFakeReceiver(record);
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts the receiver through nohup, ignoring SIGHUP, when setsid is not on PATH', async () => {
	const root = receiverProject();
	const directory = pathWithoutNode(['setsid']);
	const record = installFakeNode(directory);
	try {
		assert.equal(existsSync(join(directory, 'setsid')), false, 'setsid is off PATH');
		assert.equal(existsSync(join(directory, 'nohup')), true, 'nohup is on PATH');
		const port = await freePort();

		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, port, { CLAUDE_PROJECT_DIR: root }),
			payload: sessionStartPayload(root),
			cwd: root,
		});

		await assertReceiverStartedDetached(result, record, root, 'nohup fallback', 'hangup', port);
	} finally {
		stopFakeReceiver(record);
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver prints nothing, exits 0 and still starts the receiver of CLAUDE_PROJECT_DIR on malformed or empty stdin', async () => {
	const root = receiverProject();
	const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'start-hook-cwd-')));
	try {
		for (const [label, input] of [
			['garbage stdin', 'not json'],
			['empty stdin', ''],
		]) {
			const directory = pathWithoutNode();
			const record = installFakeNode(directory);
			const port = await freePort();
			try {
				const result = await runStartHook({
					shell: join(directory, 'bash'),
					env: startHookEnv(directory, port, { CLAUDE_PROJECT_DIR: root }),
					input,
					cwd: elsewhere,
				});

				await assertReceiverStartedDetached(result, record, root, label, 'session', port);
			} finally {
				stopFakeReceiver(record);
				rmSync(directory, { recursive: true, force: true });
			}
		}
	} finally {
		rmSync(elsewhere, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts the receiver of the git top-level of its process cwd on malformed or empty stdin when CLAUDE_PROJECT_DIR is unset', async () => {
	const root = receiverProject({ git: true });
	const subdirectory = join(root, 'apps', 'web');
	mkdirSync(subdirectory, { recursive: true });
	try {
		for (const [label, input] of [
			['garbage stdin', 'not json'],
			['empty stdin', ''],
		]) {
			const directory = pathWithoutNode();
			const record = installFakeNode(directory);
			const port = await freePort();
			try {
				const result = await runStartHook({ shell: join(directory, 'bash'), env: startHookEnv(directory, port), input, cwd: subdirectory });

				await assertReceiverStartedDetached(result, record, root, label, 'session', port);
			} finally {
				stopFakeReceiver(record);
				rmSync(directory, { recursive: true, force: true });
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts nothing, exits 0 and prints nothing when receiver-health root fails or prints no root, even with CLAUDE_PROJECT_DIR set', async () => {
	const root = receiverProject();
	try {
		for (const [label, rootExit] of [
			['root mode fails', 1],
			['root mode prints nothing', 0],
		]) {
			const directory = pathWithoutNode();
			const record = installFakeNode(directory, { rootExit });
			try {
				const result = await runStartHook({
					shell: join(directory, 'bash'),
					env: startHookEnv(directory, await freePort(), { CLAUDE_PROJECT_DIR: root }),
					payload: sessionStartPayload(root),
					cwd: root,
				});

				await assertNoReceiverStarted(result, record, label);
			} finally {
				stopFakeReceiver(record);
				rmSync(directory, { recursive: true, force: true });
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver gives up on a listener that accepts and never answers, returns promptly and starts the receiver', async () => {
	const root = receiverProject();
	const listener = await silentListener();
	const directory = pathWithoutNode();
	const record = installFakeNode(directory);
	try {
		const result = await runStartHook({
			shell: join(directory, 'bash'),
			env: startHookEnv(directory, listener.port, { CLAUDE_PROJECT_DIR: root }),
			payload: sessionStartPayload(root),
			cwd: root,
		});

		await assertReceiverStartedDetached(result, record, root, 'silent listener', 'session', listener.port);
	} finally {
		stopFakeReceiver(record);
		await listener.close();
		rmSync(directory, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('start-otel-receiver starts exactly the receiver script with no --port when HARNESS_OTEL_RECEIVER_PORT is unset or invalid', async () => {
	const root = receiverProject();
	try {
		for (const value of [undefined, '', '0', '01', '-1', '1.5', 'abc', '65536']) {
			const label = `port ${JSON.stringify(value)}`;
			const directory = pathWithoutNode();
			const record = installFakeNode(directory, { probeAnswers: false });
			try {
				const env = {
					PATH: directory,
					HOME: guardHome,
					CLAUDE_PROJECT_DIR: root,
					...(value === undefined ? {} : { [RECEIVER_PORT_VARIABLE]: value }),
				};

				const result = await runStartHook({ shell: join(directory, 'bash'), env, payload: sessionStartPayload(root), cwd: root });

				await assertReceiverStartedDetached(result, record, root, label, 'session', null);
			} finally {
				stopFakeReceiver(record);
				rmSync(directory, { recursive: true, force: true });
			}
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health port prints a valid HARNESS_OTEL_RECEIVER_PORT exactly and prints nothing for an unset or invalid one', async () => {
	for (const value of ['1', '8080', '65535']) {
		assert.deepEqual(await runReceiverHealth(['port'], { env: guardEnv({ [RECEIVER_PORT_VARIABLE]: value }) }), { code: 0, stdout: value }, value);
	}
	for (const value of [undefined, '', '0', '01', '0080', '-1', '1.5', 'abc', '65536']) {
		const env = guardEnv({ [RECEIVER_PORT_VARIABLE]: value });

		assert.deepEqual(await runReceiverHealth(['port'], { env }), { code: 0, stdout: '' }, JSON.stringify(value));
	}
});

const RECEIVER_HEALTH_LIB = join(hooksDir, 'lib', 'receiver-health.mjs');

function runReceiverHealth(args, { env = guardEnv(), input = '', cwd } = {}) {
	return new Promise((resolveRun) => {
		const child = spawn(process.execPath, [RECEIVER_HEALTH_LIB, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
		let stdout = '';
		child.stdout.on('data', (chunk) => {
			stdout += chunk;
		});
		child.stdin.on('error', () => {});
		child.stdin.end(input);
		const killer = setTimeout(() => child.kill('SIGKILL'), START_HOOK_KILL_MS);
		child.on('close', (code) => {
			clearTimeout(killer);
			resolveRun({ code, stdout });
		});
	});
}

function withReceiverId(root, receiverId) {
	const bindingPath = join(root, 'harness', 'project.yaml');
	const binding = readFileSync(bindingPath, 'utf8');
	assert.match(binding, RECEIVER_ID_LINE, 'fixture binding declares a receiver id');
	writeFileSync(bindingPath, binding.replace(RECEIVER_ID_LINE, `  receiver_id: ${receiverId}`));
}

function portEnv(port) {
	return guardEnv({ [RECEIVER_PORT_VARIABLE]: String(port) });
}

test('receiver-health answers probes the port of HARNESS_OTEL_RECEIVER_PORT: exit 0 when the receiver of the root answers there and 1 when it answers with another receiver id', async () => {
	const root = receiverProject();
	const receiver = await answeringReceiver(join(root, 'otel-events.jsonl'));
	try {
		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(receiver.port) })).code, 0, 'same receiver id');

		withReceiverId(root, 'other-otel-receiver');

		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(receiver.port) })).code, 1, 'other receiver id');
	} finally {
		await receiver.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health answers exits 1 when the project receiver answers on another port than HARNESS_OTEL_RECEIVER_PORT', async () => {
	const root = receiverProject();
	const receiver = await answeringReceiver(join(root, 'otel-events.jsonl'));
	try {
		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(await freePort()) })).code, 1);
	} finally {
		await receiver.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health answers exits 1 when the root has no project binding', async () => {
	const root = receiverProject();
	const receiver = await answeringReceiver(join(root, 'otel-events.jsonl'));
	try {
		rmSync(join(root, 'harness', 'project.yaml'));

		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(receiver.port) })).code, 1);
	} finally {
		await receiver.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health answers exits 1 when the health route answers a body that is not JSON', async () => {
	const root = receiverProject();
	const stub = await listeningServer(
		createServer((_request, response) => {
			response.writeHead(200, { 'content-type': 'text/plain' });
			response.end('fluxput-otel-receiver');
		}),
	);
	try {
		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(stub.port) })).code, 1);
	} finally {
		await stub.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health answers exits 1 when nothing listens on the receiver port', async () => {
	const root = receiverProject();
	try {
		assert.equal((await runReceiverHealth(['answers', root], { env: portEnv(await freePort()) })).code, 1);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health answers exits 1 within its probe timeout when a listener accepts and never answers', async () => {
	const root = receiverProject();
	const listener = await silentListener();
	try {
		const startedAt = Date.now();
		const result = await runReceiverHealth(['answers', root], { env: portEnv(listener.port) });
		const elapsed = Date.now() - startedAt;

		assert.equal(result.code, 1);
		assert.ok(elapsed < PROBE_GIVE_UP_MS, `probe gave up after ${elapsed}ms`);
	} finally {
		await listener.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health root prints CLAUDE_PROJECT_DIR, and the git top-level of the payload cwd when it is unset', async () => {
	const root = receiverProject({ git: true });
	const subdirectory = join(root, 'apps', 'web');
	mkdirSync(subdirectory, { recursive: true });
	try {
		const fromEnv = await runReceiverHealth(['root'], {
			env: guardEnv({ CLAUDE_PROJECT_DIR: root }),
			input: JSON.stringify(sessionStartPayload(subdirectory)),
		});
		const fromCwd = await runReceiverHealth(['root'], {
			env: guardEnvWithoutProjectDir(),
			input: JSON.stringify(sessionStartPayload(subdirectory)),
		});

		assert.deepEqual(fromEnv, { code: 0, stdout: root });
		assert.deepEqual(fromCwd, { code: 0, stdout: root });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('receiver-health exits 1 and prints nothing for an unknown mode', async () => {
	for (const [label, args, input] of [
		['unknown mode', ['probe'], ''],
		['no mode', [], ''],
	]) {
		assert.deepEqual(await runReceiverHealth(args, { env: guardEnvWithoutProjectDir(), input }), { code: 1, stdout: '' }, label);
	}
});

test('receiver-health root exits 0 on a malformed or empty payload, printing CLAUDE_PROJECT_DIR, and the git top-level of its process cwd when it is unset', async () => {
	const root = receiverProject({ git: true });
	const subdirectory = join(root, 'apps', 'web');
	mkdirSync(subdirectory, { recursive: true });
	const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'receiver-health-cwd-')));
	try {
		for (const [label, input] of [
			['garbage payload', 'not json'],
			['truncated payload', '{"cwd":'],
			['empty payload', ''],
		]) {
			const fromEnv = await runReceiverHealth(['root'], { env: guardEnv({ CLAUDE_PROJECT_DIR: root }), input, cwd: elsewhere });
			const fromCwd = await runReceiverHealth(['root'], { env: guardEnvWithoutProjectDir(), input, cwd: subdirectory });

			assert.deepEqual(fromEnv, { code: 0, stdout: root }, `${label}: CLAUDE_PROJECT_DIR`);
			assert.deepEqual(fromCwd, { code: 0, stdout: root }, `${label}: process cwd`);
		}
	} finally {
		rmSync(elsewhere, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

function writeReport(root, firstLine) {
	const path = join(root, '.agent-runs', `report-${randomUUID()}.md`);
	writeFileSync(path, `${firstLine}\n\n## Report\n`);
	return path;
}

const REJECTION_TEXT = 'escribe el informe con Write en la ruta de tu prompt';

const HANDBACK_WORDS = ['done', 'blocked', 'intent', 'APPROVED', 'CHANGES_REQUESTED'];

function handbackPayload(root, message, extra) {
	return {
		session_id: 'session-a',
		cwd: root,
		hook_event_name: 'PreToolUse',
		tool_name: 'SubagentHandback',
		tool_input: { message },
		...extra,
	};
}

function assertHandbackRejected(message, reasonText, label) {
	const { code, stderr } = runHook('require-report.sh', handbackPayload(hookSandbox, message));

	assert.equal(code, BLOCK, `${label}: blocks`);
	assert.ok(stderr.includes(REJECTION_TEXT), `${label}: stderr carries the rejection text, got ${stderr}`);
	if (reasonText) {
		assert.ok(stderr.includes(reasonText), `${label}: stderr names ${reasonText}, got ${stderr}`);
	}
}

test('require-report rejects a hand-back message that is a pasted report', () => {
	assertHandbackRejected('Status: done\n\n## Report\nAll good', null, 'pasted report');
});

test('require-report rejects a hand-back whose first line is not a word and a .agent-runs report path', () => {
	const report = writeReport(hookSandbox, 'Status: done');
	const outside = join(hookSandbox, `outside-${randomUUID()}.md`);
	writeFileSync(outside, 'Status: done\n');

	for (const text of [`finished -> ${report}`, `done -> ${outside}`, `done ${report}`, 'All finished', `Report written\ndone -> ${report}`]) {
		assertHandbackRejected(text, null, text);
	}
});

test('require-report rejects a hand-back of more than 5 lines even when its first line and report are valid', () => {
	const report = writeReport(hookSandbox, 'Status: done');
	const message = [`done -> ${report}`, 'Files: None', 'Tests: not run', 'Problems: None', 'extra', 'sixth'].join('\n');

	assertHandbackRejected(message, null, 'six lines');
});

test('require-report accepts a hand-back of exactly 5 lines with a complete report', () => {
	const report = writeReport(hookSandbox, 'Status: done');
	const message = [`done -> ${report}`, 'Files: None', 'Tests: not run', 'Problems: None', 'extra'].join('\n');

	assertExit('require-report.sh', handbackPayload(hookSandbox, message), ALLOW, 'five lines');
});

test('require-report should point at the Reply command of the launch file before the bare reply form when it rejects a hand-back', () => {
	const { stderr } = runHook('require-report.sh', handbackPayload(hookSandbox, 'All finished'));

	assert.match(stderr, /`Reply:`.*run-state\.mjs reply <informe> <palabra>/);
});

test('require-report lets an Explore agent hand back free text', () => {
	assertExit(
		'require-report.sh',
		handbackPayload(hookSandbox, 'Found three call sites of the helper', { agent_type: 'Explore' }),
		ALLOW,
		'Explore free text',
	);
});

test('require-report still rejects free text from a harness role agent and from a payload with no agent_type', () => {
	const result = runHook('require-report.sh', handbackPayload(hookSandbox, 'Found three call sites of the helper', { agent_type: 'test-writer' }));

	assert.equal(result.code, BLOCK, 'test-writer free text blocks');
	assert.ok(result.stderr.includes(REJECTION_TEXT), `stderr carries the rejection text, got ${result.stderr}`);
	assertHandbackRejected('Found three call sites of the helper', null, 'no agent_type');
});

test('require-report counts blank lines toward the 5-line limit', () => {
	const report = writeReport(hookSandbox, 'Status: done');

	assertExit(
		'require-report.sh',
		handbackPayload(hookSandbox, [`done -> ${report}`, 'Files: None', '', 'Tests: not run', 'Problems: None'].join('\n')),
		ALLOW,
		'five lines with a blank one',
	);
	assertExit(
		'require-report.sh',
		handbackPayload(hookSandbox, `${[`done -> ${report}`, 'Files: None', 'Tests: not run', 'Problems: None', 'extra'].join('\n')}\n`),
		ALLOW,
		'five lines with trailing newline',
	);
	assertHandbackRejected(
		[`done -> ${report}`, 'Files: None', '', 'Tests: not run', 'Problems: None', 'extra'].join('\n'),
		null,
		'six lines with a blank one',
	);
});

test('require-report rejects a hand-back naming a report that does not exist, naming the path', () => {
	for (const word of HANDBACK_WORDS) {
		const missing = join(hookSandbox, '.agent-runs', `missing-${randomUUID()}.md`);

		assertHandbackRejected(`${word} -> ${missing}\nFiles: None`, missing, `${word} absolute`);
	}
});

test('require-report rejects a hand-back naming a relative report that is missing under the input cwd, naming the path', () => {
	const relative = join('.agent-runs', `missing-${randomUUID()}.md`);

	assertHandbackRejected(`done -> ${relative}`, relative, 'relative missing');
});

test('require-report rejects a hand-back naming a report whose first line is Status: in progress, naming the path', () => {
	const report = writeReport(hookSandbox, 'Status: in progress');
	const relative = join('.agent-runs', basename(report));

	assertHandbackRejected(`done -> ${report}\nFiles: None`, report, 'absolute in progress');
	assertHandbackRejected(`done -> ${relative}`, relative, 'relative in progress');
});

test('require-report accepts a hand-back naming a complete report, absolute or relative to the input cwd', () => {
	for (const word of HANDBACK_WORDS) {
		const report = writeReport(hookSandbox, `Status: ${word}`);

		assertExit('require-report.sh', handbackPayload(hookSandbox, `${word} -> ${report}\nFiles: None`), ALLOW, `${word} absolute`);
		assertExit('require-report.sh', handbackPayload(hookSandbox, `${word} -> ${join('.agent-runs', basename(report))}`), ALLOW, `${word} relative`);
	}
});

test('require-report lets through a payload of another tool and a malformed input', () => {
	const missing = join(hookSandbox, '.agent-runs', `missing-${randomUUID()}.md`);

	assertExit('require-report.sh', handbackPayload(hookSandbox, `done -> ${missing}`, { tool_name: 'Write' }), ALLOW, 'other tool');
	assertExit('require-report.sh', handbackPayload(hookSandbox, 'Status: done', { tool_name: 'Bash' }), ALLOW, 'other tool, pasted report');

	for (const input of ['not json', '{"tool_name":', '']) {
		const result = spawnSync('bash', [join(hooksDir, 'require-report.sh')], { input, encoding: 'utf8', env: process.env });
		assert.equal(result.status, ALLOW, `malformed input ${JSON.stringify(input)}`);
	}
});

test('the codex build carries no require-report wiring and no SubagentStop events', () => {
	const root = harnessFixture('require-report-codex-');
	try {
		const codexFiles = buildCodexManifest(root).files.filter((entry) => entry.path.startsWith('.codex/'));
		const hooksJson = codexFiles.find((entry) => entry.path === '.codex/hooks.json');

		assert.ok(hooksJson, 'codex hooks.json rendered');
		assert.equal(Object.hasOwn(JSON.parse(hooksJson.content.toString('utf8')).hooks, 'SubagentStop'), false);
		assert.equal(hooksJson.content.toString('utf8').includes('require-report'), false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const REQUIRE_END_OPEN = ['plan start 2026-01-01T00:00:00Z', 'plan end 2026-01-01T00:01:00Z', 'red start 2026-01-01T00:02:00Z'];
const REQUIRE_END_TRANSCRIPT = `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'wrote .agent-runs/metrics_none.md' }] } })}\n`;

function requireEndProject({ metrics = REQUIRE_END_OPEN, transcript = REQUIRE_END_TRANSCRIPT, runState = 'real' } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'require-end-')));
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	if (runState !== 'none') {
		mkdirSync(join(root, '.agent-factory', 'bin'), { recursive: true });
		const target = join(root, '.agent-factory', 'bin', 'run-state.mjs');
		if (runState === 'real') copyFileSync(bundledRunStatePath(), target);
		else writeFileSync(target, runState);
	}
	if (metrics !== null) writeFileSync(join(root, '.agent-runs', 'metrics_none.md'), `${metrics.join('\n')}\n`);
	const transcriptPath = join(root, 'transcript.jsonl');
	if (transcript !== null) writeFileSync(transcriptPath, transcript);
	return { root, transcriptPath };
}

function runRequireEnd(project, extra = {}) {
	return runHook('require-end.sh', {
		hook_event_name: 'Stop',
		cwd: project.root,
		transcript_path: project.transcriptPath,
		stop_hook_active: false,
		...extra,
	});
}

function withRequireEndProject(options, check) {
	const project = requireEndProject(options);
	try {
		check(project);
	} finally {
		rmSync(project.root, { recursive: true, force: true });
	}
}

test('require-end blocks with exit 2 and names the open phase, the steps and the end forms when metrics_none.md has no end line and the transcript mentions it', () => {
	withRequireEndProject({}, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\bred\b/);
		assert.doesNotMatch(result.stderr, /\bplan\b/);
		for (const step of ['7.5', '7.8', '8', '9', '10']) assert.ok(result.stderr.includes(step), `stderr names step ${step}`);
		for (const form of ['end <reason>', 'end early', 'end needs-decision']) assert.ok(result.stderr.includes(form), `stderr names ${form}`);
	});
});

test('require-end names the last phase with a start and no end when several phases are open', () => {
	const metrics = [...REQUIRE_END_OPEN, 'green start 2026-01-01T00:03:00Z'];
	withRequireEndProject({ metrics }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\bgreen\b/);
	});
});

test('require-end blocks when stop_hook_active is absent', () => {
	withRequireEndProject({}, (project) => {
		const payload = { hook_event_name: 'Stop', cwd: project.root, transcript_path: project.transcriptPath };

		assert.equal(runHook('require-end.sh', payload).code, 2);
	});
});

const REQUIRE_END_IMPLEMENTING = [...REQUIRE_END_OPEN, 'implement start 2026-01-01T00:03:00Z'];
const REQUIRE_END_ROUND = 'round 1 first end 2026-01-01T00:05:00Z';
const REQUIRE_END_REVIEW_REASONS = ['approved', 'stalled', 'needs-decision'];

test('require-end lets the stop through when metrics_none.md has an end line of any reason and its evidence', () => {
	const cases = [
		['approved', [...REQUIRE_END_IMPLEMENTING, REQUIRE_END_ROUND]],
		['stalled', [...REQUIRE_END_IMPLEMENTING, REQUIRE_END_ROUND]],
		['needs-decision', [...REQUIRE_END_IMPLEMENTING, REQUIRE_END_ROUND]],
		['early', [...REQUIRE_END_OPEN]],
	];
	for (const [reason, evidence] of cases) {
		withRequireEndProject({ metrics: [...evidence, `end ${reason}`] }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 0, `end ${reason}`);
			assert.equal(result.stderr, '', `end ${reason}: stderr`);
		});
	}
});

test('require-end blocks an end line of a review reason when metrics_none.md has no round end line', () => {
	for (const reason of REQUIRE_END_REVIEW_REASONS) {
		withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, `end ${reason}`] }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 2, `end ${reason}`);
			assert.match(result.stderr, /\S/, `end ${reason}: stderr carries the check-end reason`);
			assert.ok(!result.stderr.includes('has no `end` line'), `end ${reason}: stderr is not the no-end-line message`);
		});
	}
});

test('require-end lets an end line of a review reason through for a fix round end line', () => {
	for (const reason of REQUIRE_END_REVIEW_REASONS) {
		withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'round 2 fix end 2026-01-01T00:09:00Z', `end ${reason}`] }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 0, `end ${reason}`);
			assert.equal(result.stderr, '', `end ${reason}: stderr`);
		});
	}
});

test('require-end blocks an end line of a review reason when only a stale review_none.md exists', () => {
	for (const reason of REQUIRE_END_REVIEW_REASONS) {
		withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, `end ${reason}`] }, (project) => {
			writeFileSync(join(project.root, '.agent-runs', 'review_none.md'), 'Status: done\n');
			const result = runRequireEnd(project);

			assert.equal(result.code, 2, `end ${reason}`);
			assert.match(result.stderr, /\S/, `end ${reason}: stderr carries the check-end reason`);
			assert.ok(!result.stderr.includes('has no `end` line'), `end ${reason}: stderr is not the no-end-line message`);
		});
	}
});

test('require-end blocks end early after implement start when there is no verificationFailures of 2 or a round end line', () => {
	for (const extra of [[], ['verificationFailures 1']]) {
		withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, ...extra, 'end early'] }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 2, extra.join());
			assert.match(result.stderr, /\S/, 'stderr carries the check-end reason');
			assert.ok(!result.stderr.includes('has no `end` line'), 'stderr is not the no-end-line message');
		});
	}
});

test('require-end blocks an end line of a reason outside the known reasons when metrics_none.md has no round end line', () => {
	for (const reason of ['done', 'early-stop']) {
		withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, `end ${reason}`] }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 2, `end ${reason}`);
			assert.ok(!result.stderr.includes('has no `end` line'), `end ${reason}: stderr is not the no-end-line message`);
		});
	}
});

test('require-end lets end early through after implement start with verificationFailures of 2, the later counter replacing the earlier', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'verificationFailures 1', 'verificationFailures 2', 'end early'] }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end blocks end early when a later verificationFailures line replaces a counter of 2 with a lower one', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'verificationFailures 2', 'verificationFailures 1', 'end early'] }, (project) => {
		assert.equal(runRequireEnd(project).code, 2);
	});
});

test('require-end lets end early through after implement start when metrics_none.md has a round end line', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, REQUIRE_END_ROUND, 'end early'] }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end lets end early through when metrics_none.md has no implement start line', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_OPEN, 'end early'] }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end lets the stop through when stop_hook_active is true although the end line has no evidence', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'end approved'] }, (project) => {
		assert.equal(runRequireEnd(project, { stop_hook_active: true }).code, 0);
	});
});

test('require-end lets the stop through when stop_hook_active is true', () => {
	withRequireEndProject({}, (project) => {
		assert.equal(runRequireEnd(project, { stop_hook_active: true }).code, 0);
	});
});

test('require-end lets the stop through when the project has no metrics_none.md', () => {
	withRequireEndProject({ metrics: null }, (project) => {
		assert.equal(runRequireEnd(project).code, 0);
	});
});

test('require-end lets the stop through when the transcript never mentions metrics_none.md', () => {
	const transcript = `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'nothing to see' }] } })}\n`;
	withRequireEndProject({ transcript }, (project) => {
		assert.equal(runRequireEnd(project).code, 0);
	});
});

const RUN_STATE_REFUSING =
	"if (process.argv[2] === 'check-run') process.exitCode = 0;\nelse { process.stderr.write('stand-in check-end refusal\\n'); process.exitCode = 2; }\n";
const RUN_STATE_ACCEPTING = 'process.exitCode = 0;\n';

test('require-end blocks with exit 2 and the check-end reason when check-end exits 2 although the end line has its evidence', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, REQUIRE_END_ROUND, 'end approved'], runState: RUN_STATE_REFUSING }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.ok(result.stderr.includes('stand-in check-end refusal'), 'stderr carries the check-end reason');
	});
});

test('require-end lets the stop through when check-end exits 0 although the end line has no evidence', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'end approved'], runState: RUN_STATE_ACCEPTING }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end calls check-end of the bundled run-state.mjs with the check-end argument when an end line exists', () => {
	const argvEcho =
		"if (process.argv[2] === 'check-run') process.exitCode = 0;\nelse { process.stderr.write('argv:' + process.argv.slice(2).join(',') + '\\n'); process.exitCode = 2; }\n";
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'end approved'], runState: argvEcho }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.ok(result.stderr.includes('argv:check-end'), 'check-end is the argument');
	});
});

function commitRequireEndRepository(project, branch) {
	gitIn(project.root, 'init', '-q');
	gitIn(project.root, 'commit', '-q', '--allow-empty', '-m', 'initial');
	gitIn(project.root, 'checkout', '-q', '-b', branch);
}

test('require-end lets the stop through when the open run record belongs to another branch', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_OPEN, 'branch other-branch'] }, (project) => {
		commitRequireEndRepository(project, 'feature-x');
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end blocks an open run record of the current branch', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_OPEN, 'branch feature-x'] }, (project) => {
		commitRequireEndRepository(project, 'feature-x');

		assert.equal(runRequireEnd(project).code, 2);
	});
});

const RUN_STATE_CHECK_RUN_CRASHING = "if (process.argv[2] === 'check-run') process.exitCode = 1;\nelse process.exitCode = 0;\n";
const RUN_STATE_CHECK_RUN_OTHER_BRANCH = "if (process.argv[2] === 'check-run') process.exitCode = 2;\nelse process.exitCode = 0;\n";

test('require-end blocks with the phase message when check-run exits 1', () => {
	withRequireEndProject({ runState: RUN_STATE_CHECK_RUN_CRASHING }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\bred\b/);
	});
});

test('require-end lets the stop through when check-run exits 2', () => {
	withRequireEndProject({ runState: RUN_STATE_CHECK_RUN_OTHER_BRANCH }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(result.stderr, '');
	});
});

test('require-end runs check-run before check-end when an end line exists', () => {
	const recorder = "import { appendFileSync } from 'node:fs';\nappendFileSync('calls.log', process.argv[2] + '\\n');\nprocess.exitCode = 0;\n";
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'end approved'], runState: recorder }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0);
		assert.equal(readFileSync(join(project.root, 'calls.log'), 'utf8'), 'check-run\ncheck-end\n');
	});
});

test('require-end lets the stop through when the project has no run-state.mjs under .agent-factory/bin', () => {
	for (const metrics of [REQUIRE_END_OPEN, [...REQUIRE_END_IMPLEMENTING, 'end approved']]) {
		withRequireEndProject({ metrics, runState: 'none' }, (project) => {
			const result = runRequireEnd(project);

			assert.equal(result.code, 0, metrics.join(' | '));
			assert.equal(result.stderr, '');
		});
	}
});

test('require-end blocks as before when the metrics file has no end line and run-state.mjs exists', () => {
	withRequireEndProject({ runState: RUN_STATE_ACCEPTING }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\bred\b/);
	});
});

test('require-end lets the stop through when stop_hook_active is true although check-end exits 2', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'end approved'], runState: RUN_STATE_REFUSING }, (project) => {
		assert.equal(runRequireEnd(project, { stop_hook_active: true }).code, 0);
	});
});

test('require-end lets the stop through when the payload has no transcript_path or its file is unreadable', () => {
	withRequireEndProject({ transcript: null }, (project) => {
		assert.equal(runRequireEnd(project, { transcript_path: undefined }).code, 0, 'no transcript_path');
		assert.equal(runRequireEnd(project).code, 0, 'transcript file missing');
	});
});

function initRequireEndRepository(project) {
	assert.equal(spawnSync('git', ['init', '-q'], { cwd: project.root }).status, 0);
	const sub = join(project.root, 'sub');
	mkdirSync(sub, { recursive: true });
	return sub;
}

test('require-end blocks when the payload cwd is a subdirectory of the repository holding the open metrics_none.md', () => {
	withRequireEndProject({}, (project) => {
		const sub = initRequireEndRepository(project);
		const result = runRequireEnd(project, { cwd: sub });

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\bred\b/);
	});
});

test('require-end resolves the root from the git top-level when the payload has no cwd', () => {
	withRequireEndProject({}, (project) => {
		const sub = initRequireEndRepository(project);
		const payload = JSON.stringify({ hook_event_name: 'Stop', transcript_path: project.transcriptPath, stop_hook_active: false });
		const result = spawnSync('bash', [join(hooksDir, 'require-end.sh')], { input: payload, encoding: 'utf8', cwd: sub });

		assert.equal(result.status, 2);
		assert.match(result.stderr, /\bred\b/);
	});
});

test('require-end lets the stop through when jq is missing', () => {
	const directory = pathWithout(['jq']);
	try {
		withRequireEndProject({}, (project) => {
			const payload = JSON.stringify({
				hook_event_name: 'Stop',
				cwd: project.root,
				transcript_path: project.transcriptPath,
				stop_hook_active: false,
			});
			const result = spawnSync(join(directory, 'bash'), [join(hooksDir, 'require-end.sh')], {
				input: payload,
				encoding: 'utf8',
				env: { PATH: directory },
			});

			assert.equal(result.status, 0);
			assert.equal(result.stderr, '');
		});
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

const STOP_HOOKS_LINE = /^global_stop_hooks:.*\n/m;

test('the claude build throws when global_stop_hooks names a hook with no script', () => {
	const root = harnessFixture('global-stop-hooks-missing-');
	try {
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		assert.match(roles, STOP_HOOKS_LINE, 'fixture roles declares global_stop_hooks');
		writeFileSync(rolesPath, roles.replace(STOP_HOOKS_LINE, 'global_stop_hooks: [no-such-hook]\n'));

		assert.throws(
			() => buildClaudeManifest(root),
			(error) => /lists stop hook "no-such-hook"/.test(error.message) && /\.agent-factory\/core\/hooks\/no-such-hook\.sh/.test(error.message),
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

function launchedProject(recordLines) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'require-report-')));
	const report = '.agent-runs/dev.md';
	const subfolder = join(root, 'apps', 'api');
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	mkdirSync(join(root, '.agent-factory', 'bin'), { recursive: true });
	mkdirSync(subfolder, { recursive: true });
	copyFileSync(bundledRunStatePath(), join(root, '.agent-factory', 'bin', 'run-state.mjs'));
	gitIn(root, 'init', '-q');
	writeFileSync(join(root, report), 'Status: done\n');
	if (recordLines !== null) {
		writeFileSync(join(root, '.agent-runs', 'record.md'), `${recordLines.join('\n')}\n`);
		writeFileSync(
			join(root, '.agent-runs', 'launch_cycle.md'),
			`cycle\nReply: node .agent-factory/bin/run-state.mjs reply ${report} <word> --record .agent-runs/record.md\n`,
		);
	}
	return { root, subfolder, report };
}

test('require-report refuses a hand-back whose launch record holds no reply, from the root and from a subfolder', () => {
	const { root, subfolder, report } = launchedProject(['launch cycle 1']);
	try {
		for (const cwd of [root, subfolder]) {
			const { code, stderr } = runHook('require-report.sh', handbackPayload(cwd, `done -> ${report}`));

			assert.equal(code, BLOCK, `${cwd}: ${stderr}`);
			assert.match(stderr, /holds no `reply /, cwd);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('require-report accepts a hand-back with its recorded reply or with no launch file, from a subfolder too', () => {
	for (const lines of [['launch cycle 1', 'reply .agent-runs/dev.md done'], null]) {
		const { root, subfolder, report } = launchedProject(lines);
		try {
			for (const cwd of [root, subfolder]) {
				const { code, stderr } = runHook('require-report.sh', handbackPayload(cwd, `done -> ${report}`));

				assert.equal(code, ALLOW, `${cwd}: ${stderr}`);
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test('require-end lets end early through after implement start when the record has a failed line', () => {
	withRequireEndProject({ metrics: [...REQUIRE_END_IMPLEMENTING, 'failed cycle', 'end early'] }, (project) => {
		const result = runRequireEnd(project);

		assert.equal(result.code, 0, result.stderr);
	});
});

const ENTRY_COMMAND = 'node .agent-factory/bin/run-state.mjs entry';
const ENTRY_TEXT = '### Follow-up: services/a.ts\ntotal > 0 > services/b.ts';

test('block-source-writes should allow the entry heredoc of each kind when its text names a code root and holds >', () => {
	for (const kind of ['decision', 'followup', 'doubt']) {
		for (const quote of ["'", '"']) {
			const command = `${ENTRY_COMMAND} ${kind} <<${quote}EOF${quote}\n${ENTRY_TEXT}\nEOF`;
			assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), ALLOW, `${kind} ${quote}`);
		}
	}
});

test('block-source-writes should block every other shape of the entry heredoc', () => {
	for (const [label, command] of [
		['another kind', `${ENTRY_COMMAND} note <<'EOF'\n${ENTRY_TEXT}\nEOF`],
		['an unquoted word', `${ENTRY_COMMAND} followup <<EOF\n${ENTRY_TEXT}\nEOF`],
		['a command after the last line', `${ENTRY_COMMAND} followup <<'EOF'\n${ENTRY_TEXT}\nEOF\necho x > services/a.ts`],
		['an earlier line equal to the word', `${ENTRY_COMMAND} followup <<'EOF'\nEOF\necho x > services/a.ts\nEOF`],
		['a redirection on the first line', `${ENTRY_COMMAND} followup > services/a.ts <<'EOF'\n${ENTRY_TEXT}\nEOF`],
	]) {
		assertWithEnv(fixtureEnv, 'block-source-writes.sh orchestrator', bash(command), BLOCK, label);
	}
});
