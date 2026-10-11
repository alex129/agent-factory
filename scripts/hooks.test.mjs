import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hooksDir = join(repoRoot, 'harness', 'hooks');

function runHook(hook, payload) {
	const result = spawnSync('bash', [join(hooksDir, hook)], {
		input: JSON.stringify(payload),
		encoding: 'utf8',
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

const NX_AND_YARN_RUNS = [
	['pnpm nx e2e', 'pnpm nx e2e web'],
	['npx nx e2e', 'npx nx e2e web'],
	['bare nx e2e', 'nx e2e web'],
	['pnpm exec nx e2e', 'pnpm exec nx e2e web'],
	['npx nx e2e mobile', 'npx nx e2e mobile'],
	['yarn workspace e2e', 'yarn workspace web e2e'],
	['yarn workspace run test', 'yarn workspace backend run test'],
	['yarn workspaces foreach test', 'yarn workspaces foreach -A run test'],
	['nx run project:e2e', 'nx run web:e2e'],
	['pnpm nx test', 'pnpm nx test backend'],
	['nx run-many -t test', 'nx run-many -t test'],
	['nx run project:test', 'nx run backend:test'],
	['nx affected -t e2e', 'nx affected -t e2e'],
	['nx affected --targets list', 'nx affected --targets=lint,test'],
	['nx run-many --target', 'npx nx run-many --target=e2e --all'],
	['nx project:target shorthand', 'nx web:e2e'],
	['nx ts-check target', 'pnpm nx ts-check web'],
	['nx build depends on test', 'pnpm nx build web'],
	['nx through node_modules', './node_modules/.bin/nx e2e web'],
	['pnpm dlx nx', 'pnpm dlx nx e2e web'],
	['filtered pnpm exec nx', 'pnpm --filter web exec nx e2e web'],
	['bash -c nx', 'bash -c "npx nx e2e web"'],
	['cd then nx', 'cd apps/web && nx e2e web'],
	['chained nx', 'git status; nx test backend'],
];

const NX_READS = [
	['rg for e2e', 'rg -n e2e apps/web'],
	['rg for nx', 'rg nx apps'],
	['cat nx.json', 'cat nx.json'],
	['rg for a quoted nx test', 'rg -n "nx test" apps'],
	['ls the nx binary', 'ls node_modules/.bin/nx'],
	['nx project listing', 'pnpm nx show projects'],
];

test('verification hooks block nx and yarn workspace test/e2e runs and allow nx reads', () => {
	for (const hook of VERIFICATION_HOOKS) {
		for (const [label, command] of NX_AND_YARN_RUNS) {
			assertExit(hook, bash(command), BLOCK, label);
		}
		for (const [label, command] of NX_READS) {
			assertExit(hook, bash(command), ALLOW, label);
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
	];
	for (const [label, command] of allowed) {
		assertExit('block-unscoped-verification.sh', bash(command), ALLOW, label);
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
		['ts-check', 'pnpm --filter backend ts-check'],
		['biome write', 'pnpm biome check --write apps/web/e2e'],
		['git diff', 'git diff HEAD -- apps/web/src'],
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
		['root ts-check', 'pnpm ts-check'],
		[
			'chained runs',
			'pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts && pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts',
		],
		['loop', 'for i in 1 2 3; do pnpm --filter web exec playwright test --retries=0 e2e/domain/a.integration.test.ts; done'],
		['npm test via cd', 'cd apps/mobile && npm test'],
		['parent traversal', 'pnpm --filter web exec playwright test e2e/../src/a.integration.test.ts'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-unscoped-test-runs.sh', bash(command), BLOCK, label);
	}
});

test('block-non-docs-writes allows writes under docs and progress', () => {
	const allowed = [
		['backend docs redirect', 'echo x > apps/backend/docs/patterns.md'],
		['web docs append', 'echo x >> apps/web/docs/conventions.md'],
		['shared docs', 'echo x > packages/shared/docs/domain-models.md'],
		['progress report', 'echo x > openspec/progress/curation_change.md'],
		['sed on docs', 'sed -i s/a/b/ apps/backend/docs/conventions.md'],
		['read source, no write', 'cat apps/web/src/foo.ts'],
		['git status', 'git status'],
		['patch docs', patchBody('apps/web/docs/conventions.md')],
		['patch progress', patchBody('openspec/progress/curation_change.md')],
	];
	for (const [label, payloadOrCommand] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, ALLOW, label);
	}
});

test('block-non-docs-writes blocks writes outside docs and progress', () => {
	const blocked = [
		['source redirect', 'echo x > apps/web/src/foo.ts'],
		['sed on source', 'sed -i s/a/b/ apps/backend/src/x.ts'],
		['write outside repo', 'echo hi > /tmp/x'],
		['chained source write', 'echo x >> apps/web/docs/conventions.md && echo y > apps/web/src/foo.ts'],
		['patch source', patchBody('apps/web/src/foo.ts')],
		['patch harness', patchBody('harness/roles/leader.md')],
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

test('block-non-docs-writes closes every C4 leak', () => {
	const repoRootSource = join(repoRoot, 'apps', 'web', 'src', 'a.ts');
	const blocked = [
		['traversal redirect', 'echo x > apps/web/docs/../src/app.tsx'],
		['traversal patch', patch(updatePatch('apps/web/docs/../src/app.tsx'))],
		['traversal move-to', patch(updatePatch('apps/web/docs/a.md', ['*** Move to: apps/web/docs/../src/a.ts']))],
		['move-to outside docs', patch(updatePatch('apps/web/docs/a.md', ['*** Move to: apps/web/src/a.ts']))],
		['delete outside docs', patch('*** Begin Patch\n*** Delete File: package.json\n*** End Patch')],
		['traversal apply_patch heredoc', applyPatchHeredoc(updatePatch('apps/web/docs/../src/a.ts'))],
		['cp to a root file', 'cp apps/web/docs/conventions.md package.json'],
		['redirect to a root file behind a docs comment', 'echo x > CLAUDE.md # apps/web/docs/'],
		['unspaced redirect', 'echo x>apps/web/src/a.ts'],
		['fd redirect', 'echo x 1> apps/web/src/a.ts'],
		['stderr redirect to source', 'echo x 2>apps/web/src/a.ts'],
		['both-streams redirect', 'echo x &> apps/web/src/a.ts'],
		['noclobber redirect', 'echo x >| apps/web/src/a.ts'],
		['cp after a split', 'true && cp a apps/web/src/b.ts'],
		['mv after a semicolon', 'true;mv apps/web/docs/a.md apps/web/src/a.md'],
		['newline statement', 'echo x\nrm apps/web/src/a.ts'],
		['background statement', 'echo x & rm apps/web/src/a.ts'],
		['rm', 'rm apps/web/src/a.ts'],
		['rm under docs then source', 'rm apps/web/docs/a.md apps/web/src/a.ts'],
		['ln', 'ln -s apps/web/docs/a.md apps/web/src/a.ts'],
		['cp -t', 'cp -t apps/web/src apps/web/docs/a.md'],
		['truncate', 'truncate -s 0 apps/web/src/a.ts'],
		['touch', 'touch apps/web/src/a.ts'],
		['mkdir', 'mkdir -p apps/web/src/new'],
		['perl -i', "perl -i -pe 's/a/b/' apps/web/src/a.ts"],
		['perl -e', "perl -e 'print 1'"],
		['node -e', 'node -e \'require("fs").writeFileSync("apps/web/src/a.ts", "")\''],
		['python -c', 'python3 -c \'open("apps/web/src/a.ts", "w")\''],
		['bash -c', "bash -c 'echo x > apps/web/src/a.ts'"],
		['sh -c', "sh -c 'echo x'"],
		['git checkout', 'git checkout -- apps/web/src/a.ts'],
		['git restore', 'git restore apps/web/src/a.ts'],
		['git apply', 'git apply fix.patch'],
		['git diff --output', 'git diff --output=apps/web/src/a.ts'],
		['tee to source', 'echo x | tee apps/web/src/a.ts'],
		['tee to docs and source', 'echo x | tee apps/web/docs/a.md apps/web/src/a.ts'],
		['sed -i on source', "sed -i 's/a/b/' apps/web/src/a.ts"],
		['sed w command', "sed -n 'w apps/web/src/a.ts' apps/web/docs/a.md"],
		['dd of=', 'dd if=apps/web/docs/a.md of=apps/web/src/a.ts'],
		['heredoc into source', "cat > apps/web/src/a.ts <<'EOF'\nx\nEOF"],
		['unquoted heredoc with substitution', 'cat > apps/web/docs/a.md <<EOF\n$(touch apps/web/src/a.ts)\nEOF'],
		['backslash-split command name', 'r\\m apps/web/src/a.ts'],
		['quote-split command name', "r''m apps/web/src/a.ts"],
		['command from a variable', 'X=rm; $X apps/web/src/a.ts'],
		['function definition', 'f(){ touch apps/web/src/a.ts; }; f'],
		['command substitution', 'echo $(touch apps/web/src/a.ts)'],
		['backtick substitution', 'echo `touch apps/web/src/a.ts`'],
		['process substitution', 'diff <(cat a) >(tee apps/web/src/a.ts)'],
		['nice wrapper', 'nice -n 10 rm apps/web/src/a.ts'],
		['env wrapper', 'env FOO=1 touch apps/web/src/a.ts'],
		['subshell', '(rm apps/web/src/a.ts)'],
		['brace group', '{ rm apps/web/src/a.ts; }'],
		['xargs writer', 'ls apps/web/src | xargs rm'],
		['find -delete', 'find apps/web/src -name a.ts -delete'],
		['find -exec', 'find apps/web/src -exec touch {} +'],
		['glob target', 'echo x > apps/web/docs/*.md'],
		['variable target', 'echo x > $TARGET'],
		['home target', 'echo x > ~/a.md'],
		['absolute source path', `echo x > ${repoRootSource}`],
		['write after cd', 'cd apps/web && echo x > docs/a.md'],
		['package script', 'pnpm harness:build'],
		['npx', 'npx prettier --write apps/web/src'],
		['curl download', 'curl -o apps/web/src/a.ts https://example.com'],
		['tar extract', 'tar xf a.tar'],
		['unterminated quote', "echo 'x > apps/web/docs/a.md"],
		['graphify update', 'graphify update'],
	];
	for (const [label, payloadOrCommand] of blocked) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, BLOCK, label);
	}
});

test('block-non-docs-writes keeps docs writes and ordinary reads allowed', () => {
	const repoRootDocs = join(repoRoot, 'apps', 'web', 'docs', 'conventions.md');
	const allowed = [
		['docs redirect', 'echo x > apps/web/docs/conventions.md'],
		['dot-slash docs redirect', 'echo x > ./apps/web/docs/conventions.md'],
		['absolute repo docs redirect', `echo x > ${repoRootDocs}`],
		['quoted docs target', 'echo "a > b" > "apps/web/docs/my notes.md"'],
		['tee progress', 'tee openspec/progress/curation_x.md'],
		['piped tee docs', 'echo x | tee -a packages/shared/docs/conventions.md'],
		['patch shared docs', patch(updatePatch('packages/shared/docs/conventions.md'))],
		['patch move within docs', patch(updatePatch('apps/web/docs/a.md', ['*** Move to: apps/web/docs/b.md']))],
		['apply_patch heredoc docs', applyPatchHeredoc(updatePatch('apps/web/docs/conventions.md', [' rm x']))],
		['heredoc into docs', "cat > apps/web/docs/a.md <<'EOF'\n> a quote; with > operators | and $(dollars)\nEOF"],
		['cp within docs', 'cp apps/web/docs/a.md apps/web/docs/b.md'],
		['mv within docs', 'mv apps/web/docs/a.md apps/web/docs/b.md'],
		['mkdir under docs', 'mkdir -p apps/web/docs/patterns'],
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
		['graph unpack', 'pnpm graph:unpack'],
		['find read', 'find apps/web/docs -name "*.md"'],
		['test expression', '[ -f apps/web/docs/a.md ] && cat apps/web/docs/a.md'],
		['comment only', '# just a note'],
		['empty', ''],
	];
	for (const [label, payloadOrCommand] of allowed) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, ALLOW, label);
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
		['writer hidden before a docs redirect', 'rm apps/web/src/a.ts > apps/web/docs/a.md'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-non-docs-writes allows exactly the prescribed graphify install', () => {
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
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
});

test('block-non-docs-writes keeps the curator workflow allowed under the allow-list', () => {
	const allowed = [
		['graph unpack when missing', '[ -f graphify-out/graph.json ] || pnpm graph:unpack'],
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
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes denies allow-listed words that execute a program', () => {
	const blocked = [
		['env -S', "env -S 'rm apps/web/src/a.ts'"],
		['env --split-string', "env --split-string='touch apps/web/src/x.ts'"],
		['timeout then env -S', "timeout 5 env -S 'rm x'"],
		['env -C', 'env -C apps/web/src touch openspec/progress/x.md'],
		['env -i', 'env -i cat apps/web/docs/a.md'],
		['PATH assignment', 'PATH=apps/web/docs cat x'],
		['bare PATH assignment then reader', 'PATH=apps/web/docs; cat x'],
		['git external diff variable', 'GIT_EXTERNAL_DIFF=rm git diff'],
		['env git pager variable', 'env GIT_PAGER=rm git log'],
		['git -c fsmonitor', "git -c core.fsmonitor='rm -rf apps/web/src' status"],
		['git -c diff.external', 'git -c diff.external=rm diff'],
		['git --config-env', 'git --config-env=core.pager=X log'],
		['git --exec-path', 'git --exec-path=apps/web/docs status'],
		['git -C', 'git -C apps/web/docs/x status'],
		['git --git-dir', 'git --git-dir=apps/web/docs/x/.git status'],
		['git --work-tree', 'git --work-tree apps/web/docs status'],
		['git --ext-diff', 'git diff --ext-diff'],
		['git --textconv', 'git diff --textconv HEAD'],
		['git grep --open-files-in-pager', 'git grep --open-files-in-pager=rm x'],
		['git grep abbreviated pager', 'git grep --open-f=rm x'],
		['git grep -O', 'git grep -Orm x'],
		['git config written under docs', 'echo x > apps/web/docs/x/.git/config'],
		['rg --pre', 'rg --pre rm x apps/web/src'],
		['rg --pre=', 'rg --pre=rm x .'],
		['rg --pre-glob', "rg --pre-glob '*.md' x ."],
		['rg -z', 'rg -z x .'],
		['rg clustered -z', 'rg -nz x .'],
		['rg --search-zip', 'rg --search-zip x .'],
		['rg --hostname-bin', 'rg --hostname-bin=rm x .'],
		['xargs rg', 'ls apps/web/docs | xargs rg x'],
		['sort --compress-program', 'sort --compress-program=rm apps/web/docs/a.md'],
		['sort abbreviated compress', 'sort --compress=rm apps/web/docs/a.md'],
		['printf -v', 'printf -v PATH apps/web/docs'],
		['sed s///ge', "sed -n 's/x/rm y/ge' apps/web/docs/a.md"],
		['sed s///gw', "sed -n 's/x/y/gw apps/web/src/a.ts' apps/web/docs/a.md"],
		['sed abbreviated --expression', 'sed --expr=s/x/y/e apps/web/docs/a.md'],
		['sed script attached to -e', 'sed -es/x/y/e apps/web/docs/a.md'],
		['sed clustered -f', 'sed -nf apps/web/docs/s.sed apps/web/docs/a.md'],
		['time -o', 'command time -o apps/web/src/a.ts ls'],
		['install --strip-program', 'install -s --strip-program=apps/web/docs/x apps/web/docs/a apps/web/docs/b'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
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
		['sed in-place on docs', "sed -i -e 's/a/b/g' apps/web/docs/a.md"],
		['timeout reader', 'timeout 5 cat apps/web/docs/a.md'],
		['env without options', 'env cat apps/web/docs/a.md'],
		['time -p reader', 'time -p cat apps/web/docs/a.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes keeps every command the curator intent requires', () => {
	const allowed = [
		['graph unpack', 'pnpm graph:unpack'],
		['graph unpack when missing', '[ -f graphify-out/graph.json ] || pnpm graph:unpack'],
		['command lookup', 'command -v graphify'],
		['graphify install', "uv tool install 'graphifyy[sql,terraform]==0.9.62'"],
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
		['heredoc into docs', "cat > apps/web/docs/conventions.md <<'EOF'\nx\nEOF"],
		['heredoc into progress', "cat > openspec/progress/curation_x.md <<'EOF'\nx\nEOF"],
		['redirect into docs', 'echo x > apps/web/docs/conventions.md'],
		['redirect into progress', 'echo x > openspec/progress/curation_x.md'],
		['tee into docs', 'echo x | tee apps/web/docs/conventions.md'],
		['tee into progress', 'echo x | tee openspec/progress/curation_x.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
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
		['line continuation text inside a quoted heredoc', "cat > apps/web/docs/a.md <<'EOF'\nrun \\\n  --flag\nEOF"],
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
	['space before a move header', updatePatch('apps/web/docs/a.md', [' *** Move to: apps/web/src/x.ts'])],
	['add header without a space after the colon', patchWithLine('*** Add File:apps/web/src/x.ts')],
	['no-break space inside an add header', patchWithLine('***\u{a0}Add File: apps/web/src/x.ts')],
	['unknown header', patchWithLine('*** Frobnicate')],
	['space before an unknown header', patchWithLine(' *** Frobnicate')],
	['space and vertical tab before an add header', patchWithLine(' \v*** Add File: apps/web/src/x.ts')],
	['delete-only patch outside the writable roots', deletePatch('apps/web/src/x.ts')],
	[
		'move header away from its update header',
		['*** Begin Patch', '*** Update File: apps/web/docs/a.md', '@@', '-a', '+b', '*** Move to: apps/web/src/x.ts', '*** End Patch'].join('\n'),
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
	['update docs', updatePatch('apps/web/docs/conventions.md')],
	['added content holding a header-like text', patchWithLine('+  *** literal text inside a doc')],
	['added content starting with a header', patchWithLine('+*** Add File: apps/web/src/x.ts')],
	['removed content holding a header-like text', updatePatch('apps/web/docs/conventions.md', ['-*** old text'])],
	['trailing spaces after headers', '*** Begin Patch  \n*** Add File: openspec/progress/x.md  \n+x\n*** End Patch  '],
	['end of file marker', updatePatch('apps/web/docs/conventions.md', ['*** End of File'])],
	['delete-only patch inside the docs', deletePatch('apps/web/docs/a.md')],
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

test('block-non-docs-writes denies directory changes and git metadata shapes', () => {
	const blocked = [
		['cd then git', 'cd apps/web/docs && git status --short'],
		['pushd', 'pushd apps/web/docs'],
		['popd', 'popd'],
		['cd alone', 'cd apps/web/docs'],
		['builtin cd', 'builtin cd apps/web/docs'],
		['HEAD file', 'printf x > apps/web/docs/sample/HEAD'],
		['objects directory', 'mkdir -p apps/web/docs/sample/objects'],
		['config file', 'touch apps/web/docs/sample/config'],
		['refs directory segment', 'echo x > openspec/progress/refs/a.md'],
		['packed-refs file', 'echo x > apps/web/docs/sample/packed-refs'],
		['index file', 'echo x > apps/web/docs/sample/index'],
		['commondir file', 'echo x > apps/web/docs/sample/commondir'],
		['gitdir file', 'echo x > apps/web/docs/sample/gitdir'],
		['hooks directory segment', 'echo x > apps/web/docs/sample/hooks/a.md'],
		['info directory segment', 'echo x > apps/web/docs/sample/info/a.md'],
		['worktrees directory segment', 'mkdir -p apps/web/docs/sample/worktrees'],
		['dot-git directory segment', 'mkdir -p apps/web/docs/sample/.git'],
		['HEAD with a trailing slash', 'mkdir -p apps/web/docs/sample/HEAD/'],
		['config in another case', 'touch apps/web/docs/sample/Config'],
		['heredoc into config', "cat > apps/web/docs/sample/config <<'EOF'\n[core]\nEOF"],
		['sed -i on config', "sed -i 's/a/b/' apps/web/docs/sample/config"],
		['patch adds config', patch('*** Begin Patch\n*** Add File: apps/web/docs/sample/config\n+x\n*** End Patch')],
		['cp a HEAD into a docs directory', 'cp .git/HEAD apps/web/docs/sample/'],
		['cp -r a git directory into docs', 'cp -r .git apps/web/docs/sample'],
		['mv objects into docs', 'mv apps/web/docs/objects apps/web/docs/sample/'],
	];
	for (const [label, payloadOrCommand] of blocked) {
		const payload = typeof payloadOrCommand === 'string' ? bash(payloadOrCommand) : payloadOrCommand;
		assertExit('block-non-docs-writes.sh', payload, BLOCK, label);
	}
	const allowed = [
		['doc named after a git word', 'echo x > apps/web/docs/config.md'],
		['doc with a HEAD prefix', 'echo x > apps/web/docs/HEADER.md'],
		['doc under a refs-like directory', 'echo x > apps/web/docs/references/a.md'],
		['doc named index.md', 'echo x > apps/web/docs/index.md'],
	];
	for (const [label, command] of allowed) {
		assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
	}
});

test('block-non-docs-writes parses writer options against an allow-list', () => {
	const blocked = [
		['sort clustered -o', 'sort -ro apps/web/src/x apps/web/docs/a.md'],
		['sort abbreviated --output', 'sort --outp=apps/web/src/x apps/web/docs/a.md'],
		['sort -o to docs', 'sort -o apps/web/docs/b.md apps/web/docs/a.md'],
		['sort --output', 'sort --output apps/web/docs/b.md apps/web/docs/a.md'],
		['cp clustered -t', 'cp -rt apps/web/src apps/web/docs/a.md'],
		['cp abbreviated --target-directory', 'cp --target=apps/web/src apps/web/docs/a.md'],
		['cp -t to docs', 'cp -t apps/web/docs apps/web/docs/a.md'],
		['cp long option', 'cp --recursive apps/web/docs/a apps/web/docs/b'],
		['cp -rf within docs', 'cp -rf apps/web/docs/a apps/web/docs/b'],
		['cp -r within docs', 'cp -r apps/web/docs/a apps/web/docs/b'],
		['cp -R within docs', 'cp -R apps/web/docs/a apps/web/docs/b'],
		['cp unknown short option', 'cp -a apps/web/docs/a apps/web/docs/b'],
		['cp -S suffix value', 'cp -S x apps/web/docs/a.md apps/web/docs/b.md'],
		['cp end of options', 'cp -- apps/web/docs/a.md apps/web/docs/b.md'],
		['cp with one operand', 'cp apps/web/docs/a.md'],
		['mv -t', 'mv -t apps/web/src apps/web/docs/a.md'],
		['mv source outside docs', 'mv apps/web/src/a.ts apps/web/docs/a.ts'],
		['mv -b backup', 'mv -b apps/web/docs/a.md apps/web/docs/b.md'],
		['rm long option', 'rm --recursive openspec/progress/old'],
		['rm -d', 'rm -d openspec/progress/old'],
		['mkdir -m', 'mkdir -m 777 apps/web/docs/new'],
		['mkdir --parents', 'mkdir --parents apps/web/docs/new'],
		['touch -d', 'touch -d 2020-01-01 apps/web/docs/a.md'],
		['touch -r', 'touch -r apps/web/docs/b.md apps/web/docs/a.md'],
		['tee -p', 'echo x | tee -p apps/web/docs/a.md'],
		['tee --append', 'echo x | tee --append apps/web/docs/a.md'],
		['uniq -f value counted', 'uniq -f 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq output operand to docs', 'uniq apps/web/docs/a.md apps/web/docs/b.md'],
		['uniq clustered -f value', 'uniq -cf 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq --skip-fields value', 'uniq --skip-fields 1 apps/web/docs/a.md apps/web/src/x'],
		['uniq abbreviated --check-chars value', 'uniq --check 2 apps/web/docs/a.md apps/web/src/x'],
		['uniq after end of options', 'uniq -- apps/web/docs/a.md apps/web/src/x'],
		['uniq -o', 'uniq -o apps/web/src/x apps/web/docs/a.md'],
		['ln', 'ln -s a apps/web/docs/b'],
		['chmod', 'chmod 600 apps/web/docs/a.md'],
		['chown', 'chown root apps/web/docs/a.md'],
		['chgrp', 'chgrp root apps/web/docs/a.md'],
		['install', 'install apps/web/docs/a.md apps/web/docs/b.md'],
		['rmdir', 'rmdir apps/web/docs/old'],
		['unlink', 'unlink apps/web/docs/a.md'],
		['truncate', 'truncate -s 0 apps/web/docs/a.md'],
		['dd', 'dd if=apps/web/docs/a.md of=apps/web/docs/b.md'],
	];
	for (const [label, command] of blocked) {
		assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
	}
	const allowed = [
		['tee -a progress', 'tee -a openspec/progress/curation_x.md'],
		['tee to stdout only', 'echo x | tee'],
		['cp within docs', 'cp apps/web/docs/a.md apps/web/docs/b.md'],
		['cp from source into docs', 'cp apps/web/src/a.ts apps/web/docs/a.ts'],
		['mv -fv within docs', 'mv -fv apps/web/docs/a.md apps/web/docs/b.md'],
		['mkdir -p progress', 'mkdir -p openspec/progress/sub'],
		['mkdir -pv docs', 'mkdir -pv apps/web/docs/sub'],
		['rm -f progress', 'rm -f openspec/progress/old.md'],
		['rm -rf progress', 'rm -rf openspec/progress/old'],
		['touch docs', 'touch apps/web/docs/a.md'],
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

test('block-non-docs-writes resolves symbolic links before allowing a write', () => {
	const fixture = mkdtempSync(join(repoRoot, 'openspec', 'progress', '.hooktest-'));
	const relativeFixture = `openspec/progress/${fixture.split('/').pop()}`;
	try {
		symlinkSync('../../../packages', join(fixture, 'link'));
		symlinkSync('../../../packages/hooktest-missing.md', join(fixture, 'dangling.md'));
		symlinkSync('.', join(fixture, 'sibling'));
		const blocked = [
			['redirect through a link out of progress', `printf x > ${relativeFixture}/link/a.md`],
			['nested target through a link', `printf x > ${relativeFixture}/link/shared/new/a.md`],
			['touch through a link', `touch ${relativeFixture}/link/a.md`],
			['mkdir through a link', `mkdir -p ${relativeFixture}/link/new`],
			['tee through a link', `printf x | tee ${relativeFixture}/link/a.md`],
			['cp destination through a link', `cp openspec/progress/curation_x.md ${relativeFixture}/link/a.md`],
			['redirect into a dangling link', `printf x > ${relativeFixture}/dangling.md`],
			['absolute target through a link', `printf x > ${repoRoot}/${relativeFixture}/link/a.md`],
		];
		for (const [label, command] of blocked) {
			assertExit('block-non-docs-writes.sh', bash(command), BLOCK, label);
		}
		const allowed = [
			['progress report', 'printf x > openspec/progress/curation_x.md'],
			['new file inside the fixture', `printf x > ${relativeFixture}/a.md`],
			['link that stays inside progress', `printf x > ${relativeFixture}/sibling/a.md`],
			['link that lands in another writable root', `printf x >> ${relativeFixture}/link/shared/docs/a.md`],
			['new directory inside docs', 'mkdir -p apps/web/docs/hooktest-new/deeper'],
		];
		for (const [label, command] of allowed) {
			assertExit('block-non-docs-writes.sh', bash(command), ALLOW, label);
		}
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
});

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

test('verification and docs hooks fail closed without jq', () => {
	const directory = pathWithout(['jq']);
	try {
		for (const hook of ['block-verification.sh', 'block-unscoped-verification.sh', 'block-non-docs-writes.sh']) {
			const result = spawnSync(join(directory, 'bash'), [join(hooksDir, hook)], {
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

test('block-source-writes decisions are unchanged', () => {
	assertExit('block-source-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect');
	assertExit('block-source-writes.sh', bash('sed -i s/a/b/ packages/shared/src/x.ts'), BLOCK, 'sed source');
	assertExit('block-source-writes.sh', bash('echo x > openspec/progress/report.md'), ALLOW, 'progress write');
	assertExit('block-source-writes.sh', bash('git status'), ALLOW, 'git status');
	assertExit('block-source-writes.sh', patch(patchHeader('apps/web/src/foo.ts')), BLOCK, 'patch source');
	assertExit('block-source-writes.sh', patch(patchHeader('openspec/progress/report.md')), ALLOW, 'patch progress');
});

test('block-leader-writes decisions are unchanged', () => {
	assertExit('block-leader-writes.sh', bash('echo x > apps/web/src/foo.ts'), BLOCK, 'source redirect');
	assertExit('block-leader-writes.sh', bash('mv apps/web/src/a.ts apps/web/src/b.ts'), BLOCK, 'mv source');
	assertExit('block-leader-writes.sh', bash('echo x > openspec/progress/report.md'), ALLOW, 'progress write');
	assertExit('block-leader-writes.sh', bash('git status'), ALLOW, 'git status');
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
