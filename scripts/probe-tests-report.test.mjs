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

function probe({ unit, verification = {} }) {
	const root = createProjectWithoutCore();
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	const template = binding.environments.find((entry) => entry.id === 'backend');
	binding.environments = [
		{ ...template, id: 'a', label: 'a', paths: ['pkg/'], checks: [], tests: [{ id: 'unit', files: ['pkg/**/*.js'], ...unit }] },
	];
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
