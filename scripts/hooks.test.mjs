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
