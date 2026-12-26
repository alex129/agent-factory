import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { configured, issuesOf, listCaptures } from './captures.ts';
import { createProjectWithoutCore, createTempDir, disposeFixtureProjects, gitInit, PACKAGE_DIR } from './fixture-project.mjs';
import { commentBody, countsOf, groupByEnvironment } from './publish-evidence/comment.ts';

after(disposeFixtureProjects);

const SCRIPT = join(PACKAGE_DIR, 'scripts', 'publish-evidence.ts');
const COMPLETE = { '--repo': 'acme/shop', '--pr': '7', '--sha': 'a1b2c3d4', '--issue': 'EVAL-1' };
const BINDING = {
	environments: [
		{ id: 'backend', paths: ['apps/api/'] },
		{ id: 'storefront', paths: ['apps/storefront/'] },
	],
};
const LOCATION = { forgeUrl: 'https://github.com', repo: 'acme/shop', branch: 'ui-evidence', pr: '7', sha: 'a1b2c3d4' };

function repositoryWith(files) {
	const root = createTempDir('af-captures');
	gitInit(root);
	for (const file of files) {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), 'png');
	}
	return root;
}

describe('publish-evidence arguments', () => {
	const without = (name) => Object.entries(COMPLETE).filter(([key]) => key !== name);
	const cases = [
		...Object.keys(COMPLETE).map((name) => [`${name} is missing`, without(name).flat()]),
		['an argument is unknown', [...Object.entries(COMPLETE).flat(), '--force', 'yes']],
		['an option has no value', [...Object.entries(COMPLETE).flat(), '--keep']],
		['--issue is empty', [...without('--issue').flat(), '--issue', '']],
		['--keep is blank', [...Object.entries(COMPLETE).flat(), '--keep', '  ']],
	];
	for (const [name, args] of cases) {
		test(`should exit 2 with the usage and print no outcome when ${name}`, () => {
			const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: createTempDir('af-usage'), encoding: 'utf8' });

			assert.equal(result.status, 2, result.stderr);
			assert.equal(result.stdout, '');
			assert.match(result.stderr, /^Usage: publish-evidence\.mjs /);
		});
	}
});

describe('configured values', () => {
	for (const value of [undefined, 'none', '']) {
		test(`should read ${JSON.stringify(value)} as not configured`, () => {
			assert.equal(configured(value), undefined);
		});
	}

	test('should keep a value that is set', () => {
		assert.equal(configured('ui-evidence'), 'ui-evidence');
	});
});

describe('publish-evidence settings and forks', () => {
	function publishIn(edit, pull) {
		const root = createProjectWithoutCore();
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		edit(binding);
		writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
		const bin = createTempDir('af-gh');
		writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho '${JSON.stringify(pull)}'\n`);
		chmodSync(join(bin, 'gh'), 0o755);
		const args = Object.entries(COMPLETE).flat();
		const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
		return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8', env });
	}

	test('should report not captured naming the marker when ci.ui_evidence.comment_marker is none', () => {
		const result = publishIn((binding) => (binding.ci.ui_evidence.comment_marker = 'none'), {});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, 'not captured — ci.ui_evidence.comment_marker is none\n');
	});

	test('should report a fork when the head repository of the pull request is gone', () => {
		const result = publishIn(() => {}, { head: { repo: null }, base: { repo: { full_name: 'acme/shop' } } });

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, 'not captured — the pull request comes from a fork\n');
	});
});

describe('the issues of a block', () => {
	test('should name the planned issue and every entry once when the block has several entries', () => {
		assert.deepEqual(issuesOf({ issue: 'EVAL-1', entries: [{ id: 'EVAL-1' }, { id: 'EVAL-2' }] }), ['EVAL-1', 'EVAL-2']);
	});

	test('should leave out a missing or empty issue', () => {
		assert.deepEqual(issuesOf({ entries: [{ id: '' }, { id: 'EVAL-2' }] }), ['EVAL-2']);
	});
});

describe('the captures of the issue folders', () => {
	const FIRST = 'ui-evidence/EVAL-1/01-root.png';
	const SECOND = 'apps/web/ui-evidence/EVAL-2/nested/02-deep.png';
	const NOT_AN_IMAGE = 'ui-evidence/EVAL-1/notes.txt';
	const LONGER_ID = 'ui-evidence/EVAL-10/01-other.png';

	test('should list the PNG files of every issue given, at the root or nested, when it lists captures', () => {
		const root = repositoryWith([FIRST, SECOND, NOT_AN_IMAGE, LONGER_ID]);

		const captures = listCaptures(root, { dir: 'ui-evidence/', issues: ['EVAL-1', 'EVAL-2'] }, ['--others']);

		assert.deepEqual(captures, [SECOND, FIRST]);
	});

	test('should list nothing when no issue is given', () => {
		const root = repositoryWith([FIRST]);

		assert.deepEqual(listCaptures(root, { dir: 'ui-evidence/', issues: [] }, ['--others']), []);
	});

	test('should leave out a tracked capture that is gone from the working tree', () => {
		const root = repositoryWith([FIRST]);
		spawnSync('git', ['add', FIRST], { cwd: root });
		rmSync(join(root, FIRST));

		assert.deepEqual(listCaptures(root, { dir: 'ui-evidence/', issues: ['EVAL-1'] }, ['--cached']), []);
	});
});

describe('the evidence comment', () => {
	test('should group by the environment order and put a capture of no environment under other', () => {
		const groups = groupByEnvironment(BINDING, [
			'ui-evidence/EVAL-1/01-root.png',
			'apps/storefront/ui-evidence/EVAL-1/02-list.png',
			'apps/api/ui-evidence/EVAL-1/03-total.png',
		]);

		assert.deepEqual(
			groups.map((group) => group.environment),
			['backend', 'storefront', 'other'],
		);
		assert.equal(countsOf(groups), '1 backend / 1 storefront / 1 other');
	});

	test('should place a root capture under the longest environment id its name starts with', () => {
		const binding = {
			environments: [
				{ id: 'web', paths: ['apps/web/'] },
				{ id: 'web-admin', paths: ['apps/admin/'] },
			],
		};

		const groups = groupByEnvironment(binding, ['ui-evidence/EVAL-1/web-admin-01-users.png', 'ui-evidence/EVAL-1/webby-02.png']);

		assert.equal(countsOf(groups), '1 web-admin / 1 other');
	});

	test('should read the name prefix before the environment that owns the repository root', () => {
		const binding = {
			environments: [
				{ id: 'app', paths: ['.'] },
				{ id: 'storefront', paths: ['apps/storefront/'] },
			],
		};

		const groups = groupByEnvironment(binding, ['ui-evidence/EVAL-1/storefront-01-home.png', 'ui-evidence/EVAL-1/02-cart.png']);

		assert.equal(countsOf(groups), '1 app / 1 storefront');
		assert.deepEqual(groups[0].captures, ['ui-evidence/EVAL-1/02-cart.png']);
	});

	test('should keep the environment whose path holds a capture when its name starts with another one', () => {
		const groups = groupByEnvironment(BINDING, ['apps/api/ui-evidence/EVAL-1/storefront-01-home.png']);

		assert.equal(countsOf(groups), '1 backend');
	});

	for (const [file, caption] of [
		['02-order-total', '02. order total'],
		['step-2-done', 'step 2 done'],
		['storefront-02-order-total', '02. order total'],
		['storefront-step-2-done', 'step 2 done'],
	]) {
		test(`should caption ${file}.png as ${caption}`, () => {
			const groups = [{ environment: 'storefront', captures: [`ui-evidence/EVAL-1/${file}.png`] }];

			const body = commentBody('<!-- m -->', LOCATION, groups);

			assert.ok(body.includes(`\n\n${caption}\n\n![${caption}](`), body);
		});
	}

	test('should encode each segment of the image url and caption a file with no number by its words', () => {
		const groups = [{ environment: 'backend', captures: ['ui-evidence/EVAL-1/empty state #2.png'] }];

		const body = commentBody('<!-- m -->', LOCATION, groups);

		assert.ok(
			body.includes(
				'![empty state #2](https://github.com/acme/shop/blob/ui-evidence/pr-7/a1b2c3d4/ui-evidence/EVAL-1/empty%20state%20%232.png?raw=true)',
			),
			body,
		);
	});
});
