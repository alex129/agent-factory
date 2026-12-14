import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { build } from '../../bin/agent-factory.mjs';
import { assertNoSourceCollision, readBatchSkills, renderBatchSkillsTokens } from './build.mjs';
import { createProject, disposeFixtureProjects } from './fixture-project.mjs';

after(disposeFixtureProjects);

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(join(file, '..'), { recursive: true });
	writeFileSync(file, content);
}

function appendToBinding(root, text) {
	const file = join(root, 'harness', 'project.yaml');
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${text}\n`);
}

function readText(root, relativePath) {
	return readFileSync(join(root, relativePath), 'utf8');
}

const PROBE_HOOK = '#!/usr/bin/env bash\nexit 0\n';

describe('assertNoSourceCollision', () => {
	test('should throw an error naming the skill when a skill name is in both roots', () => {
		assert.throws(() => assertNoSourceCollision('skill', ['task', 'explore'], ['explore', 'api-handlers']), /explore/);
	});

	test('should throw an error naming the hook when a hook name is in both roots', () => {
		assert.throws(() => assertNoSourceCollision('hook', ['danger-guard'], ['danger-guard']), /danger-guard/);
	});

	test('should not throw when the two roots share no name', () => {
		assert.doesNotThrow(() => assertNoSourceCollision('skill', ['task', 'explore'], ['api-handlers']));
	});
});

describe('build with two roots', () => {
	test('should fail with a collision error naming the skill when a project skill has a core skill name', async () => {
		const root = await createProject();
		writeProjectFile(root, '.agents/skills/task/SKILL.md', '---\nname: task\ndescription: Project copy of a core skill.\n---\n\nBody.\n');
		await assert.rejects(async () => build({ projectRoot: root }), /collision[\s\S]*task|task[\s\S]*collision/i);
	});

	test('should fail with a collision error naming the hook when a project hook has a core hook name', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/hooks/danger-guard.sh', PROBE_HOOK);
		await assert.rejects(async () => build({ projectRoot: root }), /collision[\s\S]*danger-guard|danger-guard[\s\S]*collision/i);
	});

	test('should build when the two roots share no name', async () => {
		const root = await createProject();
		await assert.doesNotReject(async () => build({ projectRoot: root }));
		assert.ok(existsSync(join(root, 'CLAUDE.md')));
	});
});

describe('build with the binding hooks section', () => {
	async function buildWithHooks(hooksYaml) {
		const root = await createProject();
		for (const name of ['probe-global', 'probe-start', 'probe-stop', 'probe-role']) writeProjectFile(root, `harness/hooks/${name}.sh`, PROBE_HOOK);
		appendToBinding(root, hooksYaml);
		build({ projectRoot: root });
		return root;
	}

	const HOOKS_YAML = 'hooks:\n  global: [probe-global]\n  session_start: [probe-start]\n  stop: [probe-stop]\n  roles:\n    reviewer: [probe-role]';

	test('should emit a project global hook under the project harness hooks path in the Claude settings', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		const settings = readText(root, '.claude/settings.json');
		assert.ok(settings.includes('$CLAUDE_PROJECT_DIR/harness/hooks/probe-global.sh'), settings);
	});

	test('should emit a project session_start hook in the SessionStart event and a stop hook in the Stop event', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		const hooks = JSON.parse(readText(root, '.claude/settings.json')).hooks;
		const commandsOf = (event) => hooks[event].flatMap((entry) => entry.hooks.map((hook) => hook.command));
		assert.ok(commandsOf('SessionStart').includes('$CLAUDE_PROJECT_DIR/harness/hooks/probe-start.sh'));
		assert.ok(commandsOf('Stop').includes('$CLAUDE_PROJECT_DIR/harness/hooks/probe-stop.sh'));
	});

	test('should emit a core hook under the core hook path in the Claude settings', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		const settings = readText(root, '.claude/settings.json');
		assert.ok(settings.includes('$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks/danger-guard.sh'), settings);
	});

	test('should emit a per-role project hook in the frontmatter of that role', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		assert.ok(readText(root, '.claude/agents/reviewer.md').includes('$CLAUDE_PROJECT_DIR/harness/hooks/probe-role.sh'));
	});

	test('should dispatch a project global hook from the project hooks and core hooks from the core path in the Codex dispatch', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		const dispatch = readText(root, '.codex/hooks/dispatch.sh');
		assert.ok(dispatch.includes('probe-global.sh'), 'dispatch runs the project global hook');
		assert.ok(dispatch.includes('harness/hooks'), 'dispatch resolves project hooks under harness/hooks');
		assert.ok(dispatch.includes('.agent-factory/core/hooks'), 'dispatch resolves core hooks under .agent-factory/core/hooks');
	});

	test('should fail the build when the hooks section has an unknown key', async () => {
		const root = await createProject();
		appendToBinding(root, 'hooks:\n  bogus: [probe-global]');
		await assert.rejects(async () => build({ projectRoot: root }), /bogus/);
	});
});

describe('build with batch skills', () => {
	test('should accept an empty role_batch_skills list in the binding', async () => {
		const root = await createProject();
		const file = join(root, 'harness', 'project.yaml');
		const text = readFileSync(file, 'utf8');
		assert.ok(text.includes('assess: [api-handlers]'), 'fixture binding declares the assess batch');
		writeFileSync(file, text.replace('assess: [api-handlers]', 'assess: []'));
		await assert.doesNotReject(async () => build({ projectRoot: root }));
	});

	test('should keep an empty batch when reading the batch skills of a role', () => {
		const neutral = { roles: { probe: { skills: [], batch_skills: { assess: [] } } } };
		assert.deepEqual(readBatchSkills(neutral, []), { probe: { assess: [] } });
	});

	test('should render None in the batch-skills token when the batch list is empty', () => {
		const rendered = renderBatchSkillsTokens('Read {{batch-skills:probe.assess}} first.', { probe: { assess: [] } }, '.claude/skills', new Set());
		assert.equal(rendered, 'Read None first.');
	});
});

describe('build project slots in role sources', () => {
	const SLOT_TOKEN = '{{project-slot:leader}}';

	async function projectWithSlotToken() {
		const root = await createProject();
		const file = join(root, '.agent-factory', 'core', 'roles', 'leader.md');
		writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${SLOT_TOKEN}\n`);
		return root;
	}

	test('should insert the slot file content into the generated role when harness/slots/<role>.md exists', async () => {
		const root = await projectWithSlotToken();
		writeProjectFile(root, 'harness/slots/leader.md', 'Slot marker text for the leader.\n');
		build({ projectRoot: root });
		const generated = readText(root, '.codex/agents/leader.md');
		assert.ok(generated.includes('Slot marker text for the leader.'));
		assert.ok(!generated.includes('project-slot'));
	});

	test('should insert nothing and leave no token when the slot file is absent', async () => {
		const root = await projectWithSlotToken();
		build({ projectRoot: root });
		const generated = readText(root, '.codex/agents/leader.md');
		assert.ok(!generated.includes('project-slot'));
		assert.ok(!generated.includes('{{'));
	});
});

describe('build git files', () => {
	test('should create the missing .gitignore and .gitattributes and list .agent-factory/previous/ in the managed .gitignore block', async () => {
		const root = await createProject();
		for (const name of ['.gitignore', '.gitattributes']) rmSync(join(root, name));
		build({ projectRoot: root });
		assert.ok(existsSync(join(root, '.gitattributes')));
		assert.ok(readText(root, '.gitignore').includes('.agent-factory/previous/'));
	});

	test('should list .agent-factory/previous/ in the managed .gitignore block when a .gitignore already exists', async () => {
		const root = await createProject();
		build({ projectRoot: root });
		assert.ok(readText(root, '.gitignore').includes('.agent-factory/previous/'));
	});
});
