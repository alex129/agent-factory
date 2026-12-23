import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createTempDir, disposeFixtureProjects, gitInit, PACKAGE_DIR, runCli } from '../scripts/fixture-project.mjs';

const BIOME_BIN = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome');
const NOTICE_PREFIX = 'harness:check notice -> ';
const NESTED_ROOT_ERROR = /nested root configuration/i;
const ROOT_CONFIG = 'biome.json';

let installed;

function write(root, file, content) {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), content);
}

function configWith(...includes) {
	return `${JSON.stringify({ files: { includes } }, null, '\t')}\n`;
}

function installedProject() {
	const root = createTempDir('af-linter');
	cpSync(installed, root, { recursive: true });
	return root;
}

function noticesOf(result) {
	return result.stdout.split('\n').filter((line) => line.startsWith(NOTICE_PREFIX));
}

function runCheck(root) {
	const result = runCli(['check'], root);
	assert.equal(result.status, 0, result.stderr);
	return noticesOf(result);
}

function runUpdate(root) {
	const result = runCli(['update', '--from', PACKAGE_DIR], root);
	assert.equal(result.status, 0, result.stderr);
	return noticesOf(result);
}

function lint(root) {
	const result = spawnSync(process.execPath, [BIOME_BIN, 'lint'], { cwd: root, encoding: 'utf8' });
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function quotedEntry(notice) {
	const match = notice.match(/add "([^"]+)" as the last entry of files\.includes/);
	assert.ok(match, `the notice quotes no entry: ${notice}`);
	return match[1];
}

function noticeOfProjectWithoutExclusion() {
	const notices = runCheck(installedProject());
	assert.equal(notices.length, 1, 'expected one notice');
	return notices[0];
}

before(() => {
	installed = createTempDir('af-linter-installed');
	gitInit(installed);
	write(installed, 'src/index.js', 'export const answer = 42;\n');
	write(installed, ROOT_CONFIG, configWith('src/**'));
	const result = runCli(['init', '--from', PACKAGE_DIR], installed);
	assert.equal(result.status, 0, result.stderr);
});

after(disposeFixtureProjects);

describe('a Biome project without the exclusion', () => {
	test('should print the notice from check when Biome stops on the templates', () => {
		const root = installedProject();

		const linted = lint(root);
		const notices = runCheck(root);

		assert.notEqual(linted.status, 0);
		assert.match(linted.output, NESTED_ROOT_ERROR);
		assert.equal(notices.length, 1, 'expected one notice');
		assert.ok(notices[0].startsWith(`${NOTICE_PREFIX}${ROOT_CONFIG} does not exclude .agent-factory`), notices[0]);
		assert.equal(quotedEntry(notices[0]), '!.agent-factory');
	});

	test('should print the notice from update when it leaves the config as it was', () => {
		const root = installedProject();

		const notices = runUpdate(root);

		assert.equal(notices.length, 1, 'expected one notice');
		assert.equal(readFileSync(join(root, ROOT_CONFIG), 'utf8'), configWith('src/**'));
	});
});

describe('a Biome project with the entry the notice quotes', () => {
	test('should lint and check cleanly when the entry is added last, also after updating again', () => {
		const entry = quotedEntry(noticeOfProjectWithoutExclusion());
		const root = installedProject();
		const config = configWith('src/**', entry);
		write(root, ROOT_CONFIG, config);

		const linted = lint(root);
		const checked = runCheck(root);
		const updated = runUpdate(root);

		assert.equal(linted.status, 0, linted.output);
		assert.ok(!linted.output.includes('.agent-factory/'), linted.output);
		assert.deepEqual(checked, []);
		assert.deepEqual(updated, []);
		assert.equal(readFileSync(join(root, ROOT_CONFIG), 'utf8'), config);
	});

	test('should report no harness file when the config includes everything else', () => {
		const entry = quotedEntry(noticeOfProjectWithoutExclusion());
		const root = installedProject();
		write(root, ROOT_CONFIG, configWith('**', entry));

		const linted = lint(root);

		assert.doesNotMatch(linted.output, NESTED_ROOT_ERROR);
		assert.ok(!linted.output.includes('.agent-factory/'), linted.output);
	});

	test('should be the entry the setup skill writes', () => {
		const entry = quotedEntry(noticeOfProjectWithoutExclusion());

		const skill = readFileSync(join(PACKAGE_DIR, 'skills', 'setup', 'SKILL.md'), 'utf8');

		assert.ok(skill.includes(`"${entry}"`), `the setup skill lacks "${entry}"`);
	});
});

describe('the notice', () => {
	for (const entry of ['!!.agent-factory', '!**/.agent-factory', '!.agent-factory/**']) {
		test(`should go away when files.includes has "${entry}"`, () => {
			const root = installedProject();
			const earlier = runCheck(root);
			write(root, ROOT_CONFIG, configWith('**', entry));

			const later = runCheck(root);

			assert.equal(earlier.length, 1, 'expected one notice without the entry');
			assert.deepEqual(later, []);
		});
	}

	test('should not be printed when the project has no root Biome config', () => {
		const root = installedProject();
		const earlier = runCheck(root);
		rmSync(join(root, ROOT_CONFIG));

		const later = runCheck(root);

		assert.equal(earlier.length, 1, 'expected one notice with a root config');
		assert.deepEqual(later, []);
	});

	test('should not be printed when the only Biome config is inside an environment folder', () => {
		const root = installedProject();
		const earlier = runCheck(root);
		rmSync(join(root, ROOT_CONFIG));
		write(root, 'apps/web/biome.json', configWith('src/**'));

		const later = runCheck(root);

		assert.equal(earlier.length, 1, 'expected one notice with a root config');
		assert.deepEqual(later, []);
	});

	for (const file of ['biome.jsonc', '.biome.json', '.biome.jsonc']) {
		test(`should name ${file} when that is the root config and it lacks the entry`, () => {
			const root = installedProject();
			rmSync(join(root, ROOT_CONFIG));
			write(root, file, `// the project config\n{\n\t/* sources only */\n\t"files": { "includes": ["src/**"] }\n}\n`);

			const notices = runCheck(root);

			assert.equal(notices.length, 1, 'expected one notice');
			assert.ok(notices[0].startsWith(`${NOTICE_PREFIX}${file} does not exclude .agent-factory`), notices[0]);
		});
	}

	test('should be printed when the entry ends in a slash, which excludes nothing', () => {
		const root = installedProject();
		write(root, ROOT_CONFIG, configWith('**', '!.agent-factory/'));

		const notices = runCheck(root);

		assert.equal(notices.length, 1, 'expected one notice');
	});
});
