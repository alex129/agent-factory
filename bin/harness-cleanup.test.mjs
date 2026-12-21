import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createTempDir, disposeFixtureProjects, gitInit } from '../scripts/fixture-project.mjs';
import { cleanupOldHarness } from './harness-cleanup.mjs';

after(disposeFixtureProjects);

const DIR = 'tools/old-harness';
const WORKFLOW = '.github/workflows/tests.yml';
const WORKFLOW_TEXT = [
	'name: Tests',
	'',
	'on:',
	'  push:',
	'',
	'jobs:',
	'  tests:',
	'    runs-on: ubuntu-latest',
	'    steps:',
	'      - uses: actions/checkout@v4',
	'      - run: pnpm test',
	'      - run: pnpm harness:test',
	'',
].join('\n');

function manifest(scripts, { indent = '\t', trailingNewline = true } = {}) {
	return `${JSON.stringify({ name: 'acme', private: true, scripts }, null, indent)}${trailingNewline ? '\n' : ''}`;
}

function createProject(files, { git = true } = {}) {
	const root = createTempDir('af-cleanup');
	if (git) gitInit(root);
	for (const [file, content] of Object.entries(files)) {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), content);
	}
	if (git) spawnSync('git', ['add', '-A'], { cwd: root });
	return root;
}

function oldHarnessFiles(extra = {}) {
	return {
		[`${DIR}/build.mjs`]: 'console.log("build");\n',
		[`${DIR}/run-metrics.mjs`]: 'console.log("metrics");\n',
		[`${DIR}/build.test.mjs`]: 'export {};\n',
		'package.json': manifest({
			test: 'vitest run',
			'harness:build': `node ${DIR}/build.mjs --quiet`,
			'harness:metrics': `node ${DIR}/run-metrics.mjs`,
			'harness:test': `node --test ${DIR}/*.test.mjs`,
		}),
		[WORKFLOW]: WORKFLOW_TEXT,
		...extra,
	};
}

function run(root) {
	return cleanupOldHarness({ projectRoot: root });
}

function read(root, file) {
	return readFileSync(join(root, file), 'utf8');
}

function scriptsOf(root) {
	return JSON.parse(read(root, 'package.json')).scripts;
}

function exists(root, file) {
	return existsSync(join(root, file));
}

describe('cleanupOldHarness rewrites (a)', () => {
	test('should rewrite a harness script running a bundled core script to the bundled path and keep its arguments', () => {
		const root = createProject(oldHarnessFiles());
		const { done } = run(root);
		assert.equal(scriptsOf(root)['harness:build'], 'node .agent-factory/bin/build.mjs --quiet');
		assert.equal(scriptsOf(root)['harness:metrics'], 'node .agent-factory/bin/run-metrics.mjs');
		assert.ok(
			done.some((line) => line.includes('rewrote harness:build')),
			done.join('\n'),
		);
		assert.ok(
			done.some((line) => line.includes('rewrote harness:metrics')),
			done.join('\n'),
		);
	});

	test('should leave a harness script already under .agent-factory/bin untouched when it runs a bundled core script', () => {
		const root = createProject(
			oldHarnessFiles({
				'package.json': manifest({ 'harness:build': 'node .agent-factory/bin/build.mjs', 'harness:check': `node ${DIR}/check.mjs` }),
			}),
		);
		const { done } = run(root);
		assert.equal(scriptsOf(root)['harness:build'], 'node .agent-factory/bin/build.mjs');
		assert.equal(scriptsOf(root)['harness:check'], 'node .agent-factory/bin/check.mjs');
		assert.ok(!done.some((line) => line.includes('rewrote harness:build')), done.join('\n'));
	});

	test('should add harness:update when harness:build exists and harness:update does not', () => {
		const root = createProject(oldHarnessFiles());
		const { done } = run(root);
		assert.equal(scriptsOf(root)['harness:update'], 'npx --yes github:alex129/agent-factory update');
		assert.ok(
			done.some((line) => line.includes('harness:update')),
			done.join('\n'),
		);
	});

	test('should keep harness:update unchanged when it already exists', () => {
		const root = createProject(
			oldHarnessFiles({
				'package.json': manifest({ 'harness:build': `node ${DIR}/build.mjs`, 'harness:update': 'echo mine' }),
			}),
		);
		run(root);
		assert.equal(scriptsOf(root)['harness:update'], 'echo mine');
	});

	test('should not add harness:update when neither harness:build nor harness:check exists', () => {
		const root = createProject(
			oldHarnessFiles({ 'package.json': manifest({ test: 'vitest run', 'harness:test': `node --test ${DIR}/*.test.mjs` }) }),
		);
		run(root);
		assert.equal('harness:update' in scriptsOf(root), false);
		assert.equal('harness:test' in scriptsOf(root), false);
	});

	test('should keep a tab indentation and the trailing newline of package.json', () => {
		const root = createProject(oldHarnessFiles());
		run(root);
		const text = read(root, 'package.json');
		assert.ok(text.startsWith('{\n\t"name"'), text);
		assert.ok(text.endsWith('}\n'), JSON.stringify(text.slice(-5)));
		assert.ok(text.includes('node .agent-factory/bin/build.mjs --quiet'), text);
	});

	test('should keep a two-space indentation and no trailing newline of package.json', () => {
		const root = createProject(
			oldHarnessFiles({ 'package.json': manifest({ 'harness:build': `node ${DIR}/build.mjs` }, { indent: 2, trailingNewline: false }) }),
		);
		run(root);
		const text = read(root, 'package.json');
		assert.ok(text.startsWith('{\n  "name"'), text);
		assert.ok(text.endsWith('}'), JSON.stringify(text.slice(-5)));
		assert.ok(text.includes('node .agent-factory/bin/build.mjs'), text);
	});
});

describe('cleanupOldHarness test scripts (b)', () => {
	test('should remove a harness script that runs tests with --test and runs no bundled core script', () => {
		const root = createProject(oldHarnessFiles());
		const { done } = run(root);
		assert.equal('harness:test' in scriptsOf(root), false);
		assert.equal(scriptsOf(root).test, 'vitest run');
		assert.ok(
			done.some((line) => line.includes('removed harness:test')),
			done.join('\n'),
		);
	});

	test('should remove a harness script whose path matches *.spec.* when it runs no bundled core script', () => {
		const root = createProject(
			oldHarnessFiles({
				'package.json': manifest({ 'harness:spec': `node ${DIR}/checks.spec.mjs` }),
				[`${DIR}/checks.spec.mjs`]: 'export {};\n',
			}),
		);
		run(root);
		assert.equal('harness:spec' in scriptsOf(root), false);
	});

	test('should keep a harness script that runs tests and also a bundled core script', () => {
		const root = createProject(
			oldHarnessFiles({
				'package.json': manifest({ 'harness:verify': `node --test ${DIR}/build.test.mjs && node ${DIR}/check.mjs` }),
			}),
		);
		run(root);
		assert.ok('harness:verify' in scriptsOf(root));
	});
});

describe('cleanupOldHarness workflow steps (c)', () => {
	test('should splice out the step running the removed script and leave every other byte of the workflow', () => {
		const root = createProject(oldHarnessFiles());
		const { done } = run(root);
		assert.equal(read(root, WORKFLOW), WORKFLOW_TEXT.replace('      - run: pnpm harness:test\n', ''));
		assert.ok(
			done.some((line) => line.includes(WORKFLOW) && line.includes('removed step pnpm harness:test')),
			done.join('\n'),
		);
	});

	test('should keep the comment above a removed step', () => {
		const text = WORKFLOW_TEXT.replace('      - run: pnpm harness:test', '      # old harness tests\n      - run: pnpm harness:test');
		const root = createProject(oldHarnessFiles({ [WORKFLOW]: text }));
		run(root);
		assert.equal(read(root, WORKFLOW), text.replace('      - run: pnpm harness:test\n', ''));
		assert.ok(read(root, WORKFLOW).includes('# old harness tests'));
	});

	test('should remove a step written with npm run for a removed script', () => {
		const text = WORKFLOW_TEXT.replace('pnpm harness:test', 'npm run harness:test');
		const root = createProject(oldHarnessFiles({ [WORKFLOW]: text }));
		run(root);
		assert.doesNotMatch(read(root, WORKFLOW), /harness:test/);
	});

	test('should leave a step with several commands and list it under to decide', () => {
		const text = WORKFLOW_TEXT.replace('pnpm harness:test', 'pnpm harness:test && pnpm lint');
		const root = createProject(oldHarnessFiles({ [WORKFLOW]: text }));
		const { toDecide } = run(root);
		assert.equal(read(root, WORKFLOW), text);
		assert.ok(
			toDecide.some((line) => line.includes(WORKFLOW) && / — to decide: /.test(line)),
			toDecide.join('\n'),
		);
	});

	test('should leave a step that runs a script that was not removed', () => {
		const text = WORKFLOW_TEXT.replace('pnpm harness:test', 'pnpm harness:build');
		const root = createProject(oldHarnessFiles({ [WORKFLOW]: text }));
		run(root);
		assert.equal(read(root, WORKFLOW), text);
	});
});

describe('cleanupOldHarness deleted files (d)', () => {
	test('should delete the files the removed and rewritten scripts ran, globs expanded, and the directory left empty', () => {
		const root = createProject(oldHarnessFiles());
		const { done } = run(root);
		for (const file of ['build.mjs', 'run-metrics.mjs', 'build.test.mjs']) {
			assert.equal(exists(root, `${DIR}/${file}`), false, file);
		}
		assert.equal(exists(root, DIR), false);
		assert.ok(
			done.some((line) => line.includes(`deleted ${DIR}/build.mjs`)),
			done.join('\n'),
		);
	});

	test('should keep a file still referenced outside .agent-factory and list it under to decide', () => {
		const root = createProject(oldHarnessFiles({ 'README.md': `Run ${DIR}/run-metrics.mjs by hand.\n` }));
		const { toDecide } = run(root);
		assert.ok(exists(root, `${DIR}/run-metrics.mjs`));
		assert.equal(exists(root, `${DIR}/build.mjs`), false);
		assert.ok(
			toDecide.some((line) => line.includes(`${DIR}/run-metrics.mjs`) && / — to decide: /.test(line)),
			toDecide.join('\n'),
		);
	});

	test('should delete nothing and list each file as a leftover when the project is not a git repository', () => {
		const root = createProject(oldHarnessFiles(), { git: false });
		const { toDecide } = run(root);
		for (const file of ['build.mjs', 'run-metrics.mjs', 'build.test.mjs']) {
			assert.ok(exists(root, `${DIR}/${file}`), file);
			assert.ok(
				toDecide.some((line) => line.includes(`${DIR}/${file}`)),
				`${file}\n${toDecide.join('\n')}`,
			);
		}
	});
});

describe('cleanupOldHarness quoted globs, untouched manifests and git failures', () => {
	test('should delete the files of a removed test script whose glob is quoted', () => {
		for (const quote of ["'", '"']) {
			const root = createProject(
				oldHarnessFiles({
					'package.json': manifest({ 'harness:test': `node --test ${quote}${DIR}/*.test.mjs${quote}` }),
				}),
			);
			const { done } = run(root);
			assert.equal(exists(root, `${DIR}/build.test.mjs`), false, quote);
			assert.ok(done.includes(`deleted ${DIR}/build.test.mjs`), done.join('\n'));
		}
	});

	test('should leave package.json byte-identical when harness:update already equals the update command and nothing else changes', () => {
		const text = `{\r\n  "name": "acme",\r\n  "files": ["bin", "dist"],\r\n  "scripts": {\r\n    "harness:build": "node .agent-factory/bin/build.mjs",\r\n    "harness:update": "npx --yes github:alex129/agent-factory update"\r\n  }\r\n}\r\n`;
		const root = createProject({ 'package.json': text });
		run(root);
		assert.equal(read(root, 'package.json'), text);
	});

	test('should keep and list each file and still write the record when git grep fails', () => {
		const root = createProject(oldHarnessFiles());
		const shims = createTempDir('af-git-shim');
		const realGit = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
		writeFileSync(join(shims, 'git'), `#!/bin/sh\nif [ "$1" = grep ]; then echo failing >&2; exit 128; fi\nexec ${realGit} "$@"\n`, { mode: 0o755 });
		const originalPath = process.env.PATH;
		process.env.PATH = `${shims}:${originalPath}`;
		let result;
		try {
			result = run(root);
		} finally {
			process.env.PATH = originalPath;
		}
		for (const file of ['build.mjs', 'run-metrics.mjs', 'build.test.mjs']) {
			assert.ok(exists(root, `${DIR}/${file}`), file);
			assert.ok(
				result.toDecide.some((line) => line.includes(`${DIR}/${file}`) && line.includes('reference check failed') && line.includes('failing')),
				result.toDecide.join('\n'),
			);
		}
		assert.ok(exists(root, '.agent-factory/previous/harness-cleanup.md'));
	});
});

describe('cleanupOldHarness leftovers (e)', () => {
	test('should leave a project-owned harness script naming the directory of a removed file and list it', () => {
		const root = createProject(
			oldHarnessFiles({
				[`${DIR}/lint.mjs`]: 'export {};\n',
				'package.json': manifest({
					'harness:build': `node ${DIR}/build.mjs`,
					'harness:lint': `node ${DIR}/lint.mjs`,
				}),
			}),
		);
		const { toDecide } = run(root);
		assert.equal(scriptsOf(root)['harness:lint'], `node ${DIR}/lint.mjs`);
		assert.ok(exists(root, `${DIR}/lint.mjs`));
		assert.ok(
			toDecide.some((line) => line.includes('harness:lint') && / — to decide: /.test(line)),
			toDecide.join('\n'),
		);
	});

	test('should list a reference to a removed script outside package.json and spliced steps with file and line', () => {
		const root = createProject(oldHarnessFiles({ '.gitlab-ci.yml': 'tests:\n  script:\n    - pnpm harness:test\n' }));
		const { toDecide } = run(root);
		assert.equal(read(root, '.gitlab-ci.yml'), 'tests:\n  script:\n    - pnpm harness:test\n');
		assert.ok(
			toDecide.some((line) => line.includes('.gitlab-ci.yml:3') && / — to decide: /.test(line)),
			toDecide.join('\n'),
		);
	});
});

describe('cleanupOldHarness record and repeat runs', () => {
	test('should write the record with the done and to decide sections', () => {
		const root = createProject(oldHarnessFiles({ '.gitlab-ci.yml': 'script: pnpm harness:test\n' }));
		const { done, toDecide } = run(root);
		const record = read(root, '.agent-factory/previous/harness-cleanup.md');
		assert.match(record, /^## Done$/m);
		assert.match(record, /^## To decide$/m);
		assert.ok(done.length > 0 && done.every((line) => record.includes(line)), record);
		assert.ok(toDecide.length > 0 && toDecide.every((line) => record.includes(line)), record);
	});

	test('should write None under each empty section of the record', () => {
		const root = createProject({ 'package.json': manifest({ test: 'vitest run' }) });
		const result = run(root);
		assert.deepEqual(result, { done: [], toDecide: [] });
		assert.equal(read(root, '.agent-factory/previous/harness-cleanup.md'), '## Done\n\nNone\n\n## To decide\n\nNone\n');
	});

	test('should change nothing in package.json or the workflow when it runs a second time', () => {
		const root = createProject(oldHarnessFiles());
		run(root);
		const manifestAfter = read(root, 'package.json');
		const workflowAfter = read(root, WORKFLOW);
		assert.notEqual(manifestAfter, oldHarnessFiles()['package.json']);
		const second = run(root);
		assert.equal(read(root, 'package.json'), manifestAfter);
		assert.equal(read(root, WORKFLOW), workflowAfter);
		assert.deepEqual(second.done, []);
	});

	test('should keep the first record when a second run finds nothing to do', () => {
		const root = createProject(oldHarnessFiles({ 'README.md': `Run ${DIR}/run-metrics.mjs by hand.\n` }));
		const first = run(root);
		const record = read(root, '.agent-factory/previous/harness-cleanup.md');
		assert.ok(first.toDecide.length > 0);
		run(root);
		assert.equal(read(root, '.agent-factory/previous/harness-cleanup.md'), record);
	});

	test('should delete the files and keep package.json absent when the project has no package.json', () => {
		const files = oldHarnessFiles();
		delete files['package.json'];
		const root = createProject(files);
		const result = run(root);
		assert.equal(exists(root, 'package.json'), false);
		assert.ok(Array.isArray(result.done) && Array.isArray(result.toDecide));
		assert.ok(exists(root, '.agent-factory/previous/harness-cleanup.md'));
	});
});
