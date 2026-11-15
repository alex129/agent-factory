import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { projectExcludedPatternsAt } from './review-seal.mjs';
import { RUNTIME_SCRIPTS } from './build.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'review-seal.mjs');
const BASE = 'main';
const SHAPE = /^sha256:[0-9a-f]{64}$/;

const EXCLUDED_PATTERNS = [
	'openspec/learnings/**',
	'openspec/changes/**',
	'openspec/specs/**',
	'graphify-out/**',
	'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**',
];

const INSIDE_EXCLUDED = [
	'openspec/learnings/pending/entry.md',
	'openspec/changes/some-change/tasks.md',
	'openspec/specs/some-capability/spec.md',
	'graphify-out/graph.json',
	'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/page.png',
];

const JUST_OUTSIDE = [
	'openspec/learnings.md',
	'openspec/changes-archive/note.md',
	'openspec/specs-old/spec.md',
	'graphify-out2/graph.json',
	'apps/backend/tests/integration/worksheet-report/visual/__snapshots__x/page.png',
	'apps/backend/tests/integration/worksheet-report/visual/other.ts',
];

const GIT_ENV = {
	...process.env,
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_AUTHOR_NAME: 'Seal Test',
	GIT_AUTHOR_EMAIL: 'seal@test.invalid',
	GIT_COMMITTER_NAME: 'Seal Test',
	GIT_COMMITTER_EMAIL: 'seal@test.invalid',
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function git(repo, ...args) {
	const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
		cwd: repo,
		env: GIT_ENV,
		encoding: 'utf8',
	});
	return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

function gitOk(repo, ...args) {
	const result = git(repo, ...args);
	assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
	return result.stdout;
}

function seal(repo, ...args) {
	const result = spawnSync('node', [SCRIPT, ...args, '--repo', repo], { env: GIT_ENV, encoding: 'utf8' });
	return { status: result.status, stdout: (result.stdout ?? '').trim(), stderr: (result.stderr ?? '').trim() };
}

function fingerprint(repo, mode) {
	const result = seal(repo, 'fingerprint', '--base', BASE, ...mode);
	assert.equal(result.status, 0, `fingerprint failed: ${result.stderr}`);
	return result.stdout;
}

const staged = ['--staged'];
const head = ['--head', 'HEAD'];

function write(repo, path, content) {
	const full = join(repo, path);
	mkdirSync(dirname(full), { recursive: true });
	writeFileSync(full, content);
}

function commitAll(repo, message, ...extraMessages) {
	gitOk(repo, 'add', '-A');
	const messages = [message, ...extraMessages].flatMap((m) => ['-m', m]);
	gitOk(repo, 'commit', ...messages);
	return gitOk(repo, 'rev-parse', 'HEAD');
}

const BINDING_FILE = 'harness/project.yaml';
const VISUAL_SNAPSHOTS = 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**';

function bindingWithExclusions(excludedPaths) {
	return ['review_seal:', '  excluded_paths:', ...excludedPaths.map((pattern) => `    - ${pattern}`), ''].join('\n');
}

function createRepo(
	files = { 'src/a.txt': 'one\ntwo\nthree\n', 'src/keep.txt': 'keep\n' },
	{ binding = bindingWithExclusions([VISUAL_SNAPSHOTS]) } = {},
) {
	const repo = mkdtempSync(join(tmpdir(), 'review-seal-'));
	roots.push(repo);
	gitOk(repo, 'init', '-q', '-b', BASE);
	gitOk(repo, 'config', 'user.name', 'Seal Test');
	gitOk(repo, 'config', 'user.email', 'seal@test.invalid');
	gitOk(repo, 'config', 'commit.gpgsign', 'false');
	gitOk(repo, 'config', 'core.hooksPath', '/dev/null');
	for (const [path, content] of Object.entries(files)) write(repo, path, content);
	if (binding !== null) write(repo, BINDING_FILE, binding);
	commitAll(repo, 'base');
	gitOk(repo, 'checkout', '-q', '-b', 'feature');
	return repo;
}

function stageChange(repo, path, content) {
	write(repo, path, content);
	gitOk(repo, 'add', '-A');
}

function sealStaged(repo, message = 'feat: sealed change') {
	const value = fingerprint(repo, staged);
	return { sealed: commitAll(repo, message, `Review-Seal: ${value}`), value };
}

function createSealedRepo(path = 'src/a.txt', content = 'sealed content\n') {
	const repo = createRepo();
	stageChange(repo, path, content);
	return { repo, ...sealStaged(repo) };
}

function verifyHead(repo, rev = 'HEAD') {
	return seal(repo, 'verify', '--base', BASE, '--head', rev);
}

function verifyStaged(repo) {
	return seal(repo, 'verify', '--base', BASE, '--staged');
}

function stdoutLines(result) {
	return result.stdout.split('\n');
}

function expectedFingerprint(repo, from, to) {
	const excludedPrefixes = EXCLUDED_PATTERNS.map((pattern) => pattern.replace(/\*\*$/, ''));
	const lines = gitOk(repo, 'diff', '--raw', '--no-renames', '--no-abbrev', from, to)
		.split('\n')
		.filter((line) => line.length > 0)
		.map((line) => {
			const [meta, path] = line.split('\t');
			const [, , , newBlob, status] = meta.split(' ');
			return { path, line: `${path} ${status} ${newBlob}` };
		})
		.filter((entry) => !excludedPrefixes.some((prefix) => entry.path.startsWith(prefix)))
		.map((entry) => entry.line)
		.sort();
	return `sha256:${createHash('sha256').update(lines.join('\n')).digest('hex')}`;
}

describe('excluded list', () => {
	test('should print exactly the five excluded patterns one per line when asked', () => {
		const repo = createRepo();
		const result = seal(repo, 'excluded');
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), EXCLUDED_PATTERNS);
	});
});

describe('fingerprint exclusion boundaries', () => {
	for (const path of INSIDE_EXCLUDED) {
		test(`should ignore ${path} when it is the only changed path`, () => {
			const repo = createRepo();
			write(repo, path, 'content\n');
			commitAll(repo, 'excluded only');
			assert.equal(fingerprint(repo, head), 'none');
		});
	}

	for (const path of JUST_OUTSIDE) {
		test(`should count ${path} when it is the only changed path`, () => {
			const repo = createRepo();
			write(repo, path, 'content\n');
			commitAll(repo, 'just outside');
			assert.match(fingerprint(repo, head), SHAPE);
		});
	}

	test('should print none when no path changed since the base', () => {
		const repo = createRepo();
		assert.equal(fingerprint(repo, head), 'none');
	});

	test('should print none when only excluded paths changed in the index', () => {
		const repo = createRepo();
		stageChange(repo, 'openspec/changes/x/design.md', 'design\n');
		stageChange(repo, 'graphify-out/graph.json.gz', 'graph\n');
		assert.equal(fingerprint(repo, staged), 'none');
	});

	test('should ignore excluded paths when a counted path also changed', () => {
		const repo = createRepo();
		write(repo, 'src/a.txt', 'one\ntwo\nthree\nfour\n');
		commitAll(repo, 'counted only');
		const counted = fingerprint(repo, head);
		write(repo, 'openspec/specs/x/spec.md', 'spec\n');
		write(repo, 'openspec/learnings/pending/x.md', 'learning\n');
		commitAll(repo, 'plus excluded');
		assert.equal(fingerprint(repo, head), counted);
	});
});

describe('fingerprint formula', () => {
	test('should be the sha256 of the sorted path status new-blob lines of the raw diff from the merge-base leaving out excluded paths', () => {
		const repo = createRepo({ 'src/a.txt': 'a\n', 'src/gone.txt': 'gone\n', 'src/keep.txt': 'keep\n' });
		write(repo, 'src/a.txt', 'a changed\n');
		write(repo, 'src/added.txt', 'added\n');
		write(repo, 'openspec/changes/x/tasks.md', 'tasks\n');
		gitOk(repo, 'rm', '-q', 'src/gone.txt');
		commitAll(repo, 'feat: modify, add and delete');
		const mergeBase = gitOk(repo, 'merge-base', BASE, 'HEAD');
		assert.equal(fingerprint(repo, head), expectedFingerprint(repo, mergeBase, 'HEAD'));
	});
});

describe('fingerprint sensitivity', () => {
	test('should differ when only whitespace changed', () => {
		const repo = createRepo({ 'src/a.txt': 'a b\n' });
		write(repo, 'src/a.txt', 'a  b\n');
		commitAll(repo, 'whitespace');
		const spaced = fingerprint(repo, head);
		assert.match(spaced, SHAPE);
		write(repo, 'src/a.txt', 'a   b\n');
		commitAll(repo, 'more whitespace');
		assert.notEqual(fingerprint(repo, head), spaced);
	});

	test('should differ when a binary file is replaced by other bytes', () => {
		const repo = createRepo({ 'assets/logo.bin': Buffer.from([0, 1, 2, 3]) });
		write(repo, 'assets/logo.bin', Buffer.from([0, 1, 2, 4]));
		commitAll(repo, 'binary one');
		const first = fingerprint(repo, head);
		assert.match(first, SHAPE);
		write(repo, 'assets/logo.bin', Buffer.from([0, 1, 2, 5]));
		commitAll(repo, 'binary two');
		assert.notEqual(fingerprint(repo, head), first);
	});

	test('should differ from none when a file was deleted', () => {
		const repo = createRepo();
		gitOk(repo, 'rm', '-q', 'src/keep.txt');
		commitAll(repo, 'delete');
		assert.match(fingerprint(repo, head), SHAPE);
	});

	test('should differ when a different file is deleted', () => {
		const repoA = createRepo();
		gitOk(repoA, 'rm', '-q', 'src/keep.txt');
		commitAll(repoA, 'delete keep');
		const repoB = createRepo();
		gitOk(repoB, 'rm', '-q', 'src/a.txt');
		commitAll(repoB, 'delete a');
		assert.notEqual(fingerprint(repoA, head), fingerprint(repoB, head));
	});

	test('should be stable when computed twice over the same tree', () => {
		const repo = createRepo();
		write(repo, 'src/a.txt', 'changed\n');
		commitAll(repo, 'change');
		assert.equal(fingerprint(repo, head), fingerprint(repo, head));
	});

	test('should agree between staged and head forms when the same change is committed', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'changed\n');
		stageChange(repo, 'src/new.txt', 'new\n');
		const stagedFingerprint = fingerprint(repo, staged);
		assert.match(stagedFingerprint, SHAPE);
		gitOk(repo, 'commit', '-q', '-m', 'change');
		assert.equal(fingerprint(repo, head), stagedFingerprint);
	});
});

describe('base merges', () => {
	function createDivergedRepo({ conflicting }) {
		const repo = createRepo({ 'src/a.txt': 'one\ntwo\nthree\nfour\nfive\n', 'src/b.txt': 'b\n' });
		write(repo, 'src/a.txt', conflicting ? 'one\nBRANCH\nthree\nfour\nfive\n' : 'ONE\ntwo\nthree\nfour\nfive\n');
		commitAll(repo, 'branch change');
		divergeBase(repo, conflicting ? 'one\nBASE\nthree\nfour\nfive\n' : 'one\ntwo\nthree\nfour\nFIVE\n');
		return repo;
	}

	function divergeBase(repo, baseContentOfA) {
		gitOk(repo, 'checkout', '-q', BASE);
		write(repo, 'src/a.txt', baseContentOfA);
		write(repo, 'src/b.txt', 'b changed on base\n');
		commitAll(repo, 'base change');
		gitOk(repo, 'checkout', '-q', 'feature');
	}

	test('should change the blob of a branch-changed file when a clean base merge touches it', () => {
		const repo = createDivergedRepo({ conflicting: false });
		const before = fingerprint(repo, head);
		gitOk(repo, 'merge', '--no-commit', '--no-edit', BASE);
		assert.notEqual(fingerprint(repo, staged), before);
	});

	test('should equal the committed merge fingerprint when computed during an uncommitted clean merge', () => {
		const repo = createDivergedRepo({ conflicting: false });
		gitOk(repo, 'merge', '--no-commit', '--no-edit', BASE);
		const during = fingerprint(repo, staged);
		assert.match(during, SHAPE);
		gitOk(repo, 'commit', '-q', '--no-edit');
		assert.equal(fingerprint(repo, head), during);
	});

	test('should list only the branch-changed paths when an unsealed clean base merge is committed', () => {
		const repo = createDivergedRepo({ conflicting: false });
		gitOk(repo, 'merge', '--no-commit', '--no-edit', BASE);
		gitOk(repo, 'commit', '-q', '--no-edit');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['no Review-Seal trailer', 'src/a.txt']);
	});

	test('should list after seal mismatch only the branch-changed paths a later base merge touched and never the base-only paths', () => {
		const repo = createRepo({ 'src/a.txt': 'one\ntwo\nthree\nfour\nfive\n', 'src/b.txt': 'b\n' });
		stageChange(repo, 'src/a.txt', 'ONE\ntwo\nthree\nfour\nfive\n');
		sealStaged(repo);
		divergeBase(repo, 'one\ntwo\nthree\nfour\nFIVE\n');
		gitOk(repo, 'merge', '--no-edit', BASE);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should equal the committed merge fingerprint when a conflicted merge has its resolution staged', () => {
		const repo = createDivergedRepo({ conflicting: true });
		const merge = git(repo, 'merge', '--no-commit', '--no-edit', BASE);
		assert.notEqual(merge.status, 0);
		write(repo, 'src/a.txt', 'one\nRESOLVED\nthree\nfour\nfive\n');
		gitOk(repo, 'add', 'src/a.txt');
		const during = fingerprint(repo, staged);
		assert.match(during, SHAPE);
		gitOk(repo, 'commit', '-q', '--no-edit');
		assert.equal(fingerprint(repo, head), during);
	});

	test('should differ between two different conflict resolutions', () => {
		const first = createDivergedRepo({ conflicting: true });
		git(first, 'merge', '--no-commit', '--no-edit', BASE);
		write(first, 'src/a.txt', 'one\nRESOLVED ONE\nthree\nfour\nfive\n');
		gitOk(first, 'add', 'src/a.txt');
		const second = createDivergedRepo({ conflicting: true });
		git(second, 'merge', '--no-commit', '--no-edit', BASE);
		write(second, 'src/a.txt', 'one\nRESOLVED TWO\nthree\nfour\nfive\n');
		gitOk(second, 'add', 'src/a.txt');
		assert.notEqual(fingerprint(first, staged), fingerprint(second, staged));
	});
});

describe('verify output', () => {
	test('should print nothing to seal and exit 0 when only excluded paths changed', () => {
		const repo = createRepo();
		write(repo, 'openspec/changes/x/tasks.md', 'tasks\n');
		commitAll(repo, 'excluded only');
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), ['nothing to seal']);
	});

	test('should print sealed followed by the full sealed commit id when the seal holds', () => {
		const { repo, sealed } = createSealedRepo();
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});

	test('should pass when learnings, graph and visual baseline commits follow the sealed commit', () => {
		const { repo, sealed } = createSealedRepo();
		write(repo, 'openspec/learnings/pending/entry.md', 'learning\n');
		commitAll(repo, 'chore: queue learning');
		write(repo, 'graphify-out/graph.json.gz', 'graph\n');
		commitAll(repo, 'chore: graph');
		write(repo, 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/report.png', Buffer.from([9, 9, 9]));
		commitAll(repo, 'chore: update visual baselines');
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});

	test('should fail with no Review-Seal trailer and list every non-excluded changed path when no commit carries one', () => {
		const repo = createRepo();
		write(repo, 'src/a.txt', 'changed\n');
		write(repo, 'src/extra.txt', 'extra\n');
		write(repo, 'openspec/specs/x/spec.md', 'spec\n');
		commitAll(repo, 'feat: unsealed');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['no Review-Seal trailer', 'src/a.txt', 'src/extra.txt']);
	});

	test('should list only the non-excluded paths changed since the sealed commit sorted after seal mismatch', () => {
		const { repo } = createSealedRepo();
		write(repo, 'src/zeta.txt', 'z\n');
		write(repo, 'src/alpha.txt', 'a\n');
		write(repo, 'openspec/changes/x/tasks.md', 'tasks\n');
		commitAll(repo, 'feat: unreviewed');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/alpha.txt', 'src/zeta.txt']);
	});

	test('should fail with seal mismatch when a later commit rewrites a sealed file', () => {
		const { repo } = createSealedRepo();
		write(repo, 'src/a.txt', 'tampered content\n');
		commitAll(repo, 'fix: tamper');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should list a branch-added file after seal mismatch when a later commit deletes it', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/new.txt', 'new\n');
		sealStaged(repo);
		gitOk(repo, 'rm', '-q', 'src/new.txt');
		gitOk(repo, 'commit', '-q', '-m', 'fix: drop the new file');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/new.txt']);
	});

	test('should list a branch-added file after seal mismatch in the staged form when its deletion is staged', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/new.txt', 'new\n');
		sealStaged(repo);
		gitOk(repo, 'rm', '-q', 'src/new.txt');
		const result = verifyStaged(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/new.txt']);
	});

	test('should list a sealed path after seal mismatch when a later commit restores it to its base content', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/keep.txt', 'keep changed\n');
		sealStaged(repo);
		write(repo, 'src/a.txt', 'one\ntwo\nthree\n');
		commitAll(repo, 'revert: a back to base');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should list the sealed branch path and never the base-only path after seal mismatch when a base merge adopts the sealed change', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/keep.txt', 'keep changed\n');
		sealStaged(repo);
		gitOk(repo, 'checkout', '-q', BASE);
		write(repo, 'src/a.txt', 'branch change\n');
		write(repo, 'src/base.txt', 'base only\n');
		commitAll(repo, 'base adopts the branch change');
		gitOk(repo, 'checkout', '-q', 'feature');
		gitOk(repo, 'merge', '--no-edit', BASE);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should list the sealed branch path after seal mismatch when a base merge adopts the sealed change and leaves the tree unchanged', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/keep.txt', 'keep changed\n');
		sealStaged(repo);
		gitOk(repo, 'checkout', '-q', BASE);
		write(repo, 'src/a.txt', 'branch change\n');
		commitAll(repo, 'base adopts the branch change');
		gitOk(repo, 'checkout', '-q', 'feature');
		gitOk(repo, 'merge', '--no-edit', BASE);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should list every current non-excluded path after seal mismatch when the trailer value does not match its own commit', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch change\n');
		stageChange(repo, 'src/extra.txt', 'extra\n');
		stageChange(repo, 'openspec/changes/x/tasks.md', 'tasks\n');
		commitAll(repo, 'feat: wrongly sealed change', `Review-Seal: sha256:${'0'.repeat(64)}`);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt', 'src/extra.txt']);
	});

	test('should fail when a just-outside-excluded path changes after the sealed commit', () => {
		const { repo } = createSealedRepo();
		write(repo, 'graphify-out2/graph.json', 'graph\n');
		commitAll(repo, 'chore: lookalike');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'graphify-out2/graph.json']);
	});
});

describe('verify staged form', () => {
	test('should print nothing to seal and exit 0 when the index holds only excluded paths', () => {
		const repo = createRepo();
		stageChange(repo, 'openspec/changes/x/tasks.md', 'tasks\n');
		stageChange(repo, 'openspec/learnings/pending/x.md', 'learning\n');
		const result = verifyStaged(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), ['nothing to seal']);
	});

	test('should fail with no Review-Seal trailer when the index holds a code change and no commit is sealed', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'staged only\n');
		const result = verifyStaged(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['no Review-Seal trailer', 'src/a.txt']);
	});

	test('should agree with the head form when verifying a sealed tree', () => {
		const { repo, sealed } = createSealedRepo();
		const fromHead = verifyHead(repo);
		const fromIndex = verifyStaged(repo);
		assert.equal(fromIndex.status, 0);
		assert.equal(fromHead.status, 0);
		assert.deepEqual(stdoutLines(fromIndex), [`sealed ${sealed}`]);
		assert.deepEqual(stdoutLines(fromHead), stdoutLines(fromIndex));
	});

	test('should pass the staged form when the index adds only excluded paths over a sealed head', () => {
		const { repo, sealed } = createSealedRepo();
		stageChange(repo, 'graphify-out/graph.json.gz', 'graph\n');
		const result = verifyStaged(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});

	test('should fail the staged form when the index holds an unsealed code change over a sealed head', () => {
		const { repo } = createSealedRepo();
		stageChange(repo, 'src/staged.txt', 'staged\n');
		const result = verifyStaged(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/staged.txt']);
	});
});

describe('verify trailer selection', () => {
	test('should use the newest trailer when several commits carry one and it matches the head', () => {
		const { repo } = createSealedRepo();
		stageChange(repo, 'src/a.txt', 'second sealed content\n');
		const { sealed: second } = sealStaged(repo, 'fix: resealed');
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${second}`]);
	});

	test('should fail with seal mismatch when the newest trailer is stale even though an older trailer matches the head', () => {
		const { repo } = createSealedRepo('src/a.txt', 'first sealed\n');
		stageChange(repo, 'src/a.txt', 'second sealed\n');
		sealStaged(repo, 'fix: resealed');
		write(repo, 'src/a.txt', 'first sealed\n');
		commitAll(repo, 'revert: back to the first sealed content');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['seal mismatch', 'src/a.txt']);
	});

	test('should use the last Review-Seal value when one commit carries two', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		const value = fingerprint(repo, staged);
		const bogus = `sha256:${'0'.repeat(64)}`;
		const sealed = commitAll(repo, 'feat: sealed change', `Review-Seal: ${bogus}\nReview-Seal: ${value}`);
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});

	test('should fail when the last Review-Seal value of a commit is stale and an earlier one matches', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		const value = fingerprint(repo, staged);
		const bogus = `sha256:${'0'.repeat(64)}`;
		commitAll(repo, 'feat: sealed change', `Review-Seal: ${value}\nReview-Seal: ${bogus}`);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.equal(stdoutLines(result)[0], 'seal mismatch');
	});

	test('should ignore a Review-Seal trailer on a commit that is already on the base', () => {
		const repo = createRepo();
		stageChange(repo, 'src/a.txt', 'branch content\n');
		const value = fingerprint(repo, staged);
		gitOk(repo, 'reset', '-q', '--hard');
		gitOk(repo, 'checkout', '-q', BASE);
		gitOk(repo, 'commit', '-q', '--allow-empty', '-m', 'chore: base commit', '-m', `Review-Seal: ${value}`);
		gitOk(repo, 'checkout', '-q', 'feature');
		gitOk(repo, 'reset', '-q', '--hard', BASE);
		write(repo, 'src/a.txt', 'branch content\n');
		commitAll(repo, 'feat: unsealed');
		assert.equal(fingerprint(repo, head), value);
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		assert.deepEqual(stdoutLines(result), ['no Review-Seal trailer', 'src/a.txt']);
	});

	test('should verify the revision given to --head rather than the checked-out HEAD', () => {
		const { repo, sealed } = createSealedRepo();
		write(repo, 'src/later.txt', 'later\n');
		commitAll(repo, 'feat: unreviewed follow-up');
		assert.equal(verifyHead(repo).status, 1);
		const result = verifyHead(repo, sealed);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});
});

describe('paths with spaces and unicode', () => {
	test('should list paths with spaces and unicode unquoted when no commit is sealed', () => {
		const repo = createRepo();
		write(repo, 'src/with space.txt', 'space\n');
		write(repo, 'src/ñandú é.txt', 'unicode\n');
		commitAll(repo, 'feat: odd names');
		const result = verifyHead(repo);
		assert.equal(result.status, 1);
		const lines = stdoutLines(result);
		assert.equal(lines[0], 'no Review-Seal trailer');
		assert.ok(lines.includes('src/with space.txt'), result.stdout);
		assert.ok(lines.includes('src/ñandú é.txt'), result.stdout);
	});

	test('should seal and verify a tree whose changed paths have spaces and unicode', () => {
		const { repo, sealed } = createSealedRepo('src/dossier ñ/fichier é.txt', 'contenu\n');
		const result = verifyHead(repo);
		assert.equal(result.status, 0);
		assert.deepEqual(stdoutLines(result), [`sealed ${sealed}`]);
	});

	test('should exclude an excluded path whose name has spaces and unicode', () => {
		const repo = createRepo();
		stageChange(repo, 'openspec/changes/año nuevo/tasks é.md', 'tasks\n');
		assert.equal(fingerprint(repo, staged), 'none');
	});
});

describe('usage errors', () => {
	const cases = [
		['an unknown subcommand', ['seal', '--base', BASE, '--head', 'HEAD']],
		['no subcommand', []],
		['fingerprint without --base', ['fingerprint', '--head', 'HEAD']],
		['verify without --base', ['verify', '--staged']],
		['verify without --staged or --head', ['verify', '--base', BASE]],
		['both --staged and --head', ['verify', '--base', BASE, '--staged', '--head', 'HEAD']],
		['both --head and --staged', ['fingerprint', '--base', BASE, '--head', 'HEAD', '--staged']],
		['--head without a value', ['verify', '--base', BASE, '--head']],
		['an unknown option', ['verify', '--base', BASE, '--staged', '--force']],
	];

	for (const [label, args] of cases) {
		test(`should exit 2 with the usage on stderr when given ${label}`, () => {
			const repo = createRepo();
			const result = seal(repo, ...args);
			assert.equal(result.status, 2);
			assert.equal(result.stdout, '');
			assert.match(result.stderr, /^review-seal: /);
			assert.ok(result.stderr.includes('Usage:'), result.stderr);
		});
	}

	test('should exit 2 with the git error on stderr when the base ref does not exist', () => {
		const repo = createRepo();
		const result = seal(repo, 'verify', '--base', 'no-such-base', '--head', 'HEAD');
		assert.equal(result.status, 2);
		assert.equal(result.stdout, '');
		assert.match(result.stderr, /^review-seal: /);
	});
});

const VISUAL_SNAPSHOT_FILE = 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/report.png';
const PROJECT_EXCLUSION = 'assets/visual/**';
const PROJECT_EXCLUDED_FILE = 'assets/visual/page.png';
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const STATIC_IMPORT = /\bimport\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const RE_EXPORT = /\bexport\s+[^'";]*?\s+from\s+['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT = /\bimport\(\s*['"`]([^'"`]+)['"`]\s*\)/g;
const SIBLING_FILE = /^\.\/[^/]+\.m?js$/;

function outcome(run) {
	try {
		return { value: run() };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	}
}

function importSpecifiersOf(source) {
	return [STATIC_IMPORT, RE_EXPORT, DYNAMIC_IMPORT].flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]));
}

function importClosure(entry) {
	const seen = new Set();
	const pending = [entry];
	const offenders = [];
	while (pending.length > 0) {
		const file = pending.pop();
		if (seen.has(file)) continue;
		seen.add(file);
		for (const specifier of importSpecifiersOf(readFileSync(join(SCRIPT_DIR, file), 'utf8'))) {
			if (specifier.startsWith('node:')) continue;
			if (SIBLING_FILE.test(specifier) && existsSync(join(SCRIPT_DIR, specifier))) {
				pending.push(specifier.slice(2));
				continue;
			}
			offenders.push(`${file} imports ${specifier}`);
		}
	}
	return { files: [...seen].sort(), offenders };
}

describe('project exclusions from the binding at the merge-base', () => {
	test('should keep the seal when a path the merge-base binding excludes changes after the sealed commit', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([PROJECT_EXCLUSION]) });
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		const { sealed } = sealStaged(repo);
		write(repo, PROJECT_EXCLUDED_FILE, Buffer.from([1, 2, 3]));
		commitAll(repo, 'chore: update visual assets');
		const result = verifyHead(repo);
		assert.deepEqual({ status: result.status, lines: stdoutLines(result) }, { status: 0, lines: [`sealed ${sealed}`] });
	});

	test('should print none when the only changed path is excluded by the merge-base binding', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([PROJECT_EXCLUSION]) });
		write(repo, PROJECT_EXCLUDED_FILE, 'content\n');
		commitAll(repo, 'excluded by the binding only');
		assert.equal(fingerprint(repo, head), 'none');
	});

	test('should count the visual snapshot path when the merge-base has no binding', () => {
		const repo = createRepo(undefined, { binding: null });
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		sealStaged(repo);
		write(repo, VISUAL_SNAPSHOT_FILE, Buffer.from([9, 9, 9]));
		commitAll(repo, 'chore: update visual baselines');
		const result = verifyHead(repo);
		assert.deepEqual({ status: result.status, lines: stdoutLines(result) }, { status: 1, lines: ['seal mismatch', VISUAL_SNAPSHOT_FILE] });
	});

	test('should break the seal when a commit after it adds an exclusion to the binding and changes a file under it', () => {
		const { repo } = createSealedRepo();
		write(repo, BINDING_FILE, bindingWithExclusions([VISUAL_SNAPSHOTS, 'apps/web/**']));
		write(repo, 'apps/web/page.ts', 'export const page = 1;\n');
		commitAll(repo, 'chore: widen the exclusions');
		const result = verifyHead(repo);
		assert.deepEqual(
			{ status: result.status, lines: stdoutLines(result) },
			{ status: 1, lines: ['seal mismatch', 'apps/web/page.ts', BINDING_FILE] },
		);
	});

	test('should break the seal in the staged form when the index widens the binding exclusions', () => {
		const { repo } = createSealedRepo();
		stageChange(repo, BINDING_FILE, bindingWithExclusions([VISUAL_SNAPSHOTS, 'apps/web/**']));
		stageChange(repo, 'apps/web/page.ts', 'export const page = 1;\n');
		const result = verifyStaged(repo);
		assert.deepEqual(
			{ status: result.status, lines: stdoutLines(result) },
			{ status: 1, lines: ['seal mismatch', 'apps/web/page.ts', BINDING_FILE] },
		);
	});

	test('should break the seal when the base widens its binding exclusions after the merge-base and the head changes a file under the wider exclusion', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([PROJECT_EXCLUSION]) });
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		sealStaged(repo);
		gitOk(repo, 'checkout', '-q', BASE);
		write(repo, BINDING_FILE, bindingWithExclusions([PROJECT_EXCLUSION, 'apps/web/**']));
		commitAll(repo, 'chore: widen the exclusions on the base');
		gitOk(repo, 'checkout', '-q', 'feature');
		write(repo, 'apps/web/page.ts', 'export const page = 1;\n');
		commitAll(repo, 'feat: change a path only the base tip excludes');
		const result = verifyHead(repo);
		assert.deepEqual({ status: result.status, lines: stdoutLines(result) }, { status: 1, lines: ['seal mismatch', 'apps/web/page.ts'] });
	});

	test('should keep the seal when the base drops a binding exclusion after the merge-base and the head changes a file the merge-base excludes', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([PROJECT_EXCLUSION]) });
		stageChange(repo, 'src/a.txt', 'sealed content\n');
		const { sealed } = sealStaged(repo);
		gitOk(repo, 'checkout', '-q', BASE);
		write(repo, BINDING_FILE, bindingWithExclusions([VISUAL_SNAPSHOTS]));
		commitAll(repo, 'chore: narrow the exclusions on the base');
		gitOk(repo, 'checkout', '-q', 'feature');
		write(repo, PROJECT_EXCLUDED_FILE, Buffer.from([1, 2, 3]));
		commitAll(repo, 'chore: update visual assets');
		const result = verifyHead(repo);
		assert.deepEqual({ status: result.status, lines: stdoutLines(result) }, { status: 0, lines: [`sealed ${sealed}`] });
	});

	test('should read the project excluded paths of the binding at the given revision', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([PROJECT_EXCLUSION]) });
		const base = gitOk(repo, 'rev-parse', BASE);
		write(repo, BINDING_FILE, bindingWithExclusions([PROJECT_EXCLUSION, 'apps/web/**']));
		commitAll(repo, 'chore: widen the exclusions');
		assert.deepEqual(
			outcome(() => projectExcludedPatternsAt(repo, base)),
			{ value: [PROJECT_EXCLUSION] },
		);
	});

	test('should read no project excluded path when the revision has no binding', () => {
		const repo = createRepo(undefined, { binding: null });
		assert.deepEqual(
			outcome(() => projectExcludedPatternsAt(repo, gitOk(repo, 'rev-parse', BASE))),
			{ value: [] },
		);
	});

	test('should import only node built-ins and sibling files that do the same, so the trusted checker runs without dependencies', () => {
		const closure = importClosure('review-seal.mjs');
		assert.ok(closure.files.includes('review-seal.mjs'));
		assert.deepEqual(closure.offenders, []);
	});
});

function excludedPathsReadFrom(bindingText) {
	const repo = createRepo(undefined, { binding: bindingText });
	return outcome(() => projectExcludedPatternsAt(repo, gitOk(repo, 'rev-parse', BASE)));
}

describe('dependency-free binding reader', () => {
	test('should read a block list with comments, blank lines and single, double and plain scalars', () => {
		const binding = [
			'product:',
			'  name: Demo',
			'# top-level comment',
			'review_seal: # section comment',
			'  # comment inside the section',
			'',
			'  excluded_paths: # key comment',
			'    # comment between items',
			"    - 'assets/it''s/**'",
			'    - "assets/double quoted.png"',
			'',
			'    - assets/plain/** # trailing comment',
			'',
		].join('\n');
		assert.deepEqual(excludedPathsReadFrom(binding), { value: ["assets/it's/**", 'assets/double quoted.png', 'assets/plain/**'] });
	});

	test('should read a flow list of plain, single and double quoted scalars', () => {
		const binding = ['review_seal:', `  excluded_paths: [assets/a/**, 'assets/b c.png', "assets/d.png"] # comment`, ''].join('\n');
		assert.deepEqual(excludedPathsReadFrom(binding), { value: ['assets/a/**', 'assets/b c.png', 'assets/d.png'] });
	});

	test('should read an empty flow list as no project exclusion', () => {
		assert.deepEqual(excludedPathsReadFrom('review_seal:\n  excluded_paths: []\n'), { value: [] });
	});

	test('should end the section at the next column-0 key', () => {
		const binding = ['review_seal:', '  excluded_paths:', '    - assets/a/**', 'excluded_paths:', '  - apps/web/**', ''].join('\n');
		assert.deepEqual(excludedPathsReadFrom(binding), { value: ['assets/a/**'] });
	});

	test('should read no project exclusion when the section has no excluded_paths key and a later section has one', () => {
		const binding = ['review_seal:', '  other: value', 'openspec:', '  excluded_paths:', '    - apps/web/**', ''].join('\n');
		assert.deepEqual(excludedPathsReadFrom(binding), { value: [] });
	});

	test('should read no project exclusion when the binding has no review_seal line', () => {
		assert.deepEqual(excludedPathsReadFrom('product:\n  name: Demo\n  excluded_paths:\n    - apps/web/**\n'), { value: [] });
	});

	const shapeErrors = [
		['a nested mapping item', ['review_seal:', '  excluded_paths:', '    - path: assets/a/**', ''], 3],
		['a nested sequence item', ['review_seal:', '  excluded_paths:', '    - - assets/a/**', ''], 3],
		['an empty quoted scalar', ['review_seal:', '  excluded_paths:', "    - ''", ''], 3],
		['a dash with no value', ['review_seal:', '  excluded_paths:', '    -', ''], 3],
		['a scalar value instead of a list', ['review_seal:', '  excluded_paths: assets/a/**', ''], 2],
	];

	for (const [label, lines, line] of shapeErrors) {
		for (const command of ['fingerprint', 'verify']) {
			test(`should exit 2 naming the binding and line ${line} from ${command} when the merge-base binding holds ${label}`, () => {
				const repo = createRepo(undefined, { binding: lines.join('\n') });
				stageChange(repo, 'src/a.txt', 'changed\n');
				const result = seal(repo, command, '--base', BASE, '--staged');
				assert.equal(result.status, 2, result.stdout);
				assert.equal(result.stdout, '');
				for (const part of ['review-seal: ', BINDING_FILE, 'review_seal.excluded_paths', `(line ${line})`]) {
					assert.ok(result.stderr.includes(part), `stderr "${result.stderr}" does not name ${part}`);
				}
			});
		}
	}
});

describe('exact-path project exclusions', () => {
	const EXACT_PATH = 'assets/logo.png';

	test('should ignore the exact path a pattern without ** names when it is the only changed path', () => {
		const repo = createRepo(undefined, { binding: bindingWithExclusions([EXACT_PATH]) });
		write(repo, EXACT_PATH, Buffer.from([1, 2, 3]));
		commitAll(repo, 'chore: replace the logo');
		assert.equal(fingerprint(repo, head), 'none');
	});

	for (const path of ['assets/logo.png.orig', 'assets/logo.pn', 'assets/logo.png2']) {
		test(`should count ${path} next to an exact-path exclusion`, () => {
			const repo = createRepo(undefined, { binding: bindingWithExclusions([EXACT_PATH]) });
			write(repo, path, 'content\n');
			commitAll(repo, 'chore: add a neighbour of the logo');
			assert.match(fingerprint(repo, head), SHAPE);
		});
	}
});

describe('excluded list from the working-tree binding', () => {
	const HARNESS_PATTERNS = EXCLUDED_PATTERNS.filter((pattern) => pattern !== VISUAL_SNAPSHOTS);

	test('should print the harness patterns and then the project patterns of the working-tree binding, not the committed one', () => {
		const repo = createRepo();
		write(repo, BINDING_FILE, bindingWithExclusions([PROJECT_EXCLUSION, 'assets/logo.png']));
		const result = seal(repo, 'excluded');
		assert.deepEqual(
			{ status: result.status, lines: stdoutLines(result) },
			{ status: 0, lines: [...HARNESS_PATTERNS, PROJECT_EXCLUSION, 'assets/logo.png'] },
		);
	});

	test('should print only the harness patterns when the working tree has no binding', () => {
		const repo = createRepo(undefined, { binding: null });
		const result = seal(repo, 'excluded');
		assert.deepEqual({ status: result.status, lines: stdoutLines(result) }, { status: 0, lines: HARNESS_PATTERNS });
	});

	test('should exit 2 naming the working tree and the line when the working-tree binding has an unreadable shape', () => {
		const repo = createRepo();
		write(repo, BINDING_FILE, ['review_seal:', '  excluded_paths:', '    - path: assets/a/**', ''].join('\n'));
		const result = seal(repo, 'excluded');
		assert.equal(result.status, 2);
		assert.equal(result.stdout, '');
		for (const part of [BINDING_FILE, 'the working tree', '(line 3)']) {
			assert.ok(result.stderr.includes(part), `stderr "${result.stderr}" does not name ${part}`);
		}
	});
});

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_SCRIPTS_DIR = '.agent-factory/scripts';

const CONSUMER_TESTS_WORKFLOW = [
	'jobs:',
	'  review-seal:',
	'    name: Review Seal',
	'    runs-on: ubuntu-latest',
	"    if: github.event.pull_request.draft == false && startsWith(github.head_ref, 'claude/')",
	'    steps:',
	'      - name: Checkout trusted checker from the base branch',
	'        uses: actions/checkout@v5',
	'        with:',
	'          ref: ${{ github.base_ref }}',
	'          path: trusted',
	'          sparse-checkout: |',
	`            ${RUNTIME_SCRIPTS_DIR}`,
	'          persist-credentials: false',
	'      - name: Checkout PR head',
	'        uses: actions/checkout@v5',
	'        with:',
	'          ref: ${{ github.event.pull_request.head.sha }}',
	'          path: head',
	'          fetch-depth: 0',
	'          persist-credentials: false',
	'      - name: Verify the review seal of the PR head',
	'        env:',
	'          BASE_REF: ${{ github.base_ref }}',
	'        run: |',
	'          set -uo pipefail',
	`          checker=trusted/${RUNTIME_SCRIPTS_DIR}/review-seal.mjs`,
	'          if [ ! -f "$checker" ]; then',
	'            message="review-seal: checker not on $BASE_REF yet — skipped"',
	'            echo "$message"',
	'            echo "$message" >> "$GITHUB_STEP_SUMMARY"',
	'            exit 0',
	'          fi',
	'          output=$(node "$checker" verify --repo head --base "origin/$BASE_REF" --head HEAD 2>&1)',
	'          status=$?',
	'          echo "$output"',
	'          exit "$status"',
	'  ci-gate:',
	'    needs: [review-seal]',
	'    runs-on: ubuntu-latest',
	'    steps:',
	'      - name: Gate',
	'        env:',
	'          NEEDS_JSON: |',
	'            {',
	'              "review-seal": {"result": "${{ needs.review-seal.result }}"}',
	'            }',
	'        run: echo "$NEEDS_JSON"',
	'',
].join('\n');

function loadWorkflowJobs() {
	return parse(CONSUMER_TESTS_WORKFLOW).jobs;
}

function reviewSealJob() {
	const job = loadWorkflowJobs()['review-seal'];
	assert.ok(job, 'job review-seal missing from tests.yml');
	return job;
}

function expression(body) {
	return `\${{ ${body} }}`;
}

function checkoutSteps(job) {
	return job.steps.filter((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/checkout@'));
}

function runText(job) {
	return job.steps
		.filter((step) => typeof step.run === 'string')
		.map((step) => step.run)
		.join('\n');
}

function shellBlockLines(script, opening) {
	const lines = script.split('\n').map((line) => line.trim());
	const start = lines.indexOf(opening);
	assert.notEqual(start, -1, `no line "${opening}" in:\n${script}`);
	const end = lines.indexOf('fi', start + 1);
	assert.notEqual(end, -1, `no closing fi after "${opening}" in:\n${script}`);
	return lines.slice(start + 1, end);
}

describe('review-seal CI job', () => {
	test('should run only on non-draft PRs from claude/ branches and depend on no path filter', () => {
		const job = reviewSealJob();
		assert.equal(job.if, "github.event.pull_request.draft == false && startsWith(github.head_ref, 'claude/')");
		assert.equal(job.needs, undefined);
	});

	test('should check out the vendored checker from the base branch sparse on the runtime scripts without credentials', () => {
		const trusted = checkoutSteps(reviewSealJob()).find((step) => step.with?.path === 'trusted');
		assert.ok(trusted, 'no trusted checkout');
		assert.equal(trusted.with.ref, expression('github.base_ref'));
		assert.deepEqual(String(trusted.with['sparse-checkout']).trim().split('\n'), [RUNTIME_SCRIPTS_DIR]);
		assert.equal(trusted.with['persist-credentials'], false);
	});

	test('should check out the PR head with full history and without credentials', () => {
		const headCheckout = checkoutSteps(reviewSealJob()).find((step) => step.with?.path === 'head');
		assert.ok(headCheckout, 'no head checkout');
		assert.equal(headCheckout.with.ref, expression('github.event.pull_request.head.sha'));
		assert.equal(headCheckout.with['fetch-depth'], 0);
		assert.equal(headCheckout.with['persist-credentials'], false);
	});

	test('should run the trusted checker against the head checkout and never the head copy of the checker', () => {
		const script = runText(reviewSealJob());
		assert.ok(script.includes(`checker=trusted/${RUNTIME_SCRIPTS_DIR}/review-seal.mjs`), script);
		assert.ok(script.includes('node "$checker" verify --repo head --base "origin/$BASE_REF" --head HEAD'), script);
		assert.ok(!script.includes(`head/${RUNTIME_SCRIPTS_DIR}`), script);
		assert.ok(!/node\s+\.agent-factory\/scripts\/review-seal\.mjs/.test(script), script);
	});

	test('should never fetch inside the job', () => {
		assert.ok(!/git\s+fetch/.test(runText(reviewSealJob())));
	});

	test('should pass and say so when the base branch has no checker yet', () => {
		const script = runText(reviewSealJob());
		const skipBranch = shellBlockLines(script, 'if [ ! -f "$checker" ]; then');
		assert.ok(
			skipBranch.some((line) => line.includes('review-seal: checker not on $BASE_REF yet — skipped')),
			skipBranch.join('\n'),
		);
		assert.equal(skipBranch.at(-1), 'exit 0', skipBranch.join('\n'));
	});

	test('should propagate the checker exit status', () => {
		const script = runText(reviewSealJob());
		assert.ok(script.includes('status=$?'), script);
		assert.ok(script.trimEnd().endsWith('exit "$status"'), script);
	});

	test('should be a blocking need of the CI gate', () => {
		const gate = loadWorkflowJobs()['ci-gate'];
		assert.ok(gate.needs.includes('review-seal'));
		const needsJson = gate.steps.map((step) => step.env?.NEEDS_JSON).find((value) => typeof value === 'string');
		assert.ok(needsJson, 'ci-gate has no NEEDS_JSON');
		assert.ok(needsJson.includes(`"review-seal": {"result": "${expression('needs.review-seal.result')}"}`), needsJson);
	});

	test('should run this test file in pnpm test', () => {
		const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
		assert.ok(manifest.scripts.test.split(/\s+/).includes('scripts/*.test.mjs'));
	});

	test('should vendor the checker it runs into the runtime scripts of a project', () => {
		assert.ok(RUNTIME_SCRIPTS.includes('review-seal.mjs'));
	});
});
