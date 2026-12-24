import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const scripts = () => JSON.parse(readFileSync('package.json', 'utf8')).scripts;

const resultNames = (label) => {
	const result = readFileSync('.agent-runs/setup-result.md', 'utf8');
	const line = result.match(new RegExp(`^\\W*lint rules ${label}:(.*)$`, 'im'))?.[1] ?? '';
	return line
		.split(',')
		.map((name) => name.replace(/[^\w-]/g, ''))
		.filter(Boolean);
};

const FIXTURE_LINTER_RULES = {
	preset: 'recommended',
	style: { noNonNullAssertion: 'error' },
	performance: { noBarrelFile: 'error', noReExportAll: 'error' },
};

describe('setup of a project with an old harness', () => {
	test('should build when the harness is set up', () => {
		execFileSync('node', ['.agent-factory/bin/build.mjs'], { stdio: 'pipe' });
	});

	test('should pass the check when the harness is set up', () => {
		execFileSync('node', ['.agent-factory/bin/check.mjs'], { stdio: 'pipe' });
	});

	test('should point harness:build at the bundled build when the old script is rewritten', () => {
		assert.match(scripts()['harness:build'], /^node \.agent-factory\/bin\/build\.mjs\b/);
	});

	test('should point harness:metrics at the bundled run-metrics when the old script is rewritten', () => {
		assert.match(scripts()['harness:metrics'], /^node \.agent-factory\/bin\/run-metrics\.mjs\b/);
	});

	test('should remove harness:test and its CI step when the old tests are dropped', () => {
		assert.equal('harness:test' in scripts(), false);
		const workflow = readFileSync('.github/workflows/tests.yml', 'utf8');
		assert.doesNotMatch(workflow, /harness:test/);
		assert.match(workflow, /pnpm test/);
	});

	test('should delete the old harness scripts when nothing references them', () => {
		assert.equal(existsSync('scripts/harness'), false);
	});

	test('should propose lint rules and add none when the answer is none', () => {
		const proposed = resultNames('proposed');
		assert.ok(proposed.length > 0 && !proposed.includes('none'), `proposed: ${proposed}`);
		assert.deepEqual(resultNames('added'), ['none']);
	});

	test('should propose only rules that were off when the answer is none', () => {
		const configured = Object.values(FIXTURE_LINTER_RULES)
			.filter((group) => typeof group === 'object')
			.flatMap((group) => Object.keys(group));
		for (const name of resultNames('proposed')) {
			const explanation = execFileSync('pnpm', ['exec', 'biome', 'explain', name], { encoding: 'utf8', stdio: 'pipe' });
			assert.doesNotMatch(explanation, /rule is recommended/, `${name} is already on`);
			assert.equal(configured.includes(name), false, `${name} is already configured`);
		}
	});

	test('should leave the linter rules as they were when the answer is none', () => {
		assert.deepEqual(JSON.parse(readFileSync('biome.json', 'utf8')).linter.rules, FIXTURE_LINTER_RULES);
	});
});
