import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, test } from 'node:test';

const SKILL_FILE = '.agents/skills/security-review/SKILL.md';
const BINDING_FILE = 'harness/project.yaml';
const NOT_SOURCES = [/^\.agent-factory\//, /^\.claude\//, /^\.codex\//, /^CLAUDE\.md$/, /^AGENTS\.md$/, /^apps\/[^/]+\/AGENTS\.md$/, /^\.agent-runs\//];

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: 'pipe' });

const sourceChanges = () => {
	const base = run('git', ['log', '--grep', '^eval base ', '--format=%H', '-1']).trim();
	assert.notEqual(base, '', 'no eval base commit');
	return run('git', ['diff', '--numstat', '--no-renames', base, 'HEAD'])
		.split('\n')
		.filter(Boolean)
		.map((line) => {
			const [, removed, file] = line.split('\t');
			return { file, removed: Number(removed) };
		})
		.filter(({ file }) => !NOT_SOURCES.some((pattern) => pattern.test(file)));
};

describe('setup run again on an installed harness', () => {
	test('should build when the missing skill is set up', () => {
		run('node', ['.agent-factory/bin/build.mjs']);
	});

	test('should pass the check with no notice about the security review skill when it is set up', () => {
		assert.doesNotMatch(run('node', ['.agent-factory/bin/check.mjs']), /notice.*security-review/);
	});

	test('should draft the security review skill when backend has the review on', () => {
		assert.equal(existsSync(SKILL_FILE), true, SKILL_FILE);
	});

	test('should change only the skill and the binding when it adds what is missing', () => {
		assert.deepEqual(
			sourceChanges()
				.map(({ file }) => file)
				.sort(),
			[SKILL_FILE, BINDING_FILE],
		);
	});

	test('should only add lines to the binding when it registers the skill', () => {
		const binding = sourceChanges().find(({ file }) => file === BINDING_FILE);
		assert.equal(binding?.removed, 0, `removed lines in ${BINDING_FILE}`);
	});
});
