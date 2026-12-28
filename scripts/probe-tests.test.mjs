import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { main } from './probe-tests.ts';

after(disposeFixtureProjects);

const BINDING = 'harness/project.yaml';
const PASSING = 'export const value = 1;\n';

const RUNNER = `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...files] = process.argv.slice(2);
appendFileSync('probe.log', \`\${dir} \${files.join(' ')}\\n\`);
for (const file of files) {
	const path = join(dir, file);
	if (existsSync(path) && readFileSync(path, 'utf8').includes(')))')) process.exit(1);
}
`;

const TYPECHECKING = `import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const versioned = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'pkg'], { encoding: 'utf8' });
for (const file of versioned.split('\\n').filter(Boolean)) if (readFileSync(file, 'utf8').includes(')))')) process.exit(2);
`;

function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

function environment(template, id, unit, overrides = {}) {
	return {
		...template,
		id,
		label: id,
		paths: [`pkg/${id}/`],
		checks: [],
		tests: [{ id: 'unit', files: [`pkg/${id}/**/*.js`], ...unit }],
		...overrides,
	};
}

const runFile = (dir) => ({ run_file: `node tools/run.mjs ${dir} <file>` });

function project({ environments, files = {}, verification = {} }) {
	const root = createProjectWithoutCore();
	const binding = parseYaml(readFileSync(join(root, BINDING), 'utf8'));
	const template = binding.environments.find((entry) => entry.id === 'backend');
	binding.environments = environments(template);
	Object.assign(binding.tests.verification, verification);
	write(root, BINDING, stringifyYaml(binding, { lineWidth: 0 }));
	write(root, '.gitignore', 'probe.log\nbuilt.flag\n');
	write(root, 'tools/run.mjs', RUNNER);
	write(root, 'tools/checked.mjs', TYPECHECKING);
	write(root, 'tools/noop.mjs', '');
	for (const [path, text] of Object.entries(files)) write(root, path, text);
	const added = spawnSync('git', ['add', '-A'], { cwd: root, encoding: 'utf8' });
	assert.equal(added.status, 0, added.stderr);
	return root;
}

function probe(root) {
	const binding = readFileSync(join(root, BINDING), 'utf8');
	const before = untracked(root);
	const result = main([], { cwd: root });
	assert.equal(readFileSync(join(root, BINDING), 'utf8'), binding, 'the probe never writes the binding');
	assert.deepEqual(untracked(root), before, 'the probe removes its broken copy');
	return result;
}

const untracked = (root) => spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8' }).stdout;

const probed = (root) => (existsSync(join(root, 'probe.log')) ? readFileSync(join(root, 'probe.log'), 'utf8') : '');

const single = (unit, options = {}) =>
	project({
		environments: (template) => [environment(template, 'a', unit)],
		files: { 'pkg/a/src/z.test.js': PASSING },
		...options,
	});

describe('probe-tests', () => {
	test('should pass when the declared command fails only on the broken copy with root-relative paths', () => {
		const root = single(runFile('.'));

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: ok\b/m);
	});

	test('should name the dir the binding needs when the command only works with environment-relative paths', () => {
		const root = single(runFile('pkg/a'));

		const result = probe(root);

		assert.notEqual(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: .*dir: pkg\/a\b/m);
	});

	test('should pass when a declared dir works', () => {
		const root = single({ ...runFile('pkg/a'), dir: 'pkg/a' });

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: ok\b/m);
	});

	test('should fail with the command and both exit codes when no path form works', () => {
		const root = single({ run_file: 'node tools/noop.mjs <file>' });

		const result = probe(root);

		assert.notEqual(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: fails\b.*node tools\/noop\.mjs pkg\/a\/src\/z\.test\.js.*real.*\b0\b.*broken.*\b0\b/m);
	});

	test('should fail with both exit codes when the suite of the file already fails', () => {
		const root = single(runFile('.'), { files: { 'pkg/a/src/z.test.js': ')))\n' } });

		const result = probe(root);

		assert.notEqual(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: fails\b.*real.*\b1\b.*broken.*\b1\b/m);
	});

	test('should probe the file command and not the run that type-checks before it tests', () => {
		const root = single({ ...runFile('pkg/a'), run: 'node tools/checked.mjs' });

		const result = probe(root);

		assert.match(result.stdout, /^a: .*dir: pkg\/a\b/m);
		assert.match(result.stdout, /node tools\/run\.mjs pkg\/a/);
	});

	test('should run dist_build before the commands it probes', () => {
		const root = single({ run_file: 'test -f built.flag && node tools/run.mjs . <file>' }, { verification: { dist_build: 'touch built.flag' } });

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: ok\b/m);
	});

	test('should report no test file yet without failing when the environment has none', () => {
		const root = single(runFile('.'), { files: {} });

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: no test file yet\b/m);
	});

	test('should pick a test file over a support file under the unit globs', () => {
		const root = single(runFile('.'), { files: { 'pkg/a/aaa-support.js': PASSING, 'pkg/a/src/z.test.js': PASSING } });

		probe(root);

		assert.match(probed(root), /pkg\/a\/src\/z\.test\.js/);
		assert.doesNotMatch(probed(root), /aaa-support/);
	});

	const withEvidence = (files) =>
		project({
			environments: (template) => [
				environment(template, 'a', runFile('.'), {
					tests: [
						{ id: 'unit', files: ['pkg/a/**/*.js'], ...runFile('.') },
						{
							id: 'ui-evidence',
							files: ['pkg/a/**/*.evidence.test.js'],
							skill: 'ui-evidence',
							run_file: 'node tools/noop.mjs <file>',
							captures: false,
							in_session: false,
						},
					],
				}),
			],
			files,
		});

	test('should probe the unit test when a file of another test kind sorts first under the unit globs', () => {
		const root = withEvidence({ 'pkg/a/src/a.evidence.test.js': PASSING, 'pkg/a/src/z.test.js': PASSING });

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: ok\b.*pkg\/a\/src\/z\.test\.js/m);
		assert.doesNotMatch(probed(root), /evidence/);
	});

	test('should report no test file yet when the only file under the unit globs belongs to another test kind', () => {
		const root = withEvidence({ 'pkg/a/src/a.evidence.test.js': PASSING });

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: no test file yet\b/m);
		assert.equal(probed(root), '');
	});

	test('should probe for an environment only a matching file that no other environment owns when it owns none', () => {
		const shared = ['pkg/**/*.test.js'];
		const root = project({
			environments: (template) => ['a', 'b'].map((id) => environment(template, id, { files: shared, ...runFile('.') })),
			files: { 'pkg/a/one.test.js': PASSING },
		});

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: ok\b/m);
		assert.match(result.stdout, /^b: no test file yet\b/m);
	});

	test('should probe a file that no environment owns when the environment owns none', () => {
		const shared = ['pkg/**/*.test.js'];
		const root = project({
			environments: (template) => ['a', 'b'].map((id) => environment(template, id, { files: shared, ...runFile('.') })),
			files: { 'pkg/a/one.test.js': PASSING, 'pkg/loose/two.test.js': PASSING },
		});

		const result = probe(root);

		assert.match(result.stdout, /^b: ok\b.*pkg\/loose\/two\.test\.js/m);
	});

	test('should report a run_file with <pkg> and no check as not verifiable and fail', () => {
		const root = single({ run_file: 'node tools/run.mjs <pkg> <file>' });

		const result = probe(root);

		assert.notEqual(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: not verifiable\b.*checks/m);
	});

	test('should probe the concrete command of checks when the run_file holds <pkg>', () => {
		const root = project({
			environments: (template) => [
				environment(template, 'a', { run_file: 'node tools/run.mjs <pkg> <file>' }, { checks: ['node tools/run.mjs pkg/a <file>'] }),
			],
			files: { 'pkg/a/src/z.test.js': PASSING },
		});

		const result = probe(root);

		assert.match(result.stdout, /^a: .*dir: pkg\/a\b/m);
	});

	test('should say one undecided line per UI environment when ui.captures is true or absent and no kind captures', () => {
		const root = project({
			environments: (template) =>
				['a', 'b'].map((id) => environment(template, id, runFile('.'), { ui: { source: `pkg/${id}/src`, ...(id === 'a' && { captures: true }) } })),
			files: { 'pkg/a/src/z.test.js': PASSING, 'pkg/b/src/z.test.js': PASSING },
		});

		const result = probe(root);

		assert.equal(result.code, 0, result.stdout);
		assert.deepEqual(result.stdout.match(/^\w+(?=: UI evidence not decided)/gm), ['a', 'b']);
	});

	test('should remove its broken copy when the probed command cannot run', () => {
		const root = single({ run_file: 'node tools/missing.mjs <file>' });

		const result = probe(root);

		assert.notEqual(result.code, 0, result.stdout);
		assert.match(result.stdout, /^a: fails\b/m);
	});
});
