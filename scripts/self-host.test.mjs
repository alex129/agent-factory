import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProjectBinding } from './project-binding.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const PROJECT_DIR_TOKEN = '$CLAUDE_PROJECT_DIR';
const RUNTIME_HOOKS_DIR = '.agent-factory/hooks';
const HOOK_COMMAND = /command: "([^"]+)"/g;
const DISPATCH_HOOK = /^\s*(?:[A-Za-z_]\w*=\S*\s+)*run_hook\s+(\S+\.sh)\s*$/gm;

let out;

before(() => {
	out = mkdtempSync(join(tmpdir(), 'self-host-'));
	const result = spawnSync(process.execPath, [CLI, 'build', '--project', PACKAGE_ROOT, '--out', out], { encoding: 'utf8' });
	assert.equal(result.status, 0, result.stderr);
});

after(() => {
	rmSync(out, { recursive: true, force: true });
});

function readOut(relPath) {
	return readFileSync(join(out, relPath), 'utf8');
}

function settingsHookCommands() {
	const settings = JSON.parse(readOut('.claude/settings.json'));
	return Object.values(settings.hooks).flatMap((entries) => entries.flatMap((entry) => entry.hooks.map((hook) => hook.command)));
}

function agentHookCommands() {
	return readdirSync(join(out, '.claude', 'agents')).flatMap((file) =>
		[...readOut(`.claude/agents/${file}`).matchAll(HOOK_COMMAND)].map((match) => match[1]),
	);
}

function resolvedCommandPath(command) {
	assert.ok(command.startsWith(`${PROJECT_DIR_TOKEN}/${RUNTIME_HOOKS_DIR}/`), `hook command outside ${RUNTIME_HOOKS_DIR}: ${command}`);
	return join(out, command.slice(PROJECT_DIR_TOKEN.length + 1));
}

test('a build from the package binding writes the leader agent for every provider', () => {
	assert.match(readOut('.claude/agents/leader.md'), /^---\nname: leader\n/);
	assert.match(readOut('.claude/settings.json'), /"agent": "leader"/);
	assert.ok(readOut('.codex/agents/leader.md').length > 0);
	assert.match(readOut('AGENTS.md'), /\.codex\/agents\/leader\.md/);
});

test('every Claude hook command points at an existing file under .agent-factory/hooks', () => {
	const commands = [...new Set([...settingsHookCommands(), ...agentHookCommands()])];
	assert.ok(commands.length > 0);
	for (const command of commands) assert.ok(existsSync(resolvedCommandPath(command)), `missing hook file for ${command}`);
});

test('every hook the Codex dispatcher runs exists under .agent-factory/hooks', () => {
	const dispatch = readOut('.codex/hooks/dispatch.sh');
	assert.match(dispatch, /\$root\/\.agent-factory\/hooks/);
	const hooks = [...dispatch.matchAll(DISPATCH_HOOK)].map((match) => match[1]);
	assert.ok(hooks.length > 0);
	for (const hook of hooks) assert.ok(existsSync(join(out, RUNTIME_HOOKS_DIR, hook)), `missing ${RUNTIME_HOOKS_DIR}/${hook}`);
});

test('the binding red glob classifies a moved test file and the gate is pnpm test', () => {
	const binding = loadProjectBinding(PACKAGE_ROOT);
	assert.ok(binding.tests.red.some((glob) => matchesGlob('scripts/build-include.test.mjs', glob)));
	assert.ok(!binding.tests.red.some((glob) => matchesGlob('scripts/build.mjs', glob)));
	const [harness] = binding.environments;
	assert.equal(binding.environments.length, 1);
	assert.equal(harness.id, 'harness');
	assert.equal(harness.test_command, 'pnpm test');
	const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
	assert.equal(manifest.scripts.test, 'node --test scripts/*.test.mjs scripts/context/*.test.mjs');
});
