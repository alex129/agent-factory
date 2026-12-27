import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { configured, issuesOf, listCaptures } from './captures.ts';
import { createProjectWithoutCore, createTempDir, disposeFixtureProjects, gitInit, PACKAGE_DIR } from './fixture-project.mjs';
import { commentBody, countsOf, groupByEnvironment } from './publish-evidence/comment.ts';
import { galleryPages } from './publish-evidence/gallery.ts';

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

	const GALLERY = 'https://github.com/acme/shop/tree/ui-evidence/pr-7/a1b2c3d4';

	test('should link each folder of an environment once with its own captures when it has several', () => {
		const groups = [
			{
				environment: 'storefront',
				captures: ['ui-evidence/EVAL-1/01-list.png', 'ui-evidence/EVAL-1/02-cart.png', 'ui-evidence/EVAL-2/03-pay.png'],
			},
		];

		const body = commentBody('<!-- m -->', LOCATION, groups);

		const [, first, second, ...others] = body.split('[Open the gallery ');
		assert.deepEqual(others, []);
		assert.ok(first?.startsWith(`(2 captures)](${GALLERY}/ui-evidence/EVAL-1)`), body);
		assert.match(first, /`01-list\.png`[\s\S]*`02-cart\.png`/);
		assert.ok(second?.startsWith(`(1 captures)](${GALLERY}/ui-evidence/EVAL-2)`), body);
		assert.match(second, /`03-pay\.png`/);
		assert.doesNotMatch(body, /!\[|<img/);
	});

	test('should repeat the link of a folder under each environment with that environment captures when they share it', () => {
		const groups = [
			{ environment: 'backend', captures: ['ui-evidence/EVAL-1/backend-01-total.png'] },
			{
				environment: 'storefront',
				captures: ['ui-evidence/EVAL-1/storefront-01-home.png', 'ui-evidence/EVAL-1/storefront-02-cart.png'],
			},
		];

		const body = commentBody('<!-- m -->', LOCATION, groups);

		const [, backend, storefront] = body.split(/^#### /m);
		assert.ok(backend.includes(`[Open the gallery (1 captures)](${GALLERY}/ui-evidence/EVAL-1)`), body);
		assert.ok(backend.includes('`backend-01-total.png`') && !backend.includes('storefront-01'), body);
		assert.ok(storefront.includes(`[Open the gallery (2 captures)](${GALLERY}/ui-evidence/EVAL-1)`), body);
		assert.ok(storefront.includes('`storefront-02-cart.png`') && !storefront.includes('backend-01'), body);
	});

	test('should encode each segment of the gallery link when a folder name needs it', () => {
		const groups = [{ environment: 'backend', captures: ['ui-evidence/EVAL-1/empty state #2/01-a.png'] }];

		const body = commentBody('<!-- m -->', LOCATION, groups);

		assert.ok(body.includes(`](${GALLERY}/ui-evidence/EVAL-1/empty%20state%20%232)`), body);
	});
});

describe('the evidence gallery pages', () => {
	const captures = (names, folder = 'ui-evidence/EVAL-1') => names.map((name) => `${folder}/${name}.png`);
	const storefront = (names, folder) => [{ environment: 'storefront', captures: captures(names, folder) }];
	const contentOf = (groups) => galleryPages(LOCATION, groups)[0].content;
	const widthsOf = (text) => [...text.matchAll(/<img [^>]*width="(\d+)"/g)].map((match) => Number(match[1]));
	const columnsOf = (text) =>
		text
			.split('<tr>')
			.slice(1)
			.map((row) => row.split('<td').length - 1);

	test('should head the page with the last folder, the pull request and the short commit', () => {
		const [page, ...others] = galleryPages({ pr: '7', sha: 'a1b2c3d4e5f6' }, storefront(['01-list']));

		assert.deepEqual(others, []);
		assert.equal(page.path, 'pr-7/a1b2c3d4e5f6/ui-evidence/EVAL-1/README.md');
		assert.match(page.content, /^# UI evidence — EVAL-1\n+PR #7, commit a1b2c3d\n/);
	});

	test('should make one page per folder when an environment has several', () => {
		const groups = [{ environment: 'storefront', captures: ['ui-evidence/EVAL-1/01-list.png', 'ui-evidence/EVAL-2/02-pay.png'] }];

		const pages = galleryPages(LOCATION, groups);

		assert.deepEqual(
			pages.map((page) => page.path),
			['pr-7/a1b2c3d4/ui-evidence/EVAL-1/README.md', 'pr-7/a1b2c3d4/ui-evidence/EVAL-2/README.md'],
		);
		assert.ok(!pages[0].content.includes('02-pay') && !pages[1].content.includes('01-list'));
	});

	for (const [file, caption] of [
		['02-order-total', '02. order total'],
		['step-2-done', 'step 2 done'],
		['storefront-02-order-total', '02. order total'],
		['storefront-step-2-done', 'step 2 done'],
	]) {
		test(`should link the thumbnail of ${file}.png and caption it ${caption}`, () => {
			const content = contentOf(storefront([file]));

			assert.ok(content.includes(`<a href="${file}.png"><img src="${file}.png"`), content);
			assert.match(content, new RegExp(`</a>(<br>)?${caption.replace('.', '\\.')}</td>`));
		});
	}

	test('should encode the link paths and escape the caption when a name needs it', () => {
		const content = contentOf(storefront(['empty <b> & "c" #2']));

		assert.ok(content.includes('src="empty%20%3Cb%3E%20%26%20%22c%22%20%232.png"'), content);
		assert.ok(content.includes('href="empty%20%3Cb%3E%20%26%20%22c%22%20%232.png"'), content);
		assert.ok(content.includes('empty &lt;b&gt; &amp; &quot;c&quot; #2</td>'), content);
		assert.ok(!content.includes('<b>'), content);
	});

	for (const [kind, names, columns, width] of [
		['no name ends in -mobile', ['01-a', '02-b', '03-c'], [2, 1], 420],
		['every name ends in -mobile', ['01-a-mobile', '02-b-mobile', '03-c-mobile', '04-d-mobile'], [3, 1], 260],
	]) {
		test(`should lay one table out in ${columns[0]} columns at width ${width} when ${kind}`, () => {
			const content = contentOf(storefront(names));

			assert.deepEqual(columnsOf(content), columns);
			assert.deepEqual(
				widthsOf(content),
				names.map(() => width),
			);
			assert.doesNotMatch(content, /^#+ (Desktop|Mobile)$/m);
		});
	}

	test('should split the page into a Desktop and a Mobile section when names are mixed', () => {
		const content = contentOf(storefront(['01-a', '01-a-mobile', '02-b', '02-b-mobile', '03-c', '03-c-mobile', '04-d-mobile']));

		const [, desktop, mobile] = content.split(/^#+ (?:Desktop|Mobile)$/m);
		assert.match(content, /^#+ Desktop$[\s\S]*^#+ Mobile$/m);
		assert.deepEqual(columnsOf(desktop), [2, 1]);
		assert.deepEqual(widthsOf(desktop), [420, 420, 420]);
		assert.deepEqual(columnsOf(mobile), [3, 1]);
		assert.deepEqual(widthsOf(mobile), [260, 260, 260, 260]);
	});

	test('should head each environment in order and lay each one out on its own when they share a folder', () => {
		const groups = [
			{ environment: 'backend', captures: captures(['backend-01-total']) },
			{ environment: 'storefront', captures: captures(['storefront-01-home', 'storefront-01-home-mobile']) },
		];

		const [page, ...others] = galleryPages(LOCATION, groups);

		assert.deepEqual(others, []);
		const [, backend, shop] = page.content.split(/^## (?:backend|storefront)$/m);
		assert.match(page.content, /^## backend$[\s\S]*^## storefront$/m);
		assert.doesNotMatch(backend, /Desktop|Mobile/);
		assert.deepEqual(widthsOf(backend), [420]);
		assert.match(shop, /^### Desktop$[\s\S]*^### Mobile$/m);
		assert.deepEqual(widthsOf(shop), [420, 260]);
		assert.ok(backend.includes('01. total</td>'), page.content);
	});
});
