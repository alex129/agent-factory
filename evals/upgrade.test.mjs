import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(CHECKOUT, 'evals', 'upgrade-fixture');
const ROOT_FIXTURE = join(CHECKOUT, 'evals', 'upgrade-root-fixture');
const UPGRADE_TAG_PATTERN = 'v*';
const NO_INIT_TAG = 'v1.0.0';
const CLI = join(CHECKOUT, 'bin', 'agent-factory.mjs');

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

function step(label, tag, cwd, command, args) {
	const result = run(command, args, cwd);
	assert.equal(result.status, 0, `upgrade from ${tag} failed at step ${label}\n${result.stdout}\n${result.stderr}`);
}

function cli(label, tag, cwd, cliPath, args) {
	step(label, tag, cwd, process.execPath, [cliPath, ...args]);
}

function fixtureCopy(name, fixture = FIXTURE) {
	const dir = freshDir(name);
	cpSync(fixture, dir, { recursive: true });
	step('git-init', 'fixture', dir, 'git', ['init', '-q']);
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
		cli('old-init', tag, project, join(tagDir, 'bin', 'agent-factory.mjs'), ['init', '--from', tagDir]);
		oldInstalls.set(key, project);
	}
	return oldInstalls.get(key);
}

function upgrade(tag, mode, fixture = FIXTURE) {
	const target = freshDir(`${mode}-${tag}`);
	cpSync(oldInstall(tag, fixture), target, { recursive: true });
	cli(mode, tag, target, CLI, [mode, '--from', CHECKOUT]);
	cli('build', tag, target, CLI, ['build']);
	cli('check', tag, target, CLI, ['check']);
	assert.ok(!existsSync(join(target, '.agent-factory', 'previous', 'harness')), `upgrade from ${tag} set the harness aside`);
}

const TEMPLATE_BINDING_FILE = join(CHECKOUT, 'templates', 'project', 'harness', 'project.yaml');

function isMapping(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function withoutPath(binding, keys) {
	const copy = structuredClone(binding);
	let parent = copy;
	for (const key of keys.slice(0, -1)) parent = parent[key];
	delete parent[keys.at(-1)];
	return copy;
}

function throws(parse, binding) {
	try {
		parse(stringifyYaml(binding));
	} catch (error) {
		return error.message;
	}
	return undefined;
}

function minimizeBinding(binding, tagParse, currentParse, template) {
	let kept = structuredClone(binding);
	const walk = (keys) => {
		let node = kept;
		for (const key of keys) node = node[key];
		for (const key of Object.keys(node)) {
			const path = [...keys, key];
			let templateTrial;
			try {
				templateTrial = withoutPath(template, path);
			} catch {
				continue;
			}
			const trial = withoutPath(kept, path);
			const required = throws(currentParse, templateTrial)?.includes(`${path.join('.')} is missing`) === true;
			if (required && throws(tagParse, trial) === undefined) {
				kept = trial;
			} else if (isMapping(node[key])) {
				walk(path);
			}
		}
	};
	walk([]);
	return kept;
}

async function minimalBindingOf(tag) {
	const tagDir = tagDirOf(tag);
	const { parseProjectBinding: tagParse } = await import(join(tagDir, 'scripts', 'project-binding.mjs'));
	const { parseProjectBinding: currentParse } = await import(join(CHECKOUT, 'scripts', 'project-binding.mjs'));
	const installed = parseYaml(readFileSync(join(oldInstall(tag), 'harness', 'project.yaml'), 'utf8'));
	const template = parseYaml(readFileSync(TEMPLATE_BINDING_FILE, 'utf8'));
	return minimizeBinding(installed, tagParse, currentParse, template);
}

function interactiveReporterStub() {
	return {
		interactive: true,
		intro() {},
		async step(_label, run) {
			return run();
		},
		log() {},
		warn() {},
		error() {},
		outro() {},
		summary() {},
	};
}

function scriptedPrompter(script) {
	const answer = async (options) => {
		const match = script.find(([pattern]) => pattern.test(options.message));
		return match === undefined ? options.initialValue : match[1];
	};
	return { text: answer, select: answer, confirm: answer };
}

const tags = run('git', ['tag', '--list', UPGRADE_TAG_PATTERN, '--sort=v:refname'], CHECKOUT)
	.stdout.split('\n')
	.filter((tag) => tag && tag !== NO_INIT_TAG);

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
	test(`should keep the smallest binding of ${tag} and set nothing aside when running init over it`, async () => {
		const minimal = await minimalBindingOf(tag);
		const target = freshDir(`minimal-${tag}`);
		cpSync(oldInstall(tag), target, { recursive: true });
		writeFileSync(join(target, 'harness', 'project.yaml'), stringifyYaml(minimal));
		const { init } = await import(join(CHECKOUT, 'bin', 'agent-factory.mjs'));
		const prompter = scriptedPrompter([
			[/tracker/i, 'linear'],
			[/team/i, 'ACME'],
			[/prefix/i, 'ACME-'],
		]);
		await init({ projectRoot: target, from: CHECKOUT, reporter: interactiveReporterStub(), prompter });
		assert.ok(!existsSync(join(target, '.agent-factory', 'previous', 'harness')), `init over the smallest binding of ${tag} set the harness aside`);
		cli('build', tag, target, CLI, ['build']);
		cli('check', tag, target, CLI, ['check']);
	});
}

test('should install fresh when running init on the fixture', () => {
	const project = fixtureCopy('fresh');
	cli('init', 'fresh', project, CLI, ['init', '--from', CHECKOUT]);
	cli('build', 'fresh', project, CLI, ['build']);
	cli('check', 'fresh', project, CLI, ['check']);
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
	cli('init', 'graph-without-unpack', project, CLI, ['init', '--from', CHECKOUT]);
	const kept = parseYaml(readFileSync(join(project, 'harness', 'project.yaml'), 'utf8'));
	assert.equal(kept.graph.unpack, undefined);
	assert.deepEqual(kept.graph, {
		install: 'npm install -g sample-graph',
		install_fallback: 'pip install sample-graph',
	});
	assert.equal(kept.graph.branch, undefined);
	assert.equal(kept.graph.local, undefined);
	assert.ok(!existsSync(join(project, '.agent-factory', 'previous', 'harness')));
	cli('build', 'graph-without-unpack', project, CLI, ['build']);
	cli('check', 'graph-without-unpack', project, CLI, ['check']);
});

test('should install fresh when running init on the single root environment project', () => {
	const project = fixtureCopy('fresh-root', ROOT_FIXTURE);
	cli('init', 'fresh-root', project, CLI, ['init', '--from', CHECKOUT]);
	cli('build', 'fresh-root', project, CLI, ['build']);
	cli('check', 'fresh-root', project, CLI, ['check']);
});
