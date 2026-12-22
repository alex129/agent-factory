import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bundleEntryPoints } from '../scripts/bundle.mjs';

const HOOKS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixture/harness/hooks');
const STOP_HOOK = join(HOOKS_DIR, 'eval-stop.sh');
const INSTALL_HOOK = join(HOOKS_DIR, 'eval-install.sh');
const BRANCH = 'run/abcdef012345-20260101000000/C1/rep-1';
const GIT_ENV = {
	...process.env,
	GIT_AUTHOR_NAME: 'eval',
	GIT_AUTHOR_EMAIL: 'eval@example.com',
	GIT_COMMITTER_NAME: 'eval',
	GIT_COMMITTER_EMAIL: 'eval@example.com',
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	roots.push(root);
	return root;
}

function git(cwd, ...args) {
	return execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
}

function write(root, file, content) {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), content);
}

const assistantLine = (...content) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content } });
const textBlock = (text) => ({ type: 'text', text });
const userLine = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } });

const REQUIRE_END_HOOK = resolve(dirname(fileURLToPath(import.meta.url)), '../hooks/require-end.sh');
const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE_DIR = tempDir('eval-stop-bundle-');
bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir: BUNDLE_DIR });
const RUN_STATE_SCRIPT = join(BUNDLE_DIR, 'run-state.mjs');
const FINISHED = ['plan start 2026-01-01T00:00:00Z', 'plan end 2026-01-01T00:01:00Z', 'round 1 first end 2026-01-01T00:05:00Z', 'end approved'];
const MISMATCHED = ['plan start 2026-01-01T00:00:00Z', 'plan end 2026-01-01T00:01:00Z', 'implement start 2026-01-01T00:02:00Z', 'end approved'];
const UNFINISHED = ['plan start 2026-01-01T00:00:00Z', 'plan end 2026-01-01T00:01:00Z'];
const STUB_RUN_METRICS = 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n';

function createSession({ metrics = FINISHED, runMetrics = STUB_RUN_METRICS, transcript, taskBranch, work = true } = {}) {
	const origin = tempDir('eval-stop-origin-');
	git(origin, 'init', '-q', '--bare', '-b', 'main');
	const repo = tempDir('eval-stop-repo-');
	const home = tempDir('eval-stop-home-');
	git(repo, 'init', '-q', '-b', 'main');
	git(repo, 'config', 'user.name', 'eval');
	git(repo, 'config', 'user.email', 'eval@example.com');
	git(repo, 'remote', 'add', 'origin', origin);
	write(repo, 'README.md', 'fixture\n');
	git(repo, 'add', '-A');
	git(repo, 'commit', '-q', '-m', 'fixture with harness');
	git(repo, 'commit', '-q', '--allow-empty', '-m', 'eval base C1', '-m', `Eval-Branch: ${BRANCH}`);
	const base = git(repo, 'rev-parse', 'HEAD').trim();
	git(repo, 'checkout', '-q', '-b', BRANCH);
	if (taskBranch !== undefined) git(repo, 'checkout', '-q', '-b', taskBranch);
	if (work) {
		write(repo, 'src/work.mjs', 'export const work = 1;\n');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'feat(x): work — green 1 (EVAL-1)');
	}
	if (metrics !== null) write(repo, '.agent-runs/metrics_none.md', `${metrics.join('\n')}\n`);
	write(repo, '.agent-factory/core/hooks/require-end.sh', readFileSync(REQUIRE_END_HOOK, 'utf8'));
	write(repo, '.agent-factory/bin/run-state.mjs', readFileSync(RUN_STATE_SCRIPT, 'utf8'));
	if (runMetrics !== null) write(repo, '.agent-factory/bin/run-metrics.mjs', runMetrics);
	const lines = transcript ?? [userLine('start'), assistantLine(textBlock('All done'))];
	write(home, 'transcript.jsonl', `${lines.join('\n')}\n`);
	return { repo, origin, home, base, transcript: join(home, 'transcript.jsonl') };
}

function runStop(session, { input } = {}) {
	return spawnSync('bash', [STOP_HOOK], {
		cwd: session.repo,
		env: { ...GIT_ENV, HOME: session.home, CLAUDE_PROJECT_DIR: session.repo },
		input: input ?? JSON.stringify({ transcript_path: session.transcript }),
		encoding: 'utf8',
	});
}

describe('eval-stop hook', () => {
	test('should commit .agent-runs and push the branch when metrics_none.md has no end line', () => {
		const session = createSession({ metrics: UNFINISHED });
		const run = runStop(session);
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.notEqual(head, session.base);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		const changed = git(session.repo, 'show', '--name-only', '--format=', 'HEAD').split('\n');
		for (const file of ['.agent-runs/metrics.md', '.agent-runs/metrics_none.md']) assert.ok(changed.includes(file), file);
	});

	test('should commit and push nothing when the stop is blocked because metrics_none.md has no end line and the transcript mentions it', () => {
		const transcript = [userLine('start'), assistantLine(textBlock('wrote .agent-runs/metrics_none.md'))];
		const session = createSession({ metrics: UNFINISHED, transcript });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: session.transcript, stop_hook_active: false }) });
		assert.equal(run.status, 0);
		assert.equal(git(session.repo, 'log', '--format=%s', '-1').trim(), 'feat(x): work — green 1 (EVAL-1)');
		assert.equal(git(session.origin, 'branch', '--list', BRANCH).trim(), '');
		assert.equal(existsSync(join(session.repo, '.agent-runs/result.txt')), false);
	});

	test('should still commit and push when stop_hook_active is true and metrics_none.md has no end line and the transcript mentions it', () => {
		const transcript = [userLine('start'), assistantLine(textBlock('wrote .agent-runs/metrics_none.md'))];
		const session = createSession({ metrics: UNFINISHED, transcript });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: session.transcript, stop_hook_active: true }) });
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.notEqual(head, session.base);
		assert.notEqual(git(session.repo, 'log', '--format=%s', '-1').trim(), 'feat(x): work — green 1 (EVAL-1)');
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
	});

	test('should still commit and push when the metrics_none.md of the same transcript has an end line', () => {
		const transcript = [userLine('start'), assistantLine(textBlock('wrote .agent-runs/metrics_none.md'))];
		const session = createSession({ transcript });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: session.transcript, stop_hook_active: false }) });
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.notEqual(head, session.base);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		assert.notEqual(git(session.repo, 'log', '--format=%s', '-1').trim(), 'feat(x): work — green 1 (EVAL-1)');
	});

	test('should commit and push nothing when require-end blocks an end line that metrics_none.md does not back up', () => {
		const transcript = [userLine('start'), assistantLine(textBlock('wrote .agent-runs/metrics_none.md'))];
		const session = createSession({ metrics: MISMATCHED, transcript });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: session.transcript, stop_hook_active: false }) });
		assert.equal(run.status, 0);
		assert.equal(git(session.repo, 'log', '--format=%s', '-1').trim(), 'feat(x): work — green 1 (EVAL-1)');
		assert.equal(git(session.origin, 'branch', '--list', BRANCH).trim(), '');
		assert.equal(existsSync(join(session.repo, '.agent-runs/result.txt')), false);
	});

	test('should commit and push when require-end accepts an end line backed up by a round end line', () => {
		const transcript = [userLine('start'), assistantLine(textBlock('wrote .agent-runs/metrics_none.md'))];
		const session = createSession({ metrics: [...MISMATCHED.slice(0, -1), 'round 1 first end 2026-01-01T00:05:00Z', 'end approved'], transcript });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: session.transcript, stop_hook_active: false }) });
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.notEqual(head, session.base);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		assert.equal(existsSync(join(session.repo, '.agent-runs/result.txt')), true);
	});

	test('should push nothing when there is no commit after the eval base and nothing to stage under .agent-runs', () => {
		const session = createSession({ metrics: null, work: false });
		const run = runStop(session, { input: JSON.stringify({ transcript_path: join(session.home, 'missing.jsonl') }) });
		assert.equal(run.status, 0);
		assert.equal(git(session.repo, 'rev-parse', 'HEAD').trim(), session.base);
		assert.equal(git(session.origin, 'branch', '--list', BRANCH).trim(), '');
	});

	test('should write no metrics.md and still push the commit made after the eval base when the run has no metrics_none.md', () => {
		const session = createSession({ metrics: null });
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.equal(existsSync(join(session.repo, '.agent-runs/metrics.md')), false);
		assert.equal(existsSync(join(session.repo, '.agent-runs/metrics_none.md')), false);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), git(session.repo, 'rev-parse', 'HEAD').trim());
	});

	test('should write metrics.md from the section command over the events log, metrics_none.md and the eval base when the run ended', () => {
		const session = createSession();
		const run = runStop(session);
		assert.equal(run.status, 0);
		const argv = JSON.parse(readFileSync(join(session.repo, '.agent-runs/metrics.md'), 'utf8'));
		assert.deepEqual(argv, [
			'section',
			join(session.home, '.cache/harness-evals/otel-events.jsonl'),
			'.agent-runs/metrics_none.md',
			'--base',
			session.base,
		]);
	});

	test('should write the text of the last assistant message of the transcript into result.txt when the run ended', () => {
		const transcript = [
			userLine('start'),
			assistantLine(textBlock('first message')),
			userLine('go on'),
			assistantLine(textBlock('Final answer with a doubt'), { type: 'tool_use', id: 't1', name: 'Bash', input: {} }),
		];
		const session = createSession({ transcript });
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.equal(readFileSync(join(session.repo, '.agent-runs/result.txt'), 'utf8').trim(), 'Final answer with a doubt');
	});

	test('should commit .agent-runs and push the current branch to origin when the run ended', () => {
		const session = createSession();
		const run = runStop(session);
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		const changed = git(session.repo, 'show', '--name-only', '--format=', 'HEAD').split('\n');
		for (const file of ['.agent-runs/metrics.md', '.agent-runs/result.txt', '.agent-runs/metrics_none.md']) assert.ok(changed.includes(file), file);
		assert.equal(git(session.repo, 'status', '--porcelain').trim().includes('.agent-runs'), false);
		assert.equal(git(session.repo, 'log', '--grep', '^eval base ', '--format=%H', '-1').trim(), session.base);
	});

	test('should push HEAD to the branch of the Eval-Branch trailer when the session is on a task branch', () => {
		const session = createSession({ taskBranch: 'feat/eval-1-x' });
		const run = runStop(session);
		assert.equal(run.status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.equal(git(session.repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'feat/eval-1-x');
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		assert.match(git(session.origin, 'show', `${BRANCH}:.agent-runs/metrics.md`), /otel-events\.jsonl/);
	});

	test('should add no commit and push the same tip when it runs twice', () => {
		const session = createSession();
		assert.equal(runStop(session).status, 0);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		const count = git(session.repo, 'rev-list', '--count', 'HEAD').trim();
		const second = runStop(session);
		assert.equal(second.status, 0);
		assert.equal(git(session.repo, 'rev-parse', 'HEAD').trim(), head);
		assert.equal(git(session.repo, 'rev-list', '--count', 'HEAD').trim(), count);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
	});

	test('should write an empty result.txt and still push when the transcript has no assistant text', () => {
		const session = createSession({ transcript: [userLine('start'), assistantLine({ type: 'tool_use', id: 't1', name: 'Bash', input: {} })] });
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.equal(readFileSync(join(session.repo, '.agent-runs/result.txt'), 'utf8').trim(), '');
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), git(session.repo, 'rev-parse', 'HEAD').trim());
	});

	test('should write metrics.md and push without result.txt when the transcript file does not exist', () => {
		const session = createSession();
		const run = runStop(session, { input: JSON.stringify({ transcript_path: join(session.home, 'missing.jsonl') }) });
		assert.equal(run.status, 0);
		assert.equal(existsSync(join(session.repo, '.agent-runs/metrics.md')), true);
		assert.equal(existsSync(join(session.repo, '.agent-runs/result.txt')), false);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), git(session.repo, 'rev-parse', 'HEAD').trim());
	});

	test('should exit 0 and write the failure to stderr when the push fails', () => {
		const session = createSession();
		git(session.repo, 'remote', 'set-url', 'origin', join(session.home, 'missing-origin.git'));
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.notEqual(run.stderr.trim(), '');
	});

	test('should exit 0, write the failure to stderr and push nothing when the eval base commit has no Eval-Branch trailer', () => {
		const session = createSession();
		git(session.repo, 'checkout', '-q', 'main');
		git(session.repo, 'commit', '-q', '--amend', '--allow-empty', '-m', 'eval base C1');
		git(session.repo, 'checkout', '-q', BRANCH);
		git(session.repo, 'rebase', '-q', '--onto', 'main', session.base, BRANCH);
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.match(run.stderr, /Eval-Branch/);
		assert.equal(git(session.origin, 'branch', '--list').trim(), '');
	});

	test('should write the failure to stderr and still write result.txt, commit and push when the metrics command fails', () => {
		const session = createSession({ runMetrics: 'process.exit(1);\n' });
		const run = runStop(session);
		assert.equal(run.status, 0);
		assert.notEqual(run.stderr.trim(), '');
		assert.equal(existsSync(join(session.repo, '.agent-runs/metrics.md')), false);
		const head = git(session.repo, 'rev-parse', 'HEAD').trim();
		assert.notEqual(head, session.base);
		assert.equal(git(session.origin, 'rev-parse', BRANCH).trim(), head);
		assert.ok(git(session.repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').includes('.agent-runs/result.txt'));
	});
});

describe('eval-install hook', () => {
	function stubPnpm(exitCode) {
		const bin = tempDir('eval-install-bin-');
		const log = join(bin, 'calls.txt');
		writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nprintf '%s|%s\\n' "$PWD" "$*" >> '${log}'\nexit ${exitCode}\n`, { mode: 0o755 });
		return { bin, log };
	}

	function runInstall(exitCode) {
		const project = tempDir('eval-install-project-');
		const { bin, log } = stubPnpm(exitCode);
		const run = spawnSync('bash', [INSTALL_HOOK], {
			cwd: tmpdir(),
			env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: project },
			encoding: 'utf8',
		});
		return { run, project, calls: existsSync(log) ? readFileSync(log, 'utf8').trim() : '' };
	}

	test('should install the dependencies and then Chromium in the project directory and exit 0 when it starts a session', () => {
		const { run, project, calls } = runInstall(0);
		assert.equal(run.status, 0);
		assert.equal(calls, `${project}|install --frozen-lockfile\n${project}|exec playwright install chromium`);
	});

	test('should exit 0 and write both failures to stderr when the installs fail', () => {
		const { run } = runInstall(1);
		assert.equal(run.status, 0);
		assert.match(run.stderr, /pnpm install failed/);
		assert.match(run.stderr, /chromium install failed/);
	});
});
