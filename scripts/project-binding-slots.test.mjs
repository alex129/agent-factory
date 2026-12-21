import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { createTempDir, disposeFixtureProjects, FIXTURE_DIR, gitInit } from './fixture-project.mjs';
import { loadProjectBinding, renderProjectSlots, validateProjectBinding } from './project-binding.mjs';

after(disposeFixtureProjects);

describe('binding hooks section', () => {
	function bindingWithHooks(hooks) {
		const binding = structuredClone(loadProjectBinding(FIXTURE_DIR));
		binding.hooks = hooks;
		return binding;
	}

	test('should accept session_start, stop, global and per-role hook lists', () => {
		assert.doesNotThrow(() =>
			validateProjectBinding(
				bindingWithHooks({
					session_start: ['start-docker'],
					stop: ['stop-probe'],
					global: ['global-probe'],
					roles: { reviewer: ['role-probe'], developer: [] },
				}),
			),
		);
	});

	test('should accept an empty hooks section', () => {
		assert.doesNotThrow(() => validateProjectBinding(bindingWithHooks({})));
	});

	test('should accept a binding without a hooks section', () => {
		const binding = structuredClone(loadProjectBinding(FIXTURE_DIR));
		delete binding.hooks;
		assert.doesNotThrow(() => validateProjectBinding(binding));
	});

	test('should reject an unknown key naming it', () => {
		assert.throws(
			() => validateProjectBinding(bindingWithHooks({ bogus: ['x'] })),
			(error) => /bogus/.test(error.message) && !/not implemented/.test(error.message),
		);
	});

	test('should reject a list holding a non-string hook name', () => {
		assert.throws(
			() => validateProjectBinding(bindingWithHooks({ global: [42] })),
			(error) => !/not implemented/.test(error.message),
		);
	});
});

describe('renderProjectSlots', () => {
	function slotsDirWith(files) {
		const dir = createTempDir('af-slots');
		for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, `${name}.md`), content);
		return dir;
	}

	test('should replace the token with the content of the slot file when it exists', () => {
		const dir = slotsDirWith({ orchestrator: 'Orchestrator slot content.\n' });
		const rendered = renderProjectSlots('Before\n{{project-slot:orchestrator}}\nAfter', dir);
		assert.ok(rendered.includes('Orchestrator slot content.'));
		assert.ok(rendered.includes('Before') && rendered.includes('After'));
		assert.ok(!rendered.includes('project-slot'));
	});

	test('should replace the token with nothing when the slot file is absent', () => {
		const dir = slotsDirWith({ reviewer: 'Reviewer slot.\n' });
		const rendered = renderProjectSlots('Before\n{{project-slot:orchestrator}}\nAfter', dir);
		assert.ok(rendered.includes('Before') && rendered.includes('After'));
		assert.ok(!rendered.includes('project-slot'));
		assert.ok(!rendered.includes('Reviewer slot.'));
	});

	test('should replace the token with nothing when the slots directory does not exist', () => {
		const dir = join(createTempDir('af-slots-missing'), 'nope');
		const rendered = renderProjectSlots('Before {{project-slot:orchestrator}} After', dir);
		assert.ok(!rendered.includes('project-slot'));
	});

	test('should resolve each token with the slot of its own role', () => {
		const dir = slotsDirWith({ orchestrator: 'ORCHESTRATOR-SLOT', reviewer: 'REVIEWER-SLOT' });
		const rendered = renderProjectSlots('{{project-slot:orchestrator}}\n{{project-slot:reviewer}}', dir);
		assert.ok(rendered.includes('ORCHESTRATOR-SLOT') && rendered.includes('REVIEWER-SLOT'));
	});
});

describe('repositoryRoot', () => {
	test('should return the git top level from the repository root', () => {
		const root = createTempDir('af-root');
		gitInit(root);
		assert.equal(repositoryRoot(root), root);
	});

	test('should return the git top level from a subdirectory', () => {
		const root = createTempDir('af-root-sub');
		gitInit(root);
		const nested = join(root, 'apps', 'web');
		mkdirSync(nested, { recursive: true });
		assert.equal(repositoryRoot(nested), root);
	});
});
