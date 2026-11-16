import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitTopLevel } from './project-root.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const BINDING_FILE = 'harness/project.yaml';
const GENERATED_FILE = '.claude/agents/leader.md';
const RUNTIME_FILE = '.agent-factory/hooks/danger-guard.sh';
const MISSING_SKILL = 'zz-missing-skill';
const MISSING_SKILL_CASE = `harness/skill-evals/${MISSING_SKILL}.yaml`;
const DOMAIN_SKILL = 'zz-ledger-reconcile';
const DOMAIN_SKILL_FILE = `.agents/skills/${DOMAIN_SKILL}/SKILL.md`;
const DOMAIN_SKILL_CASE = `harness/skill-evals/${DOMAIN_SKILL}.yaml`;
const DOMAIN_SKILL_TEXT = [
	'---',
	`name: ${DOMAIN_SKILL}`,
	'description: Use when reconciling zzledger ledger entries, matching zzledger postings against bank statements and closing zzledger reconciliation periods.',
	'---',
	'',
	`# ${DOMAIN_SKILL}`,
	'',
].join('\n');
const DOMAIN_SKILL_PROMPTS = [
	'Reconcile the zzledger ledger entries for March.',
	'Match the zzledger postings against the bank statements.',
	'Close the zzledger reconciliation period for the second quarter.',
	'Find the zzledger postings that no bank statement matches.',
	'Run the zzledger reconciliation for the closing period.',
];
const DOMAIN_SKILL_NEGATIVES = [
	['Create the pull request for my pushed branch.', 'create-pr'],
	['Create a git branch for this task.', 'create-branch'],
	['Archive the completed openspec change.', 'openspec-archive-change'],
	['What is the weather today?', 'none'],
];
const RANKING_LINE = /agent-factory test ok -> (\d+)\/(\d+) routing prompts/;
const PROJECT_DIR_VARIABLE = 'CLAUDE_PROJECT_DIR';

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function outsideWorkTreeDir(prefix) {
	const fence = realpathSync(tempDir(prefix));
	writeFileSync(join(fence, '.git'), `gitdir: ${join(fence, 'zz-no-git-dir')}\n`);
	const cwd = join(fence, 'cwd');
	mkdirSync(cwd);
	assert.equal(gitTopLevel(cwd), '', `${cwd} resolves a git top level`);
	return cwd;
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

function envWithoutProjectDir(extra) {
	const env = { ...process.env };
	delete env[PROJECT_DIR_VARIABLE];
	return { ...env, ...extra };
}

function runCliFrom(args, cwd, env) {
	const result = spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8', timeout: 120_000 });
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function domainSkillCase() {
	return [
		`skill: ${DOMAIN_SKILL}`,
		'column: session',
		'',
		'should_trigger:',
		...DOMAIN_SKILL_PROMPTS.flatMap((prompt) => [`  - prompt: "${prompt}"`, '    why: "The prompt reconciles zzledger postings."']),
		'',
		'should_not_trigger:',
		...DOMAIN_SKILL_NEGATIVES.flatMap(([prompt, routeTo]) => [`  - prompt: "${prompt}"`, `    route_to: ${routeTo}`, '    why: "The prompt is not a zzledger reconciliation."']),
		'',
	].join('\n');
}

function rankingOf(result) {
	const match = result.output.match(RANKING_LINE);
	assert.ok(match, `no ranking line in: ${result.output}`);
	return { hits: Number(match[1]), total: Number(match[2]) };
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

describe('project eval cases in the merged set', () => {
	test('should rank every routing prompt of a project eval case for a project domain skill and exit zero when test runs', () => {
		const project = packageBindingProject();
		const before = runCli(['test', '--project', project]);
		assert.equal(before.status, 0, before.output);
		writeProjectFile(project, DOMAIN_SKILL_FILE, DOMAIN_SKILL_TEXT);
		writeProjectFile(project, DOMAIN_SKILL_CASE, domainSkillCase());
		const after = runCli(['test', '--project', project]);
		assert.equal(after.status, 0, after.output);
		const [withoutCase, withCase] = [rankingOf(before), rankingOf(after)];
		assert.deepEqual(
			{ total: withCase.total - withoutCase.total, hits: withCase.hits - withoutCase.hits },
			{ total: DOMAIN_SKILL_PROMPTS.length, hits: DOMAIN_SKILL_PROMPTS.length },
		);
	});
});

describe('default project root', () => {
	test('should build into the git work tree top level when the CLI runs from a subdirectory without --project', () => {
		const project = realpathSync(packageBindingProject());
		const init = spawnSync('git', ['init', '-q'], { cwd: project, encoding: 'utf8' });
		assert.equal(init.status, 0, init.stderr);
		const subdirectory = join(project, 'zz-sub', 'deeper');
		mkdirSync(subdirectory, { recursive: true });
		const result = runCliFrom(['build'], subdirectory, envWithoutProjectDir({ GIT_CEILING_DIRECTORIES: dirname(project) }));
		assert.equal(result.status, 0, result.output);
		assert.deepEqual(
			{ atTopLevel: existsSync(join(project, GENERATED_FILE)), inSubdirectory: existsSync(join(subdirectory, 'CLAUDE.md')) },
			{ atTopLevel: true, inSubdirectory: false },
		);
	});

	test('should build into CLAUDE_PROJECT_DIR when the CLI runs outside a git work tree without --project', () => {
		const project = realpathSync(packageBindingProject());
		const cwd = outsideWorkTreeDir('cli-outside-');
		const result = runCliFrom(['build'], cwd, envWithoutProjectDir({ [PROJECT_DIR_VARIABLE]: project }));
		assert.equal(result.status, 0, result.output);
		assert.deepEqual({ atProjectDir: existsSync(join(project, GENERATED_FILE)), inCwd: readdirSync(cwd) }, { atProjectDir: true, inCwd: [] });
	});

	test('should exit non-zero naming the git work tree and CLAUDE_PROJECT_DIR when the CLI runs outside both without --project', () => {
		const cwd = outsideWorkTreeDir('cli-nowhere-');
		const result = runCliFrom(['check'], cwd, envWithoutProjectDir());
		assert.notEqual(result.status, 0, result.output);
		assert.match(result.output, /git work tree/);
		assert.match(result.output, /CLAUDE_PROJECT_DIR/);
	});
});
