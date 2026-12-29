import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './run-state.ts';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'run-state.ts');
const FIXED_NOW = new Date('2026-03-04T05:06:07.890Z');
const STAMP = '2026-03-04T05:06:07Z';
const STAMPED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

const roots = [];
after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function project(lines) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'run-state-')));
	roots.push(root);
	mkdirSync(join(root, '.agent-runs'), { recursive: true });
	if (lines) writeFileSync(metricsPath(root), `${lines.join('\n')}\n`);
	return root;
}

function metricsPath(root) {
	return join(root, '.agent-runs', 'metrics_none.md');
}

function linesOf(root) {
	return readFileSync(metricsPath(root), 'utf8').split('\n').filter(Boolean);
}

function run(root, ...argv) {
	return main(argv, { cwd: root, now: () => FIXED_NOW });
}

const IDENTITY_ARGS = ['issue=FRE-58', 'size=M', 'environments=core,harness', 'context=unattended', 'harnessVersion=abc1234'];

describe('init', () => {
	test('should write the identity lines then plan start when init gets the key=value pairs', () => {
		const root = project();

		const result = run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root), [
			'issue FRE-58',
			'change none',
			'lane issue',
			'size M',
			'environments core,harness',
			'context unattended',
			'harnessVersion abc1234',
			`plan start ${STAMP}`,
		]);
	});

	test('should create an empty tokens.md when init runs without --no-tokens', () => {
		const root = project();

		run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(readFileSync(join(root, '.agent-runs', 'tokens.md'), 'utf8'), '');
	});

	test('should not create tokens.md when init gets --no-tokens', () => {
		const root = project();

		const result = run(root, 'init', '--no-tokens', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.equal(existsSync(join(root, '.agent-runs', 'tokens.md')), false);
		assert.equal(linesOf(root).at(-1), `plan start ${STAMP}`);
	});

	test('should replace the previous content when init runs over an existing metrics file', () => {
		const root = project(['issue FRE-1', 'plan start 2020-01-01T00:00:00Z', 'implementerBatches 3']);

		run(root, 'init', ...IDENTITY_ARGS);

		const lines = linesOf(root);
		assert.equal(lines[0], 'issue FRE-58');
		assert.equal(lines.filter((line) => line.startsWith('plan start')).length, 1);
		assert.ok(!lines.some((line) => line.startsWith('implementerBatches')));
	});

	test('should write no size line when init gets no size', () => {
		const root = project();

		run(root, 'init', 'issue=FRE-58', 'environments=core', 'context=interactive', 'harnessVersion=abc1234');

		assert.ok(!linesOf(root).some((line) => line.startsWith('size ')));
	});
});

describe('init conventions', () => {
	test('should write the conventions line when init gets conventions=a,b', () => {
		const root = project();

		const result = run(root, 'init', ...IDENTITY_ARGS, 'conventions=apps/api/docs/conventions.md,.agents/skills/');

		assert.equal(result.code, 0);
		assert.ok(linesOf(root).includes('conventions apps/api/docs/conventions.md,.agents/skills/'), linesOf(root).join('\n'));
	});

	test('should write no conventions line when init gets no conventions', () => {
		const root = project();

		run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(
			linesOf(root).some((line) => line.startsWith('conventions')),
			false,
		);
	});

	test('should keep the conventions line when init gets --resume with conventions=a,b', () => {
		const root = project();
		run(root, 'init', ...IDENTITY_ARGS, 'conventions=a,b');

		const result = run(root, 'init', '--resume', ...IDENTITY_ARGS, 'conventions=a,b');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).filter((line) => line === 'conventions a,b').length, 1);
		assert.equal(
			linesOf(root).some((line) => line.startsWith('plan start')),
			false,
		);
	});
});

describe('init --resume', () => {
	test('should write the identity lines and no plan start line when init gets --resume', () => {
		const root = project();

		const result = run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root), [
			'issue FRE-58',
			'change none',
			'lane issue',
			'size M',
			'environments core,harness',
			'context unattended',
			'harnessVersion abc1234',
		]);
	});

	test('should leave an existing tokens.md untouched when init gets --resume', () => {
		const root = project();
		const tokens = join(root, '.agent-runs', 'tokens.md');
		writeFileSync(tokens, 'previous tokens\n');

		const result = run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.equal(readFileSync(tokens, 'utf8'), 'previous tokens\n');
	});

	test('should not create tokens.md when init gets --resume and none exists', () => {
		const root = project();

		const result = run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.equal(existsSync(join(root, '.agent-runs', 'tokens.md')), false);
	});

	test('should still refuse an unknown argument when init gets --resume', () => {
		const root = project();

		const result = run(root, 'init', '--resume', 'bogus=1', ...IDENTITY_ARGS);

		assert.equal(result.code, 1);
		assert.match(result.stderr, /bogus=1/);
		assert.doesNotMatch(result.stderr, /--resume/);
		assert.equal(existsSync(metricsPath(root)), false);
	});
});

describe('launch op', () => {
	test('should append the launch name and attempt when a launch op runs', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'launch:cycle_backend:1');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(linesOf(root).at(-1), 'launch cycle_backend 1');
	});

	test('should keep one line per attempt when the same launch is recorded again', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'launch:fix-tests1:1', 'launch:fix-tests1:2');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(linesOf(root).slice(1), ['launch fix-tests1 1', 'launch fix-tests1 2']);
	});

	test('should refuse and write nothing when the attempt of a launch op is not a number', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'launch:cycle:again');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /launch:cycle:again/);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});
});

describe('phase operations', () => {
	test('should append stamped start and end lines when phase ops run', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'plan:start', 'plan:end', 'implement:start', 'verify:start', 'review:start', 'deliver:start', 'ci:start', 'ci:end');

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root).slice(1), [
			`plan start ${STAMP}`,
			`plan end ${STAMP}`,
			`implement start ${STAMP}`,
			`verify start ${STAMP}`,
			`review start ${STAMP}`,
			`deliver start ${STAMP}`,
			`ci start ${STAMP}`,
			`ci end ${STAMP}`,
		]);
	});

	test('should stamp with the injected time in the YYYY-MM-DDTHH:MM:SSZ format when an op runs', () => {
		const root = project(['issue FRE-58']);

		run(root, 'implement:end');

		const stamp = linesOf(root).at(-1).split(' ')[2];
		assert.match(stamp, STAMPED);
		assert.equal(stamp, STAMP);
	});

	test('should keep the order of the ops when several run in one call', () => {
		const root = project(['issue FRE-58']);

		run(root, 'review:end', 'implement:start', 'plan:end');

		assert.deepEqual(
			linesOf(root)
				.slice(1)
				.map((line) => line.split(' ').slice(0, 2).join(' ')),
			['review end', 'implement start', 'plan end'],
		);
	});

	test('should append to the existing lines without touching them when an op runs', () => {
		const existing = ['issue FRE-58', 'change none', `plan start ${STAMP}`];
		const root = project(existing);

		run(root, 'plan:end');

		assert.deepEqual(linesOf(root).slice(0, 3), existing);
		assert.equal(linesOf(root).length, 4);
	});
});

describe('counters', () => {
	const COUNTERS = ['fixRounds', 'verificationFailures'];

	test('should write 1 when a counter +1 runs and the counter has no line', () => {
		for (const counter of COUNTERS) {
			const root = project(['issue FRE-58']);

			const result = run(root, `${counter}+1`);

			assert.equal(result.code, 0, counter);
			assert.equal(linesOf(root).at(-1), `${counter} 1`, counter);
		}
	});

	test('should write the latest value plus 1 when a counter +1 runs after earlier lines of the counter', () => {
		const root = project(['issue FRE-58', 'fixRounds 1', 'verificationFailures 5', 'fixRounds 2']);

		run(root, 'fixRounds+1');

		assert.equal(linesOf(root).at(-1), 'fixRounds 3');
	});

	test('should refuse with exit 1 and write nothing when reviewRounds is changed as a counter', () => {
		for (const op of ['reviewRounds+1', 'reviewRounds=2']) {
			const root = project(['issue FRE-58']);

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.match(result.stderr, /unknown (counter|op)/, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});

	test('should refuse with exit 1 and write nothing when a counter the harness measures itself runs', () => {
		for (const op of ['implementerBatches+1', 'testWriterBatches+1']) {
			const root = project(['issue FRE-58']);

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.match(result.stderr, /unknown counter/, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});

	test('should add 2 when the same counter +1 runs twice in one call', () => {
		const root = project(['issue FRE-58']);

		run(root, 'fixRounds+1', 'fixRounds+1');

		assert.deepEqual(linesOf(root).slice(1), ['fixRounds 1', 'fixRounds 2']);
	});

	test('should write the given value when a counter =n runs', () => {
		const root = project(['issue FRE-58', 'fixRounds 4']);

		const result = run(root, 'fixRounds=2');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), 'fixRounds 2');
	});

	test('should refuse with exit 1 and write nothing when a counter is unknown', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'batches+1');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should refuse with exit 1 and write nothing when a counter value is not an integer', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'fixRounds=many');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should refuse with exit 1 and write nothing when a retired entry counter op runs', () => {
		for (const op of ['decisions=1', 'doubts=1', 'followUps=1', 'decisions+1', 'doubts+1', 'followUps+1']) {
			const root = project(['issue FRE-58']);

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.match(result.stderr, /unknown/, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});
});

describe('round, ci handback and verdict', () => {
	test('should append the round start line when round:<R>:<kind>:start runs', () => {
		const root = project(['issue FRE-58']);

		run(root, 'round:1:first:start', 'round:2:fix:start');

		assert.deepEqual(linesOf(root).slice(1), [`round 1 first start ${STAMP}`, `round 2 fix start ${STAMP}`]);
	});

	test('should refuse with exit 1 when the round kind is neither first nor fix', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'round:1:second:start');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should append ci handback with the stamp when ci-handback runs', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'ci-handback');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), `ci handback ${STAMP}`);
	});

	test('should refuse with exit 1 and write nothing when a verdict op runs because finalize writes the verdict', () => {
		for (const op of ['verdict=APPROVED', 'verdict=approved', 'verdict=maybe']) {
			const root = project(['issue FRE-58']);

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.match(result.stderr, /unknown op "verdict=/, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});
});

describe('end', () => {
	const IMPLEMENTING = ['issue FRE-58', `plan start ${STAMP}`, `implement start ${STAMP}`];
	const ROUND_END = `round 1 first end ${STAMP}`;

	test('should append the end line when end=approved|stalled|needs-decision and a round end line exists', () => {
		for (const reason of ['approved', 'stalled', 'needs-decision']) {
			const root = approvable([...IMPLEMENTING, ROUND_END]);

			const result = run(root, `end=${reason}`);

			assert.equal(result.code, 0, reason);
			assert.equal(linesOf(root).at(-1), `end ${reason}`, reason);
		}
	});

	test('should accept a fix round end line when end=approved runs', () => {
		const root = approvable([...IMPLEMENTING, `round 2 fix end ${STAMP}`]);

		assert.equal(run(root, 'end=approved').code, 0);
	});

	test('should refuse with exit 1, one reason line and write nothing when end=approved has no round end line', () => {
		for (const reason of ['approved', 'stalled', 'needs-decision']) {
			const root = project(IMPLEMENTING);

			const result = run(root, `end=${reason}`);

			assert.equal(result.code, 1, reason);
			assert.match(result.stderr, /\S/, reason);
			assert.equal(result.stderr.trimEnd().includes('\n'), false, `${reason}: one-line reason`);
			assert.deepEqual(linesOf(root), IMPLEMENTING, reason);
		}
	});

	test('should refuse with exit 1 and write nothing when end=early runs after implement start with no evidence', () => {
		for (const extra of [[], ['verificationFailures 1']]) {
			const root = project([...IMPLEMENTING, ...extra]);

			const result = run(root, 'end=early');

			assert.equal(result.code, 1, extra.join());
			assert.match(result.stderr, /\S/);
			assert.deepEqual(linesOf(root), [...IMPLEMENTING, ...extra]);
		}
	});

	test('should accept end=early when there is no implement start line', () => {
		const root = project(['issue FRE-58', `plan start ${STAMP}`]);

		const result = run(root, 'end=early');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), 'end early');
	});

	test('should accept end=early after implement start when verificationFailures is 2 or more, the latest line counting', () => {
		const root = project([...IMPLEMENTING, 'verificationFailures 1', 'verificationFailures 2']);

		assert.equal(run(root, 'end=early').code, 0);
	});

	test('should refuse end=early when a later verificationFailures line lowers the counter below 2', () => {
		const root = project([...IMPLEMENTING, 'verificationFailures 2', 'verificationFailures 1']);

		assert.equal(run(root, 'end=early').code, 1);
	});

	test('should accept end=early after implement start when a round end line exists', () => {
		const root = project([...IMPLEMENTING, ROUND_END]);

		assert.equal(run(root, 'end=early').code, 0);
	});

	test('should refuse with exit 1 when the end reason is unknown', () => {
		const root = project([...IMPLEMENTING, ROUND_END]);

		const result = run(root, 'end=done');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), [...IMPLEMENTING, ROUND_END]);
	});

	test('should refuse with exit 1, one reason naming needs-decision and write nothing when end=approved runs with an open Doubt', () => {
		const root = approvable([...IMPLEMENTING, ROUND_END, 'doubt q1']);
		const lines = linesOf(root);

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /needs-decision/);
		assert.equal(result.stderr.trimEnd().includes('\n'), false);
		assert.deepEqual(linesOf(root), lines);
	});

	test('should accept end=approved when every Doubt is closed or there is no Doubt line', () => {
		for (const extra of [
			['doubt q1', 'close q1 answered'],
			['doubt q1', 'doubt q2', 'close q2 resolved', 'close q1 answered'],
			['decision d1', 'followup f1'],
		]) {
			const root = approvable([...IMPLEMENTING, ROUND_END, ...extra]);

			const result = run(root, 'end=approved');

			assert.equal(result.code, 0, extra.join());
			assert.equal(linesOf(root).at(-1), 'end approved', extra.join());
		}
	});

	test('should accept end=needs-decision when a Doubt is open', () => {
		const root = project([...IMPLEMENTING, ROUND_END, 'doubt q1']);

		const result = run(root, 'end=needs-decision');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), 'end needs-decision');
	});

	test('should refuse end=approved when a doubt op is written earlier in the same call', () => {
		const root = approvable([...IMPLEMENTING, ROUND_END]);
		entry(root, 'doubt', 'doubt text\n');
		const lines = linesOf(root);

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /needs-decision/);
		assert.deepEqual(linesOf(root), lines);
	});

	test('should accept end=approved when close:q1:answered runs earlier in the same call', () => {
		const root = approvable([...IMPLEMENTING, ROUND_END, 'doubt q1']);

		const result = run(root, 'close:q1:answered', 'end=approved');

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root).slice(-2), ['close q1 answered', 'end approved']);
	});

	test('should give the round end line reason when end=approved has an open Doubt and no round end line', () => {
		const root = project([...IMPLEMENTING, 'doubt q1']);

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.doesNotMatch(result.stderr, /needs-decision/);
	});

	test('should count a counter line written earlier in the same call when end=early follows it', () => {
		const root = project(IMPLEMENTING);

		const result = run(root, 'verificationFailures=2', 'end=early');

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root).slice(-2), ['verificationFailures 2', 'end early']);
	});
});

describe('conventions+=', () => {
	const conventionLines = (root) => linesOf(root).filter((line) => line.startsWith('conventions'));

	test('should append one line with only the new paths when there is no earlier conventions line', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'conventions+=docs/a.md,.agents/skills/x/');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(linesOf(root), ['issue FRE-58', 'conventions docs/a.md,.agents/skills/x/']);
	});

	test('should append the last earlier paths plus the new ones and keep the earlier lines when there are conventions lines', () => {
		const earlier = ['issue FRE-58', 'conventions docs/old.md', 'conventions docs/a.md,docs/b.md'];
		const root = project(earlier);

		const result = run(root, 'conventions+=docs/c.md');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(linesOf(root), [...earlier, 'conventions docs/a.md,docs/b.md,docs/c.md']);
	});

	test('should write each path once when a path repeats within the value or against the earlier line', () => {
		const root = project(['conventions docs/a.md']);

		const result = run(root, 'conventions+=docs/b.md,docs/a.md,docs/b.md');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(conventionLines(root), ['conventions docs/a.md', 'conventions docs/a.md,docs/b.md']);
	});

	for (const [name, value, reason] of [
		['the value is empty', '', /needs? .*path|empty/i],
		['the list starts with an empty path', ',docs/a.md', /needs? .*path|empty/i],
		['the list holds an empty path', 'docs/a.md,,docs/b.md', /needs? .*path|empty/i],
		['the list ends with an empty path', 'docs/a.md,', /needs? .*path|empty/i],
		['the value has whitespace', 'docs/a.md, docs/b.md', /whitespace/i],
		['the value has a line break', 'docs/a.md\nend approved', /whitespace/i],
	]) {
		test(`should refuse and write nothing when ${name}`, () => {
			const root = project(['conventions docs/old.md']);

			const result = run(root, `conventions+=${value}`);

			assert.equal(result.code, 1);
			assert.doesNotMatch(result.stderr, /unknown op/);
			assert.match(result.stderr, reason);
			assert.deepEqual(linesOf(root), ['conventions docs/old.md']);
		});
	}

	test('should refuse conventions= as an unknown op when it has no plus', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'conventions=docs/a.md');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /unknown op/);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});
});

describe('refusals', () => {
	test('should exit 1 with a one-line reason and write nothing when the op is unknown', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'frobnicate');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /\S/);
		assert.equal(result.stderr.trimEnd().includes('\n'), false);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should exit 1 and write nothing when the phase is unknown', () => {
		for (const op of ['deploy:start', 'curate:start', 'plan:pause']) {
			const root = project(['issue FRE-58']);

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});

	test('should write none of the ops when one op of the call is refused', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'plan:start', 'implementerBatches+1', 'frobnicate');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should not refuse a phase that starts out of order when the op is valid', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'review:start', 'plan:end');

		assert.equal(result.code, 0);
	});

	test('should exit 1 when no op is given', () => {
		const root = project(['issue FRE-58']);

		assert.equal(run(root).code, 1);
	});
});

describe('check-end', () => {
	const IMPLEMENTING = ['issue FRE-58', `implement start ${STAMP}`];
	const ROUND_END = `round 1 first end ${STAMP}`;

	test('should exit 0 when the latest end line passes the end rule', () => {
		const cases = [
			[...IMPLEMENTING, ROUND_END, 'end approved'],
			[...IMPLEMENTING, ROUND_END, 'end early'],
			['issue FRE-58', 'end early'],
			[...IMPLEMENTING, 'verificationFailures 2', 'end early'],
		];
		for (const lines of cases) {
			const root = project(lines);

			assert.equal(run(root, 'check-end').code, 0, lines.join(' | '));
		}
	});

	test('should exit 2 with the reason when a review end line has no round end line', () => {
		for (const reason of ['approved', 'stalled', 'needs-decision']) {
			const root = project([...IMPLEMENTING, `end ${reason}`]);

			const result = run(root, 'check-end');

			assert.equal(result.code, 2, reason);
			assert.match(result.stderr, /\S/, reason);
		}
	});

	test('should exit 2 with the reason when end early follows implement start with no evidence', () => {
		const root = project([...IMPLEMENTING, 'verificationFailures 1', 'end early']);

		const result = run(root, 'check-end');

		assert.equal(result.code, 2);
		assert.match(result.stderr, /\S/);
	});

	test('should exit 2 when the latest end reason is unknown', () => {
		const root = project([...IMPLEMENTING, ROUND_END, 'end done']);

		assert.equal(run(root, 'check-end').code, 2);
	});

	test('should judge the latest end line when an earlier one failed the rule', () => {
		const root = project([...IMPLEMENTING, 'end approved', ROUND_END, 'end approved']);

		assert.equal(run(root, 'check-end').code, 0);
	});

	test('should exit 2 when the latest end is approved and a Doubt is open, whichever line comes first', () => {
		const cases = [
			[...IMPLEMENTING, ROUND_END, 'doubt q1', 'end approved'],
			[...IMPLEMENTING, ROUND_END, 'end approved', 'doubt q1'],
		];
		for (const lines of cases) {
			const root = project(lines);

			const result = run(root, 'check-end');

			assert.equal(result.code, 2, lines.join(' | '));
			assert.match(result.stderr, /needs-decision/, lines.join(' | '));
		}
	});

	test('should exit 0 when the latest end is needs-decision with an open Doubt or approved with every Doubt closed', () => {
		const cases = [
			[...IMPLEMENTING, ROUND_END, 'doubt q1', 'end needs-decision'],
			[...IMPLEMENTING, ROUND_END, 'doubt q1', 'close q1 answered', 'end approved'],
		];
		for (const lines of cases) {
			const root = project(lines);

			assert.equal(run(root, 'check-end').code, 0, lines.join(' | '));
		}
	});

	test('should write nothing when check-end runs', () => {
		const lines = [...IMPLEMENTING, 'end approved'];
		const root = project(lines);

		run(root, 'check-end');

		assert.deepEqual(linesOf(root), lines);
	});
});

function gitProject(branch, lines) {
	const root = project(lines);
	for (const args of [
		['init', '-q'],
		['commit', '-q', '--allow-empty', '-m', 'initial'],
		['checkout', '-q', '-b', branch],
	]) {
		const result = spawnSync('git', ['-c', 'user.name=tester', '-c', 'user.email=tester@example.test', '-c', 'commit.gpgsign=false', ...args], {
			cwd: root,
			encoding: 'utf8',
		});
		assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	}
	return root;
}

describe('init branch line', () => {
	test('should write the branch line after the identity lines and before plan start when init runs in a repository', () => {
		const root = gitProject('feature-x');

		run(root, 'init', ...IDENTITY_ARGS);

		assert.deepEqual(linesOf(root).slice(-3), ['harnessVersion abc1234', 'branch feature-x', `plan start ${STAMP}`]);
	});

	test('should write the branch line last when init runs in a repository with --resume', () => {
		const root = gitProject('feature-x');

		run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.deepEqual(linesOf(root).slice(-2), ['harnessVersion abc1234', 'branch feature-x']);
	});

	test('should write no branch line when init runs outside a repository', () => {
		const root = project();

		run(root, 'init', ...IDENTITY_ARGS);
		run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.ok(!linesOf(root).some((line) => line.startsWith('branch ')));
	});

	test('should print the metrics file path on stdout when init succeeds', () => {
		const root = gitProject('feature-x');

		const result = run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(result.code, 0);
		assert.equal(result.stdout.trim(), 'wrote .agent-runs/metrics_none.md');
	});
});

describe('check-run', () => {
	test('should exit 0 when the record belongs to the current branch', () => {
		const root = gitProject('feature-x', ['issue FRE-58', 'branch feature-x']);

		assert.equal(run(root, 'check-run').code, 0);
	});

	test('should exit 0 when the record has no branch line', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);

		assert.equal(run(root, 'check-run').code, 0);
	});

	test('should exit 2 with a reason naming the file when the record is missing', () => {
		const root = gitProject('feature-x');

		const result = run(root, 'check-run');

		assert.equal(result.code, 2);
		assert.match(result.stderr, /metrics_none\.md/);
	});

	test('should exit 2 with a reason naming the file when the record belongs to another branch', () => {
		const root = gitProject('feature-x', ['issue FRE-58', 'branch other-branch']);

		const result = run(root, 'check-run');

		assert.equal(result.code, 2);
		assert.match(result.stderr, /metrics_none\.md/);
	});

	test('should ignore the end lines when the record belongs to the current branch', () => {
		const root = gitProject('feature-x', ['issue FRE-58', 'branch feature-x', `implement start ${STAMP}`, 'end approved']);

		assert.equal(run(root, 'check-run').code, 0);
	});

	test('should write nothing when check-run runs', () => {
		const lines = ['issue FRE-58', 'branch other-branch'];
		const root = gitProject('feature-x', lines);

		run(root, 'check-run');

		assert.deepEqual(linesOf(root), lines);
	});
});

function gitOut(root, ...args) {
	const result = spawnSync('git', ['-c', 'user.name=tester', '-c', 'user.email=tester@example.test', '-c', 'commit.gpgsign=false', ...args], {
		cwd: root,
		encoding: 'utf8',
	});
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function commitEmpty(root, subject) {
	gitOut(root, 'commit', '-q', '--allow-empty', '-m', subject);
	return gitOut(root, 'rev-parse', 'HEAD');
}

const BATCH_PHASES = ['contract', 'contract-fix', 'red', 'red-fix', 'green', 'close', 'fix', 'fix-tests'];

describe('batch op', () => {
	test('should append the batch line with the HEAD sha when batch:red runs after a commit', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		const sha = commitEmpty(root, 'test(x): tests');

		const result = run(root, 'batch:red');

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(root), ['issue FRE-58', `batch red ${sha}`]);
	});

	test('should write one batch line with its phase and the new HEAD sha when each phase is recorded after its own commit', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		const expected = ['issue FRE-58'];

		for (const phase of BATCH_PHASES) {
			const sha = commitEmpty(root, `chore: ${phase}`);

			const result = run(root, `batch:${phase}`);

			assert.equal(result.code, 0, phase);
			expected.push(`batch ${phase} ${sha}`);
		}

		assert.deepEqual(linesOf(root), expected);
	});

	test('should read the sha from git and ignore the commit subject when the subject names another phase', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		const sha = commitEmpty(root, 'feat(x): change — green 1 (FRE-58)');

		run(root, 'batch:red');

		assert.deepEqual(linesOf(root), ['issue FRE-58', `batch red ${sha}`]);
	});

	test('should exit 1 and write nothing when the phase is unknown', () => {
		for (const op of ['batch:deploy', 'batch:green1', 'batch:', 'batch:RED', 'batch:plan']) {
			const root = gitProject('feature-x', ['issue FRE-58']);
			commitEmpty(root, 'test(x): tests');

			const result = run(root, op);

			assert.equal(result.code, 1, op);
			assert.match(result.stderr, /\S/, op);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], op);
		}
	});

	test('should exit 1 and write nothing when the sha of HEAD is already in a batch line', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		const sha = commitEmpty(root, 'test(x): tests');
		run(root, 'batch:red');

		const result = run(root, 'batch:red-fix');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /\S/);
		assert.deepEqual(linesOf(root), ['issue FRE-58', `batch red ${sha}`]);
	});

	test('should exit 1 and write nothing when two batch ops of one call read the same HEAD sha', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		commitEmpty(root, 'test(x): tests');

		const result = run(root, 'batch:red', 'batch:green');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should exit 1 and write nothing when the repository has no commit', () => {
		const root = project(['issue FRE-58']);
		gitOut(root, 'init', '-q');

		const result = run(root, 'batch:red');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /\S/);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should exit 1 and write nothing when the directory is not a repository', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'batch:red');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should write nothing of the call when a batch op follows a refused op', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		commitEmpty(root, 'test(x): tests');

		const result = run(root, 'batch:red', 'frobnicate');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});
});

function entryPath(root, id) {
	return join(root, '.agent-runs', `entry_${id}.md`);
}

function writeEntry(root, id) {
	writeFileSync(entryPath(root, id), `entry ${id}\n`);
}

function entry(root, kind, text = 'text\n') {
	return main(['entry', kind], { cwd: root, now: () => FIXED_NOW, input: text });
}

describe('entry', () => {
	const KINDS = [
		['decision', 'd1'],
		['followup', 'f1'],
		['doubt', 'q1'],
	];

	test('should write the entry file, append the kind line and print the id when the kind is a decision, a followup or a doubt', () => {
		for (const [kind, id] of KINDS) {
			const root = project(['issue FRE-58']);

			const result = entry(root, kind, `### ${kind}: services/a.ts > b\nsecond line\n`);

			assert.equal(result.code, 0, `${kind}: ${result.stderr}`);
			assert.equal(result.stdout.trim(), id, kind);
			assert.equal(readFileSync(entryPath(root, id), 'utf8'), `### ${kind}: services/a.ts > b\nsecond line\n`, kind);
			assert.deepEqual(linesOf(root), ['issue FRE-58', `${kind} ${id}`], kind);
		}
	});

	test('should take the number after the highest one when the entry files are ahead of the registered ids', () => {
		const root = project(['issue FRE-58', 'decision d2']);
		writeEntry(root, 'd4');

		const result = entry(root, 'decision');

		assert.equal(result.stdout.trim(), 'd5');
		assert.equal(readFileSync(entryPath(root, 'd4'), 'utf8'), 'entry d4\n');
	});

	test('should take the number after the highest one when the registered ids are ahead of the entry files', () => {
		const root = project(['issue FRE-58', 'followup f3', 'doubt q9']);
		writeEntry(root, 'f1');

		const result = entry(root, 'followup');

		assert.equal(result.stdout.trim(), 'f4');
		assert.equal(linesOf(root).at(-1), 'followup f4');
	});

	test('should refuse with exit 1 and write nothing when the kind is not one of the three', () => {
		const root = project(['issue FRE-58']);

		const result = entry(root, 'note');

		assert.equal(result.code, 1);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should refuse with exit 1 and write nothing when the text is empty or only whitespace', () => {
		for (const [kind, id] of KINDS) {
			for (const text of ['', ' \n\t\n']) {
				const root = project(['issue FRE-58']);

				const result = entry(root, kind, text);

				assert.equal(result.code, 1, `${kind} ${JSON.stringify(text)}`);
				assert.equal(result.stdout, '', kind);
				assert.equal(existsSync(entryPath(root, id)), false, kind);
				assert.deepEqual(linesOf(root), ['issue FRE-58'], kind);
			}
		}
	});

	test('should refuse the register op as unknown when its entry file exists', () => {
		for (const [kind, id] of KINDS) {
			const root = project(['issue FRE-58']);
			writeEntry(root, id);

			const result = run(root, `${kind}:${id}`);

			assert.equal(result.code, 1, kind);
			assert.match(result.stderr, /unknown op/, kind);
			assert.deepEqual(linesOf(root), ['issue FRE-58'], kind);
		}
	});
});

describe('entry close ops', () => {
	const IMPLEMENTING = ['issue FRE-58', `plan start ${STAMP}`, `implement start ${STAMP}`];
	const ROUND_END = `round 1 first end ${STAMP}`;

	test('should append the close line when a Doubt or Follow-up closes with an allowed reason', () => {
		const cases = [
			['close:q1:answered', ['doubt q1'], 'close q1 answered'],
			['close:q1:resolved', ['doubt q1'], 'close q1 resolved'],
			['close:f1:fixed', ['followup f1'], 'close f1 fixed'],
		];
		for (const [op, registered, line] of cases) {
			const root = project(['issue FRE-58', ...registered]);

			const result = run(root, op);

			assert.equal(result.code, 0, op);
			assert.equal(linesOf(root).at(-1), line, op);
		}
	});

	test('should refuse with exit 1 and write nothing when the close id is unknown', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'close:q9:answered');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /unknown id "q9" in op "close:q9:answered"/);
		assert.deepEqual(linesOf(root), ['issue FRE-58']);
	});

	test('should refuse with exit 1 and write nothing when the id is already closed', () => {
		const lines = ['issue FRE-58', 'doubt q1', 'close q1 answered'];
		const root = project(lines);

		const result = run(root, 'close:q1:resolved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /id "q1" in op "close:q1:resolved" is already closed/);
		assert.deepEqual(linesOf(root), lines);
	});

	test('should refuse with exit 1 and write nothing when the close reason is not allowed for the id', () => {
		const cases = [
			['close:q1:fixed', 'doubt q1'],
			['close:f1:answered', 'followup f1'],
			['close:f1:resolved', 'followup f1'],
			['close:q1:bogus', 'doubt q1'],
			['close:d1:answered', 'decision d1'],
			['close:d1:resolved', 'decision d1'],
			['close:d1:fixed', 'decision d1'],
		];
		for (const [op, registered] of cases) {
			const lines = ['issue FRE-58', registered];
			const root = project(lines);

			const result = run(root, op);

			const [, id, reason] = op.split(':');
			assert.equal(result.code, 1, op);
			assert.match(result.stderr, new RegExp(`reason "${reason}" in op "${op}" is not allowed for ${id}`), op);
			assert.deepEqual(linesOf(root), lines, op);
		}
	});

	test('should refuse end=approved with an open Doubt and accept it when the Doubt closes in the same call', () => {
		const lines = [...IMPLEMENTING, ROUND_END, 'doubt q1'];
		const refused = approvable(lines);
		const before = linesOf(refused);
		assert.equal(run(refused, 'end=approved').code, 1);
		assert.deepEqual(linesOf(refused), before);

		const accepted = approvable(lines);
		const result = run(accepted, 'close:q1:answered', 'end=approved');

		assert.equal(result.code, 0);
		assert.deepEqual(linesOf(accepted).slice(-2), ['close q1 answered', 'end approved']);
	});
});

describe('entry files and init', () => {
	test('should remove the entry files when a fresh init runs', () => {
		const root = project(['issue FRE-1']);
		writeEntry(root, 'd1');
		writeEntry(root, 'q1');
		writeFileSync(join(root, '.agent-runs', 'notes.md'), 'keep\n');

		run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(existsSync(entryPath(root, 'd1')), false);
		assert.equal(existsSync(entryPath(root, 'q1')), false);
		assert.equal(existsSync(join(root, '.agent-runs', 'notes.md')), false);
		assert.equal(readRun(root, 'done/FRE-1/notes.md'), 'keep\n');
	});

	test('should keep the entry files when init runs with --resume and allocate the id after them', () => {
		const root = project(['issue FRE-1']);
		writeEntry(root, 'q1');

		run(root, 'init', '--resume', ...IDENTITY_ARGS);
		const result = entry(root, 'doubt');

		assert.equal(existsSync(entryPath(root, 'q1')), true);
		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), 'doubt q2');
	});
});

describe('command line', () => {
	test('should append a stamped line and exit 0 when the script runs as a command in the project', () => {
		const root = project(['issue FRE-58']);

		const result = spawnSync(process.execPath, [SCRIPT, 'plan:start'], { cwd: root, encoding: 'utf8' });

		assert.equal(result.status, 0);
		assert.match(linesOf(root).at(-1).split(' ')[2], STAMPED);
	});

	test('should exit 1 with the reason on stderr when the command gets an unknown op', () => {
		const root = project(['issue FRE-58']);

		const result = spawnSync(process.execPath, [SCRIPT, 'frobnicate'], { cwd: root, encoding: 'utf8' });

		assert.equal(result.status, 1);
		assert.match(result.stderr, /frobnicate/);
		assert.doesNotMatch(result.stderr, /not implemented|at \S+ \(/);
	});

	test('should exit 2 when check-end runs as a command over a failing end line', () => {
		const root = project(['issue FRE-58', `implement start ${STAMP}`, 'end approved']);

		const result = spawnSync(process.execPath, [SCRIPT, 'check-end'], { cwd: root, encoding: 'utf8' });

		assert.equal(result.status, 2);
		assert.match(result.stderr, /\S/);
	});
});

const FLAG_DIR = realpathSync(mkdtempSync(join(tmpdir(), 'run-state-flag-')));
roots.push(FLAG_DIR);

function declareChecks(root) {
	mkdirSync(join(root, '.agent-factory'), { recursive: true });
	writeFileSync(
		join(root, '.agent-factory', 'binding.json'),
		JSON.stringify({
			environments: [{ id: 'core', paths: ['src/'], unit_projects: [], checks: ['exit <code>', 'test -e <flag>'] }],
			tests: { kinds: [{ id: 'k', run: 'echo final <what>', checks: ['echo kindcheck'] }] },
		}),
	);
}

function approvable(lines) {
	const root = gitProject('feature-x', lines);
	declareChecks(root);
	assert.equal(run(root, 'verify', 'gate', '--', 'exit', '0').code, 0);
	return root;
}

function verifyLines(root) {
	return linesOf(root).filter((line) => line.startsWith('verify '));
}

function treeOfLine(line) {
	return line.split(' ')[3];
}

function expectedTree(root) {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), 'run-state-index-')));
	roots.push(directory);
	const index = join(directory, 'index');
	const source = join(root, '.git', 'index');
	if (existsSync(source)) {
		const seconds = Number(statSync(source, { bigint: true }).mtimeMs / 1000n);
		copyFileSync(source, index);
		utimesSync(index, seconds, seconds);
	}
	const env = { ...process.env, GIT_INDEX_FILE: index };
	const added = spawnSync('git', ['add', '-A'], { cwd: root, env, encoding: 'utf8' });
	assert.equal(added.status, 0, added.stderr);
	const pruned = spawnSync('git', ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.agent-runs'], { cwd: root, env, encoding: 'utf8' });
	assert.equal(pruned.status, 0, pruned.stderr);
	const written = spawnSync('git', ['write-tree'], { cwd: root, env, encoding: 'utf8' });
	assert.equal(written.status, 0, written.stderr);
	return written.stdout.trim();
}

function verified(lines = ['issue FRE-58']) {
	const root = gitProject('feature-x', lines);
	declareChecks(root);
	return root;
}

describe('verify op', () => {
	test('should append a PASS line with the tree of the worktree and the command and exit 0 when a declared check passes', () => {
		const root = verified();

		const result = run(root, 'verify', 'gate', '--', 'exit', '0');

		assert.equal(result.code, 0);
		assert.deepEqual(verifyLines(root), [`verify gate PASS ${expectedTree(root)} exit 0`]);
	});

	for (const ignored of [true, false]) {
		test(`should record PASS with the tree of the worktree and exit 0 when .agent-runs/ is ${ignored ? '' : 'not '}ignored by the project`, () => {
			const root = verified();
			if (ignored) writeFileSync(join(root, '.gitignore'), '.agent-runs/\n');
			writeFileSync(join(root, 'untracked.txt'), 'content\n');

			const result = run(root, 'verify', 'gate', '--', 'exit', '0');

			assert.equal(result.code, 0, result.stderr);
			assert.deepEqual(verifyLines(root), [`verify gate PASS ${expectedTree(root)} exit 0`]);
		});
	}

	test('should record PASS without .agent-runs/ in the tree when a file of it changes while the tree is computed', () => {
		const root = verified();
		const changing = join(root, '.agent-runs', 'report.md');
		writeFileSync(changing, 'before\n');
		writeFileSync(join(root, 'untracked.txt'), 'content\n');
		const staged = gitOut(root, 'ls-files', '--stage');
		const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
		const shims = realpathSync(mkdtempSync(join(tmpdir(), 'run-state-git-')));
		roots.push(shims);
		writeFileSync(join(shims, 'git'), `#!/bin/sh\n'${realGit}' "$@" || exit $?\nif [ "$1" = add ]; then echo after > '${changing}'; fi\n`);
		chmodSync(join(shims, 'git'), 0o755);
		const { PATH } = process.env;
		process.env.PATH = `${shims}:${PATH}`;
		let result;

		try {
			result = run(root, 'verify', 'gate', '--', 'exit', '0');
		} finally {
			process.env.PATH = PATH;
		}

		assert.equal(result.code, 0, result.stderr);
		const tree = expectedTree(root);
		assert.deepEqual(verifyLines(root), [`verify gate PASS ${tree} exit 0`]);
		assert.equal(gitOut(root, 'ls-tree', '-r', '--name-only', tree, '--', '.agent-runs'), '');
		assert.equal(readFileSync(changing, 'utf8'), 'after\n');
		assert.equal(gitOut(root, 'ls-files', '--stage'), staged);
	});

	test('should append a FAIL line and exit with the code of the command when a declared check fails', () => {
		const root = verified();

		const result = run(root, 'verify', 'gate', '--', 'exit', '3');

		assert.equal(result.code, 3);
		assert.deepEqual(verifyLines(root), [`verify gate FAIL ${expectedTree(root)} exit 3`]);
	});

	test('should record the command given as one word the same as the command given as several words', () => {
		const root = verified();

		run(root, 'verify', 'gate', '--', 'exit 0');

		assert.deepEqual(verifyLines(root), [`verify gate PASS ${expectedTree(root)} exit 0`]);
	});

	test('should accept a kind check for gate and a kind run for final and record each kind word', () => {
		const root = verified();

		assert.equal(run(root, 'verify', 'gate', '--', 'echo', 'kindcheck').code, 0);
		assert.equal(run(root, 'verify', 'final', '--', 'echo', 'final', 'x').code, 0);

		const tree = expectedTree(root);
		assert.deepEqual(verifyLines(root), [`verify gate PASS ${tree} echo kindcheck`, `verify final PASS ${tree} echo final x`]);
	});

	test('should refuse with exit 1 and record nothing when the command matches no declared template for its kind', () => {
		const marker = join(FLAG_DIR, 'ran-undeclared');
		for (const args of [
			['gate', '--', 'true'],
			['gate', '--', 'touch', marker],
			['gate', '--', 'echo', 'final', 'x'],
			['final', '--', 'exit', '0'],
			['final', '--', 'echo', 'kindcheck'],
			['final', '--', 'true'],
		]) {
			const root = verified();

			const result = run(root, 'verify', ...args);

			assert.equal(result.code, 1, args.join(' '));
			assert.match(result.stderr, /\S/, args.join(' '));
			assert.deepEqual(verifyLines(root), [], args.join(' '));
		}
		assert.equal(existsSync(marker), false, 'an undeclared command is never run');
	});

	test('should accept a quoted file path holding brackets for a file placeholder and keep refusing an unquoted glob', () => {
		const root = gitProject('feature-x', ['issue FRE-58']);
		mkdirSync(join(root, '.agent-factory'), { recursive: true });
		writeFileSync(join(root, '.agent-factory', 'binding.json'), JSON.stringify({ tests: { kinds: [{ id: 'k', run: 'echo <file>…', checks: [] }] } }));

		const quoted = run(root, 'verify', 'final', '--', 'echo', 'apps/web/app/[id]/a.evidence.test.ts');
		const parenthesised = run(root, 'verify', 'final', '--', 'echo', 'apps/web/app/(group)/a.evidence.test.ts');

		assert.equal(quoted.code, 0, quoted.stderr);
		assert.equal(parenthesised.code, 0, parenthesised.stderr);
		assert.equal(verifyLines(root).length, 2);
		const glob = run(root, 'verify', 'final', '--', 'echo apps/web/*.ts');
		assert.equal(glob.code, 1, 'an unquoted glob stays refused');
	});

	test('should change the tree when a tracked file is edited and when an untracked file is added', () => {
		const root = verified();
		writeFileSync(join(root, 'tracked.txt'), 'one\n');
		gitOut(root, 'add', 'tracked.txt');
		gitOut(root, 'commit', '-q', '-m', 'add tracked');

		run(root, 'verify', 'gate', '--', 'exit', '0');
		run(root, 'verify', 'gate', '--', 'exit', '0');
		writeFileSync(join(root, 'tracked.txt'), 'two\n');
		run(root, 'verify', 'gate', '--', 'exit', '0');
		writeFileSync(join(root, 'untracked.txt'), 'new\n');
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const [first, again, edited, added] = verifyLines(root).map(treeOfLine);
		assert.equal(first, again, 'an unchanged worktree keeps its tree');
		assert.notEqual(edited, first, 'an edit changes the tree');
		assert.notEqual(added, edited, 'an untracked file changes the tree');
		assert.equal(added, expectedTree(root));
	});

	test('should change the tree when an edit keeps the size and the timestamp of the file', () => {
		const root = verified();
		const tracked = join(root, 'tracked.txt');
		const past = Date.UTC(2020, 0, 1) / 1000;
		gitOut(root, 'config', 'core.trustctime', 'false');
		writeFileSync(tracked, 'one\n');
		utimesSync(tracked, past, past);
		gitOut(root, 'add', 'tracked.txt');
		utimesSync(join(root, '.git', 'index'), past + 0.9996, past + 0.9996);

		run(root, 'verify', 'gate', '--', 'exit', '0');
		writeFileSync(tracked, 'two\n');
		utimesSync(tracked, past, past);
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const [first, edited] = verifyLines(root).map(treeOfLine);
		assert.notEqual(edited, first, 'an edit changes the tree');
		assert.equal(edited, expectedTree(root));
	});

	test('should keep the tree when a file is written under .agent-runs/', () => {
		const root = verified();

		run(root, 'verify', 'gate', '--', 'exit', '0');
		writeFileSync(join(root, '.agent-runs', 'report.md'), 'x\n');
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const [first, second] = verifyLines(root).map(treeOfLine);
		assert.equal(first, second);
		assert.ok(first, 'a tree was recorded');
	});

	test('should not change the index of the repository when it computes the tree of an untracked file', () => {
		const root = verified();
		writeFileSync(join(root, 'untracked.txt'), 'new\n');

		run(root, 'verify', 'gate', '--', 'exit', '0');

		assert.equal(verifyLines(root).length, 1);
		assert.equal(gitOut(root, 'status', '--porcelain', '--', 'untracked.txt'), '?? untracked.txt');
	});

	test('should run the command and exit with its code and record nothing when there is no metrics file', () => {
		const root = gitProject('feature-x');
		declareChecks(root);

		assert.equal(run(root, 'verify', 'gate', '--', 'exit', '3').code, 3);
		assert.equal(run(root, 'verify', 'gate', '--', 'exit', '0').code, 0);
		assert.equal(existsSync(metricsPath(root)), false);
	});

	test('should run the command through bash and record FAIL then PASS as its outcome changes', () => {
		const root = verified();
		const flag = join(FLAG_DIR, 'present');

		assert.equal(run(root, 'verify', 'gate', '--', 'test', '-e', flag).code, 1);
		writeFileSync(flag, '');
		assert.equal(run(root, 'verify', 'gate', '--', 'test', '-e', flag).code, 0);

		assert.deepEqual(
			verifyLines(root).map((line) => line.split(' ')[2]),
			['FAIL', 'PASS'],
		);
		rmSync(flag, { force: true });
	});

	test('Repro F4 should accept a kind run with an optional group and a quoted placeholder and record it', () => {
		const root = verified();
		writeFileSync(
			join(root, '.agent-factory', 'binding.json'),
			JSON.stringify({
				environments: [],
				tests: { kinds: [{ id: 'k', run: "echo e2e [--retries=0] <file>… [-g '<title>']", checks: [] }] },
			}),
		);

		const result = run(root, 'verify', 'final', '--', 'echo', 'e2e', '--retries=0', 'apps/web/e2e/a.evidence.test.ts');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(verifyLines(root), [`verify final PASS ${expectedTree(root)} echo e2e --retries=0 apps/web/e2e/a.evidence.test.ts`]);
	});

	test('Repro F1 should accept the harness row checks of the binding, the composite one included, for gate', () => {
		const root = verified();
		writeFileSync(
			join(root, '.agent-factory', 'binding.json'),
			JSON.stringify({ environments: [], harness_checks: ['echo one && echo two', 'echo lint harness scripts'], tests: { kinds: [] } }),
		);

		assert.equal(run(root, 'verify', 'gate', '--', 'echo one && echo two').code, 0);
		assert.equal(run(root, 'verify', 'gate', '--', 'echo', 'lint', 'harness', 'scripts').code, 0);
		assert.equal(run(root, 'verify', 'gate', '--', 'echo', 'other').code, 1);
		assert.equal(verifyLines(root).length, 2);
	});

	test('should exit with the code of the command when the script runs as a command', () => {
		const root = verified();

		const result = spawnSync(process.execPath, [SCRIPT, 'verify', 'gate', '--', 'exit', '3'], { cwd: root, encoding: 'utf8' });

		assert.equal(result.status, 3);
		assert.equal(verifyLines(root).length, 1);
	});
});

describe('verify-accept op', () => {
	function acceptProject() {
		const root = gitProject('feature-x');
		declareChecks(root);
		writeFileSync(join(root, '.gitignore'), 'ignored.log\n');
		writeFileSync(join(root, 'foreign.txt'), 'foreign\n');
		gitOut(root, 'add', '.gitignore', 'foreign.txt');
		gitOut(root, 'commit', '-q', '-m', 'base');
		const base = gitOut(root, 'rev-parse', 'HEAD');
		writeFileSync(metricsPath(root), `issue FRE-58\nharnessVersion ${base}\n`);
		writeFileSync(join(root, 'block.txt'), 'block\n');
		gitOut(root, 'add', 'block.txt');
		gitOut(root, 'commit', '-q', '-m', 'block');
		writeFileSync(join(root, 'untracked.txt'), 'untracked\n');
		return root;
	}

	test('should append the accept line with the tree, the command and the file when the file is foreign to the block', () => {
		const root = acceptProject();

		const result = run(root, 'verify-accept', 'exit 3', 'foreign.txt');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), `verify accept ${expectedTree(root)} exit 3 foreign.txt`);
	});

	test('should accept an ignored file because it is not a file of the block', () => {
		const root = acceptProject();
		writeFileSync(join(root, 'ignored.log'), 'log\n');

		const result = run(root, 'verify-accept', 'exit 3', 'ignored.log');

		assert.equal(result.code, 0);
		assert.equal(linesOf(root).at(-1), `verify accept ${expectedTree(root)} exit 3 ignored.log`);
	});

	test('should refuse with exit 1 and write nothing when the file changed since the harness version, committed, edited or untracked', () => {
		const root = acceptProject();
		writeFileSync(join(root, 'foreign.txt'), 'edited\n');
		const lines = linesOf(root);

		for (const file of ['block.txt', 'untracked.txt', 'foreign.txt']) {
			const result = run(root, 'verify-accept', 'exit 3', file);

			assert.equal(result.code, 1, file);
			assert.match(result.stderr, /\S/, file);
			assert.deepEqual(linesOf(root), lines, file);
		}
	});

	test('Repro F3 should refuse a file of the block given as an absolute path or from a subdirectory and a path outside the repository', () => {
		const root = acceptProject();
		const lines = linesOf(root);

		for (const file of [
			join(root, 'block.txt'),
			join(root, 'untracked.txt'),
			join(root, 'sub', '..', 'block.txt'),
			'/etc/hostname',
			'../outside.txt',
		]) {
			const result = run(root, 'verify-accept', 'exit 3', file);

			assert.equal(result.code, 1, file);
			assert.deepEqual(linesOf(root), lines, file);
		}
	});

	test('Repro F3 should accept a foreign file given as an absolute path', () => {
		const root = acceptProject();

		const result = run(root, 'verify-accept', 'exit 3', join(root, 'foreign.txt'));

		assert.equal(result.code, 0, result.stderr);
	});

	test('Repro F1 should say the file is outside the repository when the harness version names no commit', () => {
		const root = acceptProject();
		writeFileSync(metricsPath(root), 'issue FRE-58\nharnessVersion 0000000\n');
		const lines = linesOf(root);

		const result = run(root, 'verify-accept', 'exit 3', '../outside.txt');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /\.\.\/outside\.txt is outside the repository/);
		assert.deepEqual(linesOf(root), lines);
	});

	test('should refuse with exit 1 naming init when there is no metrics file', () => {
		const root = gitProject('feature-x');
		declareChecks(root);
		writeFileSync(join(root, 'foreign.txt'), 'foreign\n');

		const result = run(root, 'verify-accept', 'exit 3', 'foreign.txt');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /init/);
		assert.equal(existsSync(metricsPath(root)), false);
	});
});

describe('end=approved verification', () => {
	const RECORD = ['issue FRE-58', `plan start ${STAMP}`, `implement start ${STAMP}`, `round 1 first end ${STAMP}`];

	test('should refuse with exit 1 naming the missing gate verification and write nothing when no verify gate line exists', () => {
		const root = verified(RECORD);

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /no gate verification ran on the current code/);
		assert.equal(result.stderr.trimEnd().includes('\n'), false);
		assert.deepEqual(linesOf(root), RECORD);
	});

	test('should append end approved when every command with a gate line has a PASS on the current tree', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '0');
		run(root, 'verify', 'gate', '--', 'echo', 'kindcheck');

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 2);
		assert.equal(result.code, 0, result.stderr);
		assert.equal(linesOf(root).at(-1), 'end approved');
	});

	test('should refuse naming the red command when its latest gate line is FAIL', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '0');
		run(root, 'verify', 'gate', '--', 'exit', '3');
		const lines = linesOf(root);

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 2);
		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
		assert.deepEqual(linesOf(root), lines);
	});

	test('should refuse when the only gate lines belong to an earlier tree', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '0');
		writeFileSync(join(root, 'edit.txt'), 'edited after verification\n');

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 1);
		assert.equal(result.code, 1);
		assert.match(result.stderr, /no gate verification ran on the current code/);
	});

	test('should count only the gate lines of the current tree when an earlier tree had a red command', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '3');
		writeFileSync(join(root, 'fix.txt'), 'fix\n');
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 2);
		assert.equal(result.code, 0, result.stderr);
	});

	test('should accept when a flaky command fails then passes on the same tree', () => {
		const root = verified(RECORD);
		const flag = join(FLAG_DIR, 'flaky');
		rmSync(flag, { force: true });
		run(root, 'verify', 'gate', '--', 'test', '-e', flag);
		writeFileSync(flag, '');
		run(root, 'verify', 'gate', '--', 'test', '-e', flag);

		const result = run(root, 'end=approved');

		assert.deepEqual(
			verifyLines(root).map((line) => line.split(' ')[2]),
			['FAIL', 'PASS'],
		);
		assert.equal(result.code, 0, result.stderr);
		rmSync(flag, { force: true });
	});

	test('should refuse when the latest line of a command is a FAIL after an earlier PASS on the same tree', () => {
		const root = verified(RECORD);
		const flag = join(FLAG_DIR, 'regressing');
		writeFileSync(flag, '');
		run(root, 'verify', 'gate', '--', 'test', '-e', flag);
		rmSync(flag, { force: true });
		run(root, 'verify', 'gate', '--', 'test', '-e', flag);

		const result = run(root, 'end=approved');

		assert.deepEqual(
			verifyLines(root).map((line) => line.split(' ')[2]),
			['PASS', 'FAIL'],
		);
		assert.equal(result.code, 1);
	});

	test('should never count a final line', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'final', '--', 'echo', 'final', 'x');

		const onlyFinal = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 1);
		assert.equal(onlyFinal.code, 1);
		assert.match(onlyFinal.stderr, /no gate verification ran on the current code/);
	});

	test('should refuse when a final line passes while the gate line of another command is red', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '3');
		run(root, 'verify', 'final', '--', 'echo', 'final', 'x');

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 2);
		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
	});

	test('should refuse when one command with a gate line is red while another passes', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'echo', 'kindcheck');
		run(root, 'verify', 'gate', '--', 'exit', '3');

		const result = run(root, 'end=approved');

		assert.equal(verifyLines(root).length, 2);
		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
	});

	function acceptable() {
		const root = verified(RECORD);
		writeFileSync(join(root, 'foreign.txt'), 'foreign\n');
		gitOut(root, 'add', 'foreign.txt');
		gitOut(root, 'commit', '-q', '-m', 'base');
		const base = gitOut(root, 'rev-parse', 'HEAD');
		appendLine(root, `harnessVersion ${base}`);
		return root;
	}

	function appendLine(root, line) {
		writeFileSync(metricsPath(root), `${readFileSync(metricsPath(root), 'utf8')}${line}\n`);
	}

	test('should accept when a FAIL is followed by a verify accept line of the same command on the same tree', () => {
		const root = acceptable();
		run(root, 'verify', 'gate', '--', 'exit', '3');
		const accepted = run(root, 'verify-accept', 'exit 3', 'foreign.txt');

		const result = run(root, 'end=approved');

		assert.equal(accepted.code, 0, accepted.stderr);
		assert.ok(
			linesOf(root).some((line) => line.startsWith('verify accept ')),
			'accept line written',
		);
		assert.equal(result.code, 0, result.stderr);
		assert.equal(linesOf(root).at(-1), 'end approved');
	});

	test('should refuse when the verify accept line belongs to another tree than the current one', () => {
		const root = acceptable();
		run(root, 'verify', 'gate', '--', 'exit', '3');
		run(root, 'verify-accept', 'exit 3', 'foreign.txt');
		writeFileSync(join(root, 'edit.txt'), 'edit\n');
		run(root, 'verify', 'gate', '--', 'exit', '3');

		const result = run(root, 'end=approved');

		assert.ok(linesOf(root).some((line) => line.startsWith('verify accept ')));
		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
	});

	test('should refuse when the verify accept line comes before the FAIL it would cover', () => {
		const root = acceptable();
		run(root, 'verify', 'gate', '--', 'exit', '0');
		run(root, 'verify-accept', 'exit 3', 'foreign.txt');
		run(root, 'verify', 'gate', '--', 'exit', '3');

		const result = run(root, 'end=approved');

		assert.ok(linesOf(root).some((line) => line.startsWith('verify accept ')));
		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
	});

	test('should leave end=stalled, end=needs-decision and end=early without a gate line as they are', () => {
		for (const reason of ['stalled', 'needs-decision', 'early']) {
			const root = verified(RECORD);

			const result = run(root, `end=${reason}`);

			assert.equal(result.code, 0, `${reason}: ${result.stderr}`);
			assert.equal(linesOf(root).at(-1), `end ${reason}`);
		}
	});

	test('should keep check-end as it is when the latest end is approved and no gate line exists', () => {
		const root = verified([...RECORD, 'end approved']);

		assert.equal(run(root, 'check-end').code, 0);
	});
});

describe('reply op', () => {
	const REPORT = '.agent-runs/dev_none_cycle.md';
	const RECORD_FILE = '.agent-runs/review_pr-1_r1_launches.md';

	function replying(report = 'Status: in progress\n\nbody\n') {
		const root = project(['issue FRE-1']);
		writeFileSync(join(root, REPORT), report);
		writeFileSync(join(root, RECORD_FILE), 'launch x 1\n');
		return root;
	}

	const textOf = (root, path) => readFileSync(join(root, path), 'utf8');

	test('should refuse naming the valid words when the word is not one of them', () => {
		const root = replying();

		const result = run(root, 'reply', REPORT, 'FAIL', '--record', RECORD_FILE);

		assert.equal(result.code, 1);
		assert.match(result.stderr, /done\|blocked\|intent\|APPROVED\|CHANGES_REQUESTED/);
		assert.equal(textOf(root, REPORT), 'Status: in progress\n\nbody\n');
		assert.equal(textOf(root, RECORD_FILE), 'launch x 1\n');
	});

	const badPaths = [
		['missing', '.agent-runs/none.md'],
		['outside .agent-runs/', 'report.md'],
		['escaping .agent-runs/', '.agent-runs/../report.md'],
		['no .md file', '.agent-runs/report.txt'],
	];
	for (const [name, path] of badPaths) {
		const arrange = (root) => {
			writeFileSync(join(root, 'report.md'), 'body\n');
			writeFileSync(join(root, '.agent-runs', 'report.txt'), 'body\n');
		};

		test(`should refuse when the report path is ${name}`, () => {
			const root = replying();
			arrange(root);

			const result = run(root, 'reply', path, 'done');

			assert.equal(result.code, 1);
			assert.match(result.stderr, /report/);
			assert.equal(textOf(root, 'report.md'), 'body\n');
		});

		test(`should refuse and write nothing when the --record path is ${name}`, () => {
			const root = replying();
			arrange(root);

			const result = run(root, 'reply', REPORT, 'done', '--record', path);

			assert.equal(result.code, 1);
			assert.match(result.stderr, /record/);
			assert.equal(textOf(root, REPORT), 'Status: in progress\n\nbody\n');
		});
	}

	test('should replace the status line of the report and append the reply to the record file', () => {
		const root = replying();

		const result = run(root, 'reply', REPORT, 'done', '--record', RECORD_FILE);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(textOf(root, REPORT), 'Status: done\n\nbody\n');
		assert.equal(textOf(root, RECORD_FILE), `launch x 1\nreply ${REPORT} done\n`);
	});

	test('should record the report path relative to the repository when the agent gives absolute paths', () => {
		const root = replying();

		const result = run(root, 'reply', join(root, REPORT), 'blocked', '--record', join(root, RECORD_FILE));

		assert.equal(result.code, 0, result.stderr);
		assert.equal(textOf(root, RECORD_FILE), `launch x 1\nreply ${REPORT} blocked\n`);
	});

	test('should insert the status line at the top and keep the old first line when the report has none', () => {
		const root = replying('## Report\nbody\n');

		const result = run(root, 'reply', REPORT, 'intent');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(textOf(root, REPORT), 'Status: intent\n## Report\nbody\n');
	});

	test('should write no record when --record is not given', () => {
		const root = replying();

		const result = run(root, 'reply', REPORT, 'APPROVED');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(textOf(root, REPORT), 'Status: APPROVED\n\nbody\n');
		assert.deepEqual(linesOf(root), ['issue FRE-1']);
		assert.equal(textOf(root, RECORD_FILE), 'launch x 1\n');
	});
});

const REPORT = '.agent-runs/dev.md';
const RECORD = '.agent-runs/record.md';

function launched(recordLines) {
	const root = project();
	writeFileSync(join(root, REPORT), 'Status: done\n');
	writeFileSync(join(root, RECORD), `${recordLines.join('\n')}\n`);
	writeFileSync(
		join(root, '.agent-runs', 'launch_cycle.md'),
		`cycle\nReply: node .agent-factory/bin/run-state.mjs reply ${REPORT} <word> --record ${RECORD}\n`,
	);
	return root;
}

describe('check-reply', () => {
	test('should pass when no launch file names the report', () => {
		const root = project();
		writeFileSync(join(root, REPORT), 'Status: done\n');

		const result = run(root, 'check-reply', REPORT, 'done');

		assert.equal(result.code, 0, result.stderr);
	});

	test('should pass when the record holds the reply after the last launch line', () => {
		const root = launched(['launch cycle 1', 'launch cycle 2', `reply ${REPORT} done`]);

		for (const path of [REPORT, join(root, REPORT)]) {
			const result = run(root, 'check-reply', path, 'done');

			assert.equal(result.code, 0, `${path}: ${result.stderr}`);
		}
	});

	test('should refuse with exit 2 when the record lacks the reply after the last launch line', () => {
		const cases = [
			['no reply', ['launch cycle 1']],
			['reply of an earlier launch', ['launch cycle 1', `reply ${REPORT} done`, 'launch cycle 2']],
			['another word', ['launch cycle 1', `reply ${REPORT} blocked`]],
		];
		for (const [label, lines] of cases) {
			const root = launched(lines);

			for (const path of [REPORT, join(root, REPORT)]) {
				const result = run(root, 'check-reply', path, 'done');

				assert.equal(result.code, 2, `${label}: ${path}`);
				assert.match(result.stderr, /reply/, label);
			}
		}
	});
});

describe('end early after a failed sub-agent', () => {
	const IMPLEMENTING = ['issue FRE-58', `plan start ${STAMP}`, `implement start ${STAMP}`];

	test('should append the failed line when the failed op names a launch', () => {
		const root = project(['issue FRE-58']);

		const result = run(root, 'failed:cycle_web-r2');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(linesOf(root).at(-1), 'failed cycle_web-r2');
	});

	test('should accept end=early and check it when the record has a failed line', () => {
		const root = project([...IMPLEMENTING, 'failed cycle']);

		const written = run(root, 'end=early');
		const checked = run(root, 'check-end');

		assert.equal(written.code, 0, written.stderr);
		assert.equal(checked.code, 0, checked.stderr);
	});

	test('should still refuse end=stalled when the record has a failed line and no round', () => {
		const root = project([...IMPLEMENTING, 'failed cycle']);

		const result = run(root, 'end=stalled');

		assert.equal(result.code, 1);
	});
});

describe('a start from a subfolder', () => {
	function repositoryWithSubfolder() {
		const root = gitProject('feature-x', ['issue FRE-58']);
		const subfolder = join(root, 'apps', 'api');
		mkdirSync(subfolder, { recursive: true });
		return { root, subfolder };
	}

	test('should append to the record at the repository root when an op runs from a subfolder', () => {
		const { root, subfolder } = repositoryWithSubfolder();

		const result = spawnSync(process.execPath, [SCRIPT, 'plan:start'], { cwd: subfolder, encoding: 'utf8' });

		assert.equal(result.status, 0, result.stderr);
		assert.match(linesOf(root).at(-1), /^plan start /);
		assert.equal(existsSync(join(subfolder, '.agent-runs')), false);
	});

	test('should write the entry at the repository root when the text comes on stdin from a subfolder', () => {
		const { root, subfolder } = repositoryWithSubfolder();

		const result = spawnSync(process.execPath, [SCRIPT, 'entry', 'decision'], { cwd: subfolder, input: 'from stdin\n', encoding: 'utf8' });

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout.trim(), 'd1');
		assert.equal(readFileSync(entryPath(root, 'd1'), 'utf8'), 'from stdin\n');
		assert.equal(existsSync(join(subfolder, '.agent-runs')), false);
	});
});

function writeRun(root, path, text) {
	mkdirSync(dirname(join(root, '.agent-runs', path)), { recursive: true });
	writeFileSync(join(root, '.agent-runs', path), text);
}

function readRun(root, path) {
	const file = join(root, '.agent-runs', path);
	return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

function runFiles(root) {
	const directory = join(root, '.agent-runs');
	const entries = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((item) => item.isFile());
	const paths = entries.map((item) => relative(directory, join(item.parentPath, item.name))).sort();
	return Object.fromEntries(paths.map((path) => [path, readFileSync(join(directory, path), 'utf8')]));
}

const topOfRuns = (root) => readdirSync(join(root, '.agent-runs')).sort();

const UNSAFE_IDS = ['../x', 'a/b', 'a\\b', '.', '..', ''];

describe('the base and epic of a run', () => {
	test('should write the base and epic lines when init gets base=<branch> and epic=<id>', () => {
		const root = project();

		const result = run(root, 'init', ...IDENTITY_ARGS, 'base=lower', 'epic=FRE-100');

		assert.equal(result.code, 0, result.stderr);
		assert.ok(linesOf(root).includes('base lower'), linesOf(root).join('\n'));
		assert.ok(linesOf(root).includes('epic FRE-100'), linesOf(root).join('\n'));
	});

	test('should append a base line each time the base op runs', () => {
		const root = project(['issue FRE-58']);

		const first = run(root, 'base=lower');
		const second = run(root, 'base=main');

		assert.equal(first.code, 0, first.stderr);
		assert.equal(second.code, 0, second.stderr);
		assert.deepEqual(linesOf(root), ['issue FRE-58', 'base lower', 'base main']);
	});

	for (const [name, value] of [
		['empty', ''],
		['with a space', 'a b'],
		['with a newline', 'a\nb'],
	]) {
		test(`should refuse a base or epic value ${name} and write nothing`, () => {
			for (const argv of [[`base=${value}`], ['init', ...IDENTITY_ARGS, `base=${value}`], ['init', ...IDENTITY_ARGS, `epic=${value}`]]) {
				const root = project(['issue FRE-1']);
				writeRun(root, 'notes.md', 'keep\n');
				const before = runFiles(root);

				const result = run(root, ...argv);

				assert.equal(result.code, 1, argv.join(' '));
				assert.doesNotMatch(result.stderr, /unknown/, argv.join(' '));
				assert.deepEqual(runFiles(root), before, argv.join(' '));
			}
		});
	}
});

describe('the archive of a fresh init', () => {
	function earlierRun(lines = ['issue FRE-1', 'plan start 2020-01-01T00:00:00Z']) {
		const root = project(lines);
		writeRun(root, 'notes.md', 'notes\n');
		writeRun(root, 'entry_d1.md', 'entry\n');
		writeRun(root, 'red-lock_core.md', 'a.test.mjs\n');
		writeRun(root, '.hidden', 'hidden\n');
		writeRun(root, 'design_none/index.md', 'index\n');
		writeRun(root, 'explorations/idea.md', 'idea\n');
		writeRun(root, 'done/FRE-0/kept.md', 'kept\n');
		return root;
	}

	test('should move every entry but explorations and done to the archive of the earlier issue when a fresh init runs', () => {
		const root = earlierRun();
		const record = readRun(root, 'metrics_none.md');

		const result = run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(topOfRuns(root), ['done', 'explorations', 'metrics_none.md', 'tokens.md']);
		assert.equal(readRun(root, 'done/FRE-1/metrics_none.md'), record);
		assert.equal(readRun(root, 'done/FRE-1/notes.md'), 'notes\n');
		assert.equal(readRun(root, 'done/FRE-1/entry_d1.md'), 'entry\n');
		assert.equal(readRun(root, 'done/FRE-1/red-lock_core.md'), 'a.test.mjs\n');
		assert.equal(readRun(root, 'done/FRE-1/.hidden'), 'hidden\n');
		assert.equal(readRun(root, 'done/FRE-1/design_none/index.md'), 'index\n');
		assert.equal(readRun(root, 'explorations/idea.md'), 'idea\n');
		assert.equal(readRun(root, 'done/FRE-0/kept.md'), 'kept\n');
		assert.equal(linesOf(root)[0], 'issue FRE-58');
	});

	test('should replace an older archive of the same issue when a fresh init runs', () => {
		const root = earlierRun();
		writeRun(root, 'done/FRE-1/old.md', 'old\n');

		run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(readRun(root, 'done/FRE-1/old.md'), undefined);
		assert.equal(readRun(root, 'done/FRE-1/notes.md'), 'notes\n');
	});

	test('should archive a record with no issue line as none', () => {
		const root = earlierRun(['plan start 2020-01-01T00:00:00Z']);

		const result = run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(readRun(root, 'done/none/notes.md'), 'notes\n');
	});

	test('should move nothing when there is no earlier record', () => {
		const root = project();
		writeRun(root, 'notes.md', 'notes\n');

		const result = run(root, 'init', ...IDENTITY_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(readRun(root, 'notes.md'), 'notes\n');
		assert.equal(existsSync(join(root, '.agent-runs', 'done')), false);
	});

	test('should move nothing when init gets --resume', () => {
		const root = earlierRun();

		const result = run(root, 'init', '--resume', ...IDENTITY_ARGS);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(readRun(root, 'notes.md'), 'notes\n');
		assert.equal(readRun(root, 'done/FRE-1/notes.md'), undefined);
	});

	for (const id of UNSAFE_IDS) {
		test(`should refuse and move nothing when the earlier record names the issue "${id}"`, () => {
			const root = earlierRun([`issue ${id}`]);
			const before = runFiles(root);

			const result = run(root, 'init', ...IDENTITY_ARGS);

			assert.equal(result.code, 1);
			assert.deepEqual(runFiles(root), before);
		});

		test(`should refuse and write nothing when init gets the issue "${id}"`, () => {
			const root = earlierRun();
			const before = runFiles(root);

			const result = run(root, 'init', `issue=${id}`);

			assert.equal(result.code, 1);
			assert.deepEqual(runFiles(root), before);
		});
	}

	test('should move and write nothing when init gets an unknown argument', () => {
		const root = earlierRun();
		const before = runFiles(root);

		const result = run(root, 'init', ...IDENTITY_ARGS, 'bogus=1');

		assert.equal(result.code, 1);
		assert.deepEqual(runFiles(root), before);
	});
});

describe('restore', () => {
	function archived(lines = ['issue FRE-2']) {
		const root = project(lines);
		writeRun(root, 'other.md', 'current\n');
		writeRun(root, 'explorations/idea.md', 'idea\n');
		writeRun(root, 'done/FRE-1/metrics_none.md', 'issue FRE-1\n');
		writeRun(root, 'done/FRE-1/notes.md', 'notes\n');
		writeRun(root, 'done/FRE-1/.hidden', 'hidden\n');
		return root;
	}

	test('should archive the current record and bring the files of the issue back', () => {
		const root = archived();

		const result = run(root, 'restore', 'FRE-1');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(runFiles(root), {
			'.hidden': 'hidden\n',
			'done/FRE-2/metrics_none.md': 'issue FRE-2\n',
			'done/FRE-2/other.md': 'current\n',
			'explorations/idea.md': 'idea\n',
			'metrics_none.md': 'issue FRE-1\n',
			'notes.md': 'notes\n',
		});
		assert.equal(existsSync(join(root, '.agent-runs', 'done', 'FRE-1')), false);
	});

	test('should bring the files of the issue back when there is no current record', () => {
		const root = project();
		writeRun(root, 'done/FRE-1/metrics_none.md', 'issue FRE-1\n');

		const result = run(root, 'restore', 'FRE-1');

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(linesOf(root), ['issue FRE-1']);
		assert.equal(existsSync(join(root, '.agent-runs', 'done', 'FRE-1')), false);
	});

	test('should archive a current record with no issue line as none', () => {
		const root = archived(['size M']);

		const result = run(root, 'restore', 'FRE-1');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(readRun(root, 'done/none/metrics_none.md'), 'size M\n');
	});

	test('should exit 1 and move nothing when the issue has no archive', () => {
		const root = archived();
		const before = runFiles(root);

		const result = run(root, 'restore', 'FRE-9');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /FRE-9/);
		assert.deepEqual(runFiles(root), before);
	});

	test('should exit 1 and move nothing when the current record already is that issue', () => {
		const root = archived(['issue FRE-1']);
		const before = runFiles(root);

		const result = run(root, 'restore', 'FRE-1');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /FRE-1/);
		assert.deepEqual(runFiles(root), before);
	});

	for (const id of UNSAFE_IDS) {
		test(`should exit 1 and move nothing when restore gets the issue "${id}"`, () => {
			const root = archived();
			const before = runFiles(root);

			const result = run(root, 'restore', id);

			assert.equal(result.code, 1);
			assert.deepEqual(runFiles(root), before);
		});

		test(`should exit 1 and move nothing when the current record names the issue "${id}"`, () => {
			const root = archived([`issue ${id}`]);
			const before = runFiles(root);

			const result = run(root, 'restore', 'FRE-1');

			assert.equal(result.code, 1);
			assert.deepEqual(runFiles(root), before);
		});
	}
});

const SHARED_TEST = 'packages/shared/src/a.test.ts';
const SHARED_SOURCE = 'packages/shared/src/b.ts';
const API_TEST = 'apps/api/src/c.test.ts';

function unitEnvironment(id, path, overrides = {}) {
	const { dir, run: suite, checks = [], runFile = 'echo <pkg> <file>' } = overrides;
	return {
		id,
		paths: [`${path}/`],
		checks: [...checks, ...(suite === undefined ? [] : [suite])],
		unit: { files: [`${path}/src/**/*.test.ts`], run_file: runFile, dir, run: dir === undefined ? undefined : suite },
	};
}

function sharedEnvironments({ dir = 'packages/shared', run: suite, runFile } = {}) {
	return [
		unitEnvironment('shared', 'packages/shared', { dir, run: suite, runFile, checks: ['echo shared <file>', 'true lint <file>'] }),
		unitEnvironment('backend', 'apps/api', { runFile, checks: ['echo backend <file>'] }),
	];
}

function unitProject(environments, files = [SHARED_TEST, SHARED_SOURCE, API_TEST]) {
	const root = gitProject('feature-x', ['issue FRE-58']);
	mkdirSync(join(root, '.agent-factory'), { recursive: true });
	writeFileSync(join(root, '.agent-factory', 'binding.json'), JSON.stringify({ environments, tests: { kinds: [] } }));
	for (const file of files) {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), 'export const value = 1;\n');
	}
	return root;
}

const gate = (root, ...command) => run(root, 'verify', 'gate', '--', ...command);

const recordedCommands = (root) => verifyLines(root).map((line) => line.split(' ').slice(4).join(' '));

function assertRecorded(root, result, command) {
	assert.equal(result.code, 0, result.stderr);
	assert.deepEqual(recordedCommands(root), [command]);
}

function assertNotRun(root, result) {
	assert.equal(result.code, 0, result.stderr);
	assert.match(result.stdout, /not run — no unit test file/);
	assert.deepEqual(verifyLines(root), []);
}

describe('verify gate with the dir of the unit tests', () => {
	test('should keep a file as given when it exists under dir', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', 'src/a.test.ts');

		assertRecorded(root, result, 'echo shared src/a.test.ts');
	});

	test('should run and record a root-relative file relative to dir when it lies under dir', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', SHARED_TEST);

		assertRecorded(root, result, 'echo shared src/a.test.ts');
	});

	test('should drop and print a file outside dir when another kept file is a unit test file', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', 'src/a.test.ts', API_TEST);

		assertRecorded(root, result, 'echo shared src/a.test.ts');
		assert.ok(result.stdout.includes(API_TEST), result.stdout);
	});

	test('should refuse the command and record nothing when a file exists nowhere', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', 'src/a.test.ts', 'src/missing.test.ts');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /src\/missing\.test\.ts/);
		assert.deepEqual(verifyLines(root), []);
	});

	test('should report not run and record nothing when no kept file is a unit test file', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', 'src/b.ts');

		assertNotRun(root, result);
	});

	test('should report not run when the check of one environment holds only files of another', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'echo', 'shared', API_TEST);

		assertNotRun(root, result);
	});

	test('should report the whole unit run as not run when no file on disk matches the unit globs', () => {
		const root = unitProject(sharedEnvironments({ run: 'echo suite-shared' }), [SHARED_SOURCE, API_TEST]);

		const result = gate(root, 'echo', 'suite-shared');

		assertNotRun(root, result);
	});

	test('should run the whole unit run when a file on disk matches the unit globs', () => {
		const root = unitProject(sharedEnvironments({ run: 'echo suite-shared' }));

		const result = gate(root, 'echo', 'suite-shared');

		assertRecorded(root, result, 'echo suite-shared');
	});

	test('should leave a check that is no unit run as it is', () => {
		const root = unitProject(sharedEnvironments());

		const result = gate(root, 'true', 'lint', API_TEST, 'missing.ts');

		assertRecorded(root, result, `true lint ${API_TEST} missing.ts`);
	});

	test('should rewrite no command and check no path when no dir is declared', () => {
		const root = unitProject([unitEnvironment('shared', 'packages/shared', { checks: ['echo shared <file>'] })]);

		const result = gate(root, 'echo', 'shared', 'src/missing.test.ts');

		assertRecorded(root, result, 'echo shared src/missing.test.ts');
	});

	test('should accept the unit run_file of an environment as a gate command and record it relative to dir', () => {
		const root = unitProject(sharedEnvironments({ runFile: 'echo unit <pkg> <file>' }));

		const result = gate(root, 'echo', 'unit', 'shared', SHARED_TEST);

		assertRecorded(root, result, 'echo unit shared src/a.test.ts');
	});
});

describe('verify gate with one command text in several environments', () => {
	const withDir = (id) => unitEnvironment(id, `packages/${id}`, { dir: `packages/${id}`, checks: ['echo both <file>'] });
	const environments = () => [withDir('one'), withDir('two'), unitEnvironment('backend', 'apps/api', { checks: ['echo both <file>'] })];
	const files = ['packages/one/src/only.test.ts', 'packages/one/src/same.test.ts', 'packages/two/src/same.test.ts', API_TEST];

	test('should run it in the one environment whose dir holds a unit test file', () => {
		const root = unitProject(environments(), files);

		const result = gate(root, 'echo', 'both', 'packages/one/src/only.test.ts');

		assertRecorded(root, result, 'echo both src/only.test.ts');
	});

	test('should run it as given when no dir holds a unit test file and an environment without dir declares it', () => {
		const root = unitProject(environments(), files);

		const result = gate(root, 'echo', 'both', API_TEST);

		assertRecorded(root, result, `echo both ${API_TEST}`);
	});

	test('should refuse it as ambiguous when more than one dir holds a unit test file', () => {
		const root = unitProject(environments(), files);

		const result = gate(root, 'echo', 'both', 'src/same.test.ts');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /ambiguous/i);
		assert.deepEqual(verifyLines(root), []);
	});
});

describe('verify-accept with the dir of the unit tests', () => {
	test('should clear the recorded command when the accepted command names the file from the root', () => {
		const environments = [
			unitEnvironment('shared', 'packages/shared', { dir: 'packages/shared', runFile: 'false <file>', checks: ['false <file>'] }),
		];
		const root = unitProject(environments);
		writeFileSync(join(root, 'foreign.txt'), 'foreign\n');
		gitOut(root, 'add', 'foreign.txt', 'packages');
		gitOut(root, 'commit', '-q', '-m', 'base');
		writeFileSync(
			metricsPath(root),
			`issue FRE-58\nimplement start ${STAMP}\nround 1 first end ${STAMP}\nharnessVersion ${gitOut(root, 'rev-parse', 'HEAD')}\n`,
		);
		assert.equal(gate(root, 'false', SHARED_TEST).code, 1);

		const accepted = run(root, 'verify-accept', `false ${SHARED_TEST}`, 'foreign.txt');
		const ended = run(root, 'end=approved');

		assert.equal(accepted.code, 0, accepted.stderr);
		assert.equal(linesOf(root).at(-2), `verify accept ${expectedTree(root)} false src/a.test.ts foreign.txt`);
		assert.equal(ended.code, 0, ended.stderr);
	});
});

describe('end=approved after an end run', () => {
	const RECORD = ['issue FRE-58', `plan start ${STAMP}`, `implement start ${STAMP}`, `round 1 first end ${STAMP}`];

	function withFailThenEndRun() {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '3');
		run(root, 'accept:end_run2');
		return root;
	}

	test('should approve when the only FAIL comes before the last end run and a passing run follows it', () => {
		const root = withFailThenEndRun();
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const result = run(root, 'end=approved');

		assert.equal(result.code, 0, result.stderr);
		assert.equal(linesOf(root).at(-1), 'end approved');
	});

	test('should refuse when a FAIL follows the last end run', () => {
		const root = withFailThenEndRun();
		run(root, 'verify', 'gate', '--', 'exit', '0');
		run(root, 'verify', 'gate', '--', 'exit', '5');

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 5/);
	});

	test('should count every gate line when there is no end run', () => {
		const root = verified(RECORD);
		run(root, 'verify', 'gate', '--', 'exit', '3');
		run(root, 'accept:end_stopped1');
		run(root, 'verify', 'gate', '--', 'exit', '0');

		const result = run(root, 'end=approved');

		assert.equal(result.code, 1);
		assert.match(result.stderr, /exit 3/);
	});
});
