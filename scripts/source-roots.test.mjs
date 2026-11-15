import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const BINDING_FILE = 'harness/project.yaml';
const PROJECT_SKILLS_DIR = '.agents/skills';
const PROJECT_HOOKS_DIR = 'harness/overrides/hooks';
const CORE_SKILL = 'deliver-pr';
const CORE_HOOK = 'block-source-writes';
const DOMAIN_SKILL = 'zz-domain-skill';
const DOMAIN_SKILL_BODY = 'Model every zz aggregate before its persistence.';
const PROVIDER_SKILL_DIRS = ['.claude/skills', '.codex/skills'];
const GENERATED_OUTPUTS = ['CLAUDE.md', 'AGENTS.md', '.claude', '.codex', '.agent-factory', 'openspec/config.yaml'];

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function packageBindingProject() {
	const root = tempDir('source-roots-project-');
	mkdirSync(join(root, 'harness'), { recursive: true });
	copyFileSync(join(PACKAGE_ROOT, BINDING_FILE), join(root, BINDING_FILE));
	return root;
}

function skillText(name, body) {
	return `---\nname: ${name}\ndescription: Use when a zz task needs the ${name} guidance.\n---\n\n# ${name}\n\n${body}\n`;
}

function runBuild(args) {
	const result = spawnSync(process.execPath, [CLI, 'build', ...args], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function writtenOutputs(project) {
	return GENERATED_OUTPUTS.filter((relative) => existsSync(join(project, relative)));
}

function assertNamesBothPaths(output, projectPath, corePath) {
	assert.ok(output.includes(projectPath), `the failure does not name the project path ${projectPath}: ${output}`);
	assert.ok(output.split(projectPath).join('').includes(corePath), `the failure does not name the core path ${corePath}: ${output}`);
}

describe('name collisions between the two source roots', () => {
	test('should fail before any write naming deliver-pr and both skill paths when a project skill is named like a core skill', () => {
		const project = packageBindingProject();
		writeProjectFile(project, `${PROJECT_SKILLS_DIR}/${CORE_SKILL}/SKILL.md`, skillText(CORE_SKILL, 'A project copy of the delivery skill.'));
		const result = runBuild(['--project', project]);
		assert.notEqual(result.status, 0, `build succeeded with a project skill named ${CORE_SKILL}: ${result.output}`);
		assert.ok(result.output.includes(CORE_SKILL), result.output);
		assertNamesBothPaths(result.output, `${PROJECT_SKILLS_DIR}/${CORE_SKILL}`, `skills/${CORE_SKILL}`);
		assert.deepEqual(writtenOutputs(project), []);
	});

	test('should fail before any write naming both hook paths when a project hook is named like a core hook', () => {
		const project = packageBindingProject();
		writeProjectFile(project, `${PROJECT_HOOKS_DIR}/${CORE_HOOK}.sh`, '#!/usr/bin/env bash\nexit 0\n');
		const result = runBuild(['--project', project]);
		assert.notEqual(result.status, 0, `build succeeded with a project hook named ${CORE_HOOK}: ${result.output}`);
		assertNamesBothPaths(result.output, `${PROJECT_HOOKS_DIR}/${CORE_HOOK}.sh`, `hooks/${CORE_HOOK}.sh`);
		assert.deepEqual(writtenOutputs(project), []);
	});
});

describe('project skill root of the layer file', () => {
	const layerFile = 'harness/overrides/layer.yaml';
	const movedSkillRoot = 'harness/skills';

	test('should fail before any write naming both skill paths when a project skill under the layer skill root is named like a core skill', () => {
		const project = packageBindingProject();
		writeProjectFile(project, layerFile, `skill_root: ${movedSkillRoot}\n`);
		writeProjectFile(project, `${movedSkillRoot}/${CORE_SKILL}/SKILL.md`, skillText(CORE_SKILL, 'A project copy of the delivery skill.'));
		const result = runBuild(['--project', project]);
		assert.notEqual(result.status, 0, `build succeeded with a project skill named ${CORE_SKILL} under ${movedSkillRoot}: ${result.output}`);
		assertNamesBothPaths(result.output, `${movedSkillRoot}/${CORE_SKILL}`, `skills/${CORE_SKILL}`);
		assert.deepEqual(writtenOutputs(project), []);
	});

	test('should build and read no skill from .agents/skills when the layer moves the project skill root elsewhere', () => {
		const project = packageBindingProject();
		writeProjectFile(project, layerFile, `skill_root: ${movedSkillRoot}\n`);
		writeProjectFile(project, `${PROJECT_SKILLS_DIR}/${CORE_SKILL}/SKILL.md`, skillText(CORE_SKILL, 'A project copy of the delivery skill.'));
		writeProjectFile(project, `${movedSkillRoot}/${DOMAIN_SKILL}/SKILL.md`, skillText(DOMAIN_SKILL, DOMAIN_SKILL_BODY));
		const out = tempDir('source-roots-out-');
		const result = runBuild(['--project', project, '--out', out]);
		assert.equal(result.status, 0, result.output);
		assert.deepEqual(
			PROVIDER_SKILL_DIRS.map((dir) => ({
				domain: existsSync(join(out, dir, DOMAIN_SKILL, 'SKILL.md')) && readFileSync(join(out, dir, DOMAIN_SKILL, 'SKILL.md'), 'utf8').includes(DOMAIN_SKILL_BODY),
				coreKept: readFileSync(join(out, dir, CORE_SKILL, 'SKILL.md'), 'utf8').includes('A project copy of the delivery skill.'),
			})),
			PROVIDER_SKILL_DIRS.map(() => ({ domain: true, coreKept: false })),
		);
	});
});

describe('domain skills of the project', () => {
	test('should make a project domain skill available under its name to every provider next to the core process skills', () => {
		const project = packageBindingProject();
		writeProjectFile(project, `${PROJECT_SKILLS_DIR}/${DOMAIN_SKILL}/SKILL.md`, skillText(DOMAIN_SKILL, DOMAIN_SKILL_BODY));
		const out = tempDir('source-roots-out-');
		const result = runBuild(['--project', project, '--out', out]);
		assert.equal(result.status, 0, result.output);
		for (const dir of PROVIDER_SKILL_DIRS) {
			const domainSkill = join(out, dir, DOMAIN_SKILL, 'SKILL.md');
			assert.ok(existsSync(domainSkill), `${dir}/${DOMAIN_SKILL}/SKILL.md is missing`);
			assert.ok(readFileSync(domainSkill, 'utf8').includes(DOMAIN_SKILL_BODY), `${dir}/${DOMAIN_SKILL}/SKILL.md lost its body`);
			assert.ok(existsSync(join(out, dir, CORE_SKILL, 'SKILL.md')), `${dir}/${CORE_SKILL}/SKILL.md is missing`);
		}
	});
});
