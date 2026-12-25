import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { update } from '../bin/update.ts';

export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CLI_FILE = join(PACKAGE_DIR, 'bin', 'agent-factory.ts');
export const FIXTURE_DIR = join(PACKAGE_DIR, 'evals', 'fixture');

const created = [];

export function disposeFixtureProjects() {
	for (const root of created) rmSync(root, { recursive: true, force: true });
}

export function createTempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)));
	created.push(root);
	return root;
}

export function filesUnder(dir) {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name));
}

export function gitInit(root) {
	const result = spawnSync('git', ['init', '--quiet'], { cwd: root, encoding: 'utf8' });
	if (result.status !== 0) throw new Error(`git init failed: ${result.stderr}`);
}

const notDependencies = (source) => !source.includes('node_modules') && !source.includes(`${join('evals', 'results')}`);

export const RECEIVER_SOURCE_NAME = 'otel-receiver.ts';

export function writeFakeReceiver(directory, source, name = 'otel-receiver.mjs') {
	mkdirSync(directory, { recursive: true });
	const script = join(directory, name);
	writeFileSync(script, source);
	return script;
}

export const FAKE_RECEIVER_SOURCE = [
	"import { renameSync, writeFileSync } from 'node:fs';",
	'const record = process.env.FAKE_RECEIVER_RECORD;',
	"writeFileSync(record + '.tmp', [process.pid, ...process.argv.slice(1)].join('\\n'));",
	"renameSync(record + '.tmp', record);",
	'setTimeout(() => {}, 60000);',
	'',
].join('\n');

export function fileAppears(file, timeoutMs) {
	return new Promise((resolveWait) => {
		let settled = false;
		const finish = (found) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			watcher.close();
			resolveWait(found);
		};
		const watcher = watch(dirname(file), () => {
			if (existsSync(file)) finish(true);
		});
		const timer = setTimeout(() => finish(existsSync(file)), timeoutMs);
		if (existsSync(file)) finish(true);
	});
}

export function startedReceiver(record) {
	const [pid, ...argv] = readFileSync(record, 'utf8')
		.split('\n')
		.filter((line) => line !== '');
	return { pid: Number(pid), argv };
}

export function stopFakeReceiver(record) {
	if (!existsSync(record)) return;
	const { pid } = startedReceiver(record);
	if (!(pid > 0)) return;
	try {
		process.kill(pid, 'SIGKILL');
	} catch (error) {
		if (error.code !== 'ESRCH') throw error;
	}
}

export function createPackageCopy(reference = '# Agent factory package reference\n') {
	const root = createTempDir('af-package');
	cpSync(PACKAGE_DIR, root, { recursive: true, filter: notDependencies });
	writeFileSync(join(root, 'docs', 'reference.md'), reference);
	return root;
}

export function createProjectWithoutCore() {
	const root = createTempDir('af-project');
	gitInit(root);
	cpSync(FIXTURE_DIR, root, { recursive: true, filter: notDependencies });
	return root;
}

export async function createProject({ from = PACKAGE_DIR } = {}) {
	const root = createProjectWithoutCore();
	await update({ projectRoot: root, from });
	return root;
}

export function configureSecurityReview(root, { review = true, inRoleSkills = false, inEnvironmentSkills = false } = {}) {
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	const backend = binding.environments.find(({ id }) => id === 'backend');
	backend.security_review = review;
	if (inRoleSkills) binding.role_skills['reviewer-security'].push('security-review');
	if (inEnvironmentSkills) backend.skills.push({ topic: 'security review', names: ['security-review'] });
	writeFileSync(bindingFile, stringifyYaml(binding));
}

export function captureStream(isTTY) {
	const chunks = [];
	return {
		isTTY,
		columns: 80,
		rows: 24,
		write(chunk) {
			chunks.push(String(chunk));
			return true;
		},
		on() {
			return this;
		},
		once() {
			return this;
		},
		off() {
			return this;
		},
		removeListener() {
			return this;
		},
		emit() {
			return true;
		},
		text() {
			return chunks.join('');
		},
	};
}

export function runCli(args, cwd) {
	return spawnSync(process.execPath, [CLI_FILE, ...args], { cwd, encoding: 'utf8' });
}
