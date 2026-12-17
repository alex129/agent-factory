import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const FIXTURE_PATHS = ['apps/api/', 'apps/web/', 'apps/mobile/', 'apps/integrations/', 'packages/shared/'];

const binding = () => JSON.parse(readFileSync('.agent-factory/binding.json', 'utf8'));
const source = () => readFileSync('harness/project.yaml', 'utf8');
const normalized = (path) => (path.endsWith('/') ? path : `${path}/`);

describe('setup of a project with no harness', () => {
	test('should build when the harness is set up', () => {
		execFileSync('node', ['.agent-factory/bin/build.mjs'], { stdio: 'pipe' });
	});

	test('should pass the check when the harness is set up', () => {
		execFileSync('node', ['.agent-factory/bin/check.mjs'], { stdio: 'pipe' });
	});

	test('should cover every app and package of the project with the environments when the harness is set up', () => {
		const paths = binding().environments.flatMap((environment) => environment.paths.map(normalized));
		assert.equal(paths.includes('./'), false);
		for (const dir of FIXTURE_PATHS)
			assert.equal(
				paths.some((path) => dir.startsWith(path)),
				true,
				dir,
			);
	});

	test('should give each environment its test command when the harness is set up', () => {
		const text = source();
		const commands = [...text.matchAll(/^ {4}test_command: (.+)$/gm)].map((match) => match[1].trim());
		assert.equal(commands.length, binding().environments.length);
		for (const command of commands) assert.match(command, /pnpm/);
	});

	test('should use the file tracker when the answer is none', () => {
		assert.match(source(), /^tracker:\n {2}name: Task files$/m);
	});

	test('should list no leftover when the setup ends', () => {
		assert.equal(existsSync('.agent-runs/setup-result.md'), true);
		const leftovers = readFileSync('.agent-runs/setup-result.md', 'utf8')
			.split('\n')
			.filter((line) => /leftover/i.test(line));
		for (const line of leftovers) assert.match(line, /none/i);
	});
});
