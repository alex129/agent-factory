import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { renderProjectBlocks } from './project-binding/blocks.ts';
import {
	gateCommands,
	migrateBindingText,
	migrateProjectBinding,
	parseProjectBinding,
	RETIRED_KEYS,
	resolveBindingReferences,
	retiredKeyHint,
	testKinds,
	unitTests,
} from './project-binding.ts';

const DEFAULTS_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'defaults.yaml');
const DEFAULTS = readFileSync(DEFAULTS_FILE, 'utf8');

const roots = [];
after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const MIGRATION_KEYS = [
	'tool',
	'folder',
	'migration_file',
	'lock_file',
	'applied_table',
	'schema',
	'seed',
	'codec',
	'codec_skill',
	'migrate_command',
	'skill',
	'rollback_runbook',
	'rollback_runbook_url',
];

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
		...overrides,
	};
}

function bindingOf(environments, tests = {}) {
	return {
		product: { name: 'Acme', description: 'd', agents_title: 'Acme', per_developer_connectors: [] },
		toolchain: { package_manager: 'pnpm', unit_test_runner: 'vitest' },
		environments,
		tests: { support: [], ui_evidence_dir: 'ui-evidence/', verification: { package_typecheck: 'tc', dist_packages: [] }, ...tests },
		migrations: Object.fromEntries(MIGRATION_KEYS.map((key) => [key, 'none'])),
		ci: { forge: 'GitHub', forge_connector: 'github' },
		conventions: [],
		code_roots: ['apps/'],
		tracker: {
			name: 'T',
			issue_prefix: '#',
			connector: 'c',
			read: 'r',
			children: 'c',
			find: 'f',
			set_state: 's',
			create: 'n',
		},
		reports: { templates: { doubt: 'd' } },
		telemetry: { receiver_id: 'a', events_log: 'b' },
	};
}

const unit = (app, overrides = {}) => ({
	id: 'unit',
	files: [`apps/${app}/src/**/*.test.ts`],
	run: `test-${app}`,
	run_file: `test-${app} <file>`,
	...overrides,
});

const e2e = (app, overrides = {}) => ({
	id: 'e2e',
	files: [`apps/${app}/e2e/**/*.spec.ts`],
	skill: 'web-e2e',
	run_file: `e2e-${app} <file>`,
	captures: false,
	in_session: false,
	...overrides,
});

const parse = (binding) => parseProjectBinding(stringifyYaml(binding));

function failureOf(run) {
	try {
		run();
	} catch (error) {
		return error.message;
	}
	return assert.fail('expected a failure');
}

describe('the tests of an environment', () => {
	test('should accept a unit kind without run, another kind, an empty list and an environment without checks', () => {
		const binding = bindingOf([
			environment('web', { checks: ['lint-web'], tests: [unit('web', { run: undefined }), e2e('web')] }),
			environment('api', { tests: [] }),
		]);
		delete binding.environments[0].tests[0].run;

		assert.doesNotThrow(() => parse(binding));
	});

	test('should require files and run_file when a unit kind lacks them', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [{ id: 'unit' }] })])));

		assert.match(message, /environments\[api\]\.tests\[unit\]\.files is missing/);
		assert.match(message, /environments\[api\]\.tests\[unit\]\.run_file is missing/);
		assert.doesNotMatch(message, /tests\[unit\]\.skill/);
	});

	test('should require skill, captures and in_session when another kind lacks them', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [{ id: 'e2e', files: [], run_file: 'x <file>' }] })])));

		for (const key of ['skill', 'captures', 'in_session']) {
			assert.match(message, new RegExp(`environments\\[api\\]\\.tests\\[e2e\\]\\.${key} is missing`));
		}
	});

	test('should refuse two kinds with the same id in one environment', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [e2e('api'), e2e('api')] })])));

		assert.match(message, /environments\[api\]\.tests.*e2e/);
		assert.match(message, /twice|unique|duplicate/i);
	});

	test('should accept ready when a test kind declares it', () => {
		const binding = bindingOf([environment('api', { tests: [e2e('api', { ready: 'prove-browser' })] })]);

		assert.doesNotThrow(() => parse(binding));
	});

	test('should require a string when ready of a test kind is not one', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [e2e('api', { ready: ['prove-browser'] })] })])));

		assert.match(message, /environments\[api\]\.tests\[e2e\]\.ready must be a string/);
	});

	test('should reject ready as an unknown key when the unit kind declares it', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [unit('api', { ready: 'prove-browser' })] })])));

		assert.match(message, /environments\[api\]\.tests\[unit\]\.ready is not a known key/);
	});

	test('should accept the same kind id in two environments', () => {
		const binding = bindingOf([environment('api', { tests: [e2e('api')] }), environment('web', { tests: [e2e('web')] })]);

		assert.doesNotThrow(() => parse(binding));
	});
});

describe('an old test key left in a binding', () => {
	const current = () => bindingOf([environment('api', { tests: [unit('api')] })]);
	const cases = [
		['environments[].test_command', (binding) => (binding.environments[0].test_command = 'x'), /test_command.*tests.*unit.*run/],
		['test_commands', (binding) => (binding.test_commands = []), /test_commands.*(checks|tests)/],
		['tests.unit', (binding) => (binding.tests.unit = { files: [], run_file: 'x' }), /tests\.unit .*environments/],
		['tests.kinds', (binding) => (binding.tests.kinds = []), /tests\.kinds.*environments/],
		['environments[].tests.unit_projects', (binding) => (binding.environments[0].tests = { unit_projects: [] }), /unit_projects.*unit/],
	];

	for (const [key, leave, replacement] of cases) {
		test(`should fail naming the replacement when ${key} is left`, () => {
			const binding = current();
			leave(binding);

			assert.match(
				failureOf(() => parse(binding)),
				replacement,
			);
		});
	}

	for (const [directive, key, replacement] of [
		['project-if', 'environments.api.test_command', /tests.*unit.*run/],
		['project-unless', 'tests.kinds', /environments/],
		['project-if', 'tests.unit.files', /environments/],
	]) {
		test(`should fail naming the file, the key and its replacement when {{${directive}:${key}}} stays in a source`, () => {
			const message = failureOf(() => renderProjectBlocks(`{{${directive}:${key}}} text`, current(), {}, 'harness/rules/api.md'));

			assert.ok(message.includes('harness/rules/api.md'), message);
			assert.ok(message.includes(key), message);
			assert.match(message.slice(message.indexOf('}}')), replacement);
		});
	}

	for (const directive of ['project-if', 'project-unless']) {
		test(`should fail naming the unit entry when {{${directive}:environments.api.tests.unit_projects}} stays in a source`, () => {
			const line = `{{${directive}:environments.api.tests.unit_projects}} text`;

			const message = failureOf(() => renderProjectBlocks(line, current(), {}, 'harness/rules/api.md'));

			assert.ok(message.includes('harness/rules/api.md'), message);
			assert.ok(message.includes('environments.api.tests.unit_projects'), message);
			assert.match(message.slice(message.indexOf('}}')), /`unit_projects` of the `unit` entry/);
		});
	}

	test('should print no undefined when the old tests mapping holds a key with no hint', () => {
		const binding = current();
		binding.environments[0].tests = { coverage_floor: 80 };

		const message = failureOf(() => parse(binding));

		assert.match(message, /environments\[api\]\.tests\.coverage_floor is not a known key/);
		assert.doesNotMatch(message, /undefined/);
	});

	test('should keep a stacked guarded line only when both keys are filled', () => {
		const render = (line) => renderProjectBlocks(line, current(), {}, 'harness/rules/api.md');

		assert.equal(render('{{project-if:product.name}} {{project-if:code_roots}} kept'), 'kept');
		assert.equal(render('{{project-if:test_kinds}} {{project-if:product.name}} dropped'), '');
		assert.equal(render('{{project-if:product.name}} {{project-if:test_kinds}} dropped'), '');
	});

	test('should map the id segment under environments and tests.kinds to its hint', () => {
		assert.match(String(retiredKeyHint('environments.api.test_command')), /unit.*run/);
		assert.match(String(retiredKeyHint('tests.kinds.e2e.run')), /run_file/);
	});

	test('should name no removed key in the hints of the retired keys', () => {
		const text = JSON.stringify(RETIRED_KEYS.filter((retired) => !/^tests\.(unit|kinds)/.test(retired.key)).map((retired) => retired.hint));

		assert.doesNotMatch(text, /tests\.kinds|tests\.unit\.run_file/);
	});
});

describe('the helpers over the declared tests', () => {
	test('should give the checks and then the unit run as the gate of an environment', () => {
		assert.deepEqual(gateCommands(environment('api', { checks: ['lint', 'build'], tests: [unit('api'), e2e('api')] })), [
			'lint',
			'build',
			'test-api',
		]);
	});

	test('should give the checks alone when the unit kind has no run', () => {
		const tests = [{ id: 'unit', files: [], run_file: 'x <file>' }];

		assert.deepEqual(gateCommands(environment('api', { checks: ['lint'], tests })), ['lint']);
	});

	test('should give an empty gate when there is no check and no kind', () => {
		assert.deepEqual(gateCommands(environment('api', { tests: [] })), []);
	});

	test('should list the unit tests of each environment that declares them', () => {
		const environments = [environment('api', { tests: [unit('api', { unit_projects: ['fast'] })] }), environment('web', { tests: [e2e('web')] })];

		assert.deepEqual(unitTests(bindingOf(environments)), [
			{ environment: 'api', files: ['apps/api/src/**/*.test.ts'], run: 'test-api', run_file: 'test-api <file>', unit_projects: ['fast'] },
		]);
	});

	test('should list every kind but unit with its environment', () => {
		const environments = [environment('api', { tests: [unit('api')] }), environment('web', { tests: [unit('web'), e2e('web')] })];

		assert.deepEqual(testKinds(bindingOf(environments)), [{ ...e2e('web'), environment: 'web' }]);
	});
});

function oldEnvironment(id, overrides = {}) {
	return environment(id, { test_command: 'pnpm test', checks: [`lint-${id}`, 'pnpm test'], tests: { unit_projects: [] }, ...overrides });
}

function oldKind(overrides = {}) {
	return {
		id: 'e2e',
		environment: 'web',
		files: ['apps/web/e2e/**/*.spec.ts'],
		skill: 'web-e2e',
		run: 'e2e <file>',
		captures: false,
		in_session: false,
		...overrides,
	};
}

function oldBinding({ environments = [oldEnvironment('api'), oldEnvironment('web')], tests = {}, ...rest } = {}) {
	return {
		...bindingOf(environments, {
			unit: { files: ['apps/api/src/**/*.test.ts', 'apps/web/**/*.test.tsx'], run_file: 'run <file>' },
			kinds: [],
			...tests,
		}),
		test_commands: [{ label: 'Unit', command: 'pnpm test' }],
		...rest,
	};
}

function convert(binding) {
	const { text, changes } = migrateBindingText(stringifyYaml(binding), DEFAULTS);
	const converted = parseYaml(text);
	return { text, changes, converted };
}

const byId = (list, id) => [list].flat().find((entry) => entry?.id === id);
const environmentOf = (binding, id) => byId(binding.environments, id);
const testOf = (binding, id, kind) => byId(environmentOf(binding, id).tests, kind);
const resolvedGate = (converted, id) => {
	const resolved = environmentOf(resolveBindingReferences(converted), id);
	const run = byId(resolved.tests, 'unit')?.run;
	return [...(resolved.checks ?? []), ...(run === undefined ? [] : [run])];
};
const oldGate = (binding, id) => environmentOf(resolveBindingReferences(binding), id).checks ?? [];
const printed = (changes, ...parts) => changes.some((change) => parts.every((part) => change.includes(part)));

describe('the conversion of an old binding', () => {
	test('should declare each environment its own unit kind and keep the gate', () => {
		const binding = oldBinding();

		const { converted } = convert(binding);

		const { unit_projects: _projects, ...apiUnit } = testOf(converted, 'api', 'unit') ?? {};
		assert.deepEqual(apiUnit, { id: 'unit', files: ['apps/api/src/**/*.test.ts'], run: 'pnpm test', run_file: 'run <file>' });
		assert.deepEqual(testOf(converted, 'web', 'unit')?.files, ['apps/web/**/*.test.tsx']);
		assert.deepEqual(environmentOf(converted, 'api').checks, ['lint-api']);
		for (const id of ['api', 'web']) assert.deepEqual(resolvedGate(converted, id), oldGate(binding, id));
		assert.equal(environmentOf(converted, 'api').test_command, undefined);
		assert.equal(converted.test_commands, undefined);
		assert.equal(converted.tests.unit, undefined);
		assert.equal(converted.tests.kinds, undefined);
		assert.doesNotThrow(() => parseProjectBinding(stringifyYaml(converted)));
	});

	test('should give a glob to every environment whose path contains it or is contained by it', () => {
		const binding = oldBinding({ tests: { unit: { files: ['**/*.test.ts', 'apps/web/src/**/*.ui.ts'], run_file: 'run <file>' } } });

		const { converted } = convert(binding);

		assert.deepEqual(testOf(converted, 'api', 'unit')?.files, ['**/*.test.ts']);
		assert.deepEqual(testOf(converted, 'web', 'unit')?.files, ['**/*.test.ts', 'apps/web/src/**/*.ui.ts']);
	});

	test('should move unit_projects into the unit kind', () => {
		const binding = oldBinding({ environments: [oldEnvironment('api', { tests: { unit_projects: ['fast'] } })] });

		const { converted } = convert(binding);

		assert.deepEqual(testOf(converted, 'api', 'unit')?.unit_projects, ['fast']);
	});

	test('should declare no unit kind and keep the checks whole when no glob matches the environment', () => {
		const binding = oldBinding({ environments: [oldEnvironment('api'), oldEnvironment('jobs')] });

		const { converted } = convert(binding);

		assert.deepEqual(environmentOf(converted, 'jobs').tests, []);
		assert.deepEqual(environmentOf(converted, 'jobs').checks, ['lint-jobs', 'pnpm test']);
		assert.equal(environmentOf(converted, 'jobs').test_command, undefined);
	});

	test('should move each kind into its environment with run as run_file and no environment key', () => {
		const binding = oldBinding({ tests: { kinds: [oldKind({ dir: 'apps/web', before: ['up'], checks: ['tc <files>'] })] } });

		const { converted } = convert(binding);

		assert.deepEqual(testOf(converted, 'web', 'e2e'), {
			id: 'e2e',
			files: ['apps/web/e2e/**/*.spec.ts'],
			skill: 'web-e2e',
			run_file: 'e2e <file>',
			dir: 'apps/web',
			before: ['up'],
			checks: ['tc <files>'],
			captures: false,
			in_session: false,
		});
	});

	test('should compare resolved values when a check holds the test command as a reference', () => {
		const environments = [oldEnvironment('api', { checks: ['lint-api', '{{project:environments.api.test_command}}'] })];
		const binding = oldBinding({ environments, test_commands: [] });

		const { converted } = convert(binding);

		assert.deepEqual(environmentOf(converted, 'api').checks, ['lint-api']);
		assert.deepEqual(resolvedGate(converted, 'api'), ['lint-api', 'pnpm test']);
	});

	test('should run the test command last and print it when a check followed it', () => {
		const binding = oldBinding({ environments: [oldEnvironment('api', { checks: ['pnpm test', 'build-api'] })] });

		const { converted, changes } = convert(binding);

		assert.deepEqual(resolvedGate(converted, 'api'), ['build-api', 'pnpm test']);
		assert.ok(printed(changes, 'pnpm test', 'last'), JSON.stringify(changes));
	});

	test('should leave unit without run and print the removed command when the gate did not run it', () => {
		const environments = [oldEnvironment('api', { test_command: 'slow-suite', checks: ['lint-api'] })];
		const binding = oldBinding({ environments, test_commands: [] });

		const { converted, changes } = convert(binding);

		assert.equal(testOf(converted, 'api', 'unit')?.run_file, 'run <file>');
		assert.equal(testOf(converted, 'api', 'unit')?.run, undefined);
		assert.deepEqual(resolvedGate(converted, 'api'), ['lint-api']);
		assert.ok(printed(changes, 'slow-suite'), JSON.stringify(changes));
	});

	test('should convert after the renames when scoped_checks and unit_file_run are present', () => {
		const api = oldEnvironment('api', { scoped_checks: ['lint-api', 'pnpm test'] });
		delete api.checks;
		const binding = oldBinding({ environments: [api] });
		delete binding.tests.unit.run_file;
		binding.tests.verification.unit_file_run = 'old-run <file>';

		const { converted } = convert(binding);

		assert.deepEqual(resolvedGate(converted, 'api'), ['lint-api', 'pnpm test']);
		assert.equal(testOf(converted, 'api', 'unit')?.run_file, 'old-run <file>');
		assert.equal(environmentOf(converted, 'api').scoped_checks, undefined);
		assert.equal(converted.tests.verification.unit_file_run, undefined);
	});

	test('should repoint a reference to a moved key and inline one with no single new place', () => {
		const binding = oldBinding({
			environments: [oldEnvironment('api'), oldEnvironment('web', { test_command: 'slow-suite', checks: [] })],
			tests: { kinds: [oldKind()] },
			note: {
				command: '{{project:environments.api.test_command}}',
				run: '{{project:tests.kinds.e2e.run}}',
				skill: '{{project:tests.kinds.e2e.skill}}',
				where: '{{project:tests.kinds.e2e.environment}}',
				file: '{{project:tests.unit.run_file}}',
				globs: '{{project:tests.unit.files}}',
				removed: '{{project:environments.web.test_command}}',
			},
		});

		const { converted } = convert(binding);

		assert.deepEqual(converted.note, {
			command: '{{project:environments.api.tests.unit.run}}',
			run: '{{project:environments.web.tests.e2e.run_file}}',
			skill: '{{project:environments.web.tests.e2e.skill}}',
			where: 'web',
			file: 'run <file>',
			globs: 'apps/api/src/**/*.test.ts, apps/web/**/*.test.tsx',
			removed: 'slow-suite',
		});
	});

	test('should rewrite the references of the instructions, the rules and the slots', () => {
		const root = mkdtempSync(join(tmpdir(), 'convert-'));
		roots.push(root);
		const binding = oldBinding({ tests: { kinds: [oldKind()] } });
		const sources = ['harness/instructions.md', 'harness/rules/api.md', 'harness/slots/extra.md'];
		const text = [
			'Run {{project:environments.api.test_command}} and {{project:tests.kinds.e2e.run}} with {{project:tests.unit.run_file}}.',
			'{{project-if:environments.api.test_command}} kept',
			'',
		].join('\n');
		for (const file of ['harness/project.yaml', ...sources]) {
			mkdirSync(dirname(join(root, file)), { recursive: true });
			writeFileSync(join(root, file), file.endsWith('.yaml') ? stringifyYaml(binding) : text);
		}

		migrateProjectBinding(root, DEFAULTS_FILE);

		for (const file of sources) {
			assert.equal(
				readFileSync(join(root, file), 'utf8'),
				[
					'Run {{project:environments.api.tests.unit.run}} and {{project:environments.web.tests.e2e.run_file}} with run <file>.',
					'{{project-if:environments.api.test_command}} kept',
					'',
				].join('\n'),
				file,
			);
		}
	});

	test('should remove and print a full test command that no gate runs', () => {
		const binding = oldBinding({
			test_commands: [
				{ label: 'Unit', command: 'pnpm test' },
				{ label: 'All', command: 'lint-everything' },
			],
		});

		const { converted, changes } = convert(binding);

		assert.equal(converted.test_commands, undefined);
		assert.ok(printed(changes, 'lint-everything'), JSON.stringify(changes));
	});

	test('should drop and print with its value any other key of the old tests mapping', () => {
		const binding = oldBinding({ environments: [oldEnvironment('api', { tests: { unit_projects: [], coverage_floor: 'eighty' } })] });

		const { converted, changes } = convert(binding);

		assert.ok(Array.isArray(environmentOf(converted, 'api').tests));
		assert.ok(!JSON.stringify(environmentOf(converted, 'api')).includes('coverage_floor'));
		assert.ok(printed(changes, 'coverage_floor', 'eighty'), JSON.stringify(changes));
	});

	test('should keep the old keys and name the problem when a kind names an undeclared environment', () => {
		const binding = oldBinding({ tests: { kinds: [oldKind({ environment: 'nowhere' })] } });

		const { text, converted } = convert(binding);

		assert.equal(converted.tests.kinds.length, 1);
		assert.equal(environmentOf(converted, 'api').test_command, 'pnpm test');
		assert.match(
			failureOf(() => parseProjectBinding(text)),
			/nowhere/,
		);
	});

	test('should keep the old keys and name the problem when an old kind has the id unit', () => {
		const binding = oldBinding({ tests: { kinds: [oldKind({ id: 'unit' })] } });

		const { text, converted } = convert(binding);

		assert.equal(converted.tests.kinds.length, 1);
		assert.match(
			failureOf(() => parseProjectBinding(text)),
			/reserved/,
		);
	});

	test('should keep the old keys when a reference does not resolve', () => {
		const binding = oldBinding({ note: '{{project:nope}}' });

		const { text, converted } = convert(binding);

		assert.equal(environmentOf(converted, 'api').test_command, 'pnpm test');
		assert.match(
			failureOf(() => parseProjectBinding(text)),
			/nope/,
		);
	});

	test('should change and print nothing on a second run', () => {
		const binding = oldBinding({ tests: { kinds: [oldKind()] } });
		const first = convert(binding);
		assert.equal(first.converted.tests.kinds, undefined);

		const second = migrateBindingText(first.text, DEFAULTS);

		assert.deepEqual(second.changes, []);
		assert.equal(second.text, first.text);
	});

	test('should leave a token of an undeclared kind as it is and rewrite every other source', () => {
		const root = mkdtempSync(join(tmpdir(), 'convert-'));
		roots.push(root);
		const guarded = '{{project-if:tests.kinds.e2e.run}} Run {{project:tests.kinds.e2e.run}}';
		const files = {
			'harness/project.yaml': stringifyYaml(oldBinding()),
			'harness/rules/api.md': `${guarded}\n`,
			'harness/slots/extra.md': 'Run {{project:environments.api.test_command}}.\n',
		};
		for (const [file, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, file)), { recursive: true });
			writeFileSync(join(root, file), text);
		}

		migrateProjectBinding(root, DEFAULTS_FILE);

		assert.equal(readFileSync(join(root, 'harness/rules/api.md'), 'utf8'), `${guarded}\n`);
		assert.equal(readFileSync(join(root, 'harness/slots/extra.md'), 'utf8'), 'Run {{project:environments.api.tests.unit.run}}.\n');
	});

	test('should keep the unit tests of an environment whose path is the root', () => {
		const binding = oldBinding({
			environments: [oldEnvironment('api', { paths: ['.'] })],
			tests: { unit: { files: ['src/**/*.test.ts'], run_file: 'run <file>' } },
		});

		const { converted } = convert(binding);

		assert.deepEqual(testOf(converted, 'api', 'unit')?.files, ['src/**/*.test.ts']);
		assert.equal(testOf(converted, 'api', 'unit')?.run, 'pnpm test');
	});

	test('should write the value of a test command shared through a YAML alias', () => {
		const binding = oldBinding();
		for (const entry of binding.environments) {
			entry.test_command = 'SHARED';
			entry.checks = ['SHARED'];
		}
		binding.test_commands = [];
		const text = stringifyYaml(binding)
			.replace('test_command: SHARED', 'test_command: &t pnpm test')
			.replaceAll('test_command: SHARED', 'test_command: *t')
			.replaceAll('- SHARED', '- *t');

		const migrated = migrateBindingText(text, DEFAULTS).text;
		const converted = parseYaml(migrated);

		assert.equal(testOf(converted, 'api', 'unit')?.run, 'pnpm test');
		assert.equal(testOf(converted, 'web', 'unit')?.run, 'pnpm test');
		assert.doesNotThrow(() => parseProjectBinding(migrated));
	});

	test('should repoint a shared kind id to the environment it resolved to before', () => {
		const binding = oldBinding({
			tests: { kinds: [oldKind({ run: 'A <file>' }), oldKind({ environment: 'api', run: 'B <file>' })] },
			note: '{{project:tests.kinds.e2e.run}}',
		});

		const { converted } = convert(binding);

		assert.equal(converted.note, '{{project:environments.web.tests.e2e.run_file}}');
	});

	test('should print the unit glob and the run_file it drops and claim no move', () => {
		const binding = oldBinding({ tests: { unit: { files: ['tools/**/*.test.ts'], run_file: 'x <file>' } } });

		const { changes } = convert(binding);

		assert.ok(printed(changes, 'removed', 'tools/**/*.test.ts'), JSON.stringify(changes));
		assert.ok(printed(changes, 'removed', 'run_file', 'x <file>'), JSON.stringify(changes));
		assert.ok(!changes.some((change) => change.startsWith('moved tests.unit')), JSON.stringify(changes));
	});

	test('should add no old key back to a converted binding from the defaults', () => {
		const binding = bindingOf([environment('api', { tests: [unit('api')] })]);

		const { converted } = convert(binding);

		assert.equal(converted.tests.unit, undefined);
		assert.equal(converted.tests.kinds, undefined);
	});
});

describe('the dir of the unit tests', () => {
	test('should accept a dir on the unit entry and list it with the unit tests', () => {
		const binding = bindingOf([environment('api', { tests: [unit('api', { dir: 'apps/api' })] })]);

		const parsed = parse(binding);

		assert.equal(unitTests(parsed)[0].dir, 'apps/api');
	});

	test('should refuse a dir that is not a string on the unit entry', () => {
		const message = failureOf(() => parse(bindingOf([environment('api', { tests: [unit('api', { dir: ['apps/api'] })] })])));

		assert.match(message, /tests\[unit\]\.dir/);
		assert.match(message, /string/);
	});
});
