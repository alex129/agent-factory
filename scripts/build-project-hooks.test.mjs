import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	buildClaudeManifest,
	buildCodexManifest,
	buildManifest,
	harnessEnvironmentOf,
	renderCodexRoleAppendices,
	renderEnvironmentChecksBlock,
} from './build/index.ts';
import { createProject, disposeFixtureProjects } from './fixture-project.mjs';
import { loadProjectBinding, parseProjectBinding } from './project-binding.ts';

after(disposeFixtureProjects);

const PROBE_HOOK = '#!/usr/bin/env bash\nexit 0\n';

function appendToBinding(root, text) {
	const file = join(root, 'harness', 'project.yaml');
	const current = readFileSync(file, 'utf8').replace(/^hooks:\n(?:[ \t]+.*\n|\n)*/m, '');
	writeFileSync(file, `${current.replace(/\s+$/, '')}\n\n${text}\n`);
}

function writeProbeHooks(root, names) {
	mkdirSync(join(root, 'harness', 'hooks'), { recursive: true });
	for (const name of names) writeFileSync(join(root, 'harness', 'hooks', `${name}.sh`), PROBE_HOOK);
}

function dispatchOf(manifest) {
	const entry = manifest.files.find((file) => file.path === '.codex/hooks/dispatch.json');
	assert.ok(entry, 'the codex build writes .codex/hooks/dispatch.json');
	return JSON.parse(entry.content.toString('utf8'));
}

describe('codex dispatch of the project hooks', () => {
	test('should list the core global and role hooks apart from the project ones when the binding declares project hooks', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-global', 'probe-reviewer', 'probe-developer', 'probe-second']);
		appendToBinding(
			root,
			'hooks:\n  global: [probe-global]\n  roles:\n    reviewer: [probe-reviewer, probe-second]\n    developer: [probe-developer]',
		);

		const dispatch = dispatchOf(buildCodexManifest(root));

		assert.deepEqual(dispatch.global, ['danger-guard']);
		assert.deepEqual(dispatch.project_global, ['probe-global']);
		assert.deepEqual(dispatch.project_roles, { reviewer: ['probe-reviewer', 'probe-second'], developer: ['probe-developer'] });
		assert.deepEqual(dispatch.roles.developer, [
			'require-run-record',
			'block-unscoped-runs developer',
			'block-test-writes',
			'block-convention-writes',
		]);
		assert.deepEqual(dispatch.roles.reviewer, ['block-source-writes', 'block-non-progress-writes', 'block-verification']);
		assert.deepEqual(dispatch.roles.orchestrator, ['block-source-writes']);
	});

	test('should keep the arguments of a project role hook entry when the entry carries arguments', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-args']);
		appendToBinding(root, 'hooks:\n  roles:\n    reviewer: ["probe-args one two"]');

		assert.deepEqual(dispatchOf(buildCodexManifest(root)).project_roles, { reviewer: ['probe-args one two'] });
	});

	test('should list no project hook and write no dispatch script when the binding declares none', async () => {
		const root = await createProject();

		const manifest = buildCodexManifest(root);

		assert.deepEqual(dispatchOf(manifest).project_global, []);
		assert.deepEqual(dispatchOf(manifest).project_roles, {});
		assert.equal(
			manifest.files.some((file) => file.path === '.codex/hooks/dispatch.sh'),
			false,
		);
	});
});

describe('managed directories of the build manifests', () => {
	test('should never list .agent-factory or a folder under it among the managed directories of any provider manifest', async () => {
		const root = await createProject();

		const dirs = [...buildClaudeManifest(root).managedDirs, ...buildCodexManifest(root).managedDirs, ...buildManifest(root).managedDirs];

		assert.ok(dirs.length > 0);
		assert.deepEqual(
			dirs.filter((dir) => dir === '.agent-factory' || dir.startsWith('.agent-factory/')),
			[],
		);
	});

	test('should not delete the installed core when the manifest of a project with an installed core is built', async () => {
		const root = await createProject();

		const manifest = buildManifest(root);

		assert.deepEqual(
			manifest.deletions.filter((entry) => entry === '.agent-factory' || entry.startsWith('.agent-factory/')),
			[],
		);
	});
});

describe('Codex harness run notes', () => {
	function bindingWith(verification) {
		const binding = structuredClone(loadProjectBinding(join(import.meta.dirname, '..', 'evals', 'fixture')));
		binding.tests.verification = { ...binding.tests.verification, ...verification };
		return binding;
	}

	test('should name the build, check and test commands in the developer note and keep no implementer or test-writer note when the binding declares all three', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: 'zz-check', harness_test: 'zz-test' }));

		for (const command of ['`zz-build`', '`zz-check`', '`zz-test`']) {
			assert.ok(notes.developer.includes(command), `${command} missing in ${notes.developer}`);
		}
		assert.equal('implementer' in notes, false);
		assert.equal('test-writer' in notes, false);
	});

	test('should name no harness test command in the developer note when the binding declares no harness_test', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: 'zz-check', harness_test: undefined }));

		assert.ok(notes.developer.includes('`zz-build`'), notes.developer);
		assert.ok(notes.developer.includes('`zz-check`'), notes.developer);
		assert.equal(notes.developer.includes('zz-test'), false);
	});

	test('should render no harness command in the developer note when the binding declares no harness command at all', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: undefined, harness_check: undefined, harness_test: undefined }));

		assert.equal(notes.developer.includes('zz-'), false);
	});

	test('should name only the declared harness command in the developer note when only harness_build is declared', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: undefined, harness_test: undefined }));

		assert.ok(notes.developer.includes('`zz-build`'), notes.developer);
		assert.equal(notes.developer.includes('zz-check'), false);
		assert.equal(notes.developer.includes('zz-test'), false);
	});
});

describe('the harness environment of the binding', () => {
	const fixtureRoot = join(import.meta.dirname, '..', 'evals', 'fixture');
	const HARNESS_SECTION = 'harness:\n  docs:\n    path: .agent-factory/core/\n    read_in_full:\n      - README.md\n';

	function bindingText() {
		return readFileSync(join(fixtureRoot, 'harness', 'project.yaml'), 'utf8');
	}

	test('should give the harness environment the docs of the binding harness section when the section exists', () => {
		const binding = parseProjectBinding(`${bindingText()}\n${HARNESS_SECTION}`);

		const environment = harnessEnvironmentOf(binding);

		assert.equal(environment.id, 'harness');
		assert.deepEqual(environment.docs, { path: '.agent-factory/core/', read_in_full: ['README.md'] });
	});

	test('should give no harness environment when the binding has no harness section', () => {
		assert.equal(harnessEnvironmentOf(parseProjectBinding(bindingText())), undefined);
	});

	test('should fail the validation naming harness.docs when tests.verification.harness is set and the binding has no harness section', () => {
		const raw = parseYaml(bindingText());
		raw.tests.verification.harness = 'zz-build && zz-check';

		assert.throws(() => parseProjectBinding(stringifyYaml(raw)), /harness\.docs/);
	});

	test('should not throw a project binding error from the build when tests.verification.harness is set and the binding has no harness section', () => {
		const binding = parseProjectBinding(bindingText());
		binding.tests.verification.harness = 'zz-build && zz-check';

		assert.doesNotThrow(() => renderEnvironmentChecksBlock(binding));
	});

	test('should add the harness row built from the harness section when tests.verification.harness is set', () => {
		const binding = parseProjectBinding(`${bindingText()}\n${HARNESS_SECTION}`);
		binding.tests.verification.harness = 'zz-build && zz-check';

		const row = renderEnvironmentChecksBlock(binding)
			.split('\n')
			.find((line) => line.startsWith('| harness |'));

		assert.ok(row?.includes('zz-build && zz-check'), row);
	});

	test('should reject a harness section whose docs lack the path when the binding is parsed', () => {
		assert.throws(() => parseProjectBinding(`${bindingText()}\nharness:\n  docs:\n    read_in_full:\n      - README.md\n`));
	});
});
