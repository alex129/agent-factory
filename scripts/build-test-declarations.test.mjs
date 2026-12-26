import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildAgentFactoryBinding } from './build/binding-output.ts';
import { developerAllowedRuns } from './build/codex-developer-runs.ts';
import { renderEnvironmentConfigBlock, renderTestCommandsBlock } from './build/environment-blocks.ts';
import { renderEnvironmentChecksBlock, renderTestKindsBlock } from './build/test-blocks.ts';

function environment(id, overrides = {}) {
	return {
		id,
		label: id,
		tasks_rank: 1,
		explore_signal: id,
		paths: [`apps/${id}/`],
		docs: { path: `apps/${id}/docs/`, read_in_full: [], conventions: 'none' },
		skills: [],
		batch: { green_batches: '1', strategy: 's', parallel: 'No' },
		rules_app: false,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		tests: [],
		...overrides,
	};
}

const unit = (app, overrides = {}) => ({
	id: 'unit',
	files: [`apps/${app}/src/**/*.test.ts`],
	run: `test-${app}`,
	run_file: `one-${app} <file>`,
	...overrides,
});

const KIND = {
	id: 'e2e',
	files: ['apps/web/e2e/**/*.spec.ts'],
	skill: 'web-e2e',
	run_file: 'e2e-web <file>',
	captures: false,
	in_session: true,
};

function bindingOf(environments, verification = {}) {
	return {
		environments,
		test_commands: [],
		tests: {
			unit: { files: [], run_file: 'ignored <file>' },
			kinds: [],
			support: [],
			ui_evidence_dir: 'ui-evidence/',
			verification: { package_typecheck: 'tc', dist_packages: [], ...verification },
		},
		ci: { lint_files: 'none', format_files: 'none' },
		code_roots: ['apps/'],
		conventions: [],
		tracker: { name: 'T' },
	};
}

const declared = () =>
	bindingOf([
		environment('api', { checks: ['lint-api', 'shared-check'], tests: [unit('api')] }),
		environment('web', { checks: ['shared-check'], tests: [unit('web', { run: undefined }), KIND], ui: { source: 'apps/web/src' } }),
		environment('jobs'),
	]);

const cellsOf = (line) =>
	line
		.split('|')
		.slice(1, -1)
		.map((cell) => cell.trim());

function rowsOf(block) {
	const [header = '', , ...lines] = block.split('\n');
	const names = cellsOf(header);
	return lines.map((line) => Object.fromEntries(cellsOf(line).map((cell, index) => [names[index], cell])));
}

const rowOf = (block, column, value) => rowsOf(block).find((row) => row[column] === value) ?? {};

describe('the environment tables of the declared tests', () => {
	test('should take the test command and the unit files from the unit kind of each environment', () => {
		const block = renderEnvironmentConfigBlock(declared());

		assert.equal(rowOf(block, 'Env', 'api')['Test Command'], '`test-api`');
		assert.equal(rowOf(block, 'Env', 'api')['Unit files'], '`apps/api/src/**/*.test.ts`');
		assert.equal(rowOf(block, 'Env', 'web')['Test Command'], '—');
		assert.equal(rowOf(block, 'Env', 'jobs')['Test Command'], '—');
		assert.equal(rowOf(block, 'Env', 'jobs')['Unit files'], '—');
	});

	test('should list the gate, the unit files and the unit file run of each environment', () => {
		const block = renderEnvironmentChecksBlock(declared());
		const api = rowOf(block, 'Env', 'api');

		assert.match(api.Checks ?? '', /lint-api.*shared-check.*test-api/);
		assert.equal(api['Unit files'], '`apps/api/src/**/*.test.ts`');
		assert.equal(api['Unit file run'], '`one-api <file>`');
		assert.equal(rowOf(block, 'Env', 'web').Checks, '`shared-check`');
		assert.equal(rowOf(block, 'Env', 'jobs').Checks, '—');
		assert.equal(rowOf(block, 'Env', 'jobs')['Unit file run'], '—');
	});

	test('should show the unit projects of the unit kind', () => {
		const binding = bindingOf([environment('api', { tests: [unit('api', { unit_projects: ['fast', 'slow'] })] })]);

		assert.equal(rowOf(renderEnvironmentChecksBlock(binding), 'Env', 'api')['Unit projects'], 'fast, slow');
	});

	test('should keep the test files of the harness as the unit files of its row', () => {
		const binding = bindingOf([], { harness: 'verify-harness' });
		binding.harness = { docs: { path: 'core/', read_in_full: [] } };

		assert.equal(rowOf(renderEnvironmentChecksBlock(binding), 'Env', 'harness')['Unit files'], '`**/*.test.mjs`');
	});

	test('should give the harness row the unit file run of the first environment that has one', () => {
		const binding = bindingOf([environment('jobs'), environment('api', { tests: [unit('api')] })], { harness: 'verify-harness' });
		binding.harness = { docs: { path: 'core/', read_in_full: [] } };

		assert.equal(rowOf(renderEnvironmentChecksBlock(binding), 'Env', 'harness')['Unit file run'], '`one-api <file>`');
	});

	test('should list each kind but unit with its environment, run_file and UI mark', () => {
		const block = renderTestKindsBlock(declared());
		const rows = rowsOf(block);

		assert.equal(rows.length, 1, block);
		assert.deepEqual([rows[0].Kind, rows[0].Environment, rows[0].Run, rows[0].UI], ['e2e', 'web', '`e2e-web <file>`', 'yes']);
	});

	test('should state that there is no test kind when the environments declare only unit', () => {
		const binding = bindingOf([environment('api', { tests: [unit('api')] })]);
		binding.tests.kinds = [{ ...KIND, environment: 'api', run: 'x' }];

		assert.equal(renderTestKindsBlock(binding), 'No test kind is declared in this project.');
	});

	test('should list each distinct gate command once with the environments that run it', () => {
		const block = renderTestCommandsBlock(declared());
		const rows = block.split('\n').slice(2);
		const rowsNaming = (command) => rows.filter((row) => row.includes(`\`${command}\``));

		assert.equal(rows.length, 3, block);
		assert.equal(rowsNaming('shared-check').length, 1, block);
		assert.match(rowsNaming('shared-check')[0], /api, web/);
		assert.match(rowsNaming('test-api')[0] ?? '', /api/);
	});

	test('should allow the developer each environment its own unit file run and the session kinds', () => {
		const runs = developerAllowedRuns(declared());

		assert.ok(runs.includes('`one-api <file>`'), runs);
		assert.ok(runs.includes('`one-web <file>`'), runs);
		assert.ok(runs.includes('`e2e-web <file>`'), runs);
		assert.ok(!runs.includes('ignored'), runs);
	});
});

describe('binding.json of the declared tests', () => {
	const written = () => JSON.parse(buildAgentFactoryBinding(declared()));

	test('should hold the full gate and the unit block of each environment', () => {
		const [api, web, jobs] = written().environments;

		assert.deepEqual(api.checks, ['lint-api', 'shared-check', 'test-api']);
		assert.deepEqual(api.unit, { files: ['apps/api/src/**/*.test.ts'], run_file: 'one-api <file>' });
		assert.deepEqual(web.checks, ['shared-check']);
		assert.equal(web.unit?.run_file, 'one-web <file>');
		assert.equal(jobs.unit, undefined);
		assert.equal(api.test_command, undefined);
	});

	test('should write tests without a unit block and the kinds with their current fields', () => {
		const { tests } = written();

		assert.equal(tests.unit, undefined);
		assert.deepEqual(tests.kinds, [{ id: 'e2e', files: ['apps/web/e2e/**/*.spec.ts'], run: 'e2e-web <file>', in_session: true, captures: false }]);
	});
});

describe('the dir of the unit tests in the generated outputs', () => {
	const withDir = () => bindingOf([environment('api', { tests: [unit('api', { dir: 'apps/api' })] }), environment('jobs')]);

	test('should write the dir and the whole run of the unit block when the unit kind declares dir', () => {
		const [api] = JSON.parse(buildAgentFactoryBinding(withDir())).environments;

		assert.deepEqual(api.unit, { files: ['apps/api/src/**/*.test.ts'], run_file: 'one-api <file>', dir: 'apps/api', run: 'test-api' });
	});

	test('should show the dir of each environment in the Dir column of the environment checks', () => {
		const block = renderEnvironmentChecksBlock(withDir());

		assert.equal(rowOf(block, 'Env', 'api').Dir, '`apps/api`');
		assert.equal(rowOf(block, 'Env', 'jobs').Dir, '—');
	});
});
