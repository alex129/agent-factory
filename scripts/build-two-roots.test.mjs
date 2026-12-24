import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { build } from '../bin/generate.ts';
import { assertNoSourceCollision, readBatchSkills, renderBatchSkillsTokens, sourceCollisions } from './build/index.ts';
import { createProject, disposeFixtureProjects } from './fixture-project.mjs';

after(disposeFixtureProjects);

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(join(file, '..'), { recursive: true });
	writeFileSync(file, content);
}

function appendToBinding(root, text) {
	const file = join(root, 'harness', 'project.yaml');
	const current = readFileSync(file, 'utf8').replace(/^hooks:\n(?:[ \t]+.*\n|\n)*/m, '');
	writeFileSync(file, `${current.replace(/\s+$/, '')}\n\n${text}\n`);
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

describe('sourceCollisions', () => {
	test('should return the hook and the skill collisions with kind, name and project path when both roots share names', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/hooks/danger-guard.sh', PROBE_HOOK);
		writeProjectFile(root, '.agents/skills/task/SKILL.md', '---\nname: task\ndescription: Project copy of a core skill.\n---\n\nBody.\n');
		const collisions = sourceCollisions(root);
		assert.deepEqual(collisions.map(({ kind, name }) => `${kind}:${name}`).sort(), ['hook:danger-guard', 'skill:task']);
		const hook = collisions.find(({ kind }) => kind === 'hook');
		const skill = collisions.find(({ kind }) => kind === 'skill');
		assert.equal(hook.path, 'harness/hooks/danger-guard.sh');
		assert.equal(skill.path, '.agents/skills/task');
	});

	test('should return an empty list when the two roots share no name', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/hooks/my-hook.sh', PROBE_HOOK);
		assert.deepEqual(sourceCollisions(root), []);
	});

	test('should still throw on a collision when build runs after sourceCollisions reported it', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/hooks/require-report.sh', PROBE_HOOK);
		assert.equal(sourceCollisions(root).length, 1);
		await assert.rejects(async () => build({ projectRoot: root }), /hook name collision: require-report/);
	});

	test('should put the fix on a second line when build throws a collision', async () => {
		const root = await createProject();
		writeProjectFile(root, 'harness/hooks/danger-guard.sh', PROBE_HOOK);
		await assert.rejects(
			async () => build({ projectRoot: root }),
			(error) => {
				const lines = error.message.split('\n');
				assert.equal(lines[0], 'hook name collision: danger-guard exists in both the core and the project');
				assert.equal(lines[1], 'Fix: rename the project hook');
				return true;
			},
		);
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

describe('build with a skill folder without SKILL.md', () => {
	test('should build both providers and generate no skill when a project skill folder has no SKILL.md', async () => {
		const root = await createProject();
		mkdirSync(join(root, '.agents/skills/create-rule/references'), { recursive: true });
		await assert.doesNotReject(async () => build({ projectRoot: root }));
		assert.ok(!existsSync(join(root, '.claude/skills/create-rule')));
		assert.ok(!existsSync(join(root, '.codex/skills/create-rule')));
	});

	test('should fail with the registration message when a registered skill folder has no SKILL.md', async () => {
		const root = await createProject();
		mkdirSync(join(root, '.agents/skills/create-rule/references'), { recursive: true });
		const file = join(root, 'harness', 'project.yaml');
		const text = readFileSync(file, 'utf8');
		assert.ok(text.includes('role_skills:\n  orchestrator:\n'), 'fixture binding declares orchestrator role_skills');
		writeFileSync(file, text.replace('role_skills:\n  orchestrator:\n', 'role_skills:\n  orchestrator:\n    - create-rule\n'));
		await assert.rejects(
			async () => build({ projectRoot: root }),
			/registers skill "create-rule" but \.agents\/skills\/create-rule\/SKILL\.md does not exist/,
		);
	});

	test('should build with no collision and generate the core skill when a project folder named like a core skill has no SKILL.md', async () => {
		const root = await createProject();
		mkdirSync(join(root, '.agents/skills/task/references'), { recursive: true });
		await assert.doesNotReject(async () => build({ projectRoot: root }));
		assert.ok(existsSync(join(root, '.claude/skills/task/SKILL.md')));
	});

	test('should report no collision when a project folder named like a core skill has no SKILL.md', async () => {
		const root = await createProject();
		mkdirSync(join(root, '.agents/skills/task/references'), { recursive: true });
		assert.deepEqual(sourceCollisions(root), []);
	});

	test('should build and generate no skill when a plain file sits directly under the project skills folder', async () => {
		const root = await createProject();
		writeProjectFile(root, '.agents/skills/NOTES.md', 'Notes.\n');
		await assert.doesNotReject(async () => build({ projectRoot: root }));
		assert.ok(!existsSync(join(root, '.claude/skills/NOTES.md')));
	});

	test('should skip a broken symlink under the project skills folder when building', async () => {
		const root = await createProject();
		mkdirSync(join(root, '.agents/skills'), { recursive: true });
		symlinkSync(join(root, 'nonexistent-target'), join(root, '.agents/skills/dangling'));
		await assert.doesNotReject(async () => build({ projectRoot: root }));
		assert.ok(!existsSync(join(root, '.claude/skills/dangling')));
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
		const commands = Object.values(JSON.parse(settings).hooks).flatMap((entries) =>
			entries.flatMap((entry) => entry.hooks.map((hook) => hook.command)),
		);
		assert.ok(commands.includes('node "$CLAUDE_PROJECT_DIR/.agent-factory/bin/hooks/danger-guard.mjs"'), settings);
	});

	test('should emit a per-role project hook in the frontmatter of that role', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		assert.ok(readText(root, '.claude/agents/reviewer.md').includes('$CLAUDE_PROJECT_DIR/harness/hooks/probe-role.sh'));
	});

	test('should dispatch a project global hook from the project hooks and core hooks from the core path in the Codex dispatch', async () => {
		const root = await buildWithHooks(HOOKS_YAML);
		const dispatch = JSON.parse(readText(root, '.codex/hooks/dispatch.json'));
		assert.deepEqual(dispatch.project_global, ['probe-global']);
		assert.deepEqual(dispatch.global, ['danger-guard']);
		const commands = readText(root, '.codex/hooks.json');
		assert.ok(commands.includes('/.agent-factory/bin/hooks/codex-dispatch.mjs'), commands);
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
	const SLOT_TOKEN = '{{project-slot:orchestrator}}';

	async function projectWithSlotToken() {
		const root = await createProject();
		const file = join(root, '.agent-factory', 'core', 'roles', 'orchestrator.md');
		writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${SLOT_TOKEN}\n`);
		return root;
	}

	test('should insert the slot file content into the generated role when harness/slots/<role>.md exists', async () => {
		const root = await projectWithSlotToken();
		writeProjectFile(root, 'harness/slots/orchestrator.md', 'Slot marker text for the orchestrator.\n');
		build({ projectRoot: root });
		const generated = readText(root, '.codex/agents/orchestrator.md');
		assert.ok(generated.includes('Slot marker text for the orchestrator.'));
		assert.ok(!generated.includes('project-slot'));
	});

	test('should insert nothing and leave no token when the slot file is absent', async () => {
		const root = await projectWithSlotToken();
		build({ projectRoot: root });
		const generated = readText(root, '.codex/agents/orchestrator.md');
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
