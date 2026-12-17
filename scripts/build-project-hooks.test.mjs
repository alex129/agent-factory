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
	PROJECT_BLOCK_RENDERERS,
	renderCodexRoleAppendices,
	renderEnvironmentChecksBlock,
} from './build.mjs';
import { createProject, disposeFixtureProjects } from './fixture-project.mjs';
import { loadProjectBinding, parseProjectBinding, renderProjectBlocks } from './project-binding.mjs';

after(disposeFixtureProjects);

const PROBE_HOOK = '#!/usr/bin/env bash\nexit 0\n';
const GLOBAL_MARKER = '# project-global-hooks\n';
const ROLE_MARKER = '# project-role-hooks\n';
const DISPATCH_SOURCE = join('.agent-factory', 'core', 'hooks', 'codex-dispatch.sh');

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
	const entry = manifest.files.find((file) => file.path === '.codex/hooks/dispatch.sh');
	return entry.content.toString('utf8');
}

describe('codex dispatch of the project hooks', () => {
	test('should dispatch each project role hook inside an arm of its role after the core case when the binding declares per-role hooks', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-reviewer', 'probe-implementer', 'probe-second']);
		appendToBinding(root, 'hooks:\n  roles:\n    reviewer: [probe-reviewer, probe-second]\n    implementer: [probe-implementer]');

		const dispatch = dispatchOf(buildCodexManifest(root));

		const armsStart = dispatch.indexOf('case "$agent_type" in\n  reviewer)\n');
		assert.notEqual(armsStart, -1, dispatch);
		assert.ok(armsStart > dispatch.lastIndexOf('esac\n', armsStart - 1), 'the project arms come after the core case');
		const arms = dispatch.slice(armsStart, dispatch.indexOf('esac\n', armsStart));
		assert.ok(arms.includes('  reviewer)\n    run_project_hook probe-reviewer.sh\n    run_project_hook probe-second.sh\n    ;;\n'), arms);
		assert.ok(arms.includes('  implementer)\n    run_project_hook probe-implementer.sh\n    ;;\n'), arms);
	});

	test('should keep the arguments of a project role hook entry on its run_project_hook line when the entry carries arguments', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-args']);
		appendToBinding(root, 'hooks:\n  roles:\n    reviewer: ["probe-args one two"]');

		const dispatch = dispatchOf(buildCodexManifest(root));

		assert.ok(dispatch.includes('  reviewer)\n    run_project_hook probe-args.sh one two\n    ;;\n'), dispatch);
	});

	test('should leave the role marker line out of the arms and add no extra case when the binding declares no per-role hooks', async () => {
		const root = await createProject();

		const dispatch = dispatchOf(buildCodexManifest(root));

		assert.equal(dispatch.includes('run_project_hook probe'), false);
		assert.equal((dispatch.match(/case "\$agent_type" in/g) ?? []).length, 1, 'only the core case remains');
	});

	test('should fail the build naming the role marker when the core dispatch has no role marker line and the binding declares a role hook', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-reviewer']);
		appendToBinding(root, 'hooks:\n  roles:\n    reviewer: [probe-reviewer]');
		const dispatchFile = join(root, DISPATCH_SOURCE);
		const source = readFileSync(dispatchFile, 'utf8');
		assert.ok(source.includes(ROLE_MARKER), 'the core dispatch declares the role marker');
		writeFileSync(dispatchFile, source.replace(ROLE_MARKER, ''));

		assert.throws(
			() => buildCodexManifest(root),
			(error) => error.message.includes('project-role-hooks') && error.message.includes('codex-dispatch.sh'),
		);
	});

	test('should fail the build naming the global marker when the core dispatch has no global marker line and the binding declares a global hook', async () => {
		const root = await createProject();
		writeProbeHooks(root, ['probe-global']);
		appendToBinding(root, 'hooks:\n  global: [probe-global]');
		const dispatchFile = join(root, DISPATCH_SOURCE);
		writeFileSync(dispatchFile, readFileSync(dispatchFile, 'utf8').replace(GLOBAL_MARKER, ''));

		assert.throws(
			() => buildCodexManifest(root),
			(error) => error.message.includes('project-global-hooks') && error.message.includes('codex-dispatch.sh'),
		);
	});

	test('should not require the markers when the binding declares no project hook that needs them', async () => {
		const root = await createProject();
		const dispatchFile = join(root, DISPATCH_SOURCE);
		writeFileSync(dispatchFile, readFileSync(dispatchFile, 'utf8').replace(GLOBAL_MARKER, '').replace(ROLE_MARKER, ''));

		assert.doesNotThrow(() => buildCodexManifest(root));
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

	test('should name the build, check and test commands in the implementer note and the test command in the test-writer note when the binding declares all three', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: 'zz-check', harness_test: 'zz-test' }));

		assert.ok(
			notes.implementer.includes('In a batch of the `harness` environment you may also run `zz-build`, `zz-check` and `zz-test`'),
			notes.implementer,
		);
		assert.ok(notes.implementer.includes('a harness red row runs only through `zz-test`'), notes.implementer);
		assert.ok(notes['test-writer'].includes('On a harness test task you may also run `zz-test`.'), notes['test-writer']);
	});

	test('should name no harness test command and no red-row rule in either note when the binding declares no harness_test', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: 'zz-check', harness_test: undefined }));

		assert.ok(notes.implementer.includes('you may also run `zz-build` and `zz-check`.'), notes.implementer);
		assert.equal(notes.implementer.includes('red row'), false);
		assert.equal(notes['test-writer'].includes('harness test task'), false);
		assert.equal(notes['test-writer'].includes('zz-'), false);
	});

	test('should render neither harness sentence when the binding declares no harness command at all', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: undefined, harness_check: undefined, harness_test: undefined }));

		assert.equal(notes.implementer.includes('`harness` environment'), false);
		assert.equal(notes['test-writer'].includes('harness test task'), false);
	});

	test('should list a single harness command without a conjunction when only harness_build is declared', () => {
		const notes = renderCodexRoleAppendices(bindingWith({ harness_build: 'zz-build', harness_check: undefined, harness_test: undefined }));

		assert.ok(notes.implementer.includes('you may also run `zz-build`.'), notes.implementer);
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

describe('the shared-only batch line of the leader plan mode', () => {
	const SHARED_ONLY = 'Shared only';
	const fixtureRoot = join(import.meta.dirname, '..', 'evals', 'fixture');
	const planSource = readFileSync(join(import.meta.dirname, '..', 'roles', 'modes', 'leader', 'plan.md'), 'utf8');

	const renderLines = (binding) => renderProjectBlocks(planSource, binding, PROJECT_BLOCK_RENDERERS, 'plan.md');

	test('should keep the shared-only line without its condition when the binding has a shared environment', () => {
		const rendered = renderLines(loadProjectBinding(fixtureRoot));

		const line = rendered.split('\n').find((candidate) => candidate.includes(SHARED_ONLY));

		assert.ok(line?.startsWith('3. **Shared only**'), line);
		assert.equal(rendered.includes('{{project-if'), false);
	});

	test('should drop the shared-only line when the binding has no shared environment', () => {
		const binding = structuredClone(loadProjectBinding(fixtureRoot));
		binding.environments = binding.environments.filter((environment) => environment.id !== 'shared');

		const rendered = renderLines(binding);

		assert.equal(rendered.includes(SHARED_ONLY), false);
		assert.equal(rendered.includes('{{project-if'), false);
	});
});
