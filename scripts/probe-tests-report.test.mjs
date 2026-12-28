import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { main } from './probe-tests.ts';

after(disposeFixtureProjects);

const RUNNER = `import { readFileSync } from 'node:fs';
for (const file of process.argv.slice(2)) if (readFileSync(file, 'utf8').includes(')))')) process.exit(1);
`;

const kind = (captures) => ({
	id: 'ui-evidence',
	files: ['pkg/**/*.evidence.js'],
	skill: 'ui-evidence',
	run_file: 'node tools/run.mjs <file>',
	captures,
	in_session: false,
});

function probe({ unit, ui, kinds = [], verification = {} }) {
	const root = createProjectWithoutCore();
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	const template = binding.environments.find((entry) => entry.id === 'backend');
	const tests = [...(unit === undefined ? [] : [{ id: 'unit', files: ['pkg/**/*.js'], ...unit }]), ...kinds];
	binding.environments = [{ ...template, id: 'a', label: 'a', paths: ['pkg/'], checks: [], ui, tests }];
	Object.assign(binding.tests.verification, verification);
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
	for (const [path, text] of Object.entries({ 'tools/run.mjs': RUNNER, 'pkg/src/z.test.js': 'export const value = 1;\n' })) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	execFileSync('git', ['add', '-A'], { cwd: root });
	return main([], { cwd: root });
}

describe('the report of probe-tests', () => {
	test('should ask to remove dir when only root-relative paths work', () => {
		const result = probe({ unit: { run_file: 'node tools/run.mjs <file>', dir: 'pkg' } });

		assert.equal(result.code, 1, result.stdout);
		assert.match(result.stdout, /^a: remove dir — node tools\/run\.mjs pkg\/src\/z\.test\.js$/m);
	});

	test('should report a failing dist_build and still probe the commands', () => {
		const result = probe({ unit: { run_file: 'node tools/run.mjs <file>' }, verification: { dist_build: 'exit 4' } });

		assert.match(result.stdout, /^dist_build: fails — exit 4 \(exit 4\)$/m);
		assert.match(result.stdout, /^a: ok\b/m);
	});
});

describe('the UI evidence line of probe-tests', () => {
	const UNDECIDED = /^a: UI evidence not decided\b.*test kind with captures: true.*ui\.captures: false.*$/m;
	const passing = { run_file: 'node tools/run.mjs <file>' };
	const failing = { run_file: 'node tools/missing.mjs <file>' };

	for (const [name, options, code] of [
		['has no captures kind and no ui.captures', { unit: passing }, 0],
		['has only a test kind that does not capture', { unit: passing, kinds: [kind(false)] }, 0],
		['has no unit test', {}, 0],
		['has a failing unit file command', { unit: failing }, 1],
	]) {
		test(`should say the UI evidence is not decided when a UI environment ${name}`, () => {
			const result = probe({ ui: { source: 'pkg/src' }, ...options });

			assert.match(result.stdout, UNDECIDED);
			assert.equal(result.code, code, result.stdout);
		});
	}

	for (const [name, options] of [
		['has a test kind that captures', { ui: { source: 'pkg/src' }, kinds: [kind(true)] }],
		['declares ui.captures: false', { ui: { source: 'pkg/src', captures: false } }],
		['has no ui.source', {}],
	]) {
		test(`should print no UI evidence line when the environment ${name}`, () => {
			const result = probe({ unit: passing, ...options });

			assert.doesNotMatch(result.stdout, /UI evidence/);
			assert.equal(result.code, 0, result.stdout);
		});
	}
});
