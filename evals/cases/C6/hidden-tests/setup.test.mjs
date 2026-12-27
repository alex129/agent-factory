import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const FIXTURE_PATHS = ['apps/api/', 'apps/web/', 'apps/storefront/', 'packages/shared/'];

const binding = () => JSON.parse(readFileSync('.agent-factory/binding.json', 'utf8'));
const normalized = (path) => (path.endsWith('/') ? path : `${path}/`);
const FIXTURE_RULES = ['noNonNullAssertion', 'noBarrelFile', 'noReExportAll'];

const securityReviewOn = () => {
	const [, afterHeading] = readFileSync('.claude/agents/orchestrator.md', 'utf8').split('\n## Environment Config\n');
	return afterHeading
		.split('\n## ')[0]
		.split('\n')
		.some((row) => row.endsWith('| yes |'));
};

const environmentEntry = (dir) => {
	const [, section = ''] = readFileSync('harness/project.yaml', 'utf8').split(/^environments:.*$/m);
	const [body] = section.split(/^(?=[A-Za-z_])/m);
	const indent = body.match(/^( *)- /m)?.[1] ?? '';
	const entries = body.split(new RegExp(`^${indent}- `, 'm'));
	return entries.find((entry) => new RegExp(`(- |paths:.*)["']?${dir}`).test(entry)) ?? '';
};

const UI_CAPTURES_OFF = /^( *)ui:(?: *\{[^}]*\bcaptures: false\b|(?:\n\1 .*)*?\n\1 +captures: false\b)/m;

const resultNames = (label) => {
	const result = readFileSync('.agent-runs/setup-result.md', 'utf8');
	const line = result.match(new RegExp(`^\\W*lint rules ${label}:(.*)$`, 'im'))?.[1] ?? '';
	return line
		.split(',')
		.map((name) => name.replace(/[^\w-]/g, ''))
		.filter(Boolean)
		.sort();
};

const enabledRules = () => {
	const { linter, overrides = [] } = JSON.parse(readFileSync('biome.json', 'utf8'));
	return [linter, ...overrides.map((override) => override.linter)]
		.flatMap((section) => Object.values(section?.rules ?? {}))
		.filter((group) => typeof group === 'object')
		.flatMap((group) => Object.entries(group))
		.filter(([, rule]) => (rule.level ?? rule) !== 'off')
		.map(([name]) => name);
};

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

	test('should give each environment a command in its gate when the harness is set up', () => {
		for (const environment of binding().environments) assert.match(environment.checks.join('\n'), /pnpm/, environment.id);
	});

	test('should use the file tracker when the answer is none', () => {
		assert.equal(binding().tracker.name, 'Task files');
	});

	test('should turn the security review on with its skill registered in both places when the answer is yes', () => {
		assert.equal(securityReviewOn(), true);
		assert.equal(existsSync('.agents/skills/security-review/SKILL.md'), true);
		const output = execFileSync('node', ['.agent-factory/bin/check.mjs'], { encoding: 'utf8' });
		assert.doesNotMatch(output, /security-review is not listed/);
	});

	test('should store the no on the UI environment with no evidence spec when the UI evidence answer is no', () => {
		assert.match(environmentEntry('apps/web/'), UI_CAPTURES_OFF);
	});

	test('should keep the captures kind of the storefront with no question when it already has evidence specs', () => {
		const storefront = environmentEntry('apps/storefront/');
		assert.match(storefront, /captures: true\b/);
		assert.doesNotMatch(storefront, UI_CAPTURES_OFF);
	});

	test('should list no leftover when the setup ends', () => {
		assert.equal(existsSync('.agent-runs/setup-result.md'), true);
		assert.match(readFileSync('.agent-runs/setup-result.md', 'utf8'), /^\W*leftovers:\W*none\b/im);
	});

	test('should add every proposed lint rule when the answer is all', () => {
		const proposed = resultNames('proposed');
		assert.ok(proposed.length > 0 && !proposed.includes('none'), `proposed: ${proposed}`);
		assert.deepEqual(resultNames('added'), proposed);
	});

	test('should write new rules to the linter config when lint rules are added', () => {
		const added = resultNames('added');
		assert.ok(added.length > 0 && !added.includes('none'), `added: ${added}`);
		const enabled = enabledRules();
		for (const name of added) {
			assert.equal(FIXTURE_RULES.includes(name), false, name);
			assert.equal(enabled.includes(name), true, name);
		}
	});

	test('should leave the code passing the linter when lint rules are added', () => {
		execFileSync('pnpm', ['exec', 'biome', 'lint', 'apps', 'packages'], { stdio: 'pipe' });
	});
});
