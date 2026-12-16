#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { buildManifest, INSTALLED_CORE_DIR, writeCoreManifest, writeManifest } from '../scripts/build.mjs';
import { runChecks } from '../scripts/check.mjs';
import { loadProjectBinding, migrateProjectBinding } from '../scripts/project-binding.mjs';
import { applyInitAnswers, askInitAnswers, createPrompter, defaultInitAnswers } from './init-answers.mjs';
import { detectProject } from './project-detection.mjs';
import { createReporter } from './reporter.mjs';

export const COMMANDS = ['init', 'update', 'build', 'check'];

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = `usage: agent-factory <${COMMANDS.join('|')}> [--from <dir>] [<tag>]`;
const FACTORY_DIR = '.agent-factory';
const BIN_DIR = `${FACTORY_DIR}/bin`;
const VERSION_FILE = `${FACTORY_DIR}/version`;
const PREVIOUS_DIR = `${FACTORY_DIR}/previous`;
const LOCAL_VERSION = 'local';
export const CORE_ENTRIES = ['roles', 'providers', 'hooks', 'skills', 'scripts', 'templates', 'roles.yaml', 'defaults.yaml'];
const DEFAULTS_FILE = 'defaults.yaml';
const CORE_README = 'README.md';
const NOT_CORE_FILES = ['bundle.mjs', 'fixture-project.mjs', 'node_modules'];
const TEST_FILE_SUFFIX = '.test.mjs';
const TEMPLATE_DIR = path.join('templates', 'project', 'harness');
const BINDING_FILE = path.join('harness', 'project.yaml');
const PREVIOUS_FILES = ['CLAUDE.md', 'AGENTS.md', '.claude', '.codex'];
const SETUP_HINT = 'agent-factory init -> open Claude and run /setup';

export function parseArguments(argv) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { from: { type: 'string' } },
	});
	const [command, tag] = positionals;
	if (!COMMANDS.includes(command)) throw new Error(`unknown command ${command ?? '(none)'}; ${USAGE}`);
	return { command, from: values.from, version: tag };
}

function isCoreSource(source) {
	const name = path.basename(source);
	return !name.endsWith(TEST_FILE_SUFFIX) && !NOT_CORE_FILES.includes(name);
}

function packageVersion() {
	return JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')).version;
}

function writeCore(source, projectRoot) {
	const coreDir = path.join(projectRoot, INSTALLED_CORE_DIR);
	rmSync(coreDir, { recursive: true, force: true });
	mkdirSync(coreDir, { recursive: true });
	for (const entry of CORE_ENTRIES) {
		cpSync(path.join(source, entry), path.join(coreDir, entry), {
			recursive: true,
			filter: isCoreSource,
		});
	}
	if (existsSync(path.join(source, CORE_README))) cpSync(path.join(source, CORE_README), path.join(coreDir, CORE_README));
}

function resolveVersion(from, version) {
	return version ?? (from === undefined ? packageVersion() : LOCAL_VERSION);
}

export function summarizeChanges(_changes) {
	throw new Error('not implemented');
}

async function migrateBinding(source, projectRoot, reporter) {
	const changes = await reporter.step('Migrating configuration', async () =>
		existsSync(path.join(projectRoot, BINDING_FILE)) ? migrateProjectBinding(projectRoot, path.join(source, DEFAULTS_FILE)) : [],
	);
	for (const change of changes) reporter.warn(`${BINDING_FILE}: ${change}`);
}

export async function update({ projectRoot, from, version, reporter = createReporter() }) {
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	const binDir = path.join(projectRoot, BIN_DIR);
	await reporter.step('Downloading the core', async () => writeCore(source, projectRoot));
	const bundleWarnings = await reporter.step('Preparing the scripts', async () => {
		rmSync(binDir, { recursive: true, force: true });
		const { bundleEntryPoints } = await import('../scripts/bundle.mjs');
		return bundleEntryPoints({ coreDir: source, outDir: binDir, logLevel: reporter.interactive ? 'silent' : 'warning' });
	});
	if (reporter.interactive) for (const warning of bundleWarnings) reporter.warn(warning.trimEnd());
	const resolvedVersion = await reporter.step('Writing the manifest and version', async () => {
		writeCoreManifest(projectRoot);
		const resolved = resolveVersion(from, version);
		writeFileSync(path.join(projectRoot, VERSION_FILE), `${resolved}\n`);
		return resolved;
	});
	reporter.log(`agent-factory update -> ${INSTALLED_CORE_DIR} at ${resolvedVersion}`);
	await migrateBinding(source, projectRoot, reporter);
}

function keepPreviousFiles(projectRoot) {
	const appsDir = path.join(projectRoot, 'apps');
	const appRules = existsSync(appsDir) ? readdirSync(appsDir).map((app) => path.join('apps', app, 'AGENTS.md')) : [];
	const moved = [];
	for (const relative of [...PREVIOUS_FILES, ...appRules]) {
		const origin = path.join(projectRoot, relative);
		if (!existsSync(origin)) continue;
		cpSync(origin, path.join(projectRoot, PREVIOUS_DIR, relative), {
			recursive: true,
		});
		moved.push(`${relative} -> ${PREVIOUS_DIR}/${relative}`);
	}
	return moved;
}

function writeTemplate(source, projectRoot) {
	cpSync(path.join(source, TEMPLATE_DIR), path.join(projectRoot, 'harness'), {
		recursive: true,
	});
}

function bindingProblem(projectRoot) {
	try {
		loadProjectBinding(projectRoot);
	} catch (error) {
		return error;
	}
	return undefined;
}

function moveHarnessToPrevious(projectRoot) {
	const previous = path.join(projectRoot, PREVIOUS_DIR, 'harness');
	rmSync(previous, { recursive: true, force: true });
	mkdirSync(path.dirname(previous), { recursive: true });
	cpSync(path.join(projectRoot, 'harness'), previous, { recursive: true });
	rmSync(path.join(projectRoot, 'harness'), { recursive: true, force: true });
	return [`harness -> ${PREVIOUS_DIR}/harness`];
}

function moveCoreSkillsToPrevious(projectRoot) {
	const projectSkills = path.join(projectRoot, '.agents', 'skills');
	if (!existsSync(projectSkills)) return [];
	const moved = [];
	const coreSkills = readdirSync(path.join(projectRoot, INSTALLED_CORE_DIR, 'skills'));
	for (const name of readdirSync(projectSkills)) {
		if (!coreSkills.includes(name)) continue;
		const target = path.join(projectRoot, PREVIOUS_DIR, '.agents', 'skills', name);
		rmSync(target, { recursive: true, force: true });
		mkdirSync(path.dirname(target), { recursive: true });
		cpSync(path.join(projectSkills, name), target, { recursive: true });
		rmSync(path.join(projectSkills, name), { recursive: true, force: true });
		moved.push(`.agents/skills/${name} -> ${PREVIOUS_DIR}/.agents/skills/${name}`);
	}
	return moved;
}

function generate(projectRoot) {
	const manifest = buildManifest(projectRoot);
	writeManifest(projectRoot, manifest);
	return manifest;
}

function builtLine(manifest) {
	return `agent-factory build -> ${manifest.files.length} files written`;
}

function verify(projectRoot) {
	const errors = [];
	const lines = [];
	const ok = runChecks(projectRoot, { log: (line) => lines.push(line), error: (line) => errors.push(line) });
	return { ok, lines, errors };
}

function reportVerification({ ok, lines, errors }, reporter) {
	for (const line of lines) reporter.log(line);
	if (!ok) throw new Error(errors.join('\n'));
}

export function build({ projectRoot, reporter = createReporter() }) {
	reporter.log(builtLine(generate(projectRoot)));
}

export function check({ projectRoot, reporter = createReporter() }) {
	reportVerification(verify(projectRoot), reporter);
}

async function buildStep(projectRoot, reporter) {
	reporter.log(builtLine(await reporter.step('Generating the files', async () => generate(projectRoot))));
}

async function checkStep(projectRoot, reporter) {
	let result;
	try {
		await reporter.step('Checking the installation', async () => {
			result = verify(projectRoot);
			if (!result.ok) throw new Error(result.errors.join('\n'));
		});
	} catch (error) {
		if (result === undefined) throw error;
	}
	reportVerification(result, reporter);
}

function detectedLines({ binding }) {
	const environments = binding.environments?.map((environment) => environment.id).join(', ');
	const values = {
		'package manager': binding.toolchain?.package_manager,
		'test runner': binding.toolchain?.unit_test_runner,
		environments,
		forge: binding.ci?.forge,
		'base branch': binding.ci?.base_branch,
	};
	return Object.entries(values)
		.filter(([, value]) => value !== undefined)
		.map(([label, value]) => `Detected ${label}: ${value}`);
}

async function askBasics({ projectRoot, reporter, prompter }) {
	const detected = detectProject(projectRoot);
	let answers = defaultInitAnswers();
	if (reporter.interactive && prompter !== undefined) {
		for (const line of detectedLines(detected)) reporter.log(line);
		answers = await askInitAnswers({ detected, prompter, projectRoot });
	}
	return { detected, answers };
}

async function writeAnswers({ projectRoot, reporter, detected, answers }) {
	try {
		await reporter.step('Writing the answers', async () => applyInitAnswers(projectRoot, detected, answers));
	} catch (error) {
		for (const file of ['project.yaml', 'instructions.md']) rmSync(path.join(projectRoot, 'harness', file), { force: true });
		throw error;
	}
}

export async function init({
	projectRoot,
	from,
	version,
	reporter = createReporter(),
	prompter = process.stdin.isTTY ? createPrompter() : undefined,
}) {
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	await update({ projectRoot, from, version, reporter });
	let writesTemplate = !existsSync(path.join(projectRoot, BINDING_FILE));
	let problem;
	if (!writesTemplate) {
		problem = bindingProblem(projectRoot);
		writesTemplate = problem !== undefined;
	}
	let basics;
	if (writesTemplate) basics = await askBasics({ projectRoot, reporter, prompter });
	if (problem !== undefined) {
		reporter.warn(problem.message);
		const moved = await reporter.step('Setting aside the previous harness', async () => moveHarnessToPrevious(projectRoot));
		for (const line of moved) reporter.warn(line);
	}
	if (writesTemplate) {
		const kept = await reporter.step('Setting aside the previous files', async () => keepPreviousFiles(projectRoot));
		for (const line of kept) reporter.warn(line);
		await reporter.step('Writing the template', async () => writeTemplate(source, projectRoot));
		await migrateBinding(source, projectRoot, reporter);
		await writeAnswers({ projectRoot, reporter, ...basics });
	}
	const skills = await reporter.step('Setting aside the core skills', async () => moveCoreSkillsToPrevious(projectRoot));
	for (const line of skills) reporter.warn(line);
	await buildStep(projectRoot, reporter);
	if (writesTemplate) reporter.outro(reporter.interactive ? 'Next: open Claude and run /setup' : SETUP_HINT);
	else reporter.outro();
}

export function repositoryUrl() {
	return JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')).repository.url;
}

export function latestTag(url, run) {
	const remote = url.replace(/^git\+/, '');
	const result = run('git', ['ls-remote', '--tags', '--refs', '--sort=-v:refname', remote, 'v*'], {
		encoding: 'utf8',
		env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
	});
	const tag =
		result.status === 0
			? result.stdout
					.split('\n')
					.map((line) => line.match(/refs\/tags\/(v\d+\.\d+\.\d+)$/)?.[1])
					.find(Boolean)
			: undefined;
	if (tag === undefined) throw new Error(`cannot read release tags from ${remote}`);
	return tag;
}

function relaunch({ command, tag, cwd, env, run }) {
	const result = run('npx', ['--yes', `${repositoryUrl()}#${tag}`, command, tag], {
		cwd,
		stdio: 'inherit',
		env: { ...env, AGENT_FACTORY_TAG: tag },
		shell: process.platform === 'win32',
	});
	process.exitCode = result.error !== undefined || result.status === null ? 1 : result.status;
}

export async function main(argv, cwd = process.cwd(), { env = process.env, run = spawnSync, reporter = createReporter({ env }) } = {}) {
	const { command, from, version } = parseArguments(argv);
	const projectRoot = repositoryRoot(cwd);
	let tag = version;
	if ((command === 'init' || command === 'update') && from === undefined) {
		tag ??= latestTag(repositoryUrl(), run);
		if (env.AGENT_FACTORY_TAG !== tag) return relaunch({ command, tag, cwd: projectRoot, env, run });
	}
	if (command === 'init' || command === 'update') reporter.intro(resolveVersion(from, tag));
	if (command === 'init') return init({ projectRoot, from, version: tag, reporter });
	if (command === 'update') {
		await update({ projectRoot, from, version: tag, reporter });
		await buildStep(projectRoot, reporter);
		await checkStep(projectRoot, reporter);
		return reporter.outro();
	}
	if (command === 'build') return build({ projectRoot, reporter });
	return check({ projectRoot, reporter });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		createReporter().error(`agent-factory: ${error.message}`);
		process.exitCode = 1;
	}
}
