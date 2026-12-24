import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { gateCommands, resolveBindingReferences } from '../scripts/project-binding.ts';

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(CHECKOUT, 'evals', 'upgrade-fixture');
const ROOT_FIXTURE = join(CHECKOUT, 'evals', 'upgrade-root-fixture');
const UPGRADE_TAG_PATTERN = 'v*';
const NO_INIT_TAG = 'v1.0.0';
const LATEST_RELEASES = 10;
const CLI = join(CHECKOUT, 'bin', 'agent-factory.ts');

const root = mkdtempSync(join(tmpdir(), 'upgrade-test-'));
let counter = 0;

after(() => rmSync(root, { recursive: true, force: true }));

function run(command, args, cwd, options = {}) {
	return spawnSync(command, args, { cwd, encoding: 'utf8', ...options });
}

function freshDir(name) {
	counter += 1;
	const dir = join(root, `${counter}-${name}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

function step(label, tag, cwd, [command, ...args]) {
	const result = run(command, args, cwd);
	assert.equal(result.status, 0, `upgrade from ${tag} failed at step ${label}\n${result.stdout}\n${result.stderr}`);
}

function cli(label, tag, cwd, [cliPath, ...args]) {
	step(label, tag, cwd, [process.execPath, cliPath, ...args]);
}

function fixtureCopy(name, fixture = FIXTURE) {
	const dir = freshDir(name);
	cpSync(fixture, dir, { recursive: true });
	step('git-init', 'fixture', dir, ['git', 'init', '-q']);
	return dir;
}

function extractTag(tag) {
	const dir = freshDir(`tag-${tag}`);
	const archive = run('git', ['archive', tag], CHECKOUT, { encoding: 'buffer', maxBuffer: 1 << 30 });
	assert.equal(archive.status, 0, `git archive ${tag} failed\n${archive.stderr}`);
	const extract = run('tar', ['-x', '-C', dir], CHECKOUT, { input: archive.stdout, encoding: 'buffer' });
	assert.equal(extract.status, 0, `tar extract ${tag} failed\n${extract.stderr}`);
	symlinkSync(join(CHECKOUT, 'node_modules'), join(dir, 'node_modules'));
	return dir;
}

function tagCli(tagDir) {
	const script = join(tagDir, 'bin', 'agent-factory.mjs');
	return existsSync(script) ? script : join(tagDir, 'bin', 'agent-factory.ts');
}

const tagDirs = new Map();

function tagDirOf(tag) {
	if (!tagDirs.has(tag)) {
		tagDirs.set(tag, extractTag(tag));
	}
	return tagDirs.get(tag);
}

const oldInstalls = new Map();

function oldInstall(tag, fixture = FIXTURE) {
	const key = `${fixture}|${tag}`;
	if (!oldInstalls.has(key)) {
		const tagDir = tagDirOf(tag);
		const project = fixtureCopy(`old-${tag}`, fixture);
		cli('old-init', tag, project, [tagCli(tagDir), 'init', '--from', tagDir]);
		oldInstalls.set(key, project);
	}
	return oldInstalls.get(key);
}

const USER_READY_TO_MERGE = 'Ship it.';
const BINDING_PATH = ['harness', 'project.yaml'];

function readBinding(project) {
	return parseYaml(readFileSync(join(project, ...BINDING_PATH), 'utf8'));
}

function setReadyToMerge(project) {
	const file = join(project, ...BINDING_PATH);
	const binding = parseYaml(readFileSync(file, 'utf8'));
	binding.reports ??= {};
	binding.reports.texts ??= {};
	binding.reports.texts.ready_to_merge = USER_READY_TO_MERGE;
	writeFileSync(file, stringifyYaml(binding));
}

function scalarLeaves(node, prefix = []) {
	if (node === null || typeof node !== 'object') return [[prefix, node]];
	if (Array.isArray(node)) return [];
	return Object.entries(node).flatMap(([key, value]) => scalarLeaves(value, [...prefix, key]));
}

function assertReportsMatchDefaults(project, label) {
	const defaults = parseYaml(readFileSync(join(CHECKOUT, 'defaults.yaml'), 'utf8'));
	const reports = readBinding(project).reports;
	assert.equal(reports.texts.ready_to_merge, USER_READY_TO_MERGE, `${label}: the user ready_to_merge value was not kept`);
	for (const [path, expected] of scalarLeaves(defaults.reports)) {
		if (path.join('.') === 'texts.ready_to_merge') continue;
		const actual = path.reduce((node, key) => node?.[key], reports);
		assert.equal(actual, expected, `${label}: reports.${path.join('.')} differs from defaults.yaml`);
	}
}

function assertSecondUpdateIsSilent(project, label) {
	const file = join(project, ...BINDING_PATH);
	const before = readFileSync(file, 'utf8');
	const second = run(process.execPath, [CLI, 'update', '--from', CHECKOUT], project);
	assert.equal(second.status, 0, `${label}: second update failed\n${second.stdout}\n${second.stderr}`);
	assert.doesNotMatch(`${second.stdout}${second.stderr}`, /harness\/project\.yaml:/, `${label}: second update printed a binding line`);
	assert.equal(readFileSync(file, 'utf8'), before, `${label}: second update changed harness/project.yaml`);
}

const sorted = (commands) => [...new Set(commands)].sort();

function gatesBefore(project) {
	return resolveBindingReferences(readBinding(project)).environments.map((environment) => [
		environment.id,
		sorted(Array.isArray(environment.tests) ? gateCommands(environment) : (environment.checks ?? [])),
	]);
}

function assertConverted(project, gates, label) {
	const written = JSON.parse(readFileSync(join(project, '.agent-factory', 'binding.json'), 'utf8'));
	assert.deepEqual(
		written.environments.map(({ id, checks }) => [id, sorted(checks ?? [])]),
		gates,
		`${label}: a gate changed`,
	);
	const binding = readBinding(project);
	assert.equal(binding.test_commands, undefined, `${label}: test_commands is left`);
	assert.equal(binding.tests.unit, undefined, `${label}: tests.unit is left`);
	assert.equal(binding.tests.kinds, undefined, `${label}: tests.kinds is left`);
	for (const environment of binding.environments) {
		assert.equal(environment.test_command, undefined, `${label}: ${environment.id} keeps test_command`);
		assert.ok(Array.isArray(environment.tests), `${label}: ${environment.id} has no list of tests`);
	}
}

function upgrade(tag, mode, fixture = FIXTURE) {
	const target = freshDir(`${mode}-${tag}`);
	cpSync(oldInstall(tag, fixture), target, { recursive: true });
	if (mode === 'update') setReadyToMerge(target);
	const gates = mode === 'update' ? gatesBefore(target) : [];
	cli(mode, tag, target, [CLI, mode, '--from', CHECKOUT]);
	cli('build', tag, target, [CLI, 'build']);
	cli('check', tag, target, [CLI, 'check']);
	const setAside = existsSync(join(target, '.agent-factory', 'previous', 'harness'));
	assert.equal(setAside, mode === 'init', `${mode} from ${tag} ${setAside ? 'set' : 'did not set'} the harness aside`);
	if (mode === 'update') {
		assertConverted(target, gates, `update from ${tag}`);
		assertReportsMatchDefaults(target, `update from ${tag}`);
		assertSecondUpdateIsSilent(target, `update from ${tag}`);
	}
}

const releases = run('git', ['tag', '--list', UPGRADE_TAG_PATTERN, '--sort=v:refname'], CHECKOUT)
	.stdout.split('\n')
	.filter((tag) => tag && tag !== NO_INIT_TAG);
const tags = [...new Set([...releases.slice(0, 1), ...releases.slice(-LATEST_RELEASES)])];

if (tags.length === 0) {
	test('should find release tags when upgrading', () => {
		assert.fail('no release tags found: run `git fetch --tags`');
	});
}

for (const tag of tags) {
	test(`should upgrade from ${tag} when running init over the old install`, () => {
		upgrade(tag, 'init');
	});
	test(`should upgrade from ${tag} when running update over the old install`, () => {
		upgrade(tag, 'update');
	});
	test(`should upgrade a single root environment project from ${tag} when running init over the old install`, () => {
		upgrade(tag, 'init', ROOT_FIXTURE);
	});
	test(`should upgrade a single root environment project from ${tag} when running update over the old install`, () => {
		upgrade(tag, 'update', ROOT_FIXTURE);
	});
}

const RETIRED_ROLE_KEYS = ['implementer', 'test-writer'];

function setupLikeCandidates(list) {
	return list.length === 0 ? [] : [...new Set([list[0], list[list.length - 1]])];
}

for (const tag of setupLikeCandidates(tags)) {
	test(`should update a multi-environment project written by ${tag} to the current core when it ran /setup`, () => {
		const tagDir = tagDirOf(tag);
		const project = fixtureCopy(`setup-${tag}`, join(tagDir, 'evals', 'fixture'));
		cli('old-update', tag, project, [tagCli(tagDir), 'update', '--from', tagDir]);
		setReadyToMerge(project);
		const chosen = readBinding(project);
		cli('update', tag, project, [CLI, 'update', '--from', CHECKOUT]);
		cli('build', tag, project, [CLI, 'build']);
		cli('check', tag, project, [CLI, 'check']);
		const updated = readBinding(project);
		assert.equal(updated.reports.texts.ready_to_merge, USER_READY_TO_MERGE);
		for (const section of ['product', 'tracker']) {
			for (const [key, value] of Object.entries(chosen[section])) assert.deepEqual(updated[section][key], value, `${section}.${key} changed`);
		}
		assert.deepEqual(
			updated.environments.map((environment) => [environment.id, environment.paths]),
			chosen.environments.map((environment) => [environment.id, environment.paths]),
		);
		for (const section of [updated.role_skills, updated.role_batch_skills, updated.hooks?.roles]) {
			for (const role of RETIRED_ROLE_KEYS) assert.equal(section?.[role], undefined, `${role} remains after the update`);
		}
		assert.equal(updated.graph?.unpack, undefined);
		assertReportsMatchDefaults(project, `setup-like ${tag}`);
		assertSecondUpdateIsSilent(project, `setup-like ${tag}`);
	});
}

test('should install fresh when running init on the fixture', () => {
	const project = fixtureCopy('fresh');
	cli('init', 'fresh', project, [CLI, 'init', '--from', CHECKOUT]);
	cli('build', 'fresh', project, [CLI, 'build']);
	cli('check', 'fresh', project, [CLI, 'check']);
});

test('should migrate, validate and build when the binding has a graph section without unpack', () => {
	const project = fixtureCopy('graph-without-unpack');
	const binding = parseYaml(readFileSync(join(CHECKOUT, 'templates', 'project', 'harness', 'project.yaml'), 'utf8'));
	binding.product.name = 'sample-app';
	binding.product.agents_title = 'sample-app';
	binding.graph = {
		install: 'npm install -g sample-graph',
		install_fallback: 'pip install sample-graph',
		branch: 'graph',
		local: 'graphify-out/graph.json',
	};
	mkdirSync(join(project, 'harness'), { recursive: true });
	writeFileSync(join(project, 'harness', 'project.yaml'), stringifyYaml(binding));
	cpSync(join(CHECKOUT, 'templates', 'project', 'harness', 'instructions.md'), join(project, 'harness', 'instructions.md'));
	cli('update', 'graph-without-unpack', project, [CLI, 'update', '--from', CHECKOUT]);
	const kept = parseYaml(readFileSync(join(project, 'harness', 'project.yaml'), 'utf8'));
	assert.equal(kept.graph.unpack, undefined);
	assert.deepEqual(kept.graph, {
		install: 'npm install -g sample-graph',
		install_fallback: 'pip install sample-graph',
	});
	assert.equal(kept.graph.branch, undefined);
	assert.equal(kept.graph.local, undefined);
	assert.ok(!existsSync(join(project, '.agent-factory', 'previous', 'harness')));
	cli('build', 'graph-without-unpack', project, [CLI, 'build']);
	cli('check', 'graph-without-unpack', project, [CLI, 'check']);
});

test('should install fresh when running init on the single root environment project', () => {
	const project = fixtureCopy('fresh-root', ROOT_FIXTURE);
	cli('init', 'fresh-root', project, [CLI, 'init', '--from', CHECKOUT]);
	cli('build', 'fresh-root', project, [CLI, 'build']);
	cli('check', 'fresh-root', project, [CLI, 'check']);
});
