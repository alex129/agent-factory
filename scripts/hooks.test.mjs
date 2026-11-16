import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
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
import { dirname, join, matchesGlob, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { approvalLogPath, projectRoot, recordAsk, recordDone, repositoryRoot } from '../hooks/lib/approval-log.mjs';
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { buildClaudeManifest, buildCodexManifest, buildManifest, PROCESS_SKILLS, PROJECT_BLOCK_RENDERERS } from './build.mjs';
import { loadProjectBinding, loadRepositoryBinding, renderProjectBlocks, renderProjectTokens } from './project-binding.mjs';
import { asOwnWorkTree, gitFreeEnv } from './test-support/git-work-tree.mjs';

const { createReceiver, RECEIVER_HOST, RECEIVER_PORT_VARIABLE } = await import('./otel-receiver.mjs');

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const hooksDir = join(repoRoot, 'hooks');
const realRepoRoot = realpathSync(repoRoot);

const STACK_INTEGRATION_COMMAND = 'pnpm test:backend:integration:debug <file>…';
const STACK_GUARD_RULES = [
	{ id: 'prisma-reset', pattern: '\\bprisma\\s+migrate\\s+reset\\b', reason: 'drops and recreates the database, losing all its data' },
	{
		id: 'sql-drop',
		pattern: '\\b(psql|mysql)\\b.*\\b(DROP|TRUNCATE)\\b|\\bprisma\\s+db\\s+execute\\b.*\\b(DROP|TRUNCATE)\\b|\\bdropdb\\b',
		reason: 'drops or empties a database object, losing its data',
	},
];
const SCOPED_CHECKS_PROJECT_HOOKS = new Set(['block-verification.sh', 'block-unscoped-verification.sh', 'block-unscoped-test-runs.sh']);
const STACK_CODE_ROOTS = ['apps/', 'packages/', 'src/', 'tests/'];
const STACK_GRAPH = {
	unpack: 'pnpm graph:unpack',
	install: "uv tool install 'graphifyy[sql,terraform]==0.9.62'",
	install_fallback: "pip install 'graphifyy[sql,terraform]==0.9.62'",
};

function writeStackBinding(root, { codeRoots = STACK_CODE_ROOTS, graph = STACK_GRAPH } = {}) {
	const binding = parseYaml(readFileSync(join(repoRoot, 'harness', 'project.yaml'), 'utf8'));
	binding.schema_version = '1.0';
	const [environment] = binding.environments;
	environment.verification = { ...(environment.verification ?? {}), integration: STACK_INTEGRATION_COMMAND };
	binding.guard = { ...(binding.guard ?? {}), rules: [...(binding.guard?.rules ?? []), ...STACK_GUARD_RULES] };
	delete binding.code_roots;
	binding.code = { ...(binding.code ?? {}), roots: codeRoots };
	binding.graph = { ...(binding.graph ?? {}), ...graph };
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

const hookSandbox = realpathSync(mkdtempSync(join(tmpdir(), 'hook-sandbox-')));
mkdirSync(join(hookSandbox, 'openspec', 'progress'), { recursive: true });
writeStackBinding(hookSandbox);
process.env.CLAUDE_PROJECT_DIR = hookSandbox;

after(() => {
	rmSync(hookSandbox, { recursive: true, force: true });
});

function isInsideRepository(path) {
	const absolute = resolve(path);
	const real = existsSync(absolute) ? realpathSync(absolute) : absolute;
	return real === realRepoRoot || real.startsWith(`${realRepoRoot}${sep}`);
}

function assertDisposableProjectRoot(payload, env, spawnCwd) {
	const payloadCwd = payload?.cwd;
	if ((typeof payloadCwd !== 'string' || payloadCwd === '') && isInsideRepository(spawnCwd)) {
		throw new Error(`runHook: a payload without cwd records under the git top-level of the hook cwd, so the hook needs a cwd outside the repository, got ${spawnCwd}`);
	}
	const projectDir = env.CLAUDE_PROJECT_DIR;
	if (typeof projectDir === 'string' && projectDir !== '') {
		if (isInsideRepository(projectDir)) {
			throw new Error(`runHook: CLAUDE_PROJECT_DIR must be a disposable directory outside the repository, got ${projectDir}`);
		}
		return;
	}
	const cwd = typeof payloadCwd === 'string' && payloadCwd !== '' ? resolve(spawnCwd, payloadCwd) : payloadCwd;
	const isDisposableDirectory = typeof cwd === 'string' && existsSync(cwd) && statSync(cwd).isDirectory() && !isInsideRepository(cwd);
	if (!isDisposableDirectory) {
		throw new Error(
			`runHook: without CLAUDE_PROJECT_DIR the hook records under the git top-level of the payload cwd, so the payload needs a directory outside the repository as cwd, got ${JSON.stringify(payloadCwd)}`,
		);
	}
}

function runHook(hook, payload, env, cwd = hookSandbox) {
	assertDisposableProjectRoot(payload, env ?? process.env, cwd);
	const result = spawnSync('bash', [join(hooksDir, hook)], {
		cwd,
		input: JSON.stringify(payload),
		encoding: 'utf8',
		...(env ? { env } : {}),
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

function assertExit(hook, payload, expected, label, cwd) {
	if (cwd === undefined && SCOPED_CHECKS_PROJECT_HOOKS.has(hook)) {
		assertExitAtProject(scopedChecksProject, hook, payload.tool_input.command, expected, label);
		return;
	}
	const { code, stderr } = runHook(hook, payload, undefined, cwd);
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

test('block-unscoped-verification blocks an operator directly after test (C2) and every package-script spelling (C3)', () => {
	for (const [label, command] of [...OPERATOR_AFTER_TEST, ...PACKAGE_SCRIPT_SPELLINGS]) {
		assertExit('block-unscoped-verification.sh', bash(command), BLOCK, label);
	}
});

const VERIFICATION_HOOKS = ['block-verification.sh', 'block-unscoped-verification.sh'];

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
		['pnpm biome write', 'pnpm biome check --write apps/web', 'pnpm biome check --write <file> <file> …'],
		['npx biome write', 'npx biome check --write x', 'npx biome check --write <file>…'],
		['pnpm exec biome write', 'pnpm exec biome format --write x', 'pnpm exec biome format --write <file>…'],
		['bare biome write', 'biome check --write x', 'biome check --write <file>…'],
		['env-prefixed biome write', 'CI=1 pnpm biome check --write x', 'CI=1 pnpm biome check --write <file>…'],
		['npx biome format write', 'npx biome format --write x', 'npx biome format --write <file>…'],
		['node_modules biome write', 'node_modules/.bin/biome check --write x', 'node_modules/.bin/biome check --write <file>…'],
		['dot node_modules biome write', './node_modules/.bin/biome check --write x', './node_modules/.bin/biome check --write <file>…'],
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
	for (const [allowedLabel, allowedCommand, formatFiles] of allowed) {
		const project = templateBindingProject({ formatFiles });
		for (const hook of VERIFICATION_HOOKS) {
			assertExitAtProject(project, hook, allowedCommand, ALLOW, allowedLabel);
			for (const [label, command] of blocked) {
				assertExitAtProject(project, hook, command, BLOCK, `${label} when ci.format_files is ${formatFiles}`);
			}
		}
	}
});

const ROUTE_GROUP_TEST = 'src/app/[locale]/(dashboard)/account/page.test.tsx';

const UNIT_RUN_HOOKS = ['block-unscoped-verification.sh', 'block-unscoped-test-runs.sh'];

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

test('block-unscoped-verification allows only the two scoped shapes', () => {
	const allowed = [
		['scoped vitest with path', 'pnpm --filter web exec vitest run src/a.test.ts'],
		['-F normalized', 'pnpm -F web exec vitest run src/a.test.ts'],
		['--project=unit', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['multiple paths', 'pnpm --filter web exec vitest run src/a.test.ts src/b.test.ts'],
		['-F, --project=unit, tsx', 'pnpm -F web exec vitest run --project=unit src/a.test.ts src/b.test.tsx'],
		['scoped package name', 'pnpm --filter @packages/shared exec vitest run src/domain/x.spec.ts'],
		['backend unit test', 'pnpm --filter backend exec vitest run tests/domain/a.test.ts'],
		['single-package ts-check', 'pnpm --filter web ts-check'],
		['--filter= ts-check', 'pnpm --filter=backend ts-check'],
		['-F ts-check', 'pnpm -F web ts-check'],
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
		['route-group file mixed with a plain file', `pnpm --filter web exec vitest run --project unit '${ROUTE_GROUP_TEST}' src/a.test.ts`],
	];
	for (const [label, command] of allowed) {
		assertExit('block-unscoped-verification.sh', bash(command), ALLOW, label);
	}
});

test('block-unscoped-verification accepts a unit project selector in both spellings', () => {
	const allowed = [
		['backend --project=unit-fast', 'pnpm --filter backend exec vitest run --project=unit-fast tests/domain/a.test.ts'],
		['backend --project=unit-isolated', 'pnpm --filter backend exec vitest run --project=unit-isolated tests/domain/a.test.ts'],
		['space-separated --project unit', 'pnpm --filter web exec vitest run --project unit src/a.test.ts'],
		['space-separated --project unit-fast', 'pnpm -F backend exec vitest run --project unit-fast tests/a.test.ts tests/b.test.ts'],
	];
	const blocked = [
		['space-separated storybook', 'pnpm --filter web exec vitest run --project storybook src/a.test.ts'],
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
		assertExit('block-unscoped-verification.sh', bash(command), ALLOW, label);
	}
	for (const [label, command] of blocked) {
		assertExit('block-unscoped-verification.sh', bash(command), BLOCK, label);
	}
});

test('block-unscoped-verification blocks near-misses and CI-tier runs', () => {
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
		assertExit('block-unscoped-verification.sh', bash(command), BLOCK, label);
	}
});

test('block-unscoped-verification allows nothing wider than the two scoped shapes (C1)', () => {
	const blocked = [
		[
			'trailing --config to the integration suite',
			'pnpm --filter backend exec vitest run tests/integration/a.test.ts --config vitest.config.integration.mts',
		],
		['trailing --project=storybook', 'pnpm --filter web exec vitest run src/a.test.ts --project=storybook'],
		['--project other than unit', 'pnpm --filter web exec vitest run --project=storybook src/a.test.ts'],
		['dot directory', 'pnpm --filter web exec vitest run .'],
		['source directory', 'pnpm --filter web exec vitest run src'],
		['non-test file', 'pnpm --filter web exec vitest run src/a.ts'],
		['integration path', 'pnpm --filter backend exec vitest run tests/integration/a.test.ts'],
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
		['quoted path with a space', "pnpm --filter web exec vitest run --project=unit 'src/app/[locale]/a b.test.tsx'"],
		['quoted path with a dollar', "pnpm --filter web exec vitest run --project=unit 'src/app/$x/page.test.tsx'"],
		['unmatched quotes', `pnpm --filter web exec vitest run 'src/a.test.ts"`],
		['doubled single quotes', "pnpm --filter web exec vitest run ''src/a.test.ts''"],
		['unquoted bracket that is not a whole segment', 'pnpm --filter web exec vitest run src/[i]ntegration/x.test.ts'],
		['quoted e2e path', "pnpm --filter web exec vitest run 'e2e/[locale]/x.test.ts'"],
		['quoted parent traversal', "pnpm --filter web exec vitest run 'src/../x.test.ts'"],
		['quoted catch-all segment', "pnpm --filter web exec vitest run 'src/app/[locale]/[...slug]/x.test.ts'"],
		['quoted package name', "pnpm --filter 'web' ts-check"],
		['quoted project selector', "pnpm --filter web exec vitest run --project='unit' src/a.test.ts"],
		['quoted project flag', "pnpm --filter web exec vitest run '--project=unit' src/a.test.ts"],
		['route-group file with trailing flag', `pnpm --filter web exec vitest run '${ROUTE_GROUP_TEST}' --watch`],
		['unscoped run with selector only', 'pnpm --filter web exec vitest run --project=unit'],
		['unscoped run on a quoted directory', "pnpm --filter web exec vitest run 'src/app'"],
		['quoted route-group path on playwright', `pnpm --filter web exec playwright test '${ROUTE_GROUP_TEST}'`],
		['quoted route-group path on biome', `pnpm biome check '${ROUTE_GROUP_TEST}'`],
	];
	for (const [label, command] of blocked) {
		assertExit('block-unscoped-verification.sh', bash(command), BLOCK, label);
	}
});

test('block-unscoped-test-runs allows the implementer shapes plus scoped integration and e2e files', () => {
	const allowed = [
		['web e2e file', 'pnpm --filter web exec playwright test e2e/domain/business/asset-client-card.integration.test.ts'],
		['web e2e file retries off', 'pnpm --filter web exec playwright test --retries=0 e2e/domain/business/asset-client-card.integration.test.ts'],
		[
			'mobile e2e two files',
			'pnpm -F mobile exec playwright test --retries=0 e2e/domain/agenda/a.integration.test.ts e2e/domain/agenda/b.integration.test.ts',
		],
		[
			'backend integration file',
			'pnpm --filter backend exec vitest run --config vitest.config.integration.mts tests/integration/asset/createAsset.integration.test.ts',
		],
		[
			'backend integration retry off',
			'pnpm --filter=backend exec vitest run --config vitest.config.integration.mts --retry=0 tests/integration/asset/createAsset.integration.test.ts',
		],
		['unit file', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['backend unit project selector', 'pnpm --filter backend exec vitest run --project=unit-fast tests/a.test.ts'],
		['spaced unit project selector', 'pnpm --filter web exec vitest run --project unit src/a.test.ts'],
		['integration debug script one file', 'pnpm test:backend:integration:debug tests/integration/asset/createAsset.integration.test.ts'],
		[
			'integration debug script two files',
			'pnpm test:backend:integration:debug tests/integration/asset/a.integration.test.ts tests/integration/asset/b.integration.test.ts',
		],
		['biome check explicit file', 'pnpm biome check apps/web/src/a.test.ts'],
		['ts-check', 'pnpm --filter backend ts-check'],
		['biome write', 'pnpm biome check --write apps/web/e2e'],
		['git diff', 'git diff HEAD -- apps/web/src'],
		['red run of a unit file', 'pnpm --filter web exec vitest run --project=unit src/features/x/X.test.tsx'],
		['single-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit '${ROUTE_GROUP_TEST}'`],
		['double-quoted route-group unit file', `pnpm --filter web exec vitest run --project=unit "${ROUTE_GROUP_TEST}"`],
		['route-group file without selector', `pnpm --filter web exec vitest run '${ROUTE_GROUP_TEST}'`],
		['route-group file mixed with a plain file', `pnpm --filter web exec vitest run --project unit '${ROUTE_GROUP_TEST}' src/a.test.ts`],
	];
	for (const [label, command] of allowed) {
		assertExit('block-unscoped-test-runs.sh', bash(command), ALLOW, label);
	}
});

test('block-unscoped-test-runs blocks suites, directories, shards, scripts and chaining', () => {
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
		assertExit('block-unscoped-test-runs.sh', bash(command), BLOCK, label);
	}
});

const BURN_IN_TEMPLATE_BINDING = join(repoRoot, 'fixtures', 'second-project', 'harness', 'project.yaml');
const BURN_IN_INTEGRATION_TEMPLATE = 'api';
const BURN_IN_E2E_TEMPLATE = 'site';
const BURN_IN_STACK_ENVIRONMENTS = [
	['backend', BURN_IN_INTEGRATION_TEMPLATE],
	['web', BURN_IN_E2E_TEMPLATE],
	['mobile', BURN_IN_E2E_TEMPLATE],
];
const burnInProjects = [];

after(() => {
	for (const root of burnInProjects) rmSync(root, { recursive: true, force: true });
});

function burnInEnvironmentFrom(template, id, rank) {
	const renamed = parseYaml(
		stringifyYaml(template, { lineWidth: 0 })
			.replaceAll(`environments.${template.id}.`, `environments.${id}.`)
			.replaceAll(`services/${template.id}`, `services/${id}`),
	);
	return { ...renamed, id, label: `Zz ${id}`, tasks_rank: rank, rules_app: rank };
}

function withDeclaredChecks(environment, checks) {
	if (checks === undefined) return environment;
	return {
		...environment,
		scoped_checks: checks.scopedChecks,
		tests: { ...environment.tests, unit_projects: checks.unitProjects },
		verification: { unit: environment.verification.unit, ...checks.verification },
	};
}

function templateBindingProject({ environments, formatFiles, lintFiles } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'hook-template-binding-project-')));
	burnInProjects.push(root);
	const binding = parseYaml(readFileSync(BURN_IN_TEMPLATE_BINDING, 'utf8'));
	if (formatFiles !== undefined) binding.ci.format_files = formatFiles;
	if (lintFiles !== undefined) binding.ci.lint_files = lintFiles;
	if (environments !== undefined) {
		const templates = new Map(binding.environments.map((environment) => [environment.id, environment]));
		binding.environments = environments.map(([id, templateId, checks], rank) =>
			withDeclaredChecks(burnInEnvironmentFrom(templates.get(templateId), id, rank), checks),
		);
		binding.test_commands = binding.environments.map(({ id, label }) => ({ label, command: `{{project:environments.${id}.test_command}}` }));
	}
	mkdirSync(join(root, 'harness'), { recursive: true });
	mkdirSync(join(root, 'openspec', 'progress'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	assert.deepEqual(
		loadProjectBinding(root).environments.map(({ id }) => id),
		binding.environments.map(({ id }) => id),
	);
	return root;
}

const burnInStackProject = templateBindingProject({ environments: BURN_IN_STACK_ENVIRONMENTS });
const burnInSecondProject = templateBindingProject();

const STACK_DECLARED_CHECKS = {
	backend: {
		scopedChecks: [
			'pnpm --filter backend exec vitest run --project=unit-fast <test-file-path>',
			'pnpm --filter backend exec vitest run --project=unit-isolated <test-file-path>',
			'pnpm --filter backend ts-check',
		],
		unitProjects: ['unit-fast', 'unit-isolated'],
		verification: {
			integration: 'pnpm test:backend:integration:debug tests/integration/{feature}/',
			burn_in: 'pnpm test:backend:integration:debug <file>…',
		},
		testFiles: { integration_files: ['tests/integration/**/*.integration.test.ts'] },
	},
	web: {
		scopedChecks: ['pnpm --filter web exec vitest run --project=unit <test-file-path>', 'pnpm --filter web ts-check'],
		unitProjects: ['unit'],
		verification: {
			e2e: 'pnpm --filter web e2e e2e/domain/{feature}/',
			burn_in: 'pnpm --filter web exec playwright test --retries=0 <file>…',
		},
		testFiles: { e2e_files: ['e2e/**/*.integration.test.ts'] },
	},
	mobile: {
		scopedChecks: ['pnpm --filter mobile exec vitest run <test-file-path>', 'pnpm --filter mobile ts-check'],
		unitProjects: [],
		verification: { burn_in: 'pnpm --filter mobile exec playwright test --retries=0 <file>…' },
		testFiles: { e2e_files: ['e2e/**/*.integration.test.ts'] },
	},
	shared: {
		scopedChecks: ['pnpm --filter @packages/shared exec vitest run <test-file-path>', 'pnpm --filter @packages/shared ts-check'],
		unitProjects: [],
		verification: {},
		testFiles: {},
	},
};
const STACK_FORMAT_FILES = 'pnpm biome check --write <file> <file> …';
const STACK_LINT_FILES = 'pnpm biome check <file> <file> …';

function stackChecksOf(id, extraScopedChecks = []) {
	const { scopedChecks, unitProjects, verification } = STACK_DECLARED_CHECKS[id];
	return {
		scopedChecks: [...scopedChecks, ...extraScopedChecks],
		unitProjects,
		verification,
	};
}

const DECLARED_SPELLING_VARIANTS = {
	backend: [
		'pnpm --filter backend exec vitest run <test-file-path>',
		'pnpm -F backend exec vitest run --project unit-fast <test-file-path>',
		'pnpm --filter=backend ts-check',
	],
	web: [
		'pnpm --filter web exec vitest run <test-file-path>',
		'pnpm --filter web exec vitest run --project unit <test-file-path>',
		'pnpm -F web exec vitest run <test-file-path>',
		'pnpm -F web exec vitest run --project=unit <test-file-path>',
		'pnpm -F web ts-check',
	],
};

const DECLARED_FILE_RUN_VARIANTS = [
	[
		'zz-integration-spellings',
		BURN_IN_INTEGRATION_TEMPLATE,
		{
			scopedChecks: [],
			unitProjects: [],
			verification: {
				integration: 'pnpm --filter backend exec vitest run --config vitest.config.integration.mts <file>',
				burn_in: 'pnpm --filter=backend exec vitest run --config vitest.config.integration.mts --retry=0 <file>',
			},
		},
	],
	[
		'zz-e2e-spellings',
		BURN_IN_E2E_TEMPLATE,
		{
			scopedChecks: [],
			unitProjects: [],
			verification: {
				e2e: 'pnpm --filter web exec playwright test <file>…',
				burn_in: 'pnpm -F mobile exec playwright test --retries=0 <file>…',
			},
		},
	],
];

const scopedChecksProject = templateBindingProject({
	environments: [
		['backend', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('backend', DECLARED_SPELLING_VARIANTS.backend)],
		['web', BURN_IN_E2E_TEMPLATE, stackChecksOf('web', DECLARED_SPELLING_VARIANTS.web)],
		['mobile', BURN_IN_E2E_TEMPLATE, stackChecksOf('mobile')],
		['shared', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('shared')],
		...DECLARED_FILE_RUN_VARIANTS,
	],
	formatFiles: STACK_FORMAT_FILES,
	lintFiles: STACK_LINT_FILES,
});

const stackChecksProject = templateBindingProject({
	environments: [
		['backend', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('backend')],
		['web', BURN_IN_E2E_TEMPLATE, stackChecksOf('web')],
		['mobile', BURN_IN_E2E_TEMPLATE, stackChecksOf('mobile')],
		['shared', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('shared')],
	],
	formatFiles: STACK_FORMAT_FILES,
	lintFiles: STACK_LINT_FILES,
});

function runHookAtProject(root, hook, command) {
	const env = { ...process.env, CLAUDE_PROJECT_DIR: root, GIT_CEILING_DIRECTORIES: dirname(root) };
	const result = spawnSync('bash', [join(hooksDir, hook)], {
		cwd: root,
		input: JSON.stringify({ tool_input: { command }, cwd: root }),
		encoding: 'utf8',
		env,
	});
	return { code: result.status, stderr: result.stderr };
}

function assertExitAtProject(root, hook, command, expected, label) {
	const { code, stderr } = runHookAtProject(root, hook, command);
	assert.equal(code, expected, `${hook}: ${label}: ${stderr}`);
	if (expected === BLOCK) {
		assert.match(stderr, /^Blocked:/, `${hook}: ${label} is denied by the hook, not by a crash`);
	}
}

function assertBurnInExit(command, expected, label, root = burnInStackProject) {
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', command, expected, label);
}

const BURN_IN_BINDING_DECLARED = [
	['api integration file', 'node .agent-factory/scripts/burn-in.mjs api tests/integration/a.integration.test.ts'],
	['api integration file in a feature folder', 'node .agent-factory/scripts/burn-in.mjs api tests/integration/a/b.integration.test.ts'],
	['site e2e file', 'node .agent-factory/scripts/burn-in.mjs site e2e/flows/x.integration.test.ts'],
];

for (const [label, command] of BURN_IN_BINDING_DECLARED) {
	test(`block-unscoped-test-runs allows the burn-in runner on one ${label} when the binding declares that environment`, () => {
		assertBurnInExit(command, ALLOW, `burn-in ${label}`, burnInSecondProject);
	});
}

const BURN_IN_BINDING_UNDECLARED = [
	['web e2e file', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts'],
	['backend integration file', 'node .agent-factory/scripts/burn-in.mjs backend tests/integration/a/b.integration.test.ts'],
	['api e2e file', 'node .agent-factory/scripts/burn-in.mjs api e2e/flows/x.integration.test.ts'],
	['site integration file', 'node .agent-factory/scripts/burn-in.mjs site tests/integration/a/b.integration.test.ts'],
];

for (const [label, command] of BURN_IN_BINDING_UNDECLARED) {
	test(`block-unscoped-test-runs blocks the burn-in runner on a ${label} when the binding declares no such environment and file kind`, () => {
		assertBurnInExit(command, BLOCK, `burn-in ${label}`, burnInSecondProject);
	});
}

const BURN_IN_ALLOWED = [
	['web e2e file', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts'],
	['mobile e2e file', 'node .agent-factory/scripts/burn-in.mjs mobile e2e/x.integration.test.ts'],
	['backend integration file', 'node .agent-factory/scripts/burn-in.mjs backend tests/integration/a/b.integration.test.ts'],
];

for (const [label, command] of BURN_IN_ALLOWED) {
	test(`block-unscoped-test-runs allows the burn-in runner on one ${label}`, () => {
		assertBurnInExit(command, ALLOW, `burn-in ${label}`);
	});
}

const BURN_IN_BLOCKED = [
	['two files', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts e2e/flows/y.integration.test.ts'],
	['a chained command', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts && git diff HEAD -- apps/web/src'],
	['a command chained before it', 'git diff HEAD -- apps/web/src && node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts'],
	['an unknown env', 'node .agent-factory/scripts/burn-in.mjs desktop e2e/flows/x.integration.test.ts'],
	['a unit test file', 'node .agent-factory/scripts/burn-in.mjs web src/a.test.ts'],
	['no file', 'node .agent-factory/scripts/burn-in.mjs web'],
];

for (const [label, command] of BURN_IN_BLOCKED) {
	test(`block-unscoped-test-runs blocks the burn-in runner on ${label}`, () => {
		assertBurnInExit(command, BLOCK, `burn-in ${label}`);
	});
}

const BURN_IN_NON_CANONICAL = [
	['an absolute runner path on a directory', `node ${repoRoot}/.agent-factory/scripts/burn-in.mjs web e2e/flows/`],
	['a node flag before the runner on a directory', 'node --no-warnings .agent-factory/scripts/burn-in.mjs web e2e/'],
	['a dot segment inside the runner path on a directory', 'node .agent-factory/scripts/./burn-in.mjs web e2e/'],
	['an absolute runner path on one file', `node ${repoRoot}/.agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts`],
	['a node flag before the runner on one file', 'node --no-warnings .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts'],
	['a dot segment inside the runner path on one file', 'node .agent-factory/scripts/./burn-in.mjs web e2e/flows/x.integration.test.ts'],
];

for (const [label, command] of BURN_IN_NON_CANONICAL) {
	test(`block-unscoped-test-runs blocks a non-canonical burn-in runner spelling: ${label}`, () => {
		assertBurnInExit(command, BLOCK, `burn-in ${label}`);
	});
}

const BURN_IN_WRAPPED = [
	['time', 'time node .agent-factory/scripts/burn-in.mjs web e2e/'],
	['env', 'env node .agent-factory/scripts/burn-in.mjs web e2e/'],
	['env with a variable', 'env FOO=1 node .agent-factory/scripts/burn-in.mjs web e2e/'],
	['bash -c', 'bash -c "node .agent-factory/scripts/burn-in.mjs web e2e/"'],
	['pnpm exec', 'pnpm exec node .agent-factory/scripts/burn-in.mjs web e2e/'],
	['npx', 'npx node .agent-factory/scripts/burn-in.mjs backend tests/integration/'],
];

for (const [label, command] of BURN_IN_WRAPPED) {
	test(`block-unscoped-test-runs blocks the burn-in runner wrapped by ${label}`, () => {
		assertBurnInExit(command, BLOCK, `burn-in wrapped by ${label}`);
	});
}

test('block-unscoped-test-runs allows a command that only mentions burn-in.mjs inside a node_modules path', () => {
	assertBurnInExit('ls node_modules/burn-in.mjs', ALLOW, 'ls node_modules burn-in.mjs');
});

test('block-unscoped-test-runs blocks a command holding a node word and the burn-in runner for another purpose', () => {
	assertBurnInExit('grep node .agent-factory/scripts/burn-in.mjs', BLOCK, 'grep node in the runner');
});

test('block-unscoped-test-runs blocks the burn-in runner started by a node binary given by path', () => {
	assertBurnInExit('/usr/bin/node .agent-factory/scripts/burn-in.mjs web e2e/x.integration.test.ts', BLOCK, 'burn-in node by path');
});

test('block-unscoped-test-runs allows a command that only mentions the burn-in runner', () => {
	assertBurnInExit('grep -n burn-in.mjs docs/harness/README.md', ALLOW, 'grep for burn-in.mjs');
});

test('block-unscoped-test-runs allows the dot-slash spelling of the burn-in runner on one file', () => {
	assertBurnInExit('node ./.agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts', ALLOW, 'burn-in dot-slash');
});

test('block-unscoped-test-runs blocks the burn-in runner on a file of the wrong environment or an unsafe shape', () => {
	const blocked = [
		['backend env with an e2e file', 'node .agent-factory/scripts/burn-in.mjs backend e2e/flows/x.integration.test.ts'],
		['web env with a backend integration file', 'node .agent-factory/scripts/burn-in.mjs web tests/integration/a/b.integration.test.ts'],
		['redirected output', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts > out.txt'],
		['piped output', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/x.integration.test.ts | tail -n 5'],
		['quoted file', "node .agent-factory/scripts/burn-in.mjs web 'e2e/flows/x.integration.test.ts'"],
		['parent traversal', 'node .agent-factory/scripts/burn-in.mjs web e2e/../src/x.integration.test.ts'],
		['e2e directory', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/'],
		['glob', 'node .agent-factory/scripts/burn-in.mjs web e2e/flows/*.integration.test.ts'],
		['extra flag', 'node .agent-factory/scripts/burn-in.mjs web --retries=2 e2e/flows/x.integration.test.ts'],
	];
	for (const [label, command] of blocked) {
		assertBurnInExit(command, BLOCK, `burn-in ${label}`);
	}
});

const BINDING_FORMATTER = 'pnpm exec prettier --write <file>…';
const BINDING_FORMATTER_RUN = 'pnpm exec prettier --write src/a.ts';
const FORMATTER_HOOKS = ['block-unscoped-verification.sh', 'block-unscoped-test-runs.sh'];
const formatterProject = templateBindingProject({ formatFiles: BINDING_FORMATTER });

for (const hook of FORMATTER_HOOKS) {
	test(`${hook} allows the formatter the binding declares as ci.format_files on one file`, () => {
		assertExitAtProject(formatterProject, hook, BINDING_FORMATTER_RUN, ALLOW, 'binding formatter on one file');
	});

	test(`${hook} blocks a formatter the binding does not declare as ci.format_files`, () => {
		assertExitAtProject(burnInSecondProject, hook, BINDING_FORMATTER_RUN, BLOCK, 'undeclared formatter');
	});
}

const BINDING_LINTER = 'pnpm biome check <file> <file> …';
const linterProject = templateBindingProject({ lintFiles: BINDING_LINTER });

function runTestRunsHookAtLinterProject(command) {
	return runHookIn(linterProject, 'block-unscoped-test-runs.sh', command, {
		...process.env,
		CLAUDE_PROJECT_DIR: linterProject,
		GIT_CEILING_DIRECTORIES: dirname(linterProject),
	});
}

test('block-unscoped-test-runs blocks the lint template the binding declares as ci.lint_files when given a directory with a trailing slash', () => {
	const result = runTestRunsHookAtLinterProject('pnpm biome check apps/web/');
	assert.equal(result.code, BLOCK, result.stderr);
	assert.match(result.stderr, /^Blocked:/);
});

test('block-unscoped-test-runs allows the lint template the binding declares as ci.lint_files when given an absolute file path and a dot-slash file path', () => {
	const result = runTestRunsHookAtLinterProject('pnpm biome check /x/a.ts ./src/b.json');
	assert.equal(result.code, ALLOW, result.stderr);
});

test('block-unscoped-test-runs blocks the lint template the binding declares as ci.lint_files when given a file without an extension', () => {
	const result = runTestRunsHookAtLinterProject('pnpm biome check Makefile');
	assert.equal(result.code, BLOCK, result.stderr);
	assert.match(result.stderr, /^Blocked:/);
});

test('block-unscoped-verification allows the scoped check spelled exactly as the stack binding declares it and blocks the same run without its unit project selector', () => {
	const hook = 'block-unscoped-verification.sh';
	assertExitAtProject(stackChecksProject, hook, 'pnpm --filter web exec vitest run --project=unit src/a.test.ts', ALLOW, 'declared spelling');
	assertExitAtProject(stackChecksProject, hook, 'pnpm --filter web exec vitest run src/a.test.ts', BLOCK, 'no unit project selector');
});

test('block-unscoped-verification allows a scoped check template with a single placeholder filled with several unit test files', () => {
	assertExitAtProject(
		stackChecksProject,
		'block-unscoped-verification.sh',
		`pnpm --filter web exec vitest run --project=unit src/a.test.ts 'src/[x]/b.test.tsx'`,
		ALLOW,
		'one placeholder, two files',
	);
});

const FAIL_CLOSED_DECLARED_RUNS = {
	'block-unscoped-verification.sh': [
		['declared scoped check', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['declared formatter', 'pnpm biome check --write src/a.ts'],
	],
	'block-unscoped-test-runs.sh': [
		['declared scoped check', 'pnpm --filter web exec vitest run --project=unit src/a.test.ts'],
		['declared formatter', 'pnpm biome check --write src/a.ts'],
		['declared linter', 'pnpm biome check src/a.ts'],
		['declared burn-in file run', 'pnpm test:backend:integration:debug tests/integration/a.integration.test.ts'],
		['burn-in runner on a declared environment', 'node .agent-factory/scripts/burn-in.mjs backend tests/integration/a.integration.test.ts'],
	],
};
const BROKEN_BINDINGS = [
	['missing', (bindingFile) => rmSync(bindingFile)],
	['unreadable', (bindingFile) => {
		rmSync(bindingFile);
		mkdirSync(bindingFile);
	}],
];

for (const [state, breakBinding] of BROKEN_BINDINGS) {
	test(`verification hooks allow none of the commands the binding declares when the binding is ${state}`, () => {
		const root = templateBindingProject({
			environments: [
				['backend', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('backend')],
				['web', BURN_IN_E2E_TEMPLATE, stackChecksOf('web')],
			],
			formatFiles: STACK_FORMAT_FILES,
			lintFiles: STACK_LINT_FILES,
		});
		for (const [hook, runs] of Object.entries(FAIL_CLOSED_DECLARED_RUNS)) {
			for (const [label, command] of runs) assertExitAtProject(root, hook, command, ALLOW, `${label} with a readable binding`);
		}

		breakBinding(join(root, 'harness', 'project.yaml'));

		for (const [hook, runs] of Object.entries(FAIL_CLOSED_DECLARED_RUNS)) {
			for (const [label, command] of runs) {
				const { code, stderr } = runHookAtProject(root, hook, command);
				assert.equal(code, BLOCK, `${hook}: ${label} with a ${state} binding: ${stderr}`);
				assert.match(stderr, /^Blocked:/, `${hook}: ${label} with a ${state} binding is denied by the hook, not by a crash`);
				assert.match(stderr, /\(the project binding declares none or cannot be read\)/, `${hook}: ${label} with a ${state} binding`);
			}
		}
	});
}

function stackBindingProject() {
	const root = templateBindingProject({
		environments: [
			['backend', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('backend')],
			['web', BURN_IN_E2E_TEMPLATE, stackChecksOf('web')],
			['mobile', BURN_IN_E2E_TEMPLATE, stackChecksOf('mobile')],
			['shared', BURN_IN_INTEGRATION_TEMPLATE, stackChecksOf('shared')],
		],
		formatFiles: STACK_FORMAT_FILES,
		lintFiles: STACK_LINT_FILES,
	});
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	for (const environment of binding.environments) {
		environment.tests = { unit_projects: environment.tests.unit_projects, ...STACK_DECLARED_CHECKS[environment.id].testFiles };
	}
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

test('block-unscoped-test-runs takes for the burn-in runner and a file run only a file of the kind the environment declares by its own test file globs', () => {
	const root = stackBindingProject();
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', 'node .agent-factory/scripts/burn-in.mjs backend tests/integration/a.integration.test.ts', ALLOW, 'declared integration file');
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', 'node .agent-factory/scripts/burn-in.mjs backend e2e/flows/x.integration.test.ts', BLOCK, 'e2e file on an integration environment');
	assertExitAtProject(
		root,
		'block-unscoped-test-runs.sh',
		'pnpm --filter web exec playwright test --retries=0 tests/integration/a.integration.test.ts',
		BLOCK,
		'integration file outside the web e2e globs',
	);
});

test('block-unscoped-verification refuses in a unit scoped check a file an environment declares as an e2e file', () => {
	assertExitAtProject(
		stackBindingProject(),
		'block-unscoped-verification.sh',
		'pnpm --filter web exec vitest run --project=unit e2e/x.integration.test.ts',
		BLOCK,
		'declared e2e file in a unit check',
	);
});

test('block-unscoped-test-runs accepts no integration file for an environment that declares an integration command and no integration_files', () => {
	const command = 'npm --prefix services/api run test:integration -- tests/integration/a.integration.test.ts';
	assertExitAtProject(burnInSecondProject, 'block-unscoped-test-runs.sh', command, ALLOW, 'api declares integration_files');
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const api = binding.environments.find((environment) => environment.id === 'api');
	assert.ok(api?.verification?.integration, 'the api template declares no integration command');
	delete api.tests.integration_files;
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', command, BLOCK, 'api declares no integration_files');
});

const BRACE_INTEGRATION_GLOB = 'tests/{integration,contract}/**/*.test.ts';

function braceGlobProject() {
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const api = binding.environments.find((environment) => environment.id === 'api');
	assert.ok(api?.verification?.integration, 'the api template declares no integration command');
	api.tests.integration_files = [BRACE_INTEGRATION_GLOB];
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

for (const file of ['tests/integration/a.test.ts', 'tests/contract/a.test.ts']) {
	test(`verification hooks match the brace integration glob as path.matchesGlob does for ${file}: refused in a unit run, allowed in the declared integration run`, () => {
		assert.equal(matchesGlob(file, BRACE_INTEGRATION_GLOB), true, `path.matchesGlob does not match ${file}`);
		const root = braceGlobProject();
		const unitRun = runHookAtProject(root, 'block-unscoped-verification.sh', `npm --prefix services/api run test:file -- ${file}`);
		const integrationRun = runHookAtProject(root, 'block-unscoped-test-runs.sh', `npm --prefix services/api run test:integration -- ${file}`);
		assert.deepEqual(
			{
				unitRun: { code: unitRun.code, deniedByHook: /^Blocked:/.test(unitRun.stderr) },
				integrationRun: integrationRun.code,
			},
			{ unitRun: { code: BLOCK, deniedByHook: true }, integrationRun: ALLOW },
			`${unitRun.stderr}\n${integrationRun.stderr}`,
		);
	});
}

const ANY_DEPTH_INTEGRATION_GLOB = '**/*.integration.test.ts';
const LEADING_DASH_INTEGRATION_FILE = '-x.integration.test.ts';

test('block-unscoped-test-runs blocks a declared integration file run whose file starts with a dash, a path is_plain_file_path rejects', () => {
	assert.equal(matchesGlob(LEADING_DASH_INTEGRATION_FILE, ANY_DEPTH_INTEGRATION_GLOB), true, `path.matchesGlob does not match ${LEADING_DASH_INTEGRATION_FILE}`);
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const api = binding.environments.find((environment) => environment.id === 'api');
	assert.ok(api?.verification?.integration, 'the api template declares no integration command');
	api.tests.integration_files = [ANY_DEPTH_INTEGRATION_GLOB];
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	assertExitAtProject(
		root,
		'block-unscoped-test-runs.sh',
		`npm --prefix services/api run test:integration -- ${LEADING_DASH_INTEGRATION_FILE}`,
		BLOCK,
		'declared integration file with a leading dash',
	);
});

const BINDING_VALUES_LIB = join(hooksDir, 'lib', 'binding-values.mjs');

function runBindingValues(root, ...args) {
	const result = spawnSync(process.execPath, [BINDING_VALUES_LIB, root, ...args], { cwd: hookSandbox, encoding: 'utf8' });
	return { stdout: result.stdout, code: result.status };
}

test('should print the environment and kind of the matching declared glob when environments.test_file_kinds reads a declared integration file of second-project', () => {
	assert.deepEqual(runBindingValues(join(repoRoot, 'fixtures', 'second-project'), 'environments.test_file_kinds', 'tests/integration/a/b.test.ts'), {
		stdout: 'api integration\n',
		code: 0,
	});
});

test('should print nothing and exit 0 when environments.test_file_kinds reads a nested file against a declared e2e glob whose * does not cross /', () => {
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const site = binding.environments.find((environment) => environment.id === BURN_IN_E2E_TEMPLATE);
	assert.ok(site?.tests?.e2e_files, 'the site template declares no e2e_files');
	site.tests.e2e_files = ['e2e/*.test.ts'];
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	assert.equal(matchesGlob('e2e/a/b.test.ts', 'e2e/*.test.ts'), false);
	assert.deepEqual(runBindingValues(root, 'environments.test_file_kinds', 'e2e/a/b.test.ts'), { stdout: '', code: 0 });
	assert.deepEqual(runBindingValues(root, 'environments.test_file_kinds', 'e2e/b.test.ts'), { stdout: 'site e2e\n', code: 0 });
});

test('should print nothing and exit 2 when environments.test_file_kinds is given no file', () => {
	assert.deepEqual(runBindingValues(join(repoRoot, 'fixtures', 'second-project'), 'environments.test_file_kinds'), { stdout: '', code: 2 });
});

const EXTRA_FILE_RUN_TEMPLATES = [
	'pnpm --filter backend exec vitest run --config vitest.config.integration.mts --retry=0 <file>…',
	'pnpm test:backend:integration:debug <file>…',
];
const EXTRA_FILE_RUN_PREFIXES = EXTRA_FILE_RUN_TEMPLATES.map((template) => template.replace(' <file>…', ''));
const DECLARED_API_INTEGRATION_FILE = 'tests/integration/orders/create.test.ts';
const INTEGRATION_KIND_WORD = 'integration';

function extraFileRunsProject() {
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const api = binding.environments.find((environment) => environment.id === BURN_IN_INTEGRATION_TEMPLATE);
	assert.ok(api?.verification?.integration, 'the api template declares no integration command');
	assert.ok(
		api.tests.integration_files.some((glob) => matchesGlob(DECLARED_API_INTEGRATION_FILE, glob)),
		`${DECLARED_API_INTEGRATION_FILE} matches no integration glob of the api template`,
	);
	api.verification.file_runs = EXTRA_FILE_RUN_TEMPLATES;
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

test('should print each verification.file_runs template as an integration file run of its environment when environments.file_runs reads a binding that declares them', () => {
	const { stdout, code } = runBindingValues(extraFileRunsProject(), 'environments.file_runs');
	assert.equal(code, 0);
	const printed = stdout.split('\n');
	assert.deepEqual(
		EXTRA_FILE_RUN_TEMPLATES.filter((template) => !printed.includes(`${BURN_IN_INTEGRATION_TEMPLATE} ${INTEGRATION_KIND_WORD} ${template}`)),
		[],
		stdout,
	);
});

test('should print a verification.file_runs template as an e2e file run when environments.file_runs reads an environment with no verification.integration', () => {
	const root = templateBindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const site = binding.environments.find((environment) => environment.id === BURN_IN_E2E_TEMPLATE);
	assert.equal(site?.verification?.integration, undefined, 'the site template declares an integration command');
	const template = 'pnpm --filter site exec playwright test --retries=0 --headed <file>…';
	site.verification = { ...site.verification, file_runs: [template] };
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	const { stdout, code } = runBindingValues(root, 'environments.file_runs');
	assert.equal(code, 0);
	const printed = stdout.split('\n');
	assert.ok(printed.includes(`${BURN_IN_E2E_TEMPLATE} e2e ${template}`), stdout);
	assert.ok(!printed.includes(`${BURN_IN_E2E_TEMPLATE} ${INTEGRATION_KIND_WORD} ${template}`), stdout);
});

for (const [index, prefix] of EXTRA_FILE_RUN_PREFIXES.entries()) {
	test(`block-unscoped-test-runs allows the verification.file_runs template ${index + 1} filled with a declared integration file`, () => {
		assertExitAtProject(extraFileRunsProject(), 'block-unscoped-test-runs.sh', `${prefix} ${DECLARED_API_INTEGRATION_FILE}`, ALLOW, `file_runs template ${index + 1}`);
	});

	test(`block-unscoped-test-runs blocks the verification.file_runs template ${index + 1} filled with an undeclared file or a directory`, () => {
		const root = extraFileRunsProject();
		for (const [label, target] of [
			['e2e file', 'e2e/flows/x.test.ts'],
			['source file', 'src/orders/create.ts'],
			['directory', 'tests/integration/orders/'],
		]) {
			assertExitAtProject(root, 'block-unscoped-test-runs.sh', `${prefix} ${target}`, BLOCK, `file_runs template ${index + 1} with a ${label}`);
		}
	});
}

test('block-unscoped-test-runs allows the declared integration and burn-in templates when the environment also declares verification.file_runs', () => {
	const root = extraFileRunsProject();
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', `npm --prefix services/api run test:integration -- ${DECLARED_API_INTEGRATION_FILE}`, ALLOW, 'integration template');
	assertExitAtProject(root, 'block-unscoped-test-runs.sh', `node .agent-factory/scripts/burn-in.mjs api ${DECLARED_API_INTEGRATION_FILE}`, ALLOW, 'burn-in runner');
});

test('block-unscoped-test-runs allows the lint template on a dotfile with an extension', () => {
	const result = runTestRunsHookAtLinterProject('pnpm biome check .eslintrc.json');
	assert.equal(result.code, ALLOW, result.stderr);
});

const QUEUE = 'openspec/learnings/pending';
const QUEUE_FILE = `${QUEUE}/FLUX-2301.md`;

test('block-non-docs-writes allows writes to the learnings queue file and progress', () => {
	const allowed = [
		['queue redirect', `echo x > ${QUEUE_FILE}`],
		['queue append', `echo x >> ${QUEUE_FILE}`],
		['dot-slash queue redirect', `echo x > ./${QUEUE_FILE}`],
		['absolute repo queue redirect', `echo x > ${join(hookSandbox, QUEUE_FILE)}`],
		['queue tee', `echo x | tee ${QUEUE_FILE}`],
		['queue tee append', `echo x | tee -a ${QUEUE_FILE}`],
		['sed on queue file', `sed -i s/a/b/ ${QUEUE_FILE}`],
		['progress report', 'echo x > openspec/progress/curation_change.md'],
		['read source, no write', 'cat apps/web/src/foo.ts'],
		['git status', 'git status'],
		['patch new queue file', patchBody(QUEUE_FILE)],
		['patch existing queue file', patch(updatePatch(QUEUE_FILE))],
		['patch progress', patchBody('openspec/progress/curation_change.md')],
	];
	for (const [label, payloadOrCommand] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, ALLOW, label);
	}
});

test('block-non-docs-writes checks redirect targets under every bash, 3.2 included', () => {
	const allowed = [
		['redirect into the queue', `echo x > ${QUEUE}/x.md`],
		['append redirect into the queue', `echo x >> ${QUEUE}/x.md`],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
	const blocked = [
		['redirect into source', 'echo x > apps/web/src/a.ts'],
		['append redirect into source', 'echo x >> apps/web/src/a.ts'],
		['fd-numbered redirect into source', 'echo x 1> apps/web/src/a.ts'],
		['redirect with no space into source', 'echo x >apps/web/src/a.ts'],
		['redirect into docs', 'echo x > apps/web/docs/x.md'],
		['redirect into a skill', 'echo x > .agents/skills/web-e2e-tests/SKILL.md'],
		['redirect into the roles mapping', 'echo x >> harness/roles.yaml'],
		['redirect into the skills root', 'echo x > .agents/skills/README.md'],
		['redirect into the leader role', 'echo x >> harness/roles/leader.md'],
		['redirect into a generated skill copy', 'echo x > .claude/skills/web-e2e-tests/SKILL.md'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-non-docs-writes denies docs, skills, the roles mapping and the rest of openspec/learnings', () => {
	const repoRootSkill = join(hookSandbox, '.agents', 'skills', 'web-e2e-tests', 'SKILL.md');
	const blocked = [
		['web conventions redirect', 'echo x >> apps/web/docs/conventions.md'],
		['backend docs tee', 'tee apps/backend/docs/conventions.md'],
		['shared docs sed', 'sed -i s/a/b/ packages/shared/docs/conventions.md'],
		['patch docs', patchBody('apps/web/docs/conventions.md')],
		['skill redirect', 'echo x >> .agents/skills/x/SKILL.md'],
		['dot-slash skill redirect', 'echo x > ./.agents/skills/mobile-testing/SKILL.md'],
		['absolute repo skill redirect', `echo x > ${repoRootSkill}`],
		['sed on skill', 'sed -i s/a/b/ .agents/skills/web-e2e-tests/SKILL.md'],
		['mkdir inside new skill', 'mkdir -p .agents/skills/web-query-cache/references'],
		['patch new skill', patchBody('.agents/skills/web-query-cache/SKILL.md')],
		['patch roles mapping', patch(updatePatch('harness/roles.yaml'))],
		['sed on roles mapping', 'sed -i s/a/b/ harness/roles.yaml'],
		['tee roles mapping', 'tee harness/roles.yaml'],
		['archive redirect', 'echo x > openspec/learnings/archive/2026-10-15/FLUX-2301.md'],
		['move queue file into the archive', `mv ${QUEUE_FILE} openspec/learnings/archive/2026-10-15/FLUX-2301.md`],
		['patch archive', patchBody('openspec/learnings/archive/2026-10-15/FLUX-2301.md')],
		['learnings readme redirect', 'echo x > openspec/learnings/README.md'],
		['learnings readme patch', patch(updatePatch('openspec/learnings/README.md'))],
		['queue subdirectory', `echo x > ${QUEUE}/sub/FLUX-2301.md`],
		['queue gitkeep', `rm ${QUEUE}/.gitkeep`],
		['queue directory itself', `rm -r ${QUEUE}`],
		['queue non-markdown file', `echo x > ${QUEUE}/FLUX-2301.txt`],
		['parent escape from queue', `tee ${QUEUE}/../README.md`],
		['glob into queue', `tee ${QUEUE}/*.md`],
		['skills root file', 'tee .agents/skills/README.md'],
		['skill directory itself', 'rm -r .agents/skills/web-e2e-tests'],
		['skill directory trailing slash', 'rm -r .agents/skills/web-e2e-tests/'],
		['parent escape from skill', 'tee .agents/skills/web-e2e-tests/../../../apps/web/src/a.ts'],
		['other .agents path', 'tee .agents/config.md'],
		['skill moved out of skills', 'mv .agents/skills/web-e2e-tests/SKILL.md apps/web/src/SKILL.md'],
		['generated claude skill copy', 'cp .agents/skills/web-e2e-tests/SKILL.md .claude/skills/web-e2e-tests/SKILL.md'],
		['generated codex skill copy', patchBody('.codex/skills/web-e2e-tests/SKILL.md')],
		['leader role body', 'tee -a harness/roles/leader.md'],
		['curator role body', patch(updatePatch('harness/roles/curator.md'))],
		['harness rules', 'sed -i s/a/b/ harness/rules/web.md'],
		['provider yaml', patch(updatePatch('harness/providers/claude.yaml'))],
		['harness hook', 'tee harness/hooks/block-non-docs-writes.sh'],
		['roles yaml lookalike', 'tee harness/roles.yaml.bak'],
		['roles yaml in another dir', 'tee apps/web/roles.yaml'],
		['routine', patch(updatePatch('.claude/routines/epic-task-implementer.md'))],
		['git metadata shape inside skill', 'tee .agents/skills/web-e2e-tests/config'],
		['glob into skills', 'tee .agents/skills/*/SKILL.md'],
	];
	for (const [label, payloadOrCommand] of blocked) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, BLOCK, label);
	}
});

function updatePatch(path, extraLines = []) {
	return ['*** Begin Patch', `*** Update File: ${path}`, ...extraLines, '@@', '-a', '+b', '*** End Patch'].join('\n');
}

function applyPatchHeredoc(body) {
	return `apply_patch <<'EOF'\n${body}\nEOF`;
}

test('block-non-docs-writes keeps queue writes and ordinary reads allowed', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	const allowed = [
		['queue redirect', `echo x > ${QUEUE_FILE}`],
		['dot-slash queue redirect', `echo x > ./${QUEUE_FILE}`],
		['absolute repo queue redirect', `echo x > ${join(hookSandbox, QUEUE_FILE)}`],
		['quoted queue target', `echo "a > b" > "${QUEUE}/my notes.md"`],
		['tee progress', 'tee openspec/progress/curation_x.md'],
		['piped tee queue', `echo x | tee -a ${QUEUE_FILE}`],
		['patch queue', patch(updatePatch(QUEUE_FILE))],
		['patch move within the queue', patch(updatePatch(`${QUEUE}/a.md`, [`*** Move to: ${QUEUE}/b.md`]))],
		['apply_patch heredoc queue', applyPatchHeredoc(updatePatch(QUEUE_FILE, [' rm x']))],
		['heredoc into the queue', `cat > ${QUEUE}/a.md <<'EOF'\n> a quote; with > operators | and $(dollars)\nEOF`],
		['cp within the queue', `cp ${QUEUE}/a.md ${QUEUE}/b.md`],
		['mv within the queue', `mv ${QUEUE}/a.md ${QUEUE}/b.md`],
		['mkdir under progress', 'mkdir -p openspec/progress/sub'],
		['rm progress', 'rm openspec/progress/curation_x.md'],
		['stderr to dev null', 'cat apps/web/src/a.ts 2>/dev/null'],
		['stderr to stdout', 'grep -rn foo apps/web/src 2>&1 | head -20'],
		['rg with operators in quotes', 'rg -n "a|b>c; d" apps/web/src'],
		['rg with single-quoted operators', "rg -n 'x > y' apps/web/src"],
		['sed read', "sed -n '1,20p' apps/web/src/a.ts"],
		['ls', 'ls -la apps/web/docs'],
		['cat', 'cat apps/web/src/a.ts'],
		['git diff', 'git diff HEAD -- apps/web/src'],
		['git log', 'git --no-pager log --oneline -5'],
		['git status', 'git status'],
		['graphify explain', 'graphify explain RouteManager'],
		['graphify path', 'graphify path A B'],
		['graph unpack', 'pnpm graph:unpack', stackRoot],
		['find read', 'find apps/web/docs -name "*.md"'],
		['test expression', '[ -f apps/web/docs/a.md ] && cat apps/web/docs/a.md'],
		['comment only', '# just a note'],
		['empty', ''],
	];
	for (const [label, payloadOrCommand, cwd] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, ALLOW, label, cwd);
	}
});

test('block-non-docs-writes runs only allow-listed commands (N1)', () => {
	const blocked = [
		['setsid wrapper', 'setsid rm apps/web/src/a.ts'],
		['flock wrapper', 'flock /tmp/l rm apps/web/src/a.ts'],
		['script wrapper', 'script -qc "rm apps/web/src/a.ts" /dev/null'],
		['case statement', 'case x in x) rm apps/web/src/a.ts;; esac'],
		['if statement', 'if true; then rm apps/web/src/a.ts; fi'],
		['for loop', 'for f in a; do rm apps/web/src/a.ts; done'],
		['while loop', 'while true; do rm apps/web/src/a.ts; done'],
		['function keyword', 'function f { rm apps/web/src/a.ts; }'],
		['unknown binary', 'make docs'],
		['awk', "awk '{print}' apps/web/docs/a.md"],
		['path-qualified command', '/bin/rm apps/web/docs/a.md'],
		['xargs with a non-reader', 'ls apps/web/docs | xargs -n 1 sh'],
		['xargs with an option value then a writer', 'ls apps/web/src | xargs -I x rm x'],
		['writer hidden before a queue redirect', `rm apps/web/src/a.ts > ${QUEUE}/a.md`],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-non-docs-writes allows exactly the prescribed graphify install', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	const allowed = [
		['uv tool install single-quoted', "uv tool install 'graphifyy[sql,terraform]==0.9.62'"],
		['uv tool install double-quoted', 'uv tool install "graphifyy[sql,terraform]==0.9.62"'],
		['pip install single-quoted', "pip install 'graphifyy[sql,terraform]==0.9.62'"],
		['pip install double-quoted', 'pip install "graphifyy[sql,terraform]==0.9.62"'],
	];
	const blocked = [
		['uv other package', "uv tool install 'requests==2.0'"],
		['uv other version', "uv tool install 'graphifyy[sql,terraform]==0.9.61'"],
		['uv other extras', "uv tool install 'graphifyy[sql]==0.9.62'"],
		['uv unpinned', 'uv tool install graphifyy'],
		['uv extra args', "uv tool install --force 'graphifyy[sql,terraform]==0.9.62'"],
		['uv trailing args', "uv tool install 'graphifyy[sql,terraform]==0.9.62' requests"],
		['uv pip install', "uv pip install 'graphifyy[sql,terraform]==0.9.62'"],
		['uv run', 'uv run x.py'],
		['unquoted glob spelling', 'uv tool install graphifyy[sql,terraform]==0.9.62'],
		['pip other package', "pip install 'requests==2.0'"],
		['pip other version', "pip install 'graphifyy[sql,terraform]==1.0.0'"],
		['pip extra args', "pip install --target apps/web/src 'graphifyy[sql,terraform]==0.9.62'"],
		['pip -r', 'pip install -r requirements.txt'],
		['pip3', "pip3 install 'graphifyy[sql,terraform]==0.9.62'"],
		['pip uninstall', 'pip uninstall graphifyy'],
		['install then write', "pip install 'graphifyy[sql,terraform]==0.9.62' && rm apps/web/src/a.ts"],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label, stackRoot);
	}
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label, stackRoot);
	}
});

test('block-non-docs-writes allows the graph install the binding declares and refuses the graphify pin it does not', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }), {
		graph: { install: "uv tool install 'zzgraph==1.2.3'", install_fallback: "pip install 'zzgraph==1.2.3'" },
	});
	assertExit('block-non-docs-writes.sh', bash("uv tool install 'zzgraph==1.2.3'"), ALLOW, 'graph install the binding declares', stackRoot);
	assertExit('block-non-docs-writes.sh', bash("uv tool install 'graphifyy[sql,terraform]==0.9.62'"), BLOCK, 'graphify pin the binding does not declare', stackRoot);
});

test('block-non-docs-writes keeps the curator workflow allowed under the allow-list', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	const allowed = [
		['graph unpack when missing', '[ -f graphify-out/graph.json ] || pnpm graph:unpack', stackRoot],
		['graphify explain quoted', 'graphify explain "Route Manager"'],
		['cat progress reports', 'cat openspec/progress/*.md'],
		['wc docs', 'wc -l apps/web/docs/conventions.md'],
		['git diff stat', 'git diff HEAD --stat'],
		['git status short', 'git status --short'],
		['git show', 'git show HEAD:apps/web/docs/conventions.md'],
		['rg piped to head', 'rg -n "rule" apps/web/docs | head -20'],
		['tail', 'tail -n 5 apps/web/docs/a.md'],
		['sort and uniq', 'sort apps/web/docs/a.md | uniq -c'],
		['diff', 'diff apps/web/docs/a.md apps/web/docs/b.md'],
		['jq', 'jq . graphify-out/manifest.json'],
		['printf into progress', 'printf "%s\\n" x > openspec/progress/curation_x.md'],
		['xargs with a reader', 'ls apps/web/docs | xargs -n 1 wc -l'],
		['command lookup', 'command -v graphify'],
		['test builtin', 'test -f apps/web/docs/a.md && cat apps/web/docs/a.md'],
		['brace group of reads', '{ cat apps/web/docs/a.md; cat apps/web/docs/b.md; }'],
		['no-op', ': && true'],
	];
	for (const [label, command, cwd] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label, cwd);
	}
});

test('block-non-docs-writes keeps the reader options the curator uses', () => {
	const allowed = [
		['git no-ext-diff', 'git diff --no-ext-diff HEAD'],
		['git log patch', 'git log -p -5 -- apps/web/docs'],
		['git no-pager', 'git --no-pager diff HEAD --stat'],
		['git grep', 'git grep -n rule -- apps/web/docs'],
		['rg no-config', 'rg -n --no-config x apps/web/docs'],
		['rg with a pattern flag', 'rg -n -e foo -g "*.md" apps/web/docs'],
		['sort unique', 'sort -u apps/web/docs/a.md'],
		['sed address read', "sed -n '/error/p' apps/web/docs/a.md"],
		['sed -e read', "sed -n -e '1,5p' apps/web/docs/a.md"],
		['sed in-place on the queue', `sed -i -e 's/a/b/g' ${QUEUE}/a.md`],
		['timeout reader', 'timeout 5 cat apps/web/docs/a.md'],
		['env without options', 'env cat apps/web/docs/a.md'],
		['time -p reader', 'time -p cat apps/web/docs/a.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes keeps every command the curator intent requires', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	const allowed = [
		['graph unpack', 'pnpm graph:unpack', stackRoot],
		['graph unpack when missing', '[ -f graphify-out/graph.json ] || pnpm graph:unpack', stackRoot],
		['command lookup', 'command -v graphify'],
		['graphify install', "uv tool install 'graphifyy[sql,terraform]==0.9.62'", stackRoot],
		['graphify explain', 'graphify explain foo'],
		['graphify path', 'graphify path "A" "B"'],
		['git status short', 'git status --short'],
		['git diff stat', 'git diff HEAD --stat'],
		['git log oneline', 'git log --oneline -5'],
		['git show stat', 'git show HEAD --stat'],
		['cat', 'cat apps/web/docs/conventions.md'],
		['rg -n', 'rg -n rule apps/web/docs'],
		['grep -rn', 'grep -rn rule apps/web/docs'],
		['sed range read', "sed -n '1,20p' apps/web/docs/conventions.md"],
		['head', 'head -n 20 apps/web/docs/conventions.md'],
		['tail', 'tail -n 20 apps/web/docs/conventions.md'],
		['wc -l', 'wc -l apps/web/docs/conventions.md'],
		['ls', 'ls apps/web/docs'],
		['find by name', 'find apps/web/docs -name "*.md"'],
		['heredoc into the queue', `cat > ${QUEUE_FILE} <<'EOF'\nx\nEOF`],
		['heredoc into progress', "cat > openspec/progress/curation_x.md <<'EOF'\nx\nEOF"],
		['redirect into the queue', `echo x > ${QUEUE_FILE}`],
		['redirect into progress', 'echo x > openspec/progress/curation_x.md'],
		['tee into the queue', `echo x | tee ${QUEUE_FILE}`],
		['tee into progress', 'echo x | tee openspec/progress/curation_x.md'],
	];
	for (const [label, command, cwd] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label, cwd);
	}
});

test('block-non-docs-writes denies substitutions inside double quotes', () => {
	const blocked = [
		['echo quoted substitution', 'echo "$(touch M)"'],
		['cat quoted substitution', 'cat "$(touch M)"'],
		['git log quoted substitution', 'git log "$(touch M)"'],
		['quoted substitution redirected into progress', 'echo "a $(id) b" > openspec/progress/x.md'],
		['quoted arithmetic expansion', 'echo "$((1+1))"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['substitution nested in a quoted parameter default', 'echo "${X:-$(touch M)}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['backtick nested in a quoted parameter default', 'echo "${X:-`touch M`}"'],
		['rg quoted substitution', 'rg "$(touch M)" docs'],
		['substitution between quoted segments', 'echo "pre"$(touch M)"post"'],
		['substitution after an escaped backslash', 'echo "\\\\$(touch M)"'],
		['quoted backtick', 'echo "`touch M`"'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
	const allowed = [
		['plain quoted text into progress', 'echo "plain text" > openspec/progress/x.md'],
		['rg quoted pattern', 'rg -n "foo bar" apps/web/docs'],
		['graphify explain quoted', 'graphify explain "Route Manager"'],
		['single-quoted substitution text into progress', "echo 'a$(b)' > openspec/progress/x.md"],
		['escaped dollar inside double quotes', 'echo "\\$(touch M)" > openspec/progress/x.md'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['quoted parameter as reader argument', 'echo "${HOME}" "$VAR"'],
		['process substitution text inside double quotes', 'echo "<(x) >(y)" > openspec/progress/x.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes denies line continuations, crafted heredoc delimiters and unsafe parameter expansions', () => {
	const blocked = [
		['line continuation inside double quotes', 'echo "$\\\n(touch M)"'],
		['line continuation unquoted', 'echo $\\\n(touch M)'],
		['printf line continuation inside double quotes', 'printf "$\\\n(touch M)"'],
		['line continuation inside an unquoted heredoc body', 'cat > openspec/progress/x.md <<EOF\n$\\\n(touch M)\nEOF'],
		['partially single-quoted heredoc delimiter', "cat <<'E'OF\nEOF\ntouch M\nE"],
		['backslash in heredoc delimiter', 'cat <<E\\OF\nEOF\ntouch M\nE'],
		['partially double-quoted heredoc delimiter', 'cat <<"E"OF\nEOF\ntouch M\nE'],
		['quoted heredoc delimiter suffix', "cat <<E'OF'\nEOF\ntouch M\nE"],
		['empty quoted heredoc delimiter', "cat <<''\ntouch M\n"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['prompt expansion', ": ${X:='$(touch M)'}; echo ${X@P}"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['quoted prompt expansion', ': ${X:=\'$(touch M)\'}; echo "${X@P}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['prompt expansion alone', 'echo ${X@P}'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['quote transformation', 'echo "${X@Q}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['indirect expansion', 'echo ${!X}'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['assigning expansion', 'echo ${X=y}'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['colon assigning expansion', 'echo "${X:=y}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['subscripted assigning expansion', 'echo ${X[0]:=y}'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['nested prompt expansion', 'echo "${Y:-${X@P}}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['prompt expansion inside an unquoted heredoc body', 'cat > openspec/progress/x.md <<EOF\n${X@P}\nEOF'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
	const allowed = [
		['single-quoted heredoc into progress', "cat > openspec/progress/curation_x.md <<'EOF'\nx\nEOF"],
		['unquoted heredoc into progress', 'cat > openspec/progress/curation_x.md <<EOF\nx\nEOF'],
		['double-quoted heredoc into progress', 'cat > openspec/progress/curation_x.md <<"EOF"\nx\nEOF'],
		['dash heredoc into progress', 'cat > openspec/progress/curation_x.md <<-EOF\n\tx\n\tEOF'],
		['spaced heredoc into progress', "cat > openspec/progress/curation_x.md << 'EOF'\nx\nEOF"],
		['line continuation text inside a quoted heredoc', `cat > ${QUEUE}/a.md <<'EOF'\nrun \\\n  --flag\nEOF`],
		['line continuation text inside single quotes', "echo 'a \\\n b' > openspec/progress/x.md"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['quoted braced parameter', 'echo "${HOME}"'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['parameter default', 'echo ${X:-default}'],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell parameter expansion used as a hook payload
		['single-quoted prompt expansion text', "echo '${X@P}' > openspec/progress/x.md"],
		['plain quoted text into progress', 'echo "plain" > openspec/progress/x.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes denies control characters that desynchronise the heredoc parse', () => {
	const blockedCommands = [
		['carriage return after a heredoc delimiter', 'cat <<EOF\r\nEOF\r\ntouch M\nEOF'],
		['vertical tab after a heredoc delimiter', 'cat <<EOF\x0b\nEOF\x0b\ntouch M\nEOF'],
		['form feed after a heredoc delimiter', 'cat <<EOF\x0c\nEOF\x0c\ntouch M\nEOF'],
		['carriage return after a quoted heredoc delimiter', "cat <<'EOF'\r\nEOF\r\ntouch M\nEOF"],
		['carriage return inside a plain write', 'echo a\rb > openspec/progress/x.md'],
		['escape character inside a plain write', 'echo a\x1bb > openspec/progress/x.md'],
		['delete character inside a plain write', 'echo a\x7fb > openspec/progress/x.md'],
		['null character inside a redirect target', 'echo x > open\0spec/progress/x.md'],
	];
	for (const [label, command] of blockedCommands) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
	const blockedPatches = [
		['carriage return in a patch header', patch('*** Begin Patch\n*** Add File: openspec/progress/x.md\r\n+x\n*** End Patch')],
		['null character in a patch header', patch('*** Begin Patch\n*** Add File: open\0spec/progress/x.md\n+x\n*** End Patch')],
		['control character before a patch header', patch('*** Begin Patch\n\x0b*** Add File: apps/web/src/x.ts\n+x\n*** End Patch')],
	];
	for (const [label, payload] of blockedPatches) {
		assertExit('block-non-docs-writes.sh', payload, BLOCK, label);
	}
	const allowed = [
		['tab inside a write', bash('echo "a\tb" > openspec/progress/x.md')],
		['tab-indented dash heredoc', bash('cat > openspec/progress/x.md <<-EOF\n\tx\n\tEOF')],
		['quoted heredoc with line feeds', bash("cat > openspec/progress/x.md <<'EOF'\nx\nEOF")],
		['heredoc delimiter followed by a redirect', bash('cat <<EOF>openspec/progress/x.md\nx\nEOF')],
		['carriage return inside patch content', patch('*** Begin Patch\n*** Add File: openspec/progress/x.md\n+x\r\n*** End Patch')],
	];
	for (const [label, payload] of allowed) {
		assertExit('block-non-docs-writes.sh', payload, ALLOW, label);
	}
});

function patchWithLine(line) {
	return ['*** Begin Patch', '*** Add File: openspec/progress/x.md', '+x', line, '+y', '*** End Patch'].join('\n');
}

const UNVERIFIABLE_PATCH_HEADERS = [
	['space before an add header', patchWithLine(' *** Add File: apps/web/src/x.ts')],
	['tab before an add header', patchWithLine('\t*** Add File: apps/web/src/x.ts')],
	['no-break space before an add header', patchWithLine('\u{a0}*** Add File: apps/web/src/x.ts')],
	['next-line character before an add header', patchWithLine('\u0085*** Add File: apps/web/src/x.ts')],
	['ideographic space before an add header', patchWithLine('\u{3000}*** Add File: apps/web/src/x.ts')],
	['space before a move header', updatePatch(`${QUEUE}/a.md`, [' *** Move to: apps/web/src/x.ts'])],
	['add header without a space after the colon', patchWithLine('*** Add File:apps/web/src/x.ts')],
	['no-break space inside an add header', patchWithLine('***\u{a0}Add File: apps/web/src/x.ts')],
	['unknown header', patchWithLine('*** Frobnicate')],
	['space before an unknown header', patchWithLine(' *** Frobnicate')],
	['space and vertical tab before an add header', patchWithLine(' \v*** Add File: apps/web/src/x.ts')],
	['delete-only patch outside the writable roots', deletePatch('apps/web/src/x.ts')],
	[
		'move header away from its update header',
		['*** Begin Patch', `*** Update File: ${QUEUE}/a.md`, '@@', '-a', '+b', '*** Move to: apps/web/src/x.ts', '*** End Patch'].join('\n'),
	],
];

const TARGETLESS_HEREDOC_PATCHES = [
	['empty patch', ''],
	['begin and end markers only', '*** Begin Patch\n*** End Patch'],
];

const LARGE_PATCH_LINE_COUNT = 2000;

function largeProgressPatch() {
	const contentLines = Array.from({ length: LARGE_PATCH_LINE_COUNT }, (_, index) => `+${String(index).padStart(69, 'x')}`);
	return ['*** Begin Patch', '*** Add File: openspec/progress/x.md', ...contentLines, '*** End Patch'].join('\n');
}

function deletePatch(path) {
	return ['*** Begin Patch', `*** Delete File: ${path}`, '*** End Patch'].join('\n');
}

const VERIFIABLE_PATCHES = [
	['add progress report', patchHeader('openspec/progress/x.md')],
	['update queue file', updatePatch(QUEUE_FILE)],
	['added content holding a header-like text', patchWithLine('+  *** literal text inside a doc')],
	['added content starting with a header', patchWithLine('+*** Add File: apps/web/src/x.ts')],
	['removed content holding a header-like text', updatePatch(QUEUE_FILE, ['-*** old text'])],
	['trailing spaces after headers', '*** Begin Patch  \n*** Add File: openspec/progress/x.md  \n+x\n*** End Patch  '],
	['end of file marker', updatePatch(QUEUE_FILE, ['*** End of File'])],
	['delete-only patch inside the queue', deletePatch(`${QUEUE}/a.md`)],
	['trailing whitespace after an add target', '*** Begin Patch\n*** Add File: openspec/progress/x.md   \n+x\n*** End Patch'],
	['heredoc body larger than the argument limit', largeProgressPatch()],
];

test('block-non-docs-writes denies patch headers it cannot verify the way Codex trims them', () => {
	for (const [label, body] of UNVERIFIABLE_PATCH_HEADERS) {
		assertExit('block-non-docs-writes.sh', patch(body), BLOCK, `patch field: ${label}`);
		assertExit('block-non-docs-writes.sh', bash(applyPatchHeredoc(body)), BLOCK, `apply_patch heredoc: ${label}`);
	}
	for (const [label, body] of TARGETLESS_HEREDOC_PATCHES) {
		assertExit('block-non-docs-writes.sh', bash(applyPatchHeredoc(body)), BLOCK, `apply_patch heredoc: ${label}`);
	}
	for (const [label, body] of VERIFIABLE_PATCHES) {
		assertExit('block-non-docs-writes.sh', patch(body), ALLOW, `patch field: ${label}`);
		assertExit('block-non-docs-writes.sh', bash(applyPatchHeredoc(body)), ALLOW, `apply_patch heredoc: ${label}`);
	}
	assertExit('block-non-docs-writes.sh', patch(patchWithLine('+x\r')), ALLOW, 'patch field: carriage return in content');
});

test('block-non-docs-writes parses writer options against an allow-list', () => {
	const blocked = [
		['sort clustered -o', `sort -ro apps/web/src/x ${QUEUE}/a.md`],
		['sort abbreviated --output', `sort --outp=apps/web/src/x ${QUEUE}/a.md`],
		['sort -o to the queue', `sort -o ${QUEUE}/b.md ${QUEUE}/a.md`],
		['sort --output', `sort --output ${QUEUE}/b.md ${QUEUE}/a.md`],
		['cp clustered -t', `cp -rt apps/web/src ${QUEUE}/a.md`],
		['cp abbreviated --target-directory', `cp --target=apps/web/src ${QUEUE}/a.md`],
		['cp -t to the queue', `cp -t ${QUEUE} ${QUEUE}/a.md`],
		['cp long option', `cp --recursive ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp -rf within the queue', `cp -rf ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp -r within the queue', `cp -r ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp -R within the queue', `cp -R ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp unknown short option', `cp -a ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp -S suffix value', `cp -S x ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp end of options', `cp -- ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp with one operand', `cp ${QUEUE}/a.md`],
		['mv -t', `mv -t apps/web/src ${QUEUE}/a.md`],
		['mv source outside the queue', `mv apps/web/src/a.ts ${QUEUE}/a.md`],
		['mv -b backup', `mv -b ${QUEUE}/a.md ${QUEUE}/b.md`],
		['rm long option', 'rm --recursive openspec/progress/old'],
		['rm -d', 'rm -d openspec/progress/old'],
		['mkdir -m', 'mkdir -m 777 openspec/progress/new'],
		['mkdir --parents', 'mkdir --parents openspec/progress/new'],
		['touch -d', `touch -d 2020-01-01 ${QUEUE}/a.md`],
		['touch -r', `touch -r ${QUEUE}/b.md ${QUEUE}/a.md`],
		['tee -p', `echo x | tee -p ${QUEUE}/a.md`],
		['tee --append', `echo x | tee --append ${QUEUE}/a.md`],
		['uniq -f value counted', 'uniq -f 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq output operand to the queue', `uniq ${QUEUE}/a.md ${QUEUE}/b.md`],
		['uniq clustered -f value', 'uniq -cf 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq --skip-fields value', 'uniq --skip-fields 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq abbreviated --check-chars value', 'uniq --check 2 apps/web/docs/a.md apps/web/src/x'],
		['uniq after end of options', 'uniq -- apps/web/docs/a.md apps/web/src/x'],
		['uniq -o', `uniq -o apps/web/src/x ${QUEUE}/a.md`],
		['ln', `ln -s a ${QUEUE}/b.md`],
		['chmod', `chmod 600 ${QUEUE}/a.md`],
		['chown', `chown root ${QUEUE}/a.md`],
		['chgrp', `chgrp root ${QUEUE}/a.md`],
		['install', `install ${QUEUE}/a.md ${QUEUE}/b.md`],
		['rmdir', 'rmdir openspec/progress/old'],
		['unlink', `unlink ${QUEUE}/a.md`],
		['truncate', `truncate -s 0 ${QUEUE}/a.md`],
		['dd', `dd if=${QUEUE}/a.md of=${QUEUE}/b.md`],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
	const allowed = [
		['tee -a progress', 'tee -a openspec/progress/curation_x.md'],
		['tee to stdout only', 'echo x | tee'],
		['cp within the queue', `cp ${QUEUE}/a.md ${QUEUE}/b.md`],
		['cp from source into the queue', `cp apps/web/src/a.ts ${QUEUE}/a.md`],
		['mv -fv within the queue', `mv -fv ${QUEUE}/a.md ${QUEUE}/b.md`],
		['mkdir -p progress', 'mkdir -p openspec/progress/sub'],
		['mkdir -pv progress', 'mkdir -pv openspec/progress/sub'],
		['rm -f progress', 'rm -f openspec/progress/old.md'],
		['rm -rf progress', 'rm -rf openspec/progress/old'],
		['touch the queue', `touch ${QUEUE}/a.md`],
		['sort reader', 'sort apps/web/docs/a.md'],
		['sort with a separator and key', 'sort -t: -k2 apps/web/docs/a.md'],
		['uniq -c reader', 'uniq -c apps/web/docs/a.md'],
		['uniq -f value reader', 'uniq -f 1 apps/web/docs/a.md'],
		['uniq --skip-chars value reader', 'uniq --skip-chars=2 apps/web/docs/a.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

function pathWithout(excluded, extraTools = []) {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-path-'));
	const tools = ['bash', 'cat', 'dirname', 'grep', 'sed', 'tr', 'jq', ...extraTools].filter((tool) => !excluded.includes(tool));
	for (const tool of tools) {
		const located = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
		if (located) {
			symlinkSync(located, join(directory, tool));
		}
	}
	return directory;
}

test('verification and docs hooks fail closed without jq', () => {
	const directory = pathWithout(['jq']);
	try {
		for (const hook of ['block-verification.sh', 'block-unscoped-verification.sh', 'block-non-docs-writes.sh']) {
			const result = spawnSync(join(directory, 'bash'), [join(hooksDir, hook)], {
				input: JSON.stringify(bash('git status')),
				encoding: 'utf8',
				env: { PATH: directory, CLAUDE_PROJECT_DIR: hookSandbox },
			});
			assert.equal(result.status, BLOCK, `${hook}: missing jq`);
			assert.match(result.stderr, /jq/, `${hook}: names jq`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('write-fence hooks fail closed when the project root cannot be resolved', () => {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), 'hooks-no-root-')));
	const { CLAUDE_PROJECT_DIR, ...gitFreeEnvWithoutProjectDir } = gitFreeEnv();
	const envWithoutProjectDir = { ...gitFreeEnvWithoutProjectDir, GIT_CEILING_DIRECTORIES: dirname(directory) };
	try {
		for (const [hook, command] of [
			['block-non-docs-writes.sh', 'echo x > openspec/progress/report.md'],
			['block-non-progress-writes.sh', 'echo x > openspec/progress/revert_change.md'],
		]) {
			const { code, stderr } = runHook(hook, { ...bash(command), cwd: directory }, envWithoutProjectDir, directory);
			assert.equal(code, BLOCK, `${hook}: unresolved project root`);
			assert.match(stderr, /cannot resolve the project root/, `${hook}: names the unresolved project root`);
			assert.doesNotMatch(stderr, /null directory/, `${hook}: fails before changing directory`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('verification hooks fail closed when the shared library is missing', () => {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-lib-'));
	try {
		for (const hook of ['block-verification.sh', 'block-unscoped-verification.sh']) {
			copyFileSync(join(hooksDir, hook), join(directory, hook));
			const result = spawnSync('bash', [join(directory, hook)], {
				input: JSON.stringify(bash('git status')),
				encoding: 'utf8',
			});
			assert.equal(result.status, BLOCK, `${hook}: missing library`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('write hooks fail closed when the shared allow-list library is missing', () => {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-write-lib-'));
	try {
		for (const hook of ['block-non-docs-writes.sh', 'block-non-progress-writes.sh']) {
			copyFileSync(join(hooksDir, hook), join(directory, hook));
			const result = spawnSync('bash', [join(directory, hook)], {
				input: JSON.stringify(bash('echo x > openspec/progress/report.md')),
				encoding: 'utf8',
			});
			assert.equal(result.status, BLOCK, `${hook}: missing allow-list library`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('write-fence hooks fail closed when WRITE_FENCE_ROLE or ALLOWED_TARGET is empty', () => {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-write-config-'));
	const library = join(repoRoot, 'hooks', 'lib', 'write-allowlist.sh');
	const wrapperFor = (role, target) =>
		[
			'#!/bin/bash',
			`REPO_ROOT='${realpathSync(repoRoot)}'`,
			`source '${library}' || exit 2`,
			`WRITE_FENCE_ROLE='${role}'`,
			`ALLOWED_TARGET='${target}'`,
			"WRITABLE_SCOPE='writable roots'",
			"DENY_SCOPE='scope'",
			"DENY_GUIDANCE='guidance'",
			'run_write_allowlist_hook',
			'',
		].join('\n');
	const run = (role, target) => {
		const wrapper = join(directory, 'wrapper.sh');
		writeFileSync(wrapper, wrapperFor(role, target));
		return spawnSync('bash', [wrapper], {
			input: JSON.stringify(bash('echo x > openspec/progress/report.md')),
			encoding: 'utf8',
		});
	};
	try {
		const configured = run('curator', '^openspec/progress/[^[:space:]]+$');
		assert.equal(configured.status, ALLOW, 'a configured hook allows the payload');

		const emptyTarget = run('curator', '');
		assert.equal(emptyTarget.status, BLOCK, 'empty ALLOWED_TARGET exit');
		assert.match(
			emptyTarget.stderr,
			/Blocked: this write-fence hook is misconfigured: ALLOWED_TARGET is not set, so it cannot decide which writes to allow\./,
			'empty ALLOWED_TARGET message',
		);

		const emptyRole = run('', '^openspec/progress/[^[:space:]]+$');
		assert.equal(emptyRole.status, BLOCK, 'empty WRITE_FENCE_ROLE exit');
		assert.match(
			emptyRole.stderr,
			/Blocked: this write-fence hook is misconfigured: WRITE_FENCE_ROLE is not set, so it cannot decide which writes to allow\./,
			'empty WRITE_FENCE_ROLE message',
		);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('block-source-writes decisions are unchanged', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	assertExit('block-source-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect', stackRoot);
	assertExit('block-source-writes.sh', bash('sed -i s/a/b/ packages/shared/src/x.ts'), BLOCK, 'sed source', stackRoot);
	assertExit('block-source-writes.sh', bash('echo x > openspec/progress/report.md'), ALLOW, 'progress write', stackRoot);
	assertExit('block-source-writes.sh', bash('git status'), ALLOW, 'git status', stackRoot);
	assertExit('block-source-writes.sh', patch(patchHeader('apps/web/src/foo.ts')), BLOCK, 'patch source', stackRoot);
	assertExit('block-source-writes.sh', patch(patchHeader('openspec/progress/report.md')), ALLOW, 'patch progress', stackRoot);
});

test('block-source-writes blocks writes under the code roots the binding declares and only there', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }), { codeRoots: ['lib/'] });
	assertExit('block-source-writes.sh', bash('echo x > lib/x.ts'), BLOCK, 'redirect under a declared code root', stackRoot);
	assertExit('block-source-writes.sh', patch(patchHeader('lib/x.ts')), BLOCK, 'patch under a declared code root', stackRoot);
	assertExit('block-source-writes.sh', bash('echo x > apps/x.ts'), ALLOW, 'redirect outside the declared code roots', stackRoot);
});

test('block-leader-writes decisions are unchanged', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	assertExit('block-leader-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect', stackRoot);
	assertExit('block-leader-writes.sh', bash('mv apps/web/src/a.ts apps/web/src/b.ts'), BLOCK, 'mv source', stackRoot);
	assertExit('block-leader-writes.sh', bash('echo x > openspec/progress/report.md'), ALLOW, 'progress write', stackRoot);
	assertExit('block-leader-writes.sh', bash('git status'), ALLOW, 'git status', stackRoot);
});

test('allow-progress-cleanup decisions are unchanged', () => {
	const scoped = runHook('allow-progress-cleanup.sh', bash("find openspec/progress -name '*.md' -delete"));
	assert.equal(scoped.code, ALLOW, 'scoped cleanup exit');
	assert.match(scoped.stdout, /"permissionDecision":"allow"/, 'scoped cleanup emits allow');

	const sourceDelete = runHook('allow-progress-cleanup.sh', bash('rm apps/web/src/foo.ts'));
	assert.equal(sourceDelete.code, ALLOW, 'source delete exit');
	assert.equal(sourceDelete.stdout.trim(), '', 'source delete defers (no decision)');

	const traversal = runHook('allow-progress-cleanup.sh', bash('rm openspec/progress/../secret'));
	assert.equal(traversal.stdout.trim(), '', 'path traversal defers (no decision)');

	const nonDestructive = runHook('allow-progress-cleanup.sh', bash('git status'));
	assert.equal(nonDestructive.stdout.trim(), '', 'non-destructive defers (no decision)');
});

const REVERT_HOOK = 'block-non-progress-writes.sh';
const REVERT_REPORT = 'openspec/progress/revert_pr-rollback-assessment.md';

test('block-non-progress-writes allows only the revert report and the revert-planner read workflow', () => {
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	const allowed = [
		['report redirect', `echo x > ${REVERT_REPORT}`],
		['report append', `echo x >> ${REVERT_REPORT}`],
		['dot-slash report redirect', `echo x > ./${REVERT_REPORT}`],
		['absolute repo report redirect', `echo x > ${join(hookSandbox, REVERT_REPORT)}`],
		['report tee', `echo x | tee ${REVERT_REPORT}`],
		['report tee append', `echo x | tee -a ${REVERT_REPORT}`],
		['report heredoc', `cat > ${REVERT_REPORT} <<'EOF'\nrollback $(none)\nEOF`],
		['patch new report', patchBody(REVERT_REPORT)],
		['patch existing report', patch(updatePatch(REVERT_REPORT))],
		['dot-slash patch report', patchBody(`./${REVERT_REPORT}`)],
		['absolute patch report', patchBody(join(hookSandbox, REVERT_REPORT))],
		['apply_patch heredoc report', applyPatchHeredoc(updatePatch(REVERT_REPORT))],
		['rm report', `rm ${REVERT_REPORT}`],
		['changed migrations', 'git diff --name-only --diff-filter=AM abc1234...HEAD -- apps/backend/prisma/migrations'],
		['migrations at a sha', 'git ls-tree abc1234 apps/backend/prisma/migrations/'],
		['merge base', 'git merge-base origin/develop HEAD'],
		['schema at a sha', 'git show abc1234:apps/backend/prisma/schema.prisma'],
		['cat migrations', 'cat apps/backend/prisma/migrations/20260101000000_x/migration.sql'],
		['rg migrations', 'rg -n "DROP COLUMN" apps/backend/prisma/migrations'],
		['graph unpack', 'pnpm graph:unpack', stackRoot],
		['graphify explain', 'graphify explain WorkOrder'],
		['graphify path', 'graphify path "WorkOrder" "Asset"'],
		['pinned graphify install', "uv tool install 'graphifyy[sql,terraform]==0.9.62'", stackRoot],
		['stderr to dev null', 'cat apps/backend/prisma/schema.prisma 2>/dev/null'],
	];
	for (const [label, payloadOrCommand, cwd] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit(REVERT_HOOK, payload, ALLOW, label, cwd);
	}
});

test('block-non-progress-writes denies every path except the revert report and every unlisted command', () => {
	const blocked = [
		['implementer report', 'echo x > openspec/progress/impl_x_batch1.md'],
		['curation report', 'echo x > openspec/progress/curation_x.md'],
		['revert report with another extension', 'echo x > openspec/progress/revert_x.txt'],
		['revert report in a subdirectory', 'echo x > openspec/progress/revert_x/y.md'],
		['revert report with no change name', 'echo x > openspec/progress/revert_.md'],
		['progress tee of another report', 'tee openspec/progress/tests_x_batch1.md'],
		['patch another progress report', patchBody('openspec/progress/impl_x_batch1.md')],
		['patch revert report with another extension', patchBody('openspec/progress/revert_x.txt')],
		['learnings queue redirect', 'echo x > openspec/learnings/pending/FLUX-1.md'],
		['learnings queue patch', patchBody('openspec/learnings/pending/FLUX-1.md')],
		['migration sql redirect', 'echo x > apps/backend/prisma/migrations/20260101000000_x/migration.sql'],
		['migration sql patch', patch(updatePatch('apps/backend/prisma/migrations/20260101000000_x/migration.sql'))],
		['schema redirect', 'echo x >> apps/backend/prisma/schema.prisma'],
		['schema sed', 'sed -i s/a/b/ apps/backend/prisma/schema.prisma'],
		['rollback doc', 'echo x > docs/infrastructure/ROLLBACK.md'],
		['migrations skill', 'echo x > .agents/skills/backend-db-migrations/SKILL.md'],
		['roles mapping', 'tee harness/roles.yaml'],
		['harness hook', 'tee harness/hooks/block-non-progress-writes.sh'],
		['workflow', 'echo x > .github/workflows/ci.yml'],
		['source file', 'echo x > apps/backend/src/a.ts'],
		['patch source', patchBody('apps/backend/src/a.ts')],
		['parent segment from progress', 'echo x > openspec/progress/../learnings/pending/FLUX-1.md'],
		['parent segment inside the name', `echo x > openspec/progress/revert_x/../impl_x.md`],
		['glob in the report name', 'tee openspec/progress/revert_*.md'],
		['expansion in the report name', 'tee openspec/progress/revert_$X.md'],
		['git metadata under progress', 'tee openspec/progress/HEAD'],
		['git config', 'echo x > .git/config'],
		['git refs', 'echo x > .git/refs/heads/x'],
		['mkdir progress', 'mkdir openspec/progress'],
		['mkdir progress subdirectory', 'mkdir -p openspec/progress/sub'],
		['rm another progress report', 'rm openspec/progress/impl_x_batch1.md'],
		['rm recursive progress', 'rm -r openspec/progress'],
		['cp into source', `cp ${REVERT_REPORT} apps/backend/src/a.ts`],
		['mv report out', `mv ${REVERT_REPORT} openspec/progress/impl_x.md`],
		['touch another report', 'touch openspec/progress/curation_x.md'],
		['cd', 'cd apps/backend'],
		['cd chained with a read', 'cd apps/backend && cat package.json'],
		['node interpreter', 'node -e "1"'],
		['python interpreter', 'python3 -c "1"'],
		['bash interpreter', 'bash -c "echo x"'],
		['pnpm test', 'pnpm test'],
		['pnpm backend test', 'pnpm --filter backend test'],
		['pnpm ts-check', 'pnpm ts-check'],
		['pnpm harness build', 'pnpm harness:build'],
		['unknown command', 'curl https://example.com'],
		['unpinned graphify install', 'uv tool install graphifyy'],
		['git commit', 'git commit -m x'],
		['git checkout', 'git checkout develop'],
		['command substitution write', `echo $(echo x) > ${REVERT_REPORT}`],
	];
	for (const [label, payloadOrCommand] of blocked) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit(REVERT_HOOK, payload, BLOCK, label);
	}
});

test('block-non-progress-writes denies a symlink under progress that resolves outside the report', () => {
	const directory = mkdtempSync(join(tmpdir(), 'hooks-revert-'));
	const linkName = `revert_symlink_${process.pid}.md`;
	const progressDirectory = join(hookSandbox, 'openspec', 'progress');
	const createdProgressDirectory = !existsSync(progressDirectory);
	const linkPath = join(progressDirectory, linkName);
	try {
		mkdirSync(progressDirectory, { recursive: true });
		symlinkSync(join(directory, 'outside.md'), linkPath);
		assertExit(REVERT_HOOK, bash(`echo x > openspec/progress/${linkName}`), BLOCK, 'redirect through a symlink');
		assertExit(REVERT_HOOK, patchBody(`openspec/progress/${linkName}`), BLOCK, 'patch through a symlink');
	} finally {
		rmSync(linkPath, { force: true });
		if (createdProgressDirectory) rmSync(progressDirectory, { recursive: true, force: true });
		rmSync(directory, { recursive: true, force: true });
	}
});

function runDispatch(agentType, payload, cwd = hookSandbox) {
	const result = spawnSync('bash', [join(hooksDir, 'codex-dispatch.sh')], {
		input: JSON.stringify({ agent_type: agentType, ...payload }),
		encoding: 'utf8',
		cwd,
		env: { ...process.env, CLAUDE_PROJECT_DIR: hookSandbox },
	});
	return { code: result.status, stderr: result.stderr };
}

test('codex-dispatch revert-planner arm allows its report and blocks source writes, the queue and verification', () => {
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
		['learnings queue redirect', bash('echo x > openspec/learnings/pending/FLUX-1.md')],
		['learnings queue patch', patchBody('openspec/learnings/pending/FLUX-1.md')],
		['other progress report', bash('echo x > openspec/progress/impl_x_batch1.md')],
		['backend test', bash('pnpm --filter backend test')],
		['ts-check', bash('pnpm ts-check')],
	];
	for (const [label, payload] of blocked) {
		const { code, stderr } = runDispatch('revert-planner', payload);
		assert.equal(code, BLOCK, `revert-planner: ${label}`);
		assert.match(stderr, /^Blocked:/, `revert-planner: ${label} is denied by a hook, not by a crash`);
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
const guardRepo = join(guardHome, 'code', 'zz-app');
const guardBackend = join(guardRepo, 'apps', 'backend');
mkdirSync(guardBackend, { recursive: true });
mkdirSync(join(guardRepo, 'openspec', 'progress'), { recursive: true });
spawnSync('git', ['init', '--quiet', guardRepo], { encoding: 'utf8' });
writeStackBinding(guardRepo);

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
	return runHook(GUARD_HOOK, guardPayload(command, cwd), guardEnv(extra), hookSandbox);
}

function decisionOf(result) {
	assert.equal(result.code, ALLOW, 'guard exits 0 on a Claude decision');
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
	['recursive-delete-dangerous', 'find openspec/progress -exec rm -rf ~ {} + -delete', guardRepo],
	['recursive-delete-dangerous', 'find . -name x -exec rm -rf {} ;', guardRepo],
	['recursive-delete-dangerous', 'find . -name x -exec rm -rf {} \\;', guardRepo],
	['recursive-delete-dangerous', "find . -name x -exec rm -rf {} ';' -print", guardRepo],
	['recursive-delete-dangerous', "find . -exec echo {} ';' -exec rm -rf ~ ';'", guardRepo],
	['recursive-delete-dangerous', 'find . -exec echo {} \\; -exec rm -rf ~ \\;', guardRepo],
	['recursive-delete-dangerous', 'find . -exec echo {} + -exec rm -rf ~ +', guardRepo],
	['sql-drop', 'psql -c "DROP TABLE t"', guardRepo],
	['sql-drop', 'dropdb zz_dev', guardRepo],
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
		'rm -rf openspec/progress/*',
		'rm -rf node_modules',
		"find openspec/progress -name '*.md' -delete",
		"find openspec/progress -name '*.md' -exec rm -f {} +",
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
		'rm -rf openspec/progress/x',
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

const MENTIONED_AS_GUARDED = new Set(['git reset --hard', 'git clean -f']);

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
	if (/^roles\/[^/]+\.md$/.test(relativePath)) return true;
	const skill = relativePath.match(/^skills\/([^/]+)\/SKILL\.md$/);
	return skill !== null && PROCESS_SKILLS.includes(skill[1]);
}

function prescribedText(relativePath, text) {
	if (!rendersProjectTokens(relativePath)) return text;
	const binding = loadRepositoryBinding();
	return renderProjectTokens(renderProjectBlocks(text, binding, PROJECT_BLOCK_RENDERERS, relativePath), binding, relativePath);
}

function prescribedCommands() {
	const files = [
		...markdownFiles(join(repoRoot, 'roles')),
		...markdownFiles(join(repoRoot, 'modes')),
		...markdownFiles(join(repoRoot, 'skills')),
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
	assert.deepEqual(commandSpans(prescribedText('roles/leader.md', text)), [`git log --grep ${prefix}1`]);
	assert.deepEqual(commandSpans(prescribedText('skills/deliver-pr/SKILL.md', text)), [`git log --grep ${prefix}1`]);
	assert.deepEqual(commandSpans(prescribedText('skills/create-pr/SKILL.md', text)), [`git log --grep ${prefix}1`]);
	assert.deepEqual(commandSpans(prescribedText('skills/backend-testing/SKILL.md', text)), ['git log --grep {{project:tracker.issue_prefix}}1']);
	assert.deepEqual(commandSpans(prescribedText('.claude/routines/nightly-repair.md', text)), ['git log --grep {{project:tracker.issue_prefix}}1']);
});

test('danger-guard stays silent on every command the roles, skills and routines prescribe', () => {
	const commands = prescribedCommands();
	assert.ok(commands.length > 50, `extracted ${commands.length} prescribed commands`);
	const excluded = new Set();
	const judged = new Set();
	for (const { file, span, command } of commands) {
		if (MENTIONED_AS_GUARDED.has(span)) {
			excluded.add(span);
			continue;
		}
		if (judged.has(command)) {
			continue;
		}
		judged.add(command);
		const result = runGuard(command, repoRoot);
		assert.equal(result.code, ALLOW, `${file}: \`${span}\` exit 0`);
		assert.equal(result.stdout, '', `${file}: \`${span}\` flagged by the guard: ${result.stdout}`);
		assert.equal(result.stderr, '', `${file}: \`${span}\` flagged by the guard: ${result.stderr}`);
	}
	assert.ok(excluded.size > 0, 'the exclusion set is still exercised');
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
	['earlier cd in the same command', 'cd .. && rm -rf zz-app'],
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

test('danger-guard fails open on malformed stdin', () => {
	const result = spawnSync('bash', [join(hooksDir, GUARD_HOOK)], {
		input: 'not json',
		encoding: 'utf8',
		env: guardEnv({}),
	});
	assert.equal(result.status, ALLOW, 'malformed stdin exit');
	assert.equal(result.stdout, '', 'malformed stdin stdout');
	assert.equal(result.stderr, '', 'malformed stdin stderr');
});

test('danger-guard lets a command through and names the ignored binding rules on stderr when the binding has no guard section', () => {
	const root = realpathSync(mkdtempSync(join(guardTmp, 'no-guard-section-')));
	const binding = parseYaml(readFileSync(join(repoRoot, 'harness', 'project.yaml'), 'utf8'));
	delete binding.guard;
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));

	const result = runHook(GUARD_HOOK, guardPayload('git status', root), guardEnv({ CLAUDE_PROJECT_DIR: root, GIT_CEILING_DIRECTORIES: guardTmp }), root);

	assert.equal(result.code, ALLOW, result.stderr);
	assert.equal(result.stdout, '');
	assert.ok(
		result.stderr.startsWith(`danger-guard: guard.rules of ${root}/harness/project.yaml ignored:`),
		`stderr does not start with the ignored-rules notice: ${result.stderr}`,
	);
	assert.equal(result.stderr.trimEnd().split('\n').length, 1, result.stderr);
});

test('danger-guard fails open when node is missing from PATH', () => {
	const result = spawnSync('/bin/bash', [join(hooksDir, GUARD_HOOK)], {
		input: JSON.stringify(guardPayload('git reset --hard', guardRepo)),
		encoding: 'utf8',
		env: guardEnv({ PATH: '/nonexistent' }),
	});
	assert.equal(result.status, ALLOW, 'missing node exit');
	assert.equal(result.stdout, '', 'missing node stdout');
	assert.equal(result.stderr, '', 'missing node stderr');
});

const CLEANUP_HOOK = 'allow-progress-cleanup.sh';
const REVIEW_PANEL_TYPES = ['reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests', 'finding-verifier'];
const GUARD_AGENT_TYPES = ['leader', 'implementer', 'test-writer', 'reviewer', 'explore', 'curator', 'revert-planner', ...REVIEW_PANEL_TYPES];
const PROGRESS_COMPOUND = 'rm -rf openspec/progress/x && git reset --hard';
const GUARD_DENY_REASON = /^git-reset-hard: irreversible; ask the person in chat/;

function cleanupDecision(command) {
	const result = runHook(CLEANUP_HOOK, bash(command));
	assert.equal(result.code, ALLOW, `${command}: exit 0`);
	return result.stdout.trim();
}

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
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	for (const agentType of REVIEW_PANEL_TYPES) {
		const sourceWrite = runDispatch(agentType, bash('echo x > apps/backend/src/a.ts'), stackRoot);
		assert.equal(sourceWrite.code, BLOCK, `${agentType}: source write`);
		assert.match(sourceWrite.stderr, /^Blocked:/, `${agentType}: source write is denied by a hook`);
		const verification = runDispatch(agentType, bash('pnpm test'));
		assert.equal(verification.code, BLOCK, `${agentType}: pnpm test`);
		assert.match(verification.stderr, /^Blocked:/, `${agentType}: pnpm test is denied by a hook`);
		assert.equal(runDispatch(agentType, bash('echo x > openspec/progress/review_x.md')).code, ALLOW, `${agentType}: progress write`);
	}
});

test('codex-dispatch gives an unknown agent type the leader policy', () => {
	assert.equal(runDispatch('reviewer-unknown', bash('pnpm test')).code, ALLOW, 'leader policy runs verification');
	const stackRoot = writeStackBinding(approvalProject({ git: true }));
	assert.equal(runDispatch('reviewer-unknown', bash('echo x > apps/backend/src/a.ts'), stackRoot).code, BLOCK, 'leader policy blocks source writes');
	assert.equal(runDispatch('reviewer-unknown', bash('git reset --hard')).code, BLOCK, 'guard still applies');
});

const CONSOLIDATE_COMMANDS = [
	'node scripts/harness/review-consolidate.mjs merge --change x',
	'node scripts/harness/review-consolidate.mjs finalize --change x',
];

test('the leader claude hooks allow the review-consolidate merge and finalize commands', () => {
	for (const command of CONSOLIDATE_COMMANDS) {
		assertExit('block-leader-writes.sh', bash(command), ALLOW, `block-leader-writes: ${command}`);
		const guard = runGuard(command, repoRoot);
		assert.equal(guard.code, ALLOW, `danger-guard: ${command}: exit 0`);
		assert.equal(guard.stdout.trim(), '', `danger-guard: ${command}: no decision`);
		assert.equal(cleanupDecision(command), '', `allow-progress-cleanup: ${command}: defers`);
	}
});

test('codex-dispatch gives the leader the review-consolidate merge and finalize commands', () => {
	for (const command of CONSOLIDATE_COMMANDS) {
		assert.equal(runDispatch('leader', bash(command)).code, ALLOW, `leader: ${command}`);
		assert.equal(runDispatch(undefined, bash(command)).code, ALLOW, `no agent_type: ${command}`);
	}
});

test('allow-progress-cleanup stays silent on a compound with a non-cleanup statement and allows the pure cleanup', () => {
	assert.equal(cleanupDecision(PROGRESS_COMPOUND), '', 'compound defers');
	assert.match(cleanupDecision('rm -rf openspec/progress/x'), /"permissionDecision":"allow"/, 'pure cleanup allows');
});

test('allow-progress-cleanup stays silent when an operand or action reaches outside the progress folder', () => {
	const silent = [
		'rm -rf openspec/progress/x ~',
		'rm -rf openspec/progress/x /',
		'find openspec/progress . -delete',
		'rm -rf openspec/progress/$X',
		'find openspec/progress -exec rm -rf ~ {} + -delete',
		'find openspec/progress -fprint /tmp/out -delete',
	];
	for (const command of silent) {
		assert.equal(cleanupDecision(command), '', `${command}: defers`);
	}
});

test('allow-progress-cleanup still allows scoped find and multi-operand rm inside the progress folder', () => {
	const allowed = ["find openspec/progress -name '*.md' -delete", 'rm -rf openspec/progress/a.md openspec/progress/b_round*.md'];
	for (const command of allowed) {
		assert.match(cleanupDecision(command), /"permissionDecision":"allow"/, `${command}: allows`);
	}
});

test('allow-progress-cleanup stays silent on the stricter shapes: a redirect suffix, a quoted operand and a dollar option', () => {
	const silent = [
		'rm -rf openspec/progress/x 2>/dev/null',
		'rm -rf "openspec/progress/x"',
		"rm -rf 'openspec/progress/x'",
		'rm -r$X openspec/progress/x',
	];
	for (const command of silent) {
		assert.equal(cleanupDecision(command), '', `${command}: defers`);
	}
});

test('codex-dispatch ends an out-of-folder cleanup operand in the guard deny', () => {
	const dangerous = ['rm -rf openspec/progress/x ~', 'find openspec/progress -exec rm -rf ~ {} + -delete'];
	for (const command of dangerous) {
		const { code, stderr } = runDispatch('leader', bash(command));
		assert.equal(code, BLOCK, `${command}: exit 2`);
		assert.match(stderr, /^recursive-delete-dangerous:/, `${command}: guard reason`);
	}
	assert.equal(runDispatch('leader', bash('rm -rf openspec/progress/x')).code, ALLOW, 'pure cleanup passes dispatch');
});

test('generated claude settings list danger-guard before allow-progress-cleanup', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));
	const commands = settings.hooks.PreToolUse[0].hooks.map((hook) => hook.command);
	assert.deepEqual(commands, ['$CLAUDE_PROJECT_DIR/.agent-factory/hooks/danger-guard.sh', '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/allow-progress-cleanup.sh']);
});

test('the claude build throws when global_hooks names a hook with no script', () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'global-hooks-')));
	try {
		copyHarnessCore(root);
		const rolesPath = join(root, 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		assert.ok(roles.includes('global_hooks: [danger-guard]'), 'fixture roles declares the guard');
		assert.doesNotThrow(() => buildClaudeManifest(root, undefined, root), 'the real global hook builds');
		writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]', 'global_hooks: [no-such-hook]'));
		assert.throws(() => buildClaudeManifest(root, undefined, root), /global hook "no-such-hook"/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('allow-progress-cleanup stays silent on a progress .git path the guard flags and still allows a report file', () => {
	assert.equal(cleanupDecision('rm -rf openspec/progress/.git'), '', 'rm of .git defers');
	assert.equal(cleanupDecision('find openspec/progress/.git -delete'), '', 'find of .git defers');
	assert.match(cleanupDecision('rm -rf openspec/progress/x.md'), /"permissionDecision":"allow"/, 'report file allows');
});

test('the build throws when global_hooks names a hook the codex dispatch does not run', () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'global-hooks-codex-')));
	try {
		copyHarnessCore(root);
		const dispatchPath = join(root, 'hooks', 'codex-dispatch.sh');
		const dispatch = readFileSync(dispatchPath, 'utf8');
		const guardLine = 'HARNESS_PROVIDER=codex run_hook danger-guard.sh\n';
		assert.ok(dispatch.includes(guardLine), 'fixture dispatch wires the guard');
		assert.doesNotThrow(() => buildManifest(root, root), 'the wired global hook builds');
		writeFileSync(dispatchPath, dispatch.replace(guardLine, ''));
		assert.throws(
			() => buildManifest(root, root),
			(error) => /danger-guard/.test(error.message) && /codex-dispatch/.test(error.message),
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the danger-guard shim is executable', () => {
	assert.notEqual(statSync(join(hooksDir, GUARD_HOOK)).mode & 0o111, 0);
});

const APPROVAL_HOOK = 'record-approval-wait.sh';
const ASK_KEYS = ['event', 'id', 'session', 'command', 'rule', 'at'];
const DONE_KEYS = ['event', 'id', 'session', 'command', 'at'];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ASKED_AT = new Date('2026-11-01T10:00:00.000Z');
const DONE_AT = new Date('2026-11-01T10:10:00.000Z');
const approvalTmp = realpathSync(mkdtempSync(join(tmpdir(), 'approval-log-')));

after(() => {
	rmSync(approvalTmp, { recursive: true, force: true });
});

function approvalProject({ progress = true, git = false } = {}) {
	const root = mkdtempSync(join(approvalTmp, 'project-'));
	if (progress) mkdirSync(join(root, 'openspec', 'progress'), { recursive: true });
	if (git) asOwnWorkTree(root);
	return root;
}

function approvalFile(root) {
	return join(root, 'openspec', 'progress', 'approvals.md');
}

function approvalRecords(root) {
	const file = approvalFile(root);
	if (!existsSync(file)) return [];
	return readFileSync(file, 'utf8')
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => JSON.parse(line));
}

function askLine({ id = 'toolu_1', session = 'session-1', command = 'git reset --hard', rule = 'git-reset-hard', at = ASKED_AT } = {}) {
	return `${JSON.stringify({ event: 'ask', id, session, command, rule, at: at.toISOString() })}\n`;
}

function doneLine({ id = 'toolu_1', session = 'session-1', command = 'git reset --hard', at = DONE_AT } = {}) {
	return `${JSON.stringify({ event: 'done', id, session, command, at: at.toISOString() })}\n`;
}

function toolPayload(command, { id = 'toolu_1', session = 'session-1', cwd = guardRepo } = {}) {
	return {
		...(id === null ? {} : { tool_use_id: id }),
		...(session === null ? {} : { session_id: session }),
		tool_input: { command },
		cwd,
	};
}

function runRecordedGuard(command, root, extra = {}, payloadOptions = {}) {
	return runHook(GUARD_HOOK, toolPayload(command, { cwd: root, ...payloadOptions }), guardEnv({ CLAUDE_PROJECT_DIR: root, ...extra }));
}

function assertAskRecord(record, { id, session, command, rule }, before, label) {
	assert.deepEqual(Object.keys(record), ASK_KEYS, `${label}: ask record keys`);
	assert.deepEqual(
		{ event: record.event, id: record.id, session: record.session, command: record.command, rule: record.rule },
		{ event: 'ask', id, session, command, rule },
		`${label}: ask record`,
	);
	assert.match(record.at, ISO_UTC, `${label}: ask time is ISO-8601 UTC`);
	assert.ok(Date.parse(record.at) >= before - 1000 && Date.parse(record.at) <= Date.now() + 1000, `${label}: ask time is now`);
}

const ATTENDED_CLAUDE_SESSIONS = [
	['not remote', {}],
	['attended remote', { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_SESSION_ATTENDED: '1' }],
];

test('danger-guard appends one ask record to the approvals log when an attended Claude session is asked', () => {
	for (const [session, extra] of ATTENDED_CLAUDE_SESSIONS) {
		const root = approvalProject();
		const before = Date.now();

		const decision = decisionOf(runRecordedGuard('git reset --hard', root, extra, { id: 'toolu_guard', session: 'session-guard' }));

		assert.equal(decision.permissionDecision, 'ask', `${session}: decision`);
		const records = approvalRecords(root);
		assert.equal(records.length, 1, `${session}: one ask record`);
		assertAskRecord(
			records[0],
			{ id: 'toolu_guard', session: 'session-guard', command: 'git reset --hard', rule: 'git-reset-hard' },
			before,
			session,
		);
	}
});

test('danger-guard appends a second ask record after the first one', () => {
	const root = approvalProject();

	decisionOf(runRecordedGuard('git reset --hard', root, {}, { id: 'toolu_a' }));
	decisionOf(runRecordedGuard('git clean -fd', root, {}, { id: 'toolu_b' }));

	assert.deepEqual(
		approvalRecords(root).map((record) => [record.event, record.id, record.rule]),
		[
			['ask', 'toolu_a', 'git-reset-hard'],
			['ask', 'toolu_b', 'git-clean'],
		],
	);
});

test('danger-guard records the ask with a null id and session when the payload carries neither', () => {
	const root = approvalProject();
	const before = Date.now();

	decisionOf(runRecordedGuard('git push -f', root, {}, { id: null, session: null }));

	const records = approvalRecords(root);
	assert.equal(records.length, 1);
	assertAskRecord(records[0], { id: null, session: null, command: 'git push -f', rule: 'git-push-force' }, before, 'no id');
});

test('danger-guard appends an ask record and still exits 2 when the codex provider asks the person', () => {
	const root = approvalProject();
	const before = Date.now();

	const result = runRecordedGuard('git branch -D old', root, { HARNESS_PROVIDER: 'codex' }, { id: 'toolu_codex' });

	assert.equal(result.code, BLOCK);
	assert.match(result.stderr, /^git-branch-force-delete: irreversible; ask the person in chat/);
	const records = approvalRecords(root);
	assert.equal(records.length, 1);
	assertAskRecord(
		records[0],
		{ id: 'toolu_codex', session: 'session-1', command: 'git branch -D old', rule: 'git-branch-force-delete' },
		before,
		'codex',
	);
});

test('danger-guard records nothing when an unattended session is denied', () => {
	const root = approvalProject();

	const decision = decisionOf(runRecordedGuard('git reset --hard', root, { CLAUDE_CODE_REMOTE: 'true' }));

	assert.equal(decision.permissionDecision, 'deny');
	assert.equal(existsSync(approvalFile(root)), false);
});

test('danger-guard records nothing for a deny-always rule on either provider', () => {
	for (const [label, extra] of [
		['claude attended', {}],
		['codex', { HARNESS_PROVIDER: 'codex' }],
	]) {
		for (const command of ['rm -rf "$W"', 'cd apps/mobile && npm test > out.log']) {
			const root = approvalProject();

			const result = runRecordedGuard(command, root, extra);

			if (label === 'codex') assert.equal(result.code, BLOCK, `${label}: ${command}: exit 2`);
			else assert.equal(decisionOf(result).permissionDecision, 'deny', `${label}: ${command}: deny`);
			assert.equal(existsSync(approvalFile(root)), false, `${label}: ${command}: no record`);
		}
	}
});

test('danger-guard records nothing for a command it lets through', () => {
	const root = approvalProject();

	const result = runRecordedGuard('git status', root);

	assert.equal(result.code, ALLOW);
	assert.equal(result.stdout, '');
	assert.equal(existsSync(approvalFile(root)), false);
});

test('danger-guard writes nothing, creates no directory and keeps its decision when the project has no openspec/progress', () => {
	const root = approvalProject({ progress: false });

	const decision = decisionOf(runRecordedGuard('git reset --hard', root));
	const codex = runRecordedGuard('git reset --hard', root, { HARNESS_PROVIDER: 'codex' });

	assert.equal(decision.permissionDecision, 'ask');
	assert.equal(codex.code, BLOCK);
	assert.match(codex.stderr, /^git-reset-hard: irreversible; ask the person in chat/);
	assert.deepEqual(readdirSync(root), []);
});

test('danger-guard keeps its decision and exit code when the approvals log cannot be written', () => {
	const root = approvalProject();
	mkdirSync(approvalFile(root));

	const decision = decisionOf(runRecordedGuard('git reset --hard', root));
	const codex = runRecordedGuard('git reset --hard', root, { HARNESS_PROVIDER: 'codex' });

	assert.equal(decision.permissionDecision, 'ask');
	assert.ok(decision.permissionDecisionReason.startsWith('git-reset-hard:'));
	assert.equal(codex.code, BLOCK);
	assert.match(codex.stderr, /^git-reset-hard: irreversible; ask the person in chat/);
});

test('danger-guard records the ask in the repository of the payload cwd when CLAUDE_PROJECT_DIR is unset', () => {
	const root = approvalProject({ git: true });
	const subdirectory = join(root, 'apps', 'web');
	mkdirSync(subdirectory, { recursive: true });

	const decision = decisionOf(runHook(GUARD_HOOK, toolPayload('git clean -fd', { cwd: subdirectory }), guardEnvWithoutProjectDir({})));

	assert.equal(decision.permissionDecision, 'ask');
	assert.deepEqual(
		approvalRecords(root).map((record) => [record.event, record.rule, record.command]),
		[['ask', 'git-clean', 'git clean -fd']],
	);
});

function runApprovalHook(payload, root, extra = {}) {
	if (root === null) return runHook(APPROVAL_HOOK, payload, guardEnvWithoutProjectDir(extra));
	return runHook(APPROVAL_HOOK, { ...payload, cwd: root }, guardEnv({ CLAUDE_PROJECT_DIR: root, ...extra }));
}

function assertSilentExit(result, label) {
	assert.equal(result.code, ALLOW, `${label}: exit 0`);
	assert.equal(result.stdout, '', `${label}: no stdout`);
	assert.equal(result.stderr, '', `${label}: no stderr`);
}

test('record-approval-wait appends a done paired with its ask by tool_use_id', () => {
	const root = approvalProject();
	writeFileSync(approvalFile(root), askLine({ id: 'toolu_9', session: 'session-9', command: 'git clean -fd', rule: 'git-clean' }));
	const before = Date.now();

	const result = runApprovalHook(toolPayload('git clean -fd', { id: 'toolu_9', session: 'session-9' }), root);

	assertSilentExit(result, 'paired by id');
	const records = approvalRecords(root);
	assert.equal(records.length, 2);
	assert.deepEqual(Object.keys(records[1]), DONE_KEYS);
	assert.deepEqual(
		{ event: records[1].event, id: records[1].id, session: records[1].session, command: records[1].command },
		{ event: 'done', id: 'toolu_9', session: 'session-9', command: 'git clean -fd' },
	);
	assert.match(records[1].at, ISO_UTC);
	assert.ok(Date.parse(records[1].at) >= before - 1000);
});

test('record-approval-wait pairs a done with its ask by session and command when the payload has no tool_use_id', () => {
	const root = approvalProject();
	writeFileSync(approvalFile(root), askLine({ id: null, session: 'session-7', command: 'git push -f', rule: 'git-push-force' }));

	const result = runApprovalHook(toolPayload('git push -f', { id: null, session: 'session-7' }), root);

	assertSilentExit(result, 'paired by session');
	assert.deepEqual(
		approvalRecords(root).map((record) => [record.event, record.id, record.session, record.command]),
		[
			['ask', null, 'session-7', 'git push -f'],
			['done', null, 'session-7', 'git push -f'],
		],
	);
});

test('record-approval-wait writes nothing when no ask matches or the ask already has its done', () => {
	const unmatched = askLine({ id: 'toolu_other' });
	const paired = `${askLine({ id: 'toolu_1' })}${doneLine({ id: 'toolu_1' })}`;
	for (const [label, content, payload] of [
		['other id', unmatched, toolPayload('git reset --hard', { id: 'toolu_1' })],
		['other session', askLine({ id: null, session: 'session-a' }), toolPayload('git reset --hard', { id: null, session: 'session-b' })],
		['other command', askLine({ id: null }), toolPayload('git reset --hard origin/develop', { id: null })],
		['already paired', paired, toolPayload('git reset --hard', { id: 'toolu_1' })],
	]) {
		const root = approvalProject();
		writeFileSync(approvalFile(root), content);

		const result = runApprovalHook(payload, root);

		assertSilentExit(result, label);
		assert.equal(readFileSync(approvalFile(root), 'utf8'), content, `${label}: log unchanged`);
	}
});

test('record-approval-wait creates no file when the project has no approvals log', () => {
	for (const progress of [true, false]) {
		const root = approvalProject({ progress });

		assertSilentExit(runApprovalHook(toolPayload('git reset --hard'), root), `progress ${progress}`);
		assert.equal(existsSync(approvalFile(root)), false, `progress ${progress}: no log`);
	}
});

test('record-approval-wait finds the log in the repository of the payload cwd when CLAUDE_PROJECT_DIR is unset', () => {
	const root = approvalProject({ git: true });
	const subdirectory = join(root, 'apps', 'backend');
	mkdirSync(subdirectory, { recursive: true });
	writeFileSync(approvalFile(root), askLine({ id: 'toolu_cwd' }));

	assertSilentExit(runApprovalHook(toolPayload('git reset --hard', { id: 'toolu_cwd', cwd: subdirectory }), null), 'cwd fallback');
	assert.deepEqual(
		approvalRecords(root).map((record) => [record.event, record.id]),
		[
			['ask', 'toolu_cwd'],
			['done', 'toolu_cwd'],
		],
	);
});

test('record-approval-wait exits 0 silently on garbage stdin and when node is missing', () => {
	const root = approvalProject();
	writeFileSync(approvalFile(root), askLine());
	const garbage = spawnSync('bash', [join(hooksDir, APPROVAL_HOOK)], {
		input: 'not json',
		encoding: 'utf8',
		env: guardEnv({ CLAUDE_PROJECT_DIR: root }),
	});
	const noNode = spawnSync('/bin/bash', [join(hooksDir, APPROVAL_HOOK)], {
		input: JSON.stringify(toolPayload('git reset --hard')),
		encoding: 'utf8',
		env: guardEnv({ CLAUDE_PROJECT_DIR: root, PATH: '/nonexistent' }),
	});

	for (const [label, result] of [
		['garbage stdin', garbage],
		['missing node', noNode],
	]) {
		assert.equal(result.status, ALLOW, `${label}: exit 0`);
		assert.equal(result.stdout, '', `${label}: no stdout`);
		assert.equal(result.stderr, '', `${label}: no stderr`);
	}
});

function runApprovalShimWithNodeStub(
	env,
	{ hook = APPROVAL_HOOK, payload = toolPayload('git reset --hard', { cwd: hookSandbox }), cwd = hookSandbox, extraTools = [] } = {},
) {
	const directory = pathWithout([], extraTools);
	const marker = join(directory, 'node-started');
	writeFileSync(join(directory, 'node'), `#!/bin/sh\nprintf started > '${marker}'\nexit 0\n`);
	chmodSync(join(directory, 'node'), 0o755);
	try {
		const result = spawnSync(join(directory, 'bash'), [join(hooksDir, hook)], {
			input: JSON.stringify(payload),
			encoding: 'utf8',
			cwd,
			env: { PATH: directory, HOME: guardHome, ...env },
		});
		return { code: result.status, stdout: result.stdout, stderr: result.stderr, nodeStarted: existsSync(marker) };
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

test('record-approval-wait exits before starting node when CLAUDE_PROJECT_DIR has no approvals log', () => {
	for (const progress of [true, false]) {
		const root = approvalProject({ progress });

		const result = runApprovalShimWithNodeStub({ CLAUDE_PROJECT_DIR: root });

		assertSilentExit(result, `progress ${progress}`);
		assert.equal(result.nodeStarted, false, `progress ${progress}: node is not started`);
	}
});

test('record-approval-wait starts node when CLAUDE_PROJECT_DIR has an approvals log or is unset', () => {
	const root = approvalProject();
	writeFileSync(approvalFile(root), askLine());

	const withLog = runApprovalShimWithNodeStub({ CLAUDE_PROJECT_DIR: root });
	const unset = runApprovalShimWithNodeStub({});

	assertSilentExit(withLog, 'log present');
	assert.equal(withLog.nodeStarted, true, 'log present: node is started');
	assertSilentExit(unset, 'CLAUDE_PROJECT_DIR unset');
	assert.equal(unset.nodeStarted, true, 'CLAUDE_PROJECT_DIR unset: node is started');
});

function runApprovalShimInRepositorySubdirectory({
	repositoryHoldsLog,
	hook = APPROVAL_HOOK,
	writeLog = (root) => writeFileSync(approvalFile(root), askLine()),
	payloadAt = (cwd) => toolPayload('git reset --hard', { cwd }),
}) {
	const repository = approvalProject({ git: true });
	if (repositoryHoldsLog) writeLog(repository);
	const subdirectory = join(repository, 'zz', 'nested');
	mkdirSync(subdirectory, { recursive: true });
	const withoutLog = approvalProject();
	return runApprovalShimWithNodeStub(
		{ CLAUDE_PROJECT_DIR: withoutLog, GIT_CEILING_DIRECTORIES: approvalTmp },
		{ hook, cwd: subdirectory, extraTools: ['git'], payload: payloadAt(subdirectory) },
	);
}

test('record-approval-wait starts node when CLAUDE_PROJECT_DIR has no approvals log and the git top level of its working directory holds one', () => {
	const result = runApprovalShimInRepositorySubdirectory({ repositoryHoldsLog: true });

	assertSilentExit(result, 'log at the git top level');
	assert.equal(result.nodeStarted, true, 'log at the git top level: node is started');
});

test('record-approval-wait exits before starting node when neither CLAUDE_PROJECT_DIR nor the git top level of its working directory holds an approvals log', () => {
	const result = runApprovalShimInRepositorySubdirectory({ repositoryHoldsLog: false });

	assertSilentExit(result, 'no log anywhere');
	assert.equal(result.nodeStarted, false, 'no log anywhere: node is not started');
});

test('codex-dispatch records its ask in the disposable project and never in the real repository approvals log', () => {
	const command = `git branch -D hooks-test-${randomUUID().slice(0, 8)}`;
	const realLog = approvalFile(repoRoot);

	const { code, stderr } = runDispatch('leader', bash(command));

	assert.equal(code, BLOCK, 'the guard asks the person');
	assert.match(stderr, /^git-branch-force-delete: irreversible; ask the person in chat/);
	assert.deepEqual(
		approvalRecords(hookSandbox)
			.filter((record) => record.command === command)
			.map((record) => [record.event, record.rule]),
		[['ask', 'git-branch-force-delete']],
		'the ask lands in the disposable project',
	);
	let realLogAfter = '';
	try {
		realLogAfter = readFileSync(realLog, 'utf8');
	} catch (error) {
		if (error.code !== 'ENOENT') throw error;
	}
	assert.equal(realLogAfter.includes(command), false, 'the real approvals log has no record of the dispatch ask');
});

function realApprovalLogText() {
	try {
		return readFileSync(approvalFile(repoRoot), 'utf8');
	} catch (error) {
		if (error.code !== 'ENOENT') throw error;
		return '';
	}
}

function uniqueAskCommand() {
	return `git branch -D hooks-test-${randomUUID().slice(0, 8)}`;
}

function sandboxAsks(command) {
	return approvalRecords(hookSandbox)
		.filter((record) => record.command === command)
		.map((record) => [record.event, record.rule]);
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

function assertAskedInSandboxOnly(command, label) {
	assert.deepEqual(sandboxAsks(command), [['ask', 'git-branch-force-delete']], `${label}: the ask lands in the disposable project`);
	assert.equal(realApprovalLogText().includes(command), false, `${label}: the real approvals log has no record of the ask`);
}

test('assertExit and a bare runHook of the danger-guard record their ask in the disposable project and never in the real repository approvals log', () => {
	inAttendedClaudeSession(() => {
		const viaAssertExit = uniqueAskCommand();
		const viaRunHook = uniqueAskCommand();

		assertExit(GUARD_HOOK, bash(viaAssertExit), ALLOW, 'an asking command without a payload cwd');
		const decision = decisionOf(runHook(GUARD_HOOK, bash(viaRunHook)));

		assert.equal(decision.permissionDecision, 'ask', 'the bare runHook is asked');
		assertAskedInSandboxOnly(viaAssertExit, 'assertExit');
		assertAskedInSandboxOnly(viaRunHook, 'bare runHook');
	});
});

test('a danger-guard spawned outside runHook, through its library, a renamed identifier or a sandbox cwd with a repository payload cwd, records in the disposable project', () => {
	inAttendedClaudeSession(() => {
		const viaLibrary = uniqueAskCommand();
		const viaRenamedHook = uniqueAskCommand();
		const viaRepositoryPayloadCwd = uniqueAskCommand();
		const guardLibrary = join(hooksDir, 'lib', 'danger-guard.mjs');
		const renamedGuard = ['danger', 'guard.sh'].join('-');

		spawnSync('node', [guardLibrary], { input: JSON.stringify(bash(viaLibrary)), encoding: 'utf8', cwd: hookSandbox });
		spawnSync('bash', [join(hooksDir, renamedGuard)], { input: JSON.stringify(bash(viaRenamedHook)), encoding: 'utf8', cwd: hookSandbox });
		spawnSync('bash', [join(hooksDir, GUARD_HOOK)], {
			input: JSON.stringify(guardPayload(viaRepositoryPayloadCwd, approvalProject({ progress: false }))),
			encoding: 'utf8',
			cwd: hookSandbox,
		});

		assertAskedInSandboxOnly(viaLibrary, 'direct library spawn');
		assertAskedInSandboxOnly(viaRenamedHook, 'renamed hook identifier');
		assertAskedInSandboxOnly(viaRepositoryPayloadCwd, 'sandbox cwd with a repository payload cwd');
	});
});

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
				(command) => runHook(GUARD_HOOK, toolPayload(command, { cwd: 'apps' }), guardEnvWithoutProjectDir({})),
			],
			['a wrapper passing the repository as its root', (command) => runRecordedGuard(command, repoRoot)],
			['the approval wrapper with no root and a repository payload cwd', (command) => runApprovalHook(toolPayload(command, { cwd: repoRoot }), null)],
		];

		for (const [label, attempt] of attempts) {
			const command = uniqueAskCommand();

			assert.throws(() => attempt(command), /outside the repository/, `${label}: throws before spawning`);
			assert.equal(realApprovalLogText().includes(command), false, `${label}: the real approvals log has no record`);
			assert.deepEqual(sandboxAsks(command), [], `${label}: the hook never ran`);
		}
	});
});

test('a Biome-wrapped guard call with a trailing comma and nested arguments runs with its disposable payload cwd', () => {
	const root = approvalProject({ git: true });
	const biomeWrappedSubdirectory = join(root, 'apps', 'mobile');
	mkdirSync(biomeWrappedSubdirectory, { recursive: true });

	const biomeWrappedResult = runHook(
		GUARD_HOOK,
		toolPayload('git clean -fd', { cwd: biomeWrappedSubdirectory }),
		guardEnvWithoutProjectDir({ HOME: guardHome }),
	);

	assert.equal(decisionOf(biomeWrappedResult).permissionDecision, 'ask');
	assert.deepEqual(
		approvalRecords(root).map((record) => [record.event, record.rule, record.command]),
		[['ask', 'git-clean', 'git clean -fd']],
	);
});

test('the record-approval-wait shim is executable', () => {
	assert.notEqual(statSync(join(hooksDir, APPROVAL_HOOK)).mode & 0o111, 0);
});

test('approvalLogPath names approvals.md under openspec/progress of the root', () => {
	const root = approvalProject();

	assert.equal(approvalLogPath(root), join(root, 'openspec', 'progress', 'approvals.md'));
});

test('projectRoot takes the git top-level of the payload cwd first and else CLAUDE_PROJECT_DIR', () => {
	const root = approvalProject({ git: true });
	const subdirectory = join(root, 'apps', 'mobile');
	mkdirSync(subdirectory, { recursive: true });

	const outside = approvalProject({ progress: false });

	assert.equal(projectRoot({ cwd: subdirectory }, { CLAUDE_PROJECT_DIR: '/srv/project' }), root);
	assert.equal(projectRoot({ cwd: subdirectory }, {}), root);
	assert.equal(projectRoot({ cwd: outside }, { CLAUDE_PROJECT_DIR: '/srv/project' }), '/srv/project');
	assert.equal(projectRoot({ cwd: outside }, {}), null);
});

test('repositoryRoot returns the git top-level of a cwd inside a repository, the cwd itself outside one, and resolves an empty cwd from the process cwd', () => {
	const root = approvalProject({ progress: false, git: true });
	const subdirectory = join(root, 'apps', 'mobile');
	mkdirSync(subdirectory, { recursive: true });
	const outside = approvalProject({ progress: false });

	assert.equal(repositoryRoot(subdirectory), root);
	assert.equal(repositoryRoot(root), root);
	assert.equal(repositoryRoot(outside), outside);
	assert.equal(repositoryRoot(''), repositoryRoot(process.cwd()));
	assert.equal(repositoryRoot(undefined), repositoryRoot(process.cwd()));
});

test('danger-guard takes the repository of a target check from the payload cwd, so CLAUDE_PROJECT_DIR never changes which paths count as dangerous', () => {
	const repository = approvalProject({ progress: false, git: true });
	const cwd = join(repository, 'apps', 'backend');
	mkdirSync(cwd, { recursive: true });
	const elsewhere = approvalProject({ progress: false });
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
		/import \{[^}]*\brepositoryRoot\b[^}]*\} from '\.\/approval-log\.mjs';/.test(source) &&
		source.includes('root = root ?? canonical(repositoryRoot(cwd));') &&
		!source.includes('WITHOUT_PROJECT_DIR') &&
		!/projectRoot\(\{ cwd \}/.test(source);
	const guard = readFileSync(join(hooksDir, 'lib', 'danger-guard.mjs'), 'utf8');
	const previous = guard.replace('canonical(repositoryRoot(cwd))', 'canonical(projectRoot({ cwd }, WITHOUT_PROJECT_DIR))');

	assert.equal(resolvesThroughRepositoryRoot(guard), true, 'danger-guard does not resolve its target-check root through repositoryRoot(cwd)');
	assert.notEqual(previous, guard, 'the target-check root line moved, so the reverted shape below is not exercised');
	assert.equal(resolvesThroughRepositoryRoot(previous), false, 'the pin still passes once the fabricated projectRoot payload returns');
});

test('recordAsk appends one ask line with the id, session, command, rule and an ISO time', () => {
	const root = approvalProject();
	const payload = toolPayload('git clean -fd', { id: 'toolu_lib', session: 'session-lib' });

	recordAsk(payload, { root, now: ASKED_AT, rule: 'git-clean' });
	recordAsk(toolPayload('git push -f', { id: null, session: null }), { root, now: DONE_AT, rule: 'git-push-force' });

	assert.equal(
		readFileSync(approvalFile(root), 'utf8'),
		`${askLine({ id: 'toolu_lib', session: 'session-lib', command: 'git clean -fd', rule: 'git-clean' })}${askLine({ id: null, session: null, command: 'git push -f', rule: 'git-push-force', at: DONE_AT })}`,
	);
});

test('recordAsk writes nothing and creates no directory when the root has no openspec/progress', () => {
	const root = approvalProject({ progress: false });

	assert.doesNotThrow(() => recordAsk(toolPayload('git reset --hard'), { root, now: ASKED_AT, rule: 'git-reset-hard' }));
	assert.deepEqual(readdirSync(root), []);
});

test('recordDone appends a done line when an open ask matches by id', () => {
	const root = approvalProject();
	writeFileSync(approvalFile(root), askLine({ id: 'toolu_1' }));

	recordDone(toolPayload('git reset --hard', { id: 'toolu_1' }), { root, now: DONE_AT });

	assert.equal(readFileSync(approvalFile(root), 'utf8'), `${askLine({ id: 'toolu_1' })}${doneLine({ id: 'toolu_1' })}`);
});

test('recordDone matches by session and command when the payload has no tool_use_id', () => {
	const root = approvalProject();
	const asks = `${askLine({ id: null, session: 'session-a', command: 'git clean -fd', rule: 'git-clean' })}${askLine({ id: null, session: 'session-b', command: 'git clean -fd', rule: 'git-clean' })}`;
	writeFileSync(approvalFile(root), asks);

	recordDone(toolPayload('git clean -fd', { id: null, session: 'session-b' }), { root, now: DONE_AT });

	assert.equal(readFileSync(approvalFile(root), 'utf8'), `${asks}${doneLine({ id: null, session: 'session-b', command: 'git clean -fd' })}`);
});

test('recordDone writes nothing when no open ask matches', () => {
	for (const [label, content, payload] of [
		['other id', askLine({ id: 'toolu_other' }), toolPayload('git reset --hard', { id: 'toolu_1' })],
		['already paired', `${askLine({ id: 'toolu_1' })}${doneLine({ id: 'toolu_1' })}`, toolPayload('git reset --hard', { id: 'toolu_1' })],
		['other command', askLine({ id: null }), toolPayload('git status', { id: null })],
		['empty log', '', toolPayload('git reset --hard', { id: 'toolu_1' })],
	]) {
		const root = approvalProject();
		writeFileSync(approvalFile(root), content);

		assert.doesNotThrow(() => recordDone(payload, { root, now: DONE_AT }), `${label}: throws`);
		assert.equal(readFileSync(approvalFile(root), 'utf8'), content, `${label}: log unchanged`);
	}
});

test('recordDone creates no file when the approvals log does not exist', () => {
	for (const progress of [true, false]) {
		const root = approvalProject({ progress });

		assert.doesNotThrow(() => recordDone(toolPayload('git reset --hard'), { root, now: DONE_AT }), `progress ${progress}: throws`);
		assert.equal(existsSync(approvalFile(root)), false, `progress ${progress}: no log`);
	}
});

const POST_HOOKS_LINE = /^global_post_hooks:.*\n/m;
const HARNESS_CORE_ENTRIES = [
	'roles',
	'modes',
	'hooks',
	'providers',
	'skills',
	'scripts',
	'runtime',
	'harness',
	'roles.yaml',
	'instructions.md',
	'LICENSE.rsc-harness',
	'package.json',
	'.gitattributes',
	'.gitignore',
];

function copyHarnessCore(root) {
	for (const entry of HARNESS_CORE_ENTRIES) cpSync(join(repoRoot, entry), join(root, entry), { recursive: true });
}

function harnessFixture(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	copyHarnessCore(root);
	return root;
}

function withPostHooks(root, line) {
	const rolesPath = join(root, 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(POST_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

function builtSettings(root) {
	const file = buildClaudeManifest(root, undefined, root).files.find((entry) => entry.path === '.claude/settings.json');
	return JSON.parse(file.content.toString('utf8'));
}

test('the claude build renders global_post_hooks as one PostToolUse entry and keeps the PreToolUse list', () => {
	const root = harnessFixture('global-post-hooks-');
	try {
		withPostHooks(root, 'global_post_hooks: [record-approval-wait]');
		withSessionHooks(root, null);

		const settings = builtSettings(root);

		assert.deepEqual(settings.hooks.PostToolUse, [
			{ matcher: 'Bash', hooks: [{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/record-approval-wait.sh' }] },
		]);
		assert.deepEqual(
			settings.hooks.PreToolUse[0].hooks.map((hook) => hook.command),
			['$CLAUDE_PROJECT_DIR/.agent-factory/hooks/danger-guard.sh', '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/allow-progress-cleanup.sh'],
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
		withPostHooks(root, 'global_post_hooks: [record-approval-wait]');
		withSessionHooks(root, 'global_session_hooks: [record-agent-session]');

		assert.deepEqual(builtSettings(root).hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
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

test('the claude build keeps the UserPromptSubmit, Stop and SubagentStop entries when it adds the session hooks to PostToolUse', () => {
	const root = harnessFixture('global-session-post-events-');
	try {
		const settings = builtSettings(root);

		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
		for (const event of SESSION_HOOK_EVENTS) {
			assert.deepEqual(settings.hooks[event], SESSION_HOOK_ENTRIES, `${event} hooks`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws when global_post_hooks names a hook with no script or is not a list of names', () => {
	const root = harnessFixture('global-post-hooks-missing-');
	try {
		withPostHooks(root, 'global_post_hooks: [no-such-hook]');
		assert.throws(
			() => buildClaudeManifest(root, undefined, root),
			(error) => /no-such-hook/.test(error.message) && /hooks\/no-such-hook\.sh/.test(error.message),
		);

		withPostHooks(root, 'global_post_hooks: record-approval-wait');
		assert.throws(() => buildClaudeManifest(root, undefined, root), /global_post_hooks/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build throws naming global_post_hooks when an entry is blank or not a string', () => {
	const root = harnessFixture('global-post-hooks-entries-');
	try {
		for (const line of [
			"global_post_hooks: ['']",
			"global_post_hooks: ['  ']",
			'global_post_hooks: [1]',
			'global_post_hooks: [[record-approval-wait]]',
		]) {
			withPostHooks(root, line);

			assert.throws(() => buildClaudeManifest(root, undefined, root), /`global_post_hooks` must be a list of hook names/, `${line}: accepted`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build names a missing global post hook as a global post hook and a missing global hook as a global hook', () => {
	const root = harnessFixture('global-post-hooks-label-');
	try {
		withPostHooks(root, 'global_post_hooks: [no-such-hook]');
		assert.throws(() => buildClaudeManifest(root, undefined, root), /lists global post hook "no-such-hook"/);

		const rolesPath = join(root, 'roles.yaml');
		withPostHooks(root, null);
		writeFileSync(
			rolesPath,
			readFileSync(rolesPath, 'utf8').replace('global_hooks: [danger-guard]\n', 'global_hooks: [danger-guard, no-such-guard]\n'),
		);
		assert.throws(() => buildClaudeManifest(root, undefined, root), /lists global hook "no-such-guard"/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the build does not require the codex dispatch to run a global post hook', () => {
	const root = harnessFixture('global-post-hooks-codex-');
	try {
		withPostHooks(root, 'global_post_hooks: [record-approval-wait]');

		assert.doesNotThrow(() => buildManifest(root, root));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run record-approval-wait and then record-agent-session after every Bash call', () => {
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

test('the claude build from the real harness renders no env key and none of the telemetry variables', () => {
	const root = harnessFixture('telemetry-env-');
	try {
		const file = buildClaudeManifest(root, undefined, root).files.find((entry) => entry.path === '.claude/settings.json');
		const content = file.content.toString('utf8');

		assert.equal('env' in JSON.parse(content), false, `env rendered: ${content}`);
		assert.doesNotMatch(content, TELEMETRY_TEXT);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the generated claude settings carry no env key and none of the telemetry variables', () => {
	const content = readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8');

	assert.equal('env' in JSON.parse(content), false, `env rendered: ${content}`);
	assert.doesNotMatch(content, TELEMETRY_TEXT);
});

test('the claude build keeps the PreToolUse and PostToolUse entries without an env block', () => {
	const root = harnessFixture('telemetry-env-hooks-');
	try {
		const settings = builtSettings(root);

		assert.equal('env' in settings, false, `env rendered: ${JSON.stringify(settings.env)}`);
		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
		assert.deepEqual(
			settings.hooks.PreToolUse[0].hooks.map((hook) => hook.command),
			['$CLAUDE_PROJECT_DIR/.agent-factory/hooks/danger-guard.sh', '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/allow-progress-cleanup.sh'],
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const CLAUDE_ENV_BLOCK = /^env:.*\n(?: {2}.*\n)*/m;

function withClaudeEnv(root, block) {
	const provider = readFileSync(join(repoRoot, 'providers', 'claude.yaml'), 'utf8').replace(CLAUDE_ENV_BLOCK, '');
	writeFileSync(join(root, 'providers', 'claude.yaml'), block === null ? provider : `${provider.trimEnd()}\n${block}\n`);
}

test('the claude build renders a non-empty env mapping of the provider file', () => {
	const root = harnessFixture('telemetry-env-rendered-');
	try {
		withClaudeEnv(root, 'env:\n  ZZ_SAMPLE_VARIABLE: "1"');

		const settings = builtSettings(root);

		assert.deepEqual(settings.env, { ZZ_SAMPLE_VARIABLE: '1' });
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
			assert.equal(settings.agent, 'leader', `${block}: agent kept`);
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
				() => buildClaudeManifest(root, undefined, root),
				/providers\/claude\.yaml `env` must be a mapping of variable names to string values/,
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
		const configFiles = buildCodexManifest(root, undefined, root).files.filter(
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

const SESSION_HOOK = 'record-agent-session.sh';
const SESSION_HOOK_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/record-agent-session.sh';

function tokensFile(root) {
	return join(root, 'openspec', 'progress', 'tokens.md');
}

function tokensRecords(root) {
	return readFileSync(tokensFile(root), 'utf8')
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => JSON.parse(line));
}

function tokensProject() {
	const root = approvalProject();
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

function assertSessionHookExists() {
	assert.equal(existsSync(join(hooksDir, SESSION_HOOK)), true, `hooks/${SESSION_HOOK} exists`);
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
		const root = approvalProject({ progress });

		for (const payload of [stopPayload('session-a', root), subagentStopPayload('session-a', 'agent-1', 'implementer', root)]) {
			assertSilentExit(runSessionHook(payload, root), `progress ${progress} ${payload.hook_event_name}`);
		}

		assert.equal(existsSync(tokensFile(root)), false, `progress ${progress}: no tokens log`);
	}
});

test('record-agent-session exits before starting node when CLAUDE_PROJECT_DIR has no tokens log and starts it when it has one', () => {
	assertSessionHookExists();
	const withoutLog = approvalProject();
	const withLog = tokensProject();

	const skipped = runApprovalShimWithNodeStub(
		{ CLAUDE_PROJECT_DIR: withoutLog },
		{ hook: SESSION_HOOK, payload: stopPayload('session-a', withoutLog) },
	);
	const started = runApprovalShimWithNodeStub({ CLAUDE_PROJECT_DIR: withLog }, { hook: SESSION_HOOK, payload: stopPayload('session-a', withLog) });

	assertSilentExit(skipped, 'no tokens log');
	assert.equal(skipped.nodeStarted, false, 'no tokens log: node is not started');
	assertSilentExit(started, 'tokens log present');
	assert.equal(started.nodeStarted, true, 'tokens log present: node is started');
});

function runSessionShimInRepositorySubdirectory({ repositoryHoldsLog }) {
	assertSessionHookExists();
	return runApprovalShimInRepositorySubdirectory({
		repositoryHoldsLog,
		hook: SESSION_HOOK,
		writeLog: (root) => writeFileSync(tokensFile(root), ''),
		payloadAt: (cwd) => stopPayload('session-a', cwd),
	});
}

test('record-agent-session starts node when CLAUDE_PROJECT_DIR has no tokens log and the git top level of its working directory holds one', () => {
	const result = runSessionShimInRepositorySubdirectory({ repositoryHoldsLog: true });

	assertSilentExit(result, 'tokens log at the git top level');
	assert.equal(result.nodeStarted, true, 'tokens log at the git top level: node is started');
});

test('record-agent-session exits before starting node when neither CLAUDE_PROJECT_DIR nor the git top level of its working directory holds a tokens log', () => {
	const result = runSessionShimInRepositorySubdirectory({ repositoryHoldsLog: false });

	assertSilentExit(result, 'no tokens log anywhere');
	assert.equal(result.nodeStarted, false, 'no tokens log anywhere: node is not started');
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

const SESSION_HOOK_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStop'];

const SESSION_HOOK_ENTRIES = [{ hooks: [{ type: 'command', command: SESSION_HOOK_COMMAND }] }];

const BASH_POST_TOOL_ENTRIES = [
	{
		matcher: 'Bash',
		hooks: [
			{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/record-approval-wait.sh' },
			{ type: 'command', command: SESSION_HOOK_COMMAND },
		],
	},
];

test('record-agent-session records the session of a PostToolUse Bash payload once in an existing tokens log and prints nothing', () => {
	const root = tokensProject();
	const payload = { ...toolPayload('git status', { session: 'session-a', cwd: root }), hook_event_name: 'PostToolUse', tool_name: 'Bash' };

	assertSilentExit(runSessionHook(payload, root), 'first PostToolUse');
	assertSilentExit(runSessionHook(payload, root), 'second PostToolUse');

	assert.deepEqual(tokensRecords(root), [{ event: 'session', session: 'session-a' }]);
});

test('the claude build registers record-agent-session under the UserPromptSubmit, Stop and SubagentStop events', () => {
	const root = harnessFixture('global-session-hooks-');
	try {
		const settings = builtSettings(root);

		for (const event of SESSION_HOOK_EVENTS) {
			assert.deepEqual(settings.hooks[event], SESSION_HOOK_ENTRIES, `${event} hooks`);
		}
		assert.deepEqual(settings.hooks.PostToolUse, BASH_POST_TOOL_ENTRIES);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run record-agent-session on UserPromptSubmit, Stop and SubagentStop, each as one entry with no matcher', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));

	for (const event of SESSION_HOOK_EVENTS) {
		assert.deepEqual(hookCommands(settings.hooks[event]), [['command', SESSION_HOOK_COMMAND]], `${event} hooks`);
		assert.deepEqual(settings.hooks[event], SESSION_HOOK_ENTRIES, `${event}: one entry with no matcher`);
	}
});

test('record-agent-session records the session of a UserPromptSubmit payload once in an existing tokens log and prints nothing', () => {
	const root = tokensProject();
	const payload = {
		session_id: 'session-a',
		transcript_path: join(root, 'session-a.jsonl'),
		cwd: root,
		hook_event_name: 'UserPromptSubmit',
		prompt: '/task FLUX-1234',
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
	const root = approvalProject({ git: true });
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
		const root = approvalProject({ git });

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
	const rolesPath = join(root, 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(SESSION_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

test('the claude build throws when global_session_hooks names a hook with no script or is not a list of names', () => {
	const root = harnessFixture('global-session-hooks-missing-');
	try {
		withSessionHooks(root, 'global_session_hooks: [no-such-hook]');
		assert.throws(
			() => buildClaudeManifest(root, undefined, root),
			(error) => /lists global session hook "no-such-hook"/.test(error.message) && /hooks\/no-such-hook\.sh/.test(error.message),
		);

		for (const line of ['global_session_hooks: record-agent-session', "global_session_hooks: ['']", 'global_session_hooks: [1]']) {
			withSessionHooks(root, line);

			assert.throws(
				() => buildClaudeManifest(root, undefined, root),
				(error) => error.message.includes('roles.yaml `global_session_hooks` must be a list of hook names'),
				`${line}: accepted`,
			);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no UserPromptSubmit, Stop or SubagentStop key when global_session_hooks is empty or missing', () => {
	const root = harnessFixture('global-session-hooks-empty-');
	try {
		for (const line of ['global_session_hooks: []', null]) {
			withSessionHooks(root, line);

			const settings = builtSettings(root);

			for (const event of SESSION_HOOK_EVENTS) {
				assert.equal(event in settings.hooks, false, `${line}: ${event} rendered`);
			}
			assert.deepEqual(settings.hooks.PostToolUse, [
				{ matcher: 'Bash', hooks: [{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/record-approval-wait.sh' }] },
			]);
			assert.ok(settings.hooks.PreToolUse.length > 0, `${line}: PreToolUse kept`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the codex build carries no record-agent-session wiring and no Stop events', () => {
	const root = harnessFixture('global-session-hooks-codex-');
	try {
		const codexFiles = buildCodexManifest(root, undefined, root).files.filter((entry) => entry.path.startsWith('.codex/'));
		const hooksJson = codexFiles.find((entry) => entry.path === '.codex/hooks.json');

		assert.ok(hooksJson, 'codex hooks.json rendered');
		assert.deepEqual(Object.keys(JSON.parse(hooksJson.content.toString('utf8')).hooks), ['PreToolUse']);
		for (const entry of codexFiles) {
			assert.equal(entry.content.toString('utf8').includes('record-agent-session'), false, `${entry.path}: wires record-agent-session`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const START_HOOK = 'start-otel-receiver.sh';
const START_HOOK_COMMAND = '$CLAUDE_PROJECT_DIR/.agent-factory/hooks/start-otel-receiver.sh';
const START_HOOK_ENTRIES = [{ hooks: [{ type: 'command', command: START_HOOK_COMMAND }] }];
const START_HOOKS_LINE = /^global_start_hooks:.*\n/m;
const RUNTIME_DIR = '.agent-factory';
const HARNESS_SCRIPTS = [RUNTIME_DIR, 'scripts'];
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
	const rolesPath = join(root, 'roles.yaml');
	const roles = readFileSync(rolesPath, 'utf8').replace(START_HOOKS_LINE, '');
	assert.ok(roles.includes('global_hooks: [danger-guard]\n'), 'fixture roles declares the guard');
	writeFileSync(rolesPath, roles.replace('global_hooks: [danger-guard]\n', `global_hooks: [danger-guard]\n${line === null ? '' : `${line}\n`}`));
}

test('the claude build renders global_start_hooks as one SessionStart entry with no matcher', () => {
	const root = harnessFixture('global-start-hooks-');
	try {
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver]');

		assert.deepEqual(builtSettings(root).hooks.SessionStart, START_HOOK_ENTRIES);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the claude build renders no SessionStart key when global_start_hooks is empty or missing', () => {
	const root = harnessFixture('global-start-hooks-empty-');
	try {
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
			() => buildClaudeManifest(root, undefined, root),
			(error) => /no-such-hook/.test(error.message) && /hooks\/no-such-hook\.sh/.test(error.message),
		);

		withStartHooks(root, 'global_start_hooks: start-otel-receiver');
		assert.throws(() => buildClaudeManifest(root, undefined, root), /global_start_hooks/);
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

			assert.throws(() => buildClaudeManifest(root, undefined, root), /`global_start_hooks` must be a list of hook names/, `${line}: accepted`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the build does not require the codex dispatch to run a global start hook', () => {
	const root = harnessFixture('global-start-hooks-codex-');
	try {
		withStartHooks(root, 'global_start_hooks: [start-otel-receiver]');

		assert.doesNotThrow(() => buildManifest(root, root));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('generated claude settings run start-otel-receiver on SessionStart as one entry with no matcher', () => {
	const settings = JSON.parse(readFileSync(join(repoRoot, '.claude', 'settings.json'), 'utf8'));

	assert.deepEqual(settings.hooks.SessionStart, START_HOOK_ENTRIES);
});

test('the start-otel-receiver hook is executable', () => {
	assert.equal(existsSync(join(hooksDir, START_HOOK)), true, `hooks/${START_HOOK} exists`);
	assert.notEqual(statSync(join(hooksDir, START_HOOK)).mode & 0o111, 0);
});

function receiverProject({ git = false, scripts = true } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'start-otel-receiver-')));
	mkdirSync(join(root, 'harness'), { recursive: true });
	copyFileSync(join(repoRoot, 'harness', 'project.yaml'), join(root, 'harness', 'project.yaml'));
	cpSync(hooksDir, join(root, RUNTIME_DIR, 'hooks'), { recursive: true });
	if (scripts) cpSync(join(repoRoot, 'scripts'), join(root, ...HARNESS_SCRIPTS), { recursive: true });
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

function runStartHook({ root, shell, env, payload, cwd, input = JSON.stringify(payload) }) {
	return new Promise((resolveRun) => {
		const startedAt = Date.now();
		const child = spawn(shell, [join(root, RUNTIME_DIR, 'hooks', START_HOOK)], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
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
	assert.equal(resolve(dirname(script ?? '')), join(root, ...HARNESS_SCRIPTS), `${label}: receiver script directory`);
	assert.ok(
		existsSync(script) && readFileSync(script, 'utf8').includes(RECEIVER_EXPORT),
		`${label}: ${script} is not the receiver module of the project`,
	);
	assert.deepEqual(options, port === null ? [] : ['--port', String(port)], `${label}: receiver options`);
}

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
			root,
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
			root,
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
	assert.equal(existsSync(join(hooksDir, START_HOOK)), true, `hooks/${START_HOOK} exists`);
	const root = receiverProject();
	const directory = pathWithout([]);
	try {
		for (const [label, shell, path] of [
			['tools without node', join(directory, 'bash'), directory],
			['empty PATH', '/bin/bash', '/nonexistent'],
		]) {
			const result = await runStartHook({
				root,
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
			root,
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
			root,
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
			root,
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
					root,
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
				const result = await runStartHook({ root, shell: join(directory, 'bash'), env: startHookEnv(directory, port), input, cwd: subdirectory });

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
					root,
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
			root,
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

test('start-otel-receiver starts exactly the receiver script with no --port when AGENT_FACTORY_OTEL_RECEIVER_PORT is unset or invalid', async () => {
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

				const result = await runStartHook({ root, shell: join(directory, 'bash'), env, payload: sessionStartPayload(root), cwd: root });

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

test('receiver-health port prints a valid AGENT_FACTORY_OTEL_RECEIVER_PORT exactly and prints nothing for an unset or invalid one', async () => {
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

test('receiver-health answers probes the port of AGENT_FACTORY_OTEL_RECEIVER_PORT: exit 0 when the receiver of the root answers there and 1 when it answers with another receiver id', async () => {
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

test('receiver-health answers exits 1 when the project receiver answers on another port than AGENT_FACTORY_OTEL_RECEIVER_PORT', async () => {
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
			response.end('zz-otel-receiver');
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

const BINDING_INTEGRATION_COMMAND = 'pnpm test:zz:integration:debug <file>…';
const BINDING_INTEGRATION_RUN = 'pnpm test:zz:integration:debug tests/integration/orders/create.integration.test.ts';
const UNDECLARED_INTEGRATION_RUN = 'pnpm test:backend:integration:debug tests/integration/orders/create.integration.test.ts';
const BINDING_GUARD_RULE = { id: 'zz-wipe', pattern: 'zzdb wipe', reason: 'wipes the zz database' };
const bindingProjects = [];

after(() => {
	for (const root of bindingProjects) rmSync(root, { recursive: true, force: true });
});

function outsideWorkTree(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	bindingProjects.push(root);
	return root;
}

function bindingProject() {
	const root = outsideWorkTree('hook-binding-project-');
	const binding = parseYaml(readFileSync(join(repoRoot, 'harness', 'project.yaml'), 'utf8'));
	const [environment] = binding.environments;
	environment.verification = { ...(environment.verification ?? {}), integration: BINDING_INTEGRATION_COMMAND };
	environment.tests = { ...(environment.tests ?? {}), integration_files: ['tests/integration/**/*.integration.test.ts'] };
	binding.guard = { ...(binding.guard ?? {}), rules: [BINDING_GUARD_RULE] };
	mkdirSync(join(root, 'harness'), { recursive: true });
	mkdirSync(join(root, 'openspec', 'progress'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

function envOutsideWorkTree(root, extra) {
	return guardEnvWithoutProjectDir({ GIT_CEILING_DIRECTORIES: dirname(root), ...extra });
}

function runHookIn(root, hook, command, env) {
	const result = spawnSync('bash', [join(hooksDir, hook)], {
		cwd: root,
		input: JSON.stringify({ tool_input: { command }, cwd: root }),
		encoding: 'utf8',
		env,
	});
	return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function hookDecision(result) {
	return result.stdout.trim() === '' ? null : JSON.parse(result.stdout).hookSpecificOutput;
}

test('block-unscoped-test-runs allows the integration test command the binding declares', () => {
	const root = bindingProject();
	const result = runHookIn(root, 'block-unscoped-test-runs.sh', BINDING_INTEGRATION_RUN, envOutsideWorkTree(root, { CLAUDE_PROJECT_DIR: root }));
	assert.equal(result.code, ALLOW, result.stderr);
});

test('block-unscoped-test-runs blocks an integration debug script the binding does not declare', () => {
	const root = bindingProject();
	const result = runHookIn(root, 'block-unscoped-test-runs.sh', UNDECLARED_INTEGRATION_RUN, envOutsideWorkTree(root, { CLAUDE_PROJECT_DIR: root }));
	assert.equal(result.code, BLOCK, result.stderr);
	assert.match(result.stderr, /^Blocked:/);
});

test('danger-guard asks for a command a guard rule of the binding matches', () => {
	const root = bindingProject();
	const decision = hookDecision(runHookIn(root, GUARD_HOOK, 'zzdb wipe --all', envOutsideWorkTree(root, { CLAUDE_PROJECT_DIR: root })));
	assert.equal(decision?.permissionDecision, 'ask', `no ask decision for a binding guard rule: ${JSON.stringify(decision)}`);
	assert.ok(decision.permissionDecisionReason.startsWith(`${BINDING_GUARD_RULE.id}:`), decision.permissionDecisionReason);
});

const FIXED_BINDING_RULE_ALTERNATIVE = 'leave this command to a person and report what it was for';
const ALTERNATIVE_GUARD_RULE = {
	id: 'zz-purge',
	pattern: 'zzdb purge',
	reason: 'purges the zz database',
	alternative: '`zzdb snapshot` first, then report the purge for a person to run',
};

function guardRulesProject(rules) {
	const root = bindingProject();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	binding.guard = { ...binding.guard, rules };
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

function unattendedGuardDecision(root, command) {
	return hookDecision(runHookIn(root, GUARD_HOOK, command, envOutsideWorkTree(root, { CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_REMOTE: 'true' })));
}

test('danger-guard renders the alternative a binding guard rule declares in its unattended deny reason', () => {
	const root = guardRulesProject([BINDING_GUARD_RULE, ALTERNATIVE_GUARD_RULE]);
	const decision = unattendedGuardDecision(root, 'zzdb purge --all');
	assert.equal(decision?.permissionDecision, 'deny', JSON.stringify(decision));
	assert.ok(decision.permissionDecisionReason.startsWith(`${ALTERNATIVE_GUARD_RULE.id}:`), decision.permissionDecisionReason);
	assert.ok(
		decision.permissionDecisionReason.includes(`Safe alternative: ${ALTERNATIVE_GUARD_RULE.alternative}.`),
		decision.permissionDecisionReason,
	);
	assert.ok(!decision.permissionDecisionReason.includes(FIXED_BINDING_RULE_ALTERNATIVE), decision.permissionDecisionReason);
});

test('danger-guard renders the fixed alternative in its unattended deny reason for a binding guard rule with no alternative', () => {
	const root = guardRulesProject([BINDING_GUARD_RULE, ALTERNATIVE_GUARD_RULE]);
	const decision = unattendedGuardDecision(root, 'zzdb wipe --all');
	assert.equal(decision?.permissionDecision, 'deny', JSON.stringify(decision));
	assert.ok(decision.permissionDecisionReason.startsWith(`${BINDING_GUARD_RULE.id}:`), decision.permissionDecisionReason);
	assert.ok(decision.permissionDecisionReason.includes(`Safe alternative: ${FIXED_BINDING_RULE_ALTERNATIVE}.`), decision.permissionDecisionReason);
});

function runProjectRoot(cwd, env) {
	const result = spawnSync('bash', ['-c', 'source "$1" && project_root', 'project-root', join(hooksDir, 'lib', 'project-root.sh')], { cwd, encoding: 'utf8', env });
	return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('project-root.sh resolves CLAUDE_PROJECT_DIR when the hook runs outside a git work tree', () => {
	const cwd = outsideWorkTree('hook-root-cwd-');
	const projectDir = outsideWorkTree('hook-root-project-');
	assert.deepEqual(runProjectRoot(cwd, envOutsideWorkTree(cwd, { CLAUDE_PROJECT_DIR: projectDir })), { code: 0, stdout: projectDir, stderr: '' });
});

test('project-root.sh fails naming the git work tree and CLAUDE_PROJECT_DIR when the hook has neither', () => {
	const cwd = outsideWorkTree('hook-root-none-');
	const result = runProjectRoot(cwd, envOutsideWorkTree(cwd));
	assert.notEqual(result.code, 0);
	assert.match(result.stderr, /git work tree/);
	assert.match(result.stderr, /CLAUDE_PROJECT_DIR/);
});
