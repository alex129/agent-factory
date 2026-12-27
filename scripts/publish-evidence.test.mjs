import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createProjectWithoutCore, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';

after(disposeFixtureProjects);

const SCRIPT = join(PACKAGE_DIR, 'scripts', 'publish-evidence.ts');
const BRANCH = 'ui-evidence';
const REPO = 'acme/shop';
const MARKER = '<!-- ui-evidence -->';
const SHA = 'a1b2c3d4';
const NEXT_SHA = 'e5f6a7b8';
const LIST = 'apps/storefront/ui-evidence/EVAL-1/01-order-list.png';
const TOTAL = 'apps/api/ui-evidence/EVAL-1/02-order-total.png';
const OTHER_ISSUE = 'apps/api/ui-evidence/EVAL-9/01-other.png';

const FAKE_GH = `#!/usr/bin/env node
const { readFileSync, writeFileSync } = require('node:fs');
const file = process.env.FAKE_GH_STATE;
const state = JSON.parse(readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const valued = ['-X', '--method', '--input', '--jq', '-f', '-F', '-H'];
const path = args.slice(1).find((arg, index, all) => !arg.startsWith('-') && !valued.includes(all[index - 1]));
const field = args.find((arg) => arg.startsWith('body='));
const input = option('--input') === '-' ? JSON.parse(readFileSync(0, 'utf8')) : undefined;
const body = input ? input.body : field && field.slice(5);
const method = option('-X') || option('--method') || (body === undefined ? 'GET' : 'POST');
state.calls.push(method + ' ' + path);
const save = () => writeFileSync(file, JSON.stringify(state));
const print = (value) => {
	save();
	const lines = option('--jq') === '.[] | @json' && Array.isArray(value) ? value.map((item) => JSON.stringify(item)) : [JSON.stringify(value)];
	process.stdout.write(lines.join('\\n') + (lines.length ? '\\n' : ''));
};
const route = path.replace('repos/${REPO}/', '').split('?')[0];
const failure = (state.failures || []).find(
	(item) => item.method === method && item.times > 0 && (!item.route || route.startsWith(item.route)),
);
const store = (text) => {
	if (state.stored === 'footer') return text + '\\n\\nposted by a bot';
	if (state.stored === 'crlf') return text.split('\\n').join('\\r\\n');
	if (state.stored === 'altered') return text.split('https://').join('https://proxy.invalid/?u=');
	return text;
};
if (failure) {
	failure.times -= 1;
	if (failure.applies) state.comments.push({ id: 100 + state.comments.length, body, html_url: 'u' });
	save();
	process.stderr.write('gh: HTTP ' + failure.status + '\\n');
	process.exit(1);
}
if (state.failing) {
	save();
	process.stderr.write('gh: HTTP 500\\n');
	process.exit(1);
}
const pull = (number) => ({
	number: Number(number),
	state: state.pulls[number].state,
	head: { repo: { full_name: state.pulls[number].head || '${REPO}' } },
	base: { repo: { full_name: '${REPO}' } },
});
const comment = route.match(/^issues\\/comments\\/(\\d+)$/);
if (route === 'pulls') print(Object.keys(state.pulls).filter((number) => state.pulls[number].state === 'open').map(pull));
else if (/^pulls\\/\\d+$/.test(route)) print(pull(route.split('/')[1]));
else if (/^issues\\/\\d+\\/comments$/.test(route) && method === 'GET' && state.commentsFailing) {
	save();
	process.stderr.write('gh: HTTP 500\\n');
	process.exit(1);
} else if (/^issues\\/\\d+\\/comments$/.test(route) && method === 'GET') print(state.comments);
else if (/^issues\\/\\d+\\/comments$/.test(route) && method === 'POST') {
	const id = 100 + state.comments.length;
	const created = { id, body, html_url: 'https://github.com/${REPO}/pull/7#issuecomment-' + id };
	state.comments.push({ ...created, body: store(body) });
	print(created);
} else if (comment && method === 'GET') {
	print(state.comments.find((item) => item.id === Number(comment[1])));
} else if (comment && method === 'PATCH') {
	const edited = state.comments.find((item) => item.id === Number(comment[1]));
	edited.body = store(body);
	print({ ...edited, body });
} else if (comment && method === 'DELETE') {
	state.comments = state.comments.filter((item) => item.id !== Number(comment[1]));
	save();
} else {
	save();
	process.stderr.write('gh: HTTP 404 ' + path + '\\n');
	process.exit(1);
}
`;

function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

function git(cwd, ...args) {
	const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function identify(root) {
	git(root, 'config', 'user.email', 'test@example.com');
	git(root, 'config', 'user.name', 'Test');
	git(root, 'config', 'commit.gpgsign', 'false');
}

function createFakeGh(state) {
	const directory = createTempDir('af-gh');
	const file = join(directory, 'state.json');
	writeFileSync(file, JSON.stringify({ calls: [], comments: [], pulls: { 7: { state: 'open' } }, ...state }));
	writeFileSync(join(directory, 'gh'), FAKE_GH);
	chmodSync(join(directory, 'gh'), 0o755);
	return { directory, file };
}

function createProject({ captures = [LIST, TOTAL], binding, gh } = {}) {
	const root = createProjectWithoutCore();
	const file = join(root, 'harness', 'project.yaml');
	const values = parseYaml(readFileSync(file, 'utf8'));
	values.ci.ui_evidence.branch = BRANCH;
	values.ci.ui_evidence.comment_marker = MARKER;
	binding?.(values);
	writeFileSync(file, stringifyYaml(values, { lineWidth: 0 }));
	identify(root);
	write(root, '.gitignore', 'node_modules/\nui-evidence/\n');
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '-m', 'base');
	const remote = createTempDir('af-remote');
	git(remote, 'init', '--quiet', '--bare');
	git(root, 'remote', 'add', 'origin', remote);
	for (const capture of captures) write(root, capture, `png ${capture}`);
	return { root, remote, gh: createFakeGh(gh) };
}

function publish(project, { sha = SHA, issues = ['EVAL-1'], keep } = {}) {
	const args = ['--repo', REPO, '--pr', '7', '--sha', sha, ...issues.flatMap((issue) => ['--issue', issue])];
	if (keep !== undefined) args.push('--keep', keep);
	return spawnSync(process.execPath, [SCRIPT, ...args], {
		cwd: project.root,
		encoding: 'utf8',
		env: { ...process.env, PATH: `${project.gh.directory}${delimiter}${process.env.PATH}`, FAKE_GH_STATE: project.gh.file },
	});
}

function published(project, options) {
	const result = publish(project, options);
	assert.equal(result.status, 0, result.stderr);
	return result.stdout.trim();
}

const ghState = (project) => JSON.parse(readFileSync(project.gh.file, 'utf8'));

function editGh(project, edit) {
	const state = ghState(project);
	edit(state);
	writeFileSync(project.gh.file, JSON.stringify(state));
}

const branchTip = (project) =>
	spawnSync('git', ['rev-parse', '--verify', '--quiet', BRANCH], { cwd: project.remote, encoding: 'utf8' }).stdout.trim();

const allBranchFiles = (project) => git(project.remote, 'ls-tree', '-r', '--name-only', BRANCH).split('\n').sort();

const branchFiles = (project) => allBranchFiles(project).filter((file) => !file.endsWith('/README.md'));

const commitsOfBranch = (project) => git(project.remote, 'rev-list', '--count', BRANCH);

function commitOfFolders(project, folders, ref) {
	const scratch = createTempDir('af-seed');
	git(scratch, 'init', '--quiet');
	identify(scratch);
	git(scratch, 'commit', '--quiet', '--allow-empty', '-m', 'older history');
	for (const folder of folders) write(scratch, `${folder}/sha/shot.png`, `png ${folder}`);
	git(scratch, 'add', '-A');
	git(scratch, 'commit', '--quiet', '-m', 'evidence');
	git(scratch, 'push', '--quiet', '--force', project.remote, `HEAD:refs/heads/${ref}`);
	return git(scratch, 'rev-parse', 'HEAD');
}

function orphanOf(project, commit) {
	identify(project.remote);
	return git(project.remote, 'commit-tree', `${commit}^{tree}`, '-m', 'evidence');
}

function movingBranchAfterListing(project, sha) {
	const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
	const moved = join(createTempDir('af-wrapper'), 'moved');
	const wrapper = join(project.gh.directory, 'git');
	const lines = [
		'#!/bin/sh',
		`if [ "$1" = ls-remote ] && [ ! -e '${moved}' ]; then`,
		`  : > '${moved}'`,
		`  '${real}' "$@"`,
		`  exec '${real}' --git-dir='${project.remote}' update-ref refs/heads/${BRANCH} ${sha}`,
		'fi',
		`exec '${real}' "$@"`,
		'',
	];
	writeFileSync(wrapper, lines.join('\n'));
	chmodSync(wrapper, 0o755);
}

function movingBranchBeforePush(project, competing, times) {
	const log = join(createTempDir('af-hook'), 'pushes');
	const hook = join(project.root, '.git', 'hooks', 'pre-push');
	const lines = [
		'#!/bin/sh',
		'cat >/dev/null',
		`echo push >> '${log}'`,
		`count=$(wc -l < '${log}')`,
		`if [ "$count" -le ${times} ]; then`,
		`  if [ $((count % 2)) -eq 1 ]; then sha=${competing[0]}; else sha=${competing[1]}; fi`,
		`  git --git-dir='${project.remote}' update-ref refs/heads/${BRANCH} "$sha"`,
		'fi',
		'',
	];
	writeFileSync(hook, lines.join('\n'));
	chmodSync(hook, 0o755);
	return () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);
}

const galleryUrlOf = (capture, sha = SHA) => `https://github.com/${REPO}/tree/${BRANCH}/pr-7/${sha}/${dirname(capture)}`;

const pageOf = (capture, sha = SHA) => `pr-7/${sha}/${dirname(capture)}/README.md`;

const COMMENT_URL = `https://github.com/${REPO}/pull/7#issuecomment-100`;

const checkoutOf = (project) => ({
	head: git(project.root, 'rev-parse', 'HEAD'),
	branch: git(project.root, 'rev-parse', '--abbrev-ref', 'HEAD'),
	status: git(project.root, 'status', '--porcelain', '--ignored', '--untracked-files=all'),
	index: git(project.root, 'ls-files', '--stage'),
});

describe('publish-evidence: the first publish', () => {
	test('should put the captures of the issue on one parentless commit of the branch when it publishes', () => {
		const project = createProject({ captures: [LIST, TOTAL, OTHER_ISSUE] });

		published(project);

		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`]);
		assert.equal(commitsOfBranch(project), '1');
		assert.equal(git(project.remote, 'show', `${BRANCH}:pr-7/${SHA}/${LIST}`), `png ${LIST}`);
	});

	test('should add a README.md with a relative image per capture in each capture folder when it publishes', () => {
		const second = 'apps/storefront/ui-evidence/EVAL-1/03-order-detail.png';
		const project = createProject({ captures: [LIST, second, TOTAL] });

		published(project);

		assert.deepEqual(
			allBranchFiles(project),
			[pageOf(TOTAL), `pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`, `pr-7/${SHA}/${second}`, pageOf(LIST)].sort(),
		);
		const page = git(project.remote, 'show', `${BRANCH}:${pageOf(LIST)}`);
		assert.ok(page.includes('src="01-order-list.png"'), page);
		assert.ok(page.includes('src="03-order-detail.png"'), page);
		assert.ok(!page.includes('02-order-total'), page);
		assert.equal(commitsOfBranch(project), '1');
	});

	test('should create the comment with the commit, a gallery link per folder and the file names, and no image, when it publishes', () => {
		const project = createProject();

		published(project);

		const [comment, ...others] = ghState(project).comments;
		assert.deepEqual(others, []);
		assert.ok(comment.body.startsWith(MARKER), comment.body);
		assert.ok(comment.body.includes(SHA), comment.body);
		assert.ok(comment.body.includes(`[Open the gallery (1 captures)](${galleryUrlOf(LIST)})`), comment.body);
		assert.ok(comment.body.includes(`[Open the gallery (1 captures)](${galleryUrlOf(TOTAL)})`), comment.body);
		assert.doesNotMatch(comment.body, /!\[|<img/);
		assert.match(comment.body, /^#+ backend$[\s\S]*`02-order-total\.png`[\s\S]*^#+ storefront$[\s\S]*`01-order-list\.png`/m);
	});

	test('should print the images per environment and the comment url when it publishes', () => {
		const project = createProject();

		const line = published(project);

		assert.equal(line, `published (1 backend / 1 storefront) — https://github.com/${REPO}/pull/7#issuecomment-100`);
	});

	test('should publish the captures of every issue when --issue is repeated', () => {
		const project = createProject({ captures: [LIST, OTHER_ISSUE] });

		published(project, { issues: ['EVAL-1', 'EVAL-9'] });

		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${OTHER_ISSUE}`, `pr-7/${SHA}/${LIST}`]);
	});
});

describe('publish-evidence: captures saved at the repository root', () => {
	test('should group them by the environment their name starts with when no environment path holds them', () => {
		const project = createProject({ captures: ['ui-evidence/EVAL-1/storefront-01-home.png', 'ui-evidence/EVAL-1/web-02-list.png'] });

		const line = published(project);

		assert.equal(line, `published (1 web / 1 storefront) — https://github.com/${REPO}/pull/7#issuecomment-100`);
		assert.match(ghState(project).comments[0].body, /^#+ web$[\s\S]*`web-02-list\.png`[\s\S]*^#+ storefront$[\s\S]*`storefront-01-home\.png`/m);
	});

	test('should publish a capture that is committed because it is not ignored', () => {
		const project = createProject({ captures: [] });
		write(project.root, '.gitignore', 'node_modules/\n');
		write(project.root, LIST, `png ${LIST}`);
		git(project.root, 'add', '-A');
		git(project.root, 'commit', '--quiet', '-m', 'commit a capture');

		const line = published(project);

		assert.match(line, /^published \(1 storefront\) — /);
		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${LIST}`]);
	});
});

describe('publish-evidence: a comment that cannot be written', () => {
	const failing = (project, ...failures) => editGh(project, (state) => (state.failures = failures));
	const callsOf = (project, method) => ghState(project).calls.filter((call) => call.startsWith(`${method} `)).length;

	function alreadyPublished() {
		const project = createProject();
		published(project);
		return project;
	}

	test('should retry the update so the comment links to the gallery the branch holds when gh fails once on it', () => {
		const project = alreadyPublished();
		failing(project, { method: 'PATCH', status: 502, times: 1 });

		const line = published(project, { sha: NEXT_SHA });

		assert.match(line, /^published /);
		assert.ok(ghState(project).comments[0].body.includes(galleryUrlOf(LIST, NEXT_SHA)));
		assert.ok(branchFiles(project).includes(`pr-7/${NEXT_SHA}/${LIST}`));
		assert.equal(callsOf(project, 'PATCH'), 2);
	});

	test('should say the captures were pushed and the comment not updated when every update fails', () => {
		const project = alreadyPublished();
		failing(project, { method: 'PATCH', status: 500, times: 100 });

		const line = published(project, { sha: NEXT_SHA });

		assert.match(line, /^not captured — the captures were pushed and the comment was not updated: .*HTTP 500/);
		assert.ok(branchFiles(project).includes(`pr-7/${NEXT_SHA}/${LIST}`));
		assert.equal(callsOf(project, 'PATCH'), 4);
	});

	test('should not retry the update when the failure is not a server error', () => {
		const project = alreadyPublished();
		failing(project, { method: 'PATCH', status: 422, times: 100 });

		const line = published(project, { sha: NEXT_SHA });

		assert.match(line, /^not captured — the captures were pushed and the comment was not updated: .*HTTP 422/);
		assert.equal(callsOf(project, 'PATCH'), 1);
	});

	for (const applies of [false, true]) {
		test(`should leave one comment when a create that ${applies ? 'did' : 'did not'} write it answers a server error`, () => {
			const project = createProject();
			failing(project, { method: 'POST', status: 500, times: 1, applies });

			const line = published(project);

			assert.match(line, /^published /);
			assert.equal(ghState(project).comments.length, 1);
		});
	}

	test('should push nothing when the comments cannot be listed', () => {
		const project = alreadyPublished();
		const tip = branchTip(project);
		editGh(project, (state) => (state.commentsFailing = true));

		const line = published(project, { sha: NEXT_SHA });

		assert.match(line, /^not captured — gh failed/);
		assert.equal(branchTip(project), tip);
	});
});

describe('publish-evidence: the comment read back', () => {
	const ALTERED = `not captured — the captures were pushed and the comment was stored altered: ${COMMENT_URL}`;
	const callsOf = (project, call) => ghState(project).calls.filter((made) => made === call).length;
	const readBacks = (project) => callsOf(project, `GET repos/${REPO}/issues/comments/100`);
	const READ_BACK = { method: 'GET', route: 'issues/comments/' };

	for (const [how, stored] of [
		['as sent', undefined],
		['with a footer after it', 'footer'],
		['with CRLF line endings', 'crlf'],
	]) {
		test(`should say published after reading the comment back when it is stored ${how}`, () => {
			const project = createProject({ gh: { stored } });

			const line = published(project);

			assert.equal(line, `published (1 backend / 1 storefront) — ${COMMENT_URL}`);
			assert.equal(readBacks(project), 1);
		});
	}

	test('should say the comment was stored altered when the stored body of a new comment differs', () => {
		const project = createProject({ gh: { stored: 'altered' } });

		assert.equal(published(project), ALTERED);
		assert.ok(branchFiles(project).includes(`pr-7/${SHA}/${LIST}`));
	});

	test('should say the comment was stored altered when the stored body of an updated comment differs', () => {
		const project = createProject();
		published(project);
		editGh(project, (state) => (state.stored = 'altered'));

		assert.equal(published(project, { sha: NEXT_SHA }), ALTERED);
	});

	test('should say published when the read-back answers a server error once', () => {
		const project = createProject({ gh: { failures: [{ ...READ_BACK, status: 502, times: 1 }] } });

		const line = published(project);

		assert.match(line, /^published /);
		assert.equal(readBacks(project), 2);
	});

	for (const [status, reads] of [
		[500, 4],
		[404, 1],
	]) {
		test(`should say the comment could not be read back after ${reads} reads when each answers HTTP ${status}`, () => {
			const project = createProject({ gh: { failures: [{ ...READ_BACK, status, times: 100 }] } });

			const line = published(project);

			assert.equal(line, `not captured — the captures were pushed and the comment could not be read back: gh failed: gh: HTTP ${status}`);
			assert.equal(readBacks(project), reads);
			assert.equal(ghState(project).comments.length, 1);
		});
	}
});

describe('publish-evidence: a later publish', () => {
	test('should replace the folder of the pull request when it publishes again', () => {
		const project = createProject();
		published(project);

		published(project, { sha: NEXT_SHA });

		assert.deepEqual(branchFiles(project), [`pr-7/${NEXT_SHA}/${TOTAL}`, `pr-7/${NEXT_SHA}/${LIST}`]);
		assert.equal(commitsOfBranch(project), '1');
	});

	test('should update the same comment when it publishes again', () => {
		const project = createProject({ gh: { comments: [{ id: 5, body: 'a human comment', html_url: 'u' }] } });
		published(project);

		published(project, { sha: NEXT_SHA });

		const { comments, calls } = ghState(project);
		assert.equal(comments.length, 2);
		assert.equal(comments[0].body, 'a human comment');
		assert.ok(comments[1].body.includes(galleryUrlOf(LIST, NEXT_SHA)), comments[1].body);
		assert.equal(calls.filter((call) => call.startsWith('PATCH ')).length, 1);
	});

	test('should keep the folders of the open pull requests and drop those of the closed ones when the branch holds both', () => {
		const project = createProject({ gh: { pulls: { 7: { state: 'open' }, 8: { state: 'open' }, 9: { state: 'closed' } } } });
		commitOfFolders(project, ['pr-8', 'pr-9'], BRANCH);

		published(project);

		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`, 'pr-8/sha/shot.png']);
		assert.equal(commitsOfBranch(project), '1');
	});
});

describe('publish-evidence: the folders it keeps', () => {
	const open = (...numbers) => Object.fromEntries(numbers.map((number) => [number, { state: 'open' }]));
	const OWN = [`pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`];
	const cases = [
		['keep the folder of a pull request with a number of two digits', 'pr-12', ['pr-12/sha/shot.png']],
		['drop a folder whose name goes on after the number of an open pull request', 'pr-8-old', []],
	];

	for (const [behaviour, folder, kept] of cases) {
		test(`should ${behaviour}`, () => {
			const project = createProject({ gh: { pulls: open(7, 8, 12) } });
			commitOfFolders(project, [folder], BRANCH);

			published(project);

			assert.deepEqual(branchFiles(project), [...kept, ...OWN].sort());
		});
	}

	test('should drop a file named like the folder of an open pull request', () => {
		const project = createProject({ gh: { pulls: open(7, 8) } });
		const scratch = createTempDir('af-seed');
		git(scratch, 'init', '--quiet');
		identify(scratch);
		write(scratch, 'pr-8', 'not a folder');
		git(scratch, 'add', '-A');
		git(scratch, 'commit', '--quiet', '-m', 'evidence');
		git(scratch, 'push', '--quiet', project.remote, `HEAD:refs/heads/${BRANCH}`);

		published(project);

		assert.deepEqual(branchFiles(project), OWN);
	});
});

describe('publish-evidence: a rejected lease', () => {
	const PULLS = { 7: { state: 'open' }, 8: { state: 'open' }, 9: { state: 'open' } };

	function competingBranch() {
		const project = createProject({ gh: { pulls: PULLS } });
		const competing = [commitOfFolders(project, ['pr-8'], 'first'), commitOfFolders(project, ['pr-9'], 'second')];
		return { project, competing };
	}

	test('should publish on the new remote tip when the lease is rejected once', () => {
		const { project, competing } = competingBranch();
		const pushes = movingBranchBeforePush(project, competing, 1);

		const line = published(project);

		assert.match(line, /^published /);
		assert.equal(pushes(), 2);
		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`, 'pr-8/sha/shot.png']);
		assert.equal(commitsOfBranch(project), '1');
	});

	test('should publish on the new tip when another delivery replaces the branch between listing and fetching it', () => {
		const project = createProject({ gh: { pulls: PULLS } });
		const first = commitOfFolders(project, ['pr-8'], 'first');
		const second = commitOfFolders(project, ['pr-9'], 'second');
		git(project.remote, 'update-ref', `refs/heads/${BRANCH}`, orphanOf(project, first));
		movingBranchAfterListing(project, orphanOf(project, second));

		const line = published(project);

		assert.match(line, /^published /);
		assert.deepEqual(branchFiles(project), [`pr-7/${SHA}/${TOTAL}`, `pr-7/${SHA}/${LIST}`, 'pr-9/sha/shot.png']);
		assert.equal(commitsOfBranch(project), '1');
	});

	test('should give up after 5 tries with no comment when every lease is rejected', () => {
		const { project, competing } = competingBranch();
		const pushes = movingBranchBeforePush(project, competing, 100);

		const line = published(project);

		assert.match(line, /^not captured — \S/);
		assert.equal(pushes(), 5);
		assert.deepEqual(ghState(project).comments, []);
	});

	test('should leave the worktree, the index and the checkout as they were when it publishes', () => {
		const project = createProject();
		write(project.root, 'staged.txt', 'staged\n');
		git(project.root, 'add', 'staged.txt');
		write(project.root, 'loose.txt', 'loose\n');
		const before = checkoutOf(project);

		published(project);

		assert.deepEqual(checkoutOf(project), before);
	});
});

describe('publish-evidence: no capture', () => {
	function delivered() {
		const project = createProject();
		published(project);
		for (const capture of [LIST, TOTAL]) rmSync(join(project.root, capture));
		return project;
	}

	test('should remove the old comment and report no UI change when there is no capture', () => {
		const project = delivered();

		const line = published(project);

		assert.equal(line, 'n/a — no UI change');
		assert.deepEqual(ghState(project).comments, []);
	});

	test('should keep the branch and the comment and report the reason when there is no capture and --keep is given', () => {
		const project = delivered();
		const tip = branchTip(project);
		const { comments } = ghState(project);

		const line = published(project, { sha: NEXT_SHA, keep: 'the final run is red' });

		assert.equal(line, 'not captured — the final run is red');
		assert.equal(branchTip(project), tip);
		assert.deepEqual(ghState(project).comments, comments);
	});
});

describe('publish-evidence: a publish that cannot happen', () => {
	const OLD = { id: 100, body: `${MARKER}\nold`, html_url: 'u' };
	const cases = [
		['the branch is none', { binding: (values) => (values.ci.ui_evidence.branch = 'none') }],
		['the project has no forge', { binding: (values) => (values.ci.forge = 'none') }],
		['the pull request comes from a fork', { gh: { pulls: { 7: { state: 'open', head: 'someone/shop' } } } }],
		['gh fails', { gh: { failing: true } }],
		['the push fails', { pushUrl: '/nonexistent/remote.git' }],
	];

	for (const [name, { binding, gh, pushUrl }] of cases) {
		test(`should report not captured, exit 0 and keep the comment when ${name}`, () => {
			const project = createProject({ binding, gh });
			editGh(project, (state) => state.comments.push(OLD));
			if (pushUrl) git(project.root, 'remote', 'set-url', '--push', 'origin', pushUrl);

			const line = published(project);

			assert.match(line, /^not captured — \S/);
			assert.deepEqual(ghState(project).comments, [OLD]);
			assert.equal(branchTip(project), '');
		});
	}

	test('should report not captured and keep the comment when there is no capture and gh fails', () => {
		const project = createProject({ captures: [], gh: { failing: true, comments: [OLD] } });

		const line = published(project);

		assert.match(line, /^not captured — \S/);
		assert.deepEqual(ghState(project).comments, [OLD]);
	});
});
