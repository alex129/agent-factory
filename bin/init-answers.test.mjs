import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { loadProjectBinding, validateProjectBinding } from '../scripts/project-binding.mjs';
import { createTempDir, disposeFixtureProjects, PACKAGE_DIR } from '../scripts/fixture-project.mjs';
import { applyInitAnswers, askInitAnswers, defaultInitAnswers } from './init-answers.mjs';

after(disposeFixtureProjects);

const BINDING_FILE = join('harness', 'project.yaml');

function scriptedPrompter(script = []) {
	const asked = [];
	const answer = (kind) => async (options) => {
		asked.push({ kind, ...options });
		const match = script.find(([pattern]) => pattern.test(options.message));
		return match === undefined ? options.initialValue : match[1];
	};
	return { asked, text: answer('text'), select: answer('select'), confirm: answer('confirm') };
}

function messages(prompter) {
	return prompter.asked.map((question) => question.message);
}

function createTemplateProject() {
	const root = createTempDir('af-answers');
	cpSync(join(PACKAGE_DIR, 'templates', 'project', 'harness'), join(root, 'harness'), { recursive: true });
	const file = join(root, BINDING_FILE);
	const binding = parseYaml(readFileSync(file, 'utf8'));
	binding.reports = { language: 'en', language_name: 'English' };
	writeFileSync(file, stringifyYaml(binding));
	return root;
}

function readBinding(root) {
	return parseYaml(readFileSync(join(root, BINDING_FILE), 'utf8'));
}

const RESOLVED = { binding: { ci: { base_branch: 'main' } }, baseBranchCandidates: ['main'] };

describe('askInitAnswers', () => {
	test('should give every question an initial value when it asks', async () => {
		const prompter = scriptedPrompter();
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		assert.ok(prompter.asked.length > 0);
		for (const question of prompter.asked) assert.notEqual(question.initialValue, undefined, question.message);
	});

	test('should ask the product, the language, the tracker, the team and the prefix and never an environment', async () => {
		const prompter = scriptedPrompter([[/tracker/i, 'linear']]);
		const detected = {
			binding: { environments: [{ id: 'web', label: 'Web', paths: ['apps/web/'] }], code_roots: ['apps/web/'], ci: { base_branch: 'main' } },
			baseBranchCandidates: ['main'],
		};
		await askInitAnswers({ detected, prompter, projectRoot: createTempDir('af-ask') });
		const asked = messages(prompter).join('\n');
		assert.match(asked, /name/i);
		assert.match(asked, /description/i);
		assert.match(asked, /language/i);
		assert.match(asked, /tracker/i);
		assert.match(asked, /team/i);
		assert.match(asked, /prefix/i);
		assert.doesNotMatch(asked, /environment/i);
	});

	test('should never ask an environment question when the detected binding has no environments', async () => {
		const prompter = scriptedPrompter();
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		assert.doesNotMatch(messages(prompter).join('\n'), /environment/i);
	});

	test('should not ask the base branch when it is resolved with one candidate', async () => {
		const prompter = scriptedPrompter();
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		assert.doesNotMatch(messages(prompter).join('\n'), /base branch/i);
	});

	test('should ask the base branch when it is unresolved', async () => {
		const prompter = scriptedPrompter();
		await askInitAnswers({ detected: { binding: {}, baseBranchCandidates: [] }, prompter, projectRoot: createTempDir('af-ask') });
		assert.match(messages(prompter).join('\n'), /base branch/i);
	});

	test('should ask the base branch when there are several candidates', async () => {
		const prompter = scriptedPrompter();
		const detected = { binding: { ci: { base_branch: 'main' } }, baseBranchCandidates: ['main', 'develop'] };
		await askInitAnswers({ detected, prompter, projectRoot: createTempDir('af-ask') });
		assert.match(messages(prompter).join('\n'), /base branch/i);
	});

	test('should ask the issue prefix with TASK- and not the team when the tracker is none', async () => {
		const prompter = scriptedPrompter([[/tracker/i, 'none']]);
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		assert.doesNotMatch(messages(prompter).join('\n'), /team/i);
		const prefix = prompter.asked.find((question) => /prefix/i.test(question.message));
		assert.equal(prefix?.initialValue, 'TASK-');
	});

	test('should write the connector operations of the preset when the binding lacks them', () => {
		const root = createTemplateProject();
		const file = join(root, BINDING_FILE);
		const existing = readBinding(root);
		for (const operation of ['read', 'children', 'find', 'set_state', 'create']) delete existing.tracker[operation];
		existing.ci.lint_files = ['custom/**/*.ts'];
		writeFileSync(file, stringifyYaml(existing));
		applyInitAnswers(root, RESOLVED, { ...defaultInitAnswers(), tracker: 'linear', team: 'ACME', issuePrefix: 'ACME-' });
		const binding = readBinding(root);
		for (const operation of ['read', 'children', 'find', 'set_state', 'create']) {
			assert.equal(binding.tracker[operation], `${operation} with the Linear connector`);
		}
		assert.deepEqual(binding.ci.lint_files, ['custom/**/*.ts']);
	});

	test('should write the file tracker when the answer is none over the template', () => {
		const root = createTemplateProject();
		applyInitAnswers(root, RESOLVED, { ...defaultInitAnswers(), tracker: 'none', issuePrefix: 'JOB-' });
		const { tracker } = readBinding(root);
		assert.equal(tracker.name, 'Task files');
		assert.equal(tracker.connector, 'none');
		assert.equal(tracker.team, 'none');
		assert.equal(tracker.issue_prefix, 'JOB-');
		assert.equal(tracker.branch_prefix, 'job-');
		assert.match(tracker.read, /tasks\/<ID>\.md/);
	});

	test('should ask the team and the issue prefix when a tracker is chosen', async () => {
		const prompter = scriptedPrompter([[/tracker/i, 'linear']]);
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		const asked = messages(prompter).join('\n');
		assert.match(asked, /team/i);
		assert.match(asked, /prefix/i);
	});

	test('should offer none as the default tracker', async () => {
		const prompter = scriptedPrompter();
		await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: createTempDir('af-ask') });
		const tracker = prompter.asked.find((question) => /tracker/i.test(question.message));
		assert.equal(tracker.initialValue, 'none');
	});
});

describe('defaultInitAnswers', () => {
	test('should produce answers that apply to the template and keep the binding valid', () => {
		const root = createTemplateProject();
		const detected = { binding: { toolchain: { package_manager: 'pnpm' } }, baseBranchCandidates: [] };
		applyInitAnswers(root, detected, defaultInitAnswers());
		const binding = readBinding(root);
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		assert.doesNotThrow(() => loadProjectBinding(root));
	});

	test('should not carry an environments choice when it produces the defaults', () => {
		assert.equal('useEnvironments' in defaultInitAnswers(), false);
	});

	test('should default the report language to English', () => {
		const root = createTemplateProject();
		const detected = { binding: {}, baseBranchCandidates: [] };
		applyInitAnswers(root, detected, defaultInitAnswers());
		const binding = readBinding(root);
		assert.equal(binding.reports.language, 'en');
		assert.equal(binding.reports.language_name, 'English');
	});
});

describe('applyInitAnswers', () => {
	test('should write the answers into the binding when they come from the prompter', async () => {
		const root = createTemplateProject();
		const prompter = scriptedPrompter([
			[/language name/i, 'Spanish'],
			[/language/i, 'es'],
			[/description/i, 'Sells things online.'],
			[/name/i, 'Acme Shop'],
			[/tracker/i, 'linear'],
			[/team/i, 'ACME'],
			[/prefix/i, 'ACME-'],
		]);
		const answers = await askInitAnswers({ detected: RESOLVED, prompter, projectRoot: root });
		applyInitAnswers(root, RESOLVED, answers);
		const binding = readBinding(root);
		assert.equal(binding.product.name, 'Acme Shop');
		assert.equal(binding.product.description, 'Sells things online.');
		assert.equal(binding.reports.language, 'es');
		assert.equal(binding.reports.language_name, 'Spanish');
		assert.equal(binding.tracker.team, 'ACME');
		assert.equal(binding.tracker.issue_prefix, 'ACME-');
	});

	test('should write the detected values and keep the template values for what is undetected', () => {
		const root = createTemplateProject();
		const detected = {
			binding: { toolchain: { package_manager: 'pnpm', unit_test_runner: 'vitest' }, ci: { base_branch: 'develop' } },
			baseBranchCandidates: ['develop'],
		};
		applyInitAnswers(root, detected, defaultInitAnswers());
		const binding = readBinding(root);
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		assert.equal(binding.toolchain.unit_test_runner, 'vitest');
		assert.equal(binding.ci.base_branch, 'develop');
		assert.equal(binding.ci.forge_cli, 'gh');
		assert.equal(binding.migrations.tool, 'none');
		assert.equal(binding.environments[0].id, 'app');
	});

	test('should keep the detected values the binding already has and write the ones it lacks when completing', () => {
		const root = createTemplateProject();
		const file = join(root, BINDING_FILE);
		const existing = readBinding(root);
		existing.toolchain.package_manager = 'yarn';
		delete existing.ci.install;
		writeFileSync(file, stringifyYaml(existing));
		const detected = { binding: { toolchain: { package_manager: 'pnpm' }, ci: { install: 'pnpm install' } }, baseBranchCandidates: [] };
		applyInitAnswers(root, detected, defaultInitAnswers(), { completing: true });
		const binding = readBinding(root);
		assert.equal(binding.toolchain.package_manager, 'yarn');
		assert.equal(binding.ci.install, 'pnpm install');
	});

	test('should keep the product agents title and telemetry of the binding when completing', () => {
		const root = createTemplateProject();
		const file = join(root, BINDING_FILE);
		const existing = readBinding(root);
		existing.product.agents_title = 'Custom title';
		existing.telemetry.receiver_id = 'custom-receiver';
		writeFileSync(file, stringifyYaml(existing));
		applyInitAnswers(root, RESOLVED, { ...defaultInitAnswers(), name: 'Acme Shop' }, { completing: true });
		const binding = readBinding(root);
		assert.equal(binding.product.agents_title, 'Custom title');
		assert.equal(binding.telemetry.receiver_id, 'custom-receiver');
	});

	test('should carry no tracker value in the defaults', () => {
		const defaults = parseYaml(readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8'));
		assert.equal(defaults.tracker, undefined);
		assert.doesNotMatch(readFileSync(join(PACKAGE_DIR, 'defaults.yaml'), 'utf8'), /^\s*tracker\./m);
	});

	test('should write the telemetry ids derived from the product name when the name is answered', () => {
		const root = createTemplateProject();
		applyInitAnswers(root, RESOLVED, { ...defaultInitAnswers(), name: 'Acme Shop' });
		const binding = readBinding(root);
		assert.equal(binding.telemetry.receiver_id, 'acme-shop-otel-receiver');
		assert.equal(binding.telemetry.events_log, '~/.cache/acme-shop/otel-events.jsonl');
	});

	test('should leave exactly one root environment with generic values when the answers are applied to the template', async () => {
		const root = createTemplateProject();
		const answers = await askInitAnswers({ detected: RESOLVED, prompter: scriptedPrompter(), projectRoot: root });
		applyInitAnswers(root, RESOLVED, answers);
		const binding = readBinding(root);
		assert.equal(binding.environments.length, 1);
		assert.equal(binding.environments[0].id, 'app');
		assert.deepEqual(binding.environments[0].paths, ['./']);
		assert.deepEqual(binding.code_roots, ['./']);
		assert.deepEqual(binding.tests.unit.files, ['**/*.test.*']);
		assert.doesNotThrow(() => loadProjectBinding(root));
		assert.doesNotThrow(() => validateProjectBinding(binding));
	});

	test('should keep the environments and the code roots of the binding when they were already changed', async () => {
		const root = createTemplateProject();
		const file = join(root, BINDING_FILE);
		const existing = readBinding(root);
		existing.environments = [
			{ ...existing.environments[0], label: 'Web', paths: ['apps/web/'] },
			{ ...existing.environments[0], id: 'api', label: 'Api', paths: ['apps/api/'] },
		];
		existing.code_roots = ['apps/web/', 'apps/api/'];
		writeFileSync(file, stringifyYaml(existing));
		const answers = await askInitAnswers({ detected: RESOLVED, prompter: scriptedPrompter(), projectRoot: root });
		applyInitAnswers(root, RESOLVED, answers);
		const binding = readBinding(root);
		assert.deepEqual(binding.environments, existing.environments);
		assert.deepEqual(binding.code_roots, ['apps/web/', 'apps/api/']);
	});

	test('should keep the template run_file when the root package has no test script', () => {
		const root = createTemplateProject();
		const template = readBinding(root);
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'acme', private: true }));
		const detected = { binding: { toolchain: { package_manager: 'pnpm' } }, baseBranchCandidates: [] };
		applyInitAnswers(root, detected, defaultInitAnswers());
		assert.equal(readBinding(root).tests.unit.run_file, template.tests.unit.run_file);
	});

	test('should leave a binding that loads and validates when the answers are applied', async () => {
		const root = createTemplateProject();
		const answers = await askInitAnswers({ detected: RESOLVED, prompter: scriptedPrompter([[/name/i, 'Acme Shop']]), projectRoot: root });
		applyInitAnswers(root, RESOLVED, answers);
		assert.doesNotThrow(() => loadProjectBinding(root));
		assert.doesNotThrow(() => validateProjectBinding(readBinding(root)));
	});
});

describe('createPrompter', () => {
	test('should throw cancelled when the user cancels a prompt', () => {
		const script =
			"import('./bin/init-answers.mjs').then(async (m) => { try { await m.createPrompter().text({ message: 'x' }); } catch (error) { console.log('ERR:' + error.message); } })";
		const result = spawnSync(process.execPath, ['-e', script], { cwd: PACKAGE_DIR, input: '\x03', encoding: 'utf8' });
		assert.match(result.stdout, /ERR:init cancelled/);
	});
});
