import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const BINDING_FILE = 'harness/project.yaml';
const GENERATED_FILE = '.claude/agents/leader.md';
const RUNTIME_FILE = '.agent-factory/hooks/danger-guard.sh';
const MISSING_SKILL = 'zz-missing-skill';
const MISSING_SKILL_CASE = `harness/skill-evals/${MISSING_SKILL}.yaml`;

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
	const root = tempDir('cli-project-');
	mkdirSync(join(root, 'harness'), { recursive: true });
	copyFileSync(join(PACKAGE_ROOT, BINDING_FILE), join(root, BINDING_FILE));
	return root;
}

function runCli(args) {
	const result = spawnSync(process.execPath, [CLI, ...args], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function filesUnder(root, relativeDir = '') {
	const absolute = join(root, relativeDir);
	return readdirSync(absolute)
		.sort()
		.flatMap((name) => {
			const relative = relativeDir === '' ? name : `${relativeDir}/${name}`;
			return statSync(join(root, relative)).isDirectory() ? filesUnder(root, relative) : [relative];
		});
}

function snapshot(root) {
	return filesUnder(root).map((relative) => [relative, readFileSync(join(root, relative), 'utf8')]);
}

describe('subcommand failures', () => {
	for (const command of ['build', 'check', 'test']) {
		test(`should exit non-zero naming the missing binding when ${command} runs on a project without one`, () => {
			const project = tempDir('cli-empty-');
			const result = runCli([command, '--project', project]);
			assert.notEqual(result.status, 0, `${command} succeeded: ${result.output}`);
			assert.ok(result.output.includes(`agent-factory ${command} failed`), result.output);
			assert.ok(result.output.includes(BINDING_FILE), result.output);
		});
	}

	test('should exit non-zero naming the case file when test runs on a project eval case whose skill does not exist', () => {
		const project = packageBindingProject();
		writeProjectFile(
			project,
			MISSING_SKILL_CASE,
			[
				`skill: ${MISSING_SKILL}`,
				'column: session',
				'',
				'should_trigger:',
				'  - prompt: "Run the zz missing skill on this change."',
				'    why: "The prompt names the skill."',
				'',
			].join('\n'),
		);
		const result = runCli(['test', '--project', project]);
		assert.notEqual(result.status, 0, `test succeeded over a project eval case for an unknown skill: ${result.output}`);
		assert.ok(result.output.includes(MISSING_SKILL), result.output);
	});
});

describe('build into another directory', () => {
	test('should write the outputs under the out directory and change no file of the project when build runs with --out', () => {
		const project = packageBindingProject();
		const before = snapshot(project);
		const out = tempDir('cli-out-');
		const result = runCli(['build', '--project', project, '--out', out]);
		assert.equal(result.status, 0, result.output);
		assert.deepEqual(snapshot(project), before);
		assert.deepEqual(
			['CLAUDE.md', 'AGENTS.md', GENERATED_FILE, RUNTIME_FILE].filter((relative) => !existsSync(join(out, relative))),
			[],
		);
	});
});

describe('check over a built project', () => {
	test('should exit zero when check runs right after build', () => {
		const project = packageBindingProject();
		const build = runCli(['build', '--project', project]);
		assert.equal(build.status, 0, build.output);
		const check = runCli(['check', '--project', project]);
		assert.equal(check.status, 0, check.output);
	});

	test('should exit non-zero naming a hand-edited generated file and a hand-edited runtime file when check runs', () => {
		const project = packageBindingProject();
		const build = runCli(['build', '--project', project]);
		assert.equal(build.status, 0, build.output);
		appendFileSync(join(project, GENERATED_FILE), '\nA hand edit.\n');
		appendFileSync(join(project, RUNTIME_FILE), '\necho hand-edit\n');
		const check = runCli(['check', '--project', project]);
		assert.notEqual(check.status, 0, `check passed on hand-edited outputs: ${check.output}`);
		assert.deepEqual(
			[GENERATED_FILE, RUNTIME_FILE].filter((relative) => !check.output.includes(relative)),
			[],
			check.output,
		);
	});
});
