import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { build } from '../bin/generate.ts';
import {
	buildManifest,
	checkBindingPlaceholders,
	renderCodexAgentsAppendix,
	renderCodexRoleAppendices,
	renderEnvironmentChecksBlock,
} from './build/index.ts';
import { createProject, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';
import { loadProjectBinding, optionalBindingKeys, validateProjectBinding } from './project-binding.ts';

after(disposeFixtureProjects);

const TEMPLATE = join(PACKAGE_DIR, 'templates', 'project', 'harness', 'project.yaml');
const TEMPLATE_INSTRUCTIONS = join(PACKAGE_DIR, 'templates', 'project', 'harness', 'instructions.md');
const BINDING_FILE = 'harness/project.yaml';
const PROBE_HOOK = '#!/usr/bin/env bash\nexit 0\n';

function isObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isAcceptable(projectRoot, binding) {
	try {
		validateProjectBinding(binding);
		return checkBindingPlaceholders(projectRoot, binding).length === 0;
	} catch {
		return false;
	}
}

function pruneOptional(node, binding, projectRoot) {
	if (Array.isArray(node)) {
		for (const item of node) pruneOptional(item, binding, projectRoot);
		return;
	}
	if (!isObject(node)) return;
	for (const key of Object.keys(node)) {
		const removed = node[key];
		delete node[key];
		if (!isAcceptable(projectRoot, binding)) {
			node[key] = removed;
			pruneOptional(removed, binding, projectRoot);
		}
	}
}

async function smallestBinding() {
	const projectRoot = await createProject();
	rmSync(join(projectRoot, 'harness', 'rules'), { recursive: true, force: true });
	writeProjectFile(projectRoot, 'harness/instructions.md', readFileSync(TEMPLATE_INSTRUCTIONS, 'utf8'));
	const binding = parseYaml(readFileSync(TEMPLATE, 'utf8'));
	pruneOptional(binding, binding, projectRoot);
	return binding;
}

function removeKeyPath(binding, path) {
	const segments = path.split('.');
	const last = segments.pop();
	let targets = [binding];
	for (const segment of segments) {
		const isList = segment.endsWith('[]');
		const name = isList ? segment.slice(0, -2) : segment;
		targets = targets.flatMap((target) => {
			const child = target?.[name];
			if (isList) return Array.isArray(child) ? child : [];
			return child === undefined ? [] : [child];
		});
	}
	const isList = last.endsWith('[]');
	for (const target of targets) delete target[isList ? last.slice(0, -2) : last];
}

function fullBinding() {
	const binding = parseYaml(readFileSync(TEMPLATE, 'utf8'));
	binding.hooks = { global: ['probe-hook'], session_start: ['probe-hook'], stop: ['probe-hook'], roles: { reviewer: ['probe-hook'] } };
	binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
	binding.environments[0].ui = { source: 'src' };
	binding.environments[0].checks = ['npm test'];
	binding.tests.services_check = 'npm run services';
	binding.tests.verification = {
		...binding.tests.verification,
		dist_build: 'npm run build',
		harness_build: 'node bin/agent-factory.mjs build',
		harness_check: 'node bin/agent-factory.mjs check',
		harness_test: 'npm test',
		harness: 'npm test',
	};
	binding.environments[0].tests.push({
		id: 'e2e',
		files: ['e2e/**/*.spec.ts'],
		skill: 'e2e-testing',
		run_file: 'npm run e2e -- <file>',
		dir: 'e2e',
		before: ['npm run seed'],
		checks: ['npm run e2e:lint'],
		captures: true,
		in_session: true,
	});
	binding.tracker = {
		...binding.tracker,
		project: 'my-project',
	};
	binding.graph = {
		setup: 'graphify .',
		install: 'npm i graph',
		install_fallback: 'npm i -g graph',
		covers: 'src/',
	};
	binding.role_skills = { reviewer: [] };
	binding.lsp = { languages: ['typescript'] };
	return binding;
}

function writeBinding(root, binding) {
	writeFileSync(join(root, BINDING_FILE), stringifyYaml(binding));
}

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(join(file, '..'), { recursive: true });
	writeFileSync(file, content);
}

async function projectWith(binding) {
	const root = await createProject();
	rmSync(join(root, 'harness', 'rules'), { recursive: true, force: true });
	writeProjectFile(root, 'harness/instructions.md', readFileSync(TEMPLATE_INSTRUCTIONS, 'utf8'));
	writeProjectFile(root, 'harness/hooks/probe-hook.sh', PROBE_HOOK);
	writeBinding(root, binding);
	return root;
}

describe('build with the smallest and the fullest valid binding', () => {
	test('should build without errors when the binding holds only the required keys', async () => {
		const root = await projectWith(await smallestBinding());
		assert.doesNotThrow(() => buildManifest(root));
	});

	test('should keep no key that only guarded core lines use when the binding holds only the required keys', async () => {
		const binding = await smallestBinding();
		assert.equal(binding.graph, undefined);
		assert.equal(binding.tracker.project, undefined);
		assert.equal(binding.tests.services_check, undefined);
	});

	test('should build without errors when the binding sets every optional key and section', async () => {
		const root = await projectWith(fullBinding());
		assert.doesNotThrow(() => buildManifest(root));
	});

	test('should write the generated files when the binding holds only the required keys', async () => {
		const root = await projectWith(await smallestBinding());
		assert.doesNotThrow(() => build({ projectRoot: root }));
	});

	test('should build without errors when the graph section has no setup and no covers', async () => {
		const binding = fullBinding();
		delete binding.graph.setup;
		delete binding.graph.covers;
		const root = await projectWith(binding);
		assert.doesNotThrow(() => buildManifest(root));
	});

	test('should write the guarded graph lines when the graph section sets setup and covers and skip them when it lacks both', async () => {
		const generated = (binding) =>
			projectWith(binding).then((root) =>
				buildManifest(root)
					.files.map((file) => file.content.toString('utf8'))
					.join('\n'),
			);
		const withKeys = fullBinding();
		const without = fullBinding();
		delete without.graph.setup;
		delete without.graph.covers;

		const full = await generated(withKeys);
		const bare = await generated(without);

		assert.ok(full.includes(`Bash also runs the graph restore command \`${withKeys.graph.setup}\``));
		assert.ok(full.includes(`The graph covers ${withKeys.graph.covers} only`));
		assert.ok(!bare.includes('Bash also runs the graph restore command'));
		assert.ok(!bare.includes('The graph covers'));
	});

	test('should build without errors when the binding has no graph section', async () => {
		const binding = fullBinding();
		delete binding.graph;
		const root = await projectWith(binding);
		assert.doesNotThrow(() => buildManifest(root));
	});
});

const GRAPH_WORD = /\bgraph(ify)?\b/i;
const MODULE_GRAPH = /module graph/gi;
const GENERATED_TEXT = /^\.(claude|codex)\/(agents|agent-modes|skills)\//;
const SETUP_SKILL = /^\.(claude|codex)\/skills\/setup\//;

function generatedFiles(root) {
	return buildManifest(root).files.map((file) => ({ path: file.path, text: file.content.toString('utf8') }));
}

function fileAt(files, path) {
	const found = files.find((file) => file.path === path);
	assert.ok(found, `${path} is not generated`);
	return found.text;
}

describe('the code graph in the generated text', () => {
	test('should name the code graph in no generated role, mode or skill when the binding has no graph section', async () => {
		const root = await projectWith(await smallestBinding());
		const named = generatedFiles(root)
			.filter((file) => GENERATED_TEXT.test(file.path) && !SETUP_SKILL.test(file.path))
			.filter((file) => GRAPH_WORD.test(file.text.replace(MODULE_GRAPH, '')))
			.map((file) => file.path);
		assert.deepEqual(named, []);
	});

	test('should ask about the graph in the generated setup skill when the binding has no graph section', async () => {
		const files = generatedFiles(await projectWith(await smallestBinding()));
		assert.ok(GRAPH_WORD.test(fileAt(files, '.claude/skills/setup/SKILL.md')));
	});

	test('should keep graphify explain in the reviewer and in the orchestrator plan step when the binding has a graph section', async () => {
		const files = generatedFiles(await projectWith(fullBinding()));
		assert.ok(fileAt(files, '.claude/agents/reviewer.md').includes('graphify explain'));
		assert.ok(fileAt(files, '.claude/agent-modes/orchestrator/steps/plan.md').includes('graphify explain'));
	});

	test('should keep the Graph section of the review core when the binding has a graph section', async () => {
		const files = generatedFiles(await projectWith(fullBinding()));
		assert.ok(/^## Graph$/m.test(fileAt(files, '.claude/agents/reviewer.md')));
	});
});

const namingReferences = async (binding) =>
	generatedFiles(await projectWith(binding))
		.filter((file) => file.text.includes('refs.mjs'))
		.map((file) => file.path);

describe('the references command in the generated text', () => {
	test('should name refs.mjs in no generated file when the binding has no lsp section', async () => {
		const binding = fullBinding();
		delete binding.lsp;

		assert.deepEqual(await namingReferences(binding), []);
	});

	test('should name refs.mjs to the roles that run it when the binding has an lsp section', async () => {
		const named = await namingReferences(fullBinding());

		for (const path of [
			'.claude/agents/orchestrator.md',
			'.claude/agents/finding-verifier.md',
			'.claude/agent-modes/orchestrator/steps/plan.md',
			'.claude/agent-modes/orchestrator/steps/blast-radius.md',
		])
			assert.ok(named.includes(path), `${path} does not name refs.mjs: ${named.join(', ')}`);
	});
});

const DEPENDENT_KEYS = { harness: ['tests.verification.harness'] };

describe('build without one optional key of the binding', () => {
	for (const path of optionalBindingKeys()) {
		test(`should report no missing key and build when the full binding lacks ${path}`, async () => {
			const binding = fullBinding();
			removeKeyPath(binding, path);
			for (const dependent of DEPENDENT_KEYS[path] ?? []) removeKeyPath(binding, dependent);
			const root = await projectWith(binding);
			assert.deepEqual(checkBindingPlaceholders(root, binding), []);
			assert.doesNotThrow(() => buildManifest(root));
		});
	}
});

const NONE_KEYS = [
	'ci.workflows.nightly',
	'ci.workflow_files.nightly',
	'ci.names.burn_in',
	'ci.names.update_visual_baselines',
	'ci.names.nightly_failures',
	'ci.labels.update_visual_baselines',
	'ci.labels.nightly_repair',
	'ci.nightly_failures.begin',
	'ci.nightly_failures.end',
	'ci.ui_evidence.branch',
	'ci.ui_evidence.comment_marker',
	'ci.artifacts.e2e_reports',
	'ci.pre_commit',
	'ci.pre_commit_format',
	'ci.format_files',
	'ci.lint_files',
	'tracker.team',
	'tracker.connector',
	'reports.progress_clean',
];

function setKeyPath(binding, path, value) {
	const segments = path.split('.');
	const last = segments.pop();
	let target = binding;
	for (const segment of segments) {
		target[segment] ??= {};
		target = target[segment];
	}
	target[last] = value;
}

function allNoneBinding() {
	const binding = parseYaml(readFileSync(TEMPLATE, 'utf8'));
	for (const path of NONE_KEYS) setKeyPath(binding, path, 'none');
	return binding;
}

describe('binding values of none in the generated text', () => {
	test('should build and render no none in backticks in the environment-checks block and the Codex appendix when every none-able key is none', async () => {
		const binding = allNoneBinding();
		const root = await projectWith(binding);
		let files;
		assert.doesNotThrow(() => {
			files = generatedFiles(root);
		});
		const appendices = [
			renderEnvironmentChecksBlock(binding),
			renderCodexAgentsAppendix(binding),
			...Object.values(renderCodexRoleAppendices(binding)),
		].join('\n');
		assert.ok(!appendices.includes('`none`'), 'the environment-checks block or a Codex appendix holds a none in backticks');
		assert.ok(files.length > 0);
	});

	test('should list only the harness command in the harness row of the environment-checks block when ci.lint_files is none', () => {
		const binding = allNoneBinding();
		binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
		binding.tests.verification.harness = 'node --test';
		const row = renderEnvironmentChecksBlock(binding)
			.split('\n')
			.find((line) => line.startsWith('| harness |'));
		assert.ok(row, 'the harness row is missing');
		assert.ok(row.endsWith('| `node --test` |'), row);
		assert.ok(!row.includes('none'), row);
	});

	test('should name no mcp__none__ tool in any generated text when tracker.connector is none', async () => {
		const root = await projectWith(allNoneBinding());
		const named = generatedFiles(root)
			.filter((file) => file.text.includes('mcp__none__'))
			.map((file) => file.path);
		assert.deepEqual(named, []);
	});

	test('should fail the build naming the file and the key when a project slot holds an unguarded token valued none', async () => {
		const binding = allNoneBinding();
		binding.migrations.tool = 'none';
		const root = await projectWith(binding);
		writeProjectFile(root, 'harness/slots/orchestrator.md', 'Migrations run with {{project:migrations.tool}}.\n');
		let message = 'no failure';
		try {
			buildManifest(root);
		} catch (error) {
			message = String(error?.message ?? error);
		}
		assert.ok(
			message.includes('harness/slots/orchestrator.md: {{project:migrations.tool}} is none here: guard the line with {{project-if:migrations.tool}}'),
			message,
		);
	});

	test('should build when a project slot guards a token valued none with project-if', async () => {
		const binding = allNoneBinding();
		const root = await projectWith(binding);
		writeProjectFile(root, 'harness/slots/orchestrator.md', '{{project-if:migrations.tool}} Migrations run with {{project:migrations.tool}}.\n');
		assert.doesNotThrow(() => buildManifest(root));
	});
});

describe('checkBindingPlaceholders', () => {
	const MISSING_KEY = 'ci.forge_cli';

	test('should return no problem when the binding holds every key the core text uses', async () => {
		const root = await createProject();
		assert.deepEqual(checkBindingPlaceholders(root, loadProjectBinding(root)), []);
	});

	test('should name the key, the core file and the fix when the binding lacks an unguarded key of the core text', async () => {
		const root = await createProject();
		const binding = loadProjectBinding(root);
		delete binding.ci.forge_cli;
		const problems = JSON.stringify(checkBindingPlaceholders(root, binding));
		assert.ok(problems.includes(MISSING_KEY), problems);
		assert.ok(/roles\/orchestrator\.md/.test(problems), problems);
		assert.ok(problems.includes(`add \`${MISSING_KEY}\` to harness/project.yaml`), problems);
	});

	test('should name the project instructions file when it uses a key the binding lacks', async () => {
		const root = await createProject();
		const file = join(root, 'harness', 'instructions.md');
		writeFileSync(file, `${readFileSync(file, 'utf8')}\nUses {{project:tracker.no_such_key_zz}}.\n`);
		const problems = JSON.stringify(checkBindingPlaceholders(root, loadProjectBinding(root)));
		assert.ok(problems.includes('tracker.no_such_key_zz'), problems);
		assert.ok(problems.includes('harness/instructions.md'), problems);
	});

	test('should name the slot file when a project slot uses a key the binding lacks', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/slots/orchestrator.md', 'Slot uses {{project:tracker.no_such_key_zz}}.\n');
		const problems = JSON.stringify(checkBindingPlaceholders(root, loadProjectBinding(root)));
		assert.ok(problems.includes('tracker.no_such_key_zz'), problems);
		assert.ok(problems.includes('harness/slots/orchestrator.md'), problems);
	});
});

describe('build with a dir on the unit tests', () => {
	test('should build without errors when the unit entry of the full binding declares dir', async () => {
		const binding = fullBinding();
		binding.environments[0].tests.find((entry) => entry.id === 'unit').dir = 'src';
		const root = await projectWith(binding);

		assert.doesNotThrow(() => buildManifest(root));
	});
});
