import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bundleEntryPoints } from './bundle.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(SCRIPT_DIR, 'review-consolidate.ts');
const FIXTURE_ROOT = join(SCRIPT_DIR, '..', 'evals', 'fixture');
const CHANGE = 'c';
const PROGRESS = '.agent-runs';
const UNKNOWN_OR_USAGE = /unknown|usage/i;
const FENCE = '```';

const roots = [];
let counter = 0;

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function createEnv() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-consolidate-')));
	roots.push(root);
	mkdirSync(join(root, PROGRESS), { recursive: true });
	return root;
}

function writeProgress(root, name, content) {
	writeFileSync(join(root, PROGRESS, name), content);
}

function readProgress(root, name) {
	return readFileSync(join(root, PROGRESS, name), 'utf8');
}

function finding(overrides = {}) {
	counter += 1;
	return {
		severity: 'WARNING',
		category: 'Style',
		file: `src/unique${counter}.ts`,
		line: 10,
		claim: `subject${counter} misbehaves`,
		evidence: `evidence ${counter}`,
		rule: 'docs/conventions.md › Naming',
		repro: null,
		prior: null,
		reopens: null,
		...overrides,
	};
}

function fenced(info, payload) {
	return [`${FENCE}${info}`, JSON.stringify(payload, null, 2), FENCE].join('\n');
}

function report(findings, extra = '') {
	return ['Status: done', '', '## Review', '', fenced('json findings', findings), '', extra, ''].join('\n');
}

function reviewerName(round, env = 'backend') {
	return `review_${CHANGE}_r${round}_reviewer_${env}.md`;
}

function securityName(round) {
	return `review_${CHANGE}_r${round}_security.md`;
}

function resultName(round) {
	return `review_${CHANGE}_r${round}.md`;
}

function writeVerdicts(root, round, verdicts, status = 'done') {
	writeProgress(root, `review_${CHANGE}_r${round}_verify.md`, [`Status: ${status}`, '', fenced('json verdicts', verdicts), ''].join('\n'));
}

function run(root, args) {
	const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function roundArgs(command, round) {
	return [command, '--change', CHANGE, '--round', String(round)];
}

function blockOf(text, info) {
	const match = new RegExp(`${FENCE}${info}\\n([\\s\\S]*?)\\n${FENCE}`).exec(text);
	assert.notEqual(match, null, `no ${info} block in:\n${text}`);
	return JSON.parse(match[1]);
}

function roundFindings(root, round) {
	return blockOf(readProgress(root, resultName(round)), 'json findings');
}

function idOf(root, round, file) {
	const entry = roundFindings(root, round).find((candidate) => candidate.file === file);
	assert.notEqual(entry, undefined, `no finding on ${file} in round ${round}`);
	return entry.id;
}

function lines(stdout) {
	return stdout.trimEnd().split('\n');
}

function idNumber(id) {
	return Number(id.slice(1));
}

function sectionOf(text, heading) {
	const start = text.indexOf(`${heading}\n`);
	if (start === -1) return null;
	const end = text.indexOf('\n### ', start + heading.length);
	return end === -1 ? text.slice(start) : text.slice(start, end);
}

function succeed(result) {
	assert.equal(result.status, 0, `exit ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
	return result;
}

describe('check <report>', () => {
	const PATH = `${PROGRESS}/${reviewerName(1)}`;

	const validReports = [
		['no finding', []],
		[
			'every nullable field set',
			[finding({ severity: 'CRITICAL', rule: null, repro: 'call handle(null) and expect a 404', prior: 'F2' }), finding()],
		],
	];

	for (const [label, findings] of validReports) {
		test(`should print ok with the path and write no file when the report holds ${label}`, () => {
			const root = createEnv();
			writeProgress(root, reviewerName(1), report(findings));

			const result = run(root, ['check', PATH]);

			assert.deepEqual(
				{ status: result.status, stdout: result.stdout, stderr: result.stderr, files: readdirSync(join(root, PROGRESS)) },
				{ status: 0, stdout: `ok ${PATH}\n`, stderr: '', files: [reviewerName(1)] },
			);
		});
	}

	const invalidFields = [
		['severity', { severity: 'INFO' }],
		['severity', { severity: 'Deferred Note' }],
		['category', { category: '' }],
		['file', { file: undefined }],
		['line', { line: 0 }],
		['claim', { claim: ' ' }],
		['evidence', { evidence: '' }],
		['rule', { rule: 7 }],
		['repro', { repro: 3 }],
		['prior', { prior: 'X1' }],
		['reopens', { reopens: 'X1' }],
		['reopens', { reopens: undefined }],
		['reopens', { reopens: 4 }],
	];

	for (const [field, overrides] of invalidFields) {
		test(`should exit 1 naming entry 2 and its ${field} when that entry holds ${JSON.stringify(overrides)}`, () => {
			const root = createEnv();
			writeProgress(root, reviewerName(1), report([finding(), finding(overrides)]));

			const result = run(root, ['check', PATH]);

			assert.equal(result.status, 1, result.stdout);
			assert.equal(result.stdout, '');
			assert.match(result.stderr, new RegExp(`^review-consolidate: ${PATH}: json findings entry 2: ${field}: .+\\n$`));
		});
	}

	test('should exit 1 naming entry 2 and its reopens when that entry sets both prior and reopens', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding(), finding({ prior: 'F1', reopens: 'F2' })]));

		const result = run(root, ['check', PATH]);

		assert.equal(result.status, 1, result.stdout);
		assert.equal(result.stdout, '');
		assert.equal(result.stderr, `review-consolidate: ${PATH}: json findings entry 2: reopens: must be null when prior is set\n`);
	});

	const invalidBlocks = [
		['no json findings block', '## Review\n\nNo machine readable block.\n', /./],
		['a json findings block that is not valid JSON', '```json findings\n[{"severity":\n```\n', /./],
		['a json findings block that is not an array', `${fenced('json findings', finding())}\n`, /./],
		[
			'a json resolutions block',
			report([finding()], fenced('json resolutions', [{ id: 'F1', state: 'Resolved', evidence: 'x' }])),
			/json resolutions/,
		],
		['no file at all', null, /not found/],
	];

	for (const [label, content, detail] of invalidBlocks) {
		test(`should exit 1 naming the report when it holds ${label}`, () => {
			const root = createEnv();
			if (content !== null) writeProgress(root, reviewerName(1), content);

			const result = run(root, ['check', PATH]);

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes(PATH), `the error does not name ${PATH}: ${result.stderr}`);
			assert.match(result.stderr, detail);
		});
	}
});

describe('check --change --round', () => {
	test('should exit 1 and write no round result when no report of the round exists', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(2), report([finding()]));

		const result = run(root, roundArgs('check', 1));

		assert.deepEqual({ status: result.status, written: existsSync(join(root, PROGRESS, resultName(1))) }, { status: 1, written: false });
	});

	test('should exit 1 naming the invalid report when one report of the round is invalid', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1, 'backend'), report([finding()]));
		writeProgress(root, reviewerName(1, 'web'), report([finding({ severity: 'INFO' })]));

		const result = run(root, roundArgs('check', 1));

		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, new RegExp(`${reviewerName(1, 'web')}: json findings entry 1: severity: `));
	});

	test('should merge duplicate findings across reports and number the round 1 findings from F1 when the round has no prior result', () => {
		const root = createEnv();
		const duplicate = { severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', evidence: 'src/a.ts:10 reads user.id' };
		writeProgress(
			root,
			reviewerName(1),
			report([finding({ ...duplicate, line: 10, claim: 'a null user crashes the handler' }), finding({ file: 'src/b.ts' })]),
		);
		writeProgress(
			root,
			securityName(1),
			report([finding({ ...duplicate, line: 12, claim: 'null user crashes the handler' }), finding({ file: 'src/c.ts' })]),
		);
		writeProgress(root, reviewerName(2), report([finding({ severity: 'INFO' })]));

		succeed(run(root, roundArgs('check', 1)));

		const findings = roundFindings(root, 1);
		assert.deepEqual(
			{
				ids: findings.map((entry) => entry.id).sort(),
				sources: Object.fromEntries(findings.map((entry) => [entry.file, [...entry.sources].sort()])),
			},
			{
				ids: ['F1', 'F2', 'F3'],
				sources: { 'src/a.ts': ['reviewer_backend', 'security'], 'src/b.ts': ['reviewer_backend'], 'src/c.ts': ['security'] },
			},
		);
	});

	const mergeBoundaries = [
		['claims at the 0.2 similarity threshold', { claim: 'alpha delta epsilon' }, 1],
		['claims just below the 0.2 similarity threshold', { claim: 'alpha delta epsilon zeta' }, 2],
		['lines 3 apart', { line: 13 }, 1],
		['lines 4 apart', { line: 14 }, 2],
	];

	for (const [label, overrides, count] of mergeBoundaries) {
		test(`should write ${count === 1 ? 'one merged finding' : 'two findings'} and need no verification when two ruled WARNINGs on one file hold ${label}`, () => {
			const root = createEnv();
			const near = { file: 'src/near.ts', line: 10, claim: 'alpha beta gamma' };
			writeProgress(root, reviewerName(1), report([finding(near), finding({ ...near, ...overrides })]));

			const result = succeed(run(root, roundArgs('check', 1)));

			assert.deepEqual({ count: roundFindings(root, 1).length, last: lines(result.stdout).at(-1) }, { count, last: 'Needs verification: none' });
		});
	}

	test('should leave a WARNING with no cited rule out of the verification list when its claim starts should be a Doubt', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ claim: 'should be a Doubt: the clamp drops the owed units', rule: null })]));

		const result = succeed(run(root, roundArgs('check', 1)));

		assert.equal(lines(result.stdout).at(-1), 'Needs verification: none');
	});

	test('should keep two findings when only one of two nearby claims on the same evidence starts should be a Doubt', () => {
		const root = createEnv();
		const near = { file: 'src/near.ts', line: 10, evidence: 'src/near.ts:10 clamps the stock at 0' };
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({ ...near, claim: 'the clamp drops the owed units' }),
				finding({ ...near, claim: 'should be a Doubt: the clamp drops the owed units' }),
			]),
		);

		succeed(run(root, roundArgs('check', 1)));

		assert.equal(roundFindings(root, 1).length, 2);
	});

	test('should list every new CRITICAL and every new WARNING with no cited rule as the last line when the round needs verification', () => {
		const root = createEnv();
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({ severity: 'CRITICAL', file: 'src/critical.ts' }),
				finding({ file: 'src/unruled.ts', rule: null }),
				finding({ file: 'src/ruled.ts' }),
			]),
		);

		const result = succeed(run(root, roundArgs('check', 1)));

		const expected = [idOf(root, 1, 'src/critical.ts'), idOf(root, 1, 'src/unruled.ts')].sort((left, right) => idNumber(left) - idNumber(right));
		assert.equal(lines(result.stdout).at(-1), `Needs verification: ${expected.join(' ')}`);
	});

	test('should print one line per finding needing verification between the result path and the Needs verification line when check runs', () => {
		const root = createEnv();
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({
					severity: 'CRITICAL',
					category: 'Correctness',
					file: 'src/critical.ts',
					line: 7,
					claim: 'a null user\ncrashes   the handler',
					repro: 'call the handler\nwith no user',
				}),
				finding({ file: 'src/unruled.ts', line: 21, category: 'Tests', claim: 'no rule cited', rule: null, repro: null }),
				finding({ file: 'src/ruled.ts', claim: 'ruled warning' }),
			]),
		);

		const result = succeed(run(root, roundArgs('check', 1)));

		const critical = idOf(root, 1, 'src/critical.ts');
		const unruled = idOf(root, 1, 'src/unruled.ts');
		const expected = [
			[critical, `${critical} Correctness src/critical.ts:7 — a null user crashes the handler — repro: call the handler with no user`],
			[unruled, `${unruled} Tests src/unruled.ts:21 — no rule cited — repro: none`],
		]
			.sort((left, right) => idNumber(left[0]) - idNumber(right[0]))
			.map(([, line]) => line);
		assert.deepEqual(lines(result.stdout), [
			`${PROGRESS}/${resultName(1)}`,
			...expected,
			`Needs verification: ${[critical, unruled].sort((left, right) => idNumber(left) - idNumber(right)).join(' ')}`,
		]);
	});

	test('should print the finding lines in ascending id order when three findings need verification across two reports', () => {
		const root = createEnv();
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({ severity: 'CRITICAL', file: 'src/a.ts', claim: 'first' }),
				finding({ severity: 'CRITICAL', file: 'src/b.ts', claim: 'second' }),
			]),
		);
		writeProgress(root, securityName(1), report([finding({ severity: 'CRITICAL', file: 'src/c.ts', claim: 'third' })]));

		const result = succeed(run(root, roundArgs('check', 1)));

		const printed = lines(result.stdout).slice(1, -1);
		const ids = printed.map((line) => idNumber(line.split(' ')[0]));
		assert.deepEqual({ count: printed.length, sorted: ids.every((id, index) => index === 0 || ids[index - 1] < id) }, { count: 3, sorted: true });
	});

	test('should print only the result path and Needs verification none when no finding needs verification', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ file: 'src/ruled.ts' })]));

		const result = succeed(run(root, roundArgs('check', 1)));

		assert.deepEqual(lines(result.stdout), [`${PROGRESS}/${resultName(1)}`, 'Needs verification: none']);
	});
});

describe('a re-review round', () => {
	function playTwoRounds(root) {
		writeProgress(
			root,
			reviewerName(1),
			report([finding({ severity: 'CRITICAL', file: 'src/kept.ts', claim: 'kept crash' }), finding({ file: 'src/fixed.ts' })]),
		);
		succeed(run(root, roundArgs('check', 1)));
		const finalizeOne = succeed(run(root, roundArgs('finalize', 1)));
		const kept = idOf(root, 1, 'src/kept.ts');
		const fixed = idOf(root, 1, 'src/fixed.ts');
		writeProgress(
			root,
			reviewerName(2),
			report([
				finding({ severity: 'CRITICAL', file: 'src/kept.ts', claim: 'kept crash', prior: kept }),
				finding({ file: 'src/new.ts', rule: null, claim: 'new unruled warning' }),
			]),
		);
		const checkTwo = succeed(run(root, roundArgs('check', 2)));
		return { finalizeOne, checkTwo, kept, fixed };
	}

	test('should keep the prior id and continue new ids after the highest id of the previous round when a finding re-emits a prior one', () => {
		const root = createEnv();
		const { kept } = playTwoRounds(root);

		assert.deepEqual(Object.fromEntries(roundFindings(root, 2).map((entry) => [entry.file, entry.id])), { 'src/kept.ts': kept, 'src/new.ts': 'F3' });
	});

	test('should keep one finding when two entries keep the same prior one open and only one claim starts should be a Doubt', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ file: 'src/kept.ts' })]));
		succeed(run(root, roundArgs('check', 1)));
		succeed(run(root, roundArgs('finalize', 1)));
		const prior = idOf(root, 1, 'src/kept.ts');
		writeProgress(
			root,
			reviewerName(2),
			report([
				finding({ file: 'src/kept.ts', claim: 'the clamp drops the owed units', prior }),
				finding({ file: 'src/kept.ts', claim: 'should be a Doubt: the clamp drops the owed units', prior }),
			]),
		);

		succeed(run(root, roundArgs('check', 2)));

		assert.deepEqual(
			roundFindings(root, 2).map((entry) => entry.id),
			[prior],
		);
	});

	test('should leave a re-emitted prior CRITICAL out of the verification list when the round has a new WARNING with no rule', () => {
		const root = createEnv();
		const { checkTwo } = playTwoRounds(root);

		assert.equal(lines(checkTwo.stdout).at(-1), 'Needs verification: F3');
	});

	test('should list a new CRITICAL finding that reopens an earlier one on the Needs verification line when check runs', () => {
		const root = createEnv();
		const { fixed } = playTwoRounds(root);
		succeed(run(root, roundArgs('finalize', 2)));
		writeProgress(root, reviewerName(3), report([finding({ severity: 'CRITICAL', file: 'src/again.ts', reopens: fixed })]));

		const result = succeed(run(root, roundArgs('check', 3)));

		assert.equal(lines(result.stdout).at(-1), `Needs verification: ${idOf(root, 3, 'src/again.ts')}`);
	});

	test('should exit 1 naming the report and its prior when the prior is an id of an earlier round but not of the previous one', () => {
		const root = createEnv();
		const { fixed } = playTwoRounds(root);
		writeProgress(root, reviewerName(3), report([finding({ prior: fixed })]));

		const result = run(root, roundArgs('check', 3));

		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, new RegExp(`${reviewerName(3)}: json findings entry 1: prior: `));
	});

	test('should exit 1 naming the report and the id when reopens names no finding of an earlier round result', () => {
		const root = createEnv();
		playTwoRounds(root);
		writeProgress(root, reviewerName(3), report([finding({ reopens: 'F99' })]));

		const result = run(root, roundArgs('check', 3));

		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, new RegExp(`${reviewerName(3)}: json findings entry 1: reopens: F99 is not a finding of an earlier round result`));
		assert.equal(existsSync(join(root, PROGRESS, resultName(3))), false);
	});

	test('should exit 1 naming the report and the id when reopens names a finding and no earlier round result exists', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ reopens: 'F1' })]));

		const result = run(root, roundArgs('check', 1));

		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, new RegExp(`${reviewerName(1)}: json findings entry 1: reopens: F1 is not a finding of an earlier round result`));
	});

	test('should keep reopens in the round result when it names a finding of an earlier round result', () => {
		const root = createEnv();
		const { fixed } = playTwoRounds(root);
		writeProgress(root, reviewerName(3), report([finding({ file: 'src/again.ts', reopens: fixed })]));

		succeed(run(root, roundArgs('check', 3)));

		assert.deepEqual(
			roundFindings(root, 3).map((entry) => [entry.file, entry.reopens]),
			[['src/again.ts', fixed]],
		);
	});

	test('should keep the reopens of the report that sets it when two reports raise the same new finding and the first leaves it null', () => {
		const root = createEnv();
		const { fixed } = playTwoRounds(root);
		const same = {
			severity: 'CRITICAL',
			category: 'Correctness',
			file: 'src/again.ts',
			line: 10,
			claim: 'again crashes',
			evidence: 'src/again.ts:10 reads it',
		};
		writeProgress(root, reviewerName(3), report([finding({ ...same, reopens: null })]));
		writeProgress(root, securityName(3), report([finding({ ...same, reopens: fixed })]));

		succeed(run(root, roundArgs('check', 3)));

		assert.deepEqual(
			roundFindings(root, 3).map((entry) => [entry.file, entry.reopens, [...entry.sources].sort()]),
			[['src/again.ts', fixed, ['reviewer_backend', 'security']]],
		);
	});

	test('should keep the first reopens when two reports raise the same new finding and both set it', () => {
		const root = createEnv();
		const { kept, fixed } = playTwoRounds(root);
		const same = {
			severity: 'CRITICAL',
			category: 'Correctness',
			file: 'src/again.ts',
			line: 10,
			claim: 'again crashes',
			evidence: 'src/again.ts:10 reads it',
		};
		writeProgress(root, reviewerName(3), report([finding({ ...same, reopens: fixed })]));
		writeProgress(root, securityName(3), report([finding({ ...same, reopens: kept })]));

		succeed(run(root, roundArgs('check', 3)));

		assert.deepEqual(
			roundFindings(root, 3).map((entry) => entry.reopens),
			[fixed],
		);
	});

	const LOOP = 'the loop is unbounded on the input';
	const AWAIT = 'the result is not awaited on the error path';
	const PRIOR = { file: 'src/x.mjs', line: 10, claim: LOOP, evidence: 'src/x.mjs:10 loops while next() is set', prior: 'F1' };
	const NEW = { severity: 'CRITICAL', rule: null, file: 'src/x.mjs', line: 12, claim: AWAIT, evidence: 'src/x.mjs:12 drops the catch promise' };
	const RULED = { ...PRIOR, prior: null };
	const CHANGES = 'CHANGES_REQUESTED';
	const roundCases = [
		[
			'a re-emitted prior WARNING and a new unruled CRITICAL lie 2 lines apart',
			true,
			2,
			[PRIOR, NEW],
			[`F1 ${LOOP}`, `F2 ${AWAIT}`, 'Needs verification: F2', CHANGES],
		],
		['no earlier round result exists', false, 2, [NEW], [`F1 ${AWAIT}`, 'Needs verification: F1', CHANGES]],
		['no earlier round result exists and the round holds a ruled WARNING', false, 2, [RULED], [`F1 ${LOOP}`, 'Needs verification: none', 'APPROVED']],
		['the previous round result is missing but the round 1 result exists', true, 3, [NEW], [`F2 ${AWAIT}`, 'Needs verification: F2', CHANGES]],
		['no earlier round result exists and an entry carries a prior', false, 2, [PRIOR], ['exit 1', true]],
	];

	for (const [label, earlier, round, current, expected] of roundCases) {
		test(`should ${expected[0] === 'exit 1' ? 'exit 1 naming the prior' : `finalize ${expected.at(-1)} with no resolved finding`} when round ${round} is checked and ${label}`, () => {
			const root = createEnv();
			if (earlier) {
				writeProgress(root, reviewerName(1, 'harness'), report([finding(RULED)]));
				succeed(run(root, roundArgs('check', 1)));
			}
			writeProgress(root, reviewerName(round, 'harness'), report(current.map((entry) => finding(entry))));

			const result = run(root, roundArgs('check', round));

			if (result.status !== 0) {
				const priorNamed = result.stderr.includes(`${reviewerName(round, 'harness')}: json findings entry 1: prior: `);
				return assert.deepEqual([`exit ${result.status}`, priorNamed], expected, result.stderr);
			}
			const checked = [...roundFindings(root, round).map((entry) => `${entry.id} ${entry.claim}`), lines(result.stdout).at(-1)];
			succeed(run(root, roundArgs('finalize', round)));
			const text = readProgress(root, resultName(round));
			const finalized = [/### Verdict: (\S+)/.exec(text)?.[1], sectionOf(text, '### Resolved'), readProgress(root, `review_${CHANGE}.md`) === text];
			assert.deepEqual([...checked, ...finalized], [...expected, '### Resolved\nNone.\n', true]);
		});
	}

	test('should list an unre-emitted prior finding under Resolved and keep the re-emitted CRITICAL open when the round is finalized', () => {
		const root = createEnv();
		const { kept, fixed } = playTwoRounds(root);
		writeVerdicts(root, 2, [{ id: 'F3', verdict: 'CONFIRMED', reason: 'traced at src/new.ts:10' }]);

		const result = succeed(run(root, roundArgs('finalize', 2)));

		const text = readProgress(root, resultName(2));
		const resolved = sectionOf(text, '### Resolved') ?? '';
		assert.deepEqual(
			{
				verdict: /Verdict: (\S+)$/.exec(lines(result.stdout).at(-3))?.[1],
				resolvedNamesFixed: resolved.includes(fixed),
				resolvedNamesKept: resolved.includes(kept),
				findings: blockOf(text, 'json findings')
					.map((entry) => [entry.id, entry.severity])
					.sort(([left], [right]) => idNumber(left) - idNumber(right)),
			},
			{
				verdict: 'CHANGES_REQUESTED',
				resolvedNamesFixed: true,
				resolvedNamesKept: false,
				findings: [
					[kept, 'CRITICAL'],
					['F3', 'WARNING'],
				],
			},
		);
	});
});

describe('finalize Reopened twice line', () => {
	function playRound(root, round, entries, verdicts = null) {
		writeProgress(root, reviewerName(round), report(entries.map((entry) => finding({ severity: 'CRITICAL', ...entry }))));
		succeed(run(root, roundArgs('check', round)));
		if (verdicts !== null) writeVerdicts(root, round, verdicts);
		return succeed(run(root, roundArgs('finalize', round)));
	}

	function reopenedLine(result) {
		const out = lines(result.stdout);
		const verdictAt = out.findIndex((line) => line.startsWith('Verdict: '));
		return { reopened: out[verdictAt + 1], metricsAfter: out[verdictAt + 2]?.startsWith('Metrics:') };
	}

	const file = (name) => `src/${name}.ts`;

	test('should print Reopened twice none between the verdict and the Metrics line when finalize runs on round 1', () => {
		const root = createEnv();

		const result = playRound(root, 1, [{ file: file('a') }]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should list a finding whose prior is set in round 3 and in round 2 when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: id }]);

		const result = playRound(root, 3, [{ file: file('a'), prior: id }]);

		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${id}`, metricsAfter: true });
	});

	test('should print Reopened twice none when a finding is reopened in round 2 only', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));

		const result = playRound(root, 2, [{ file: file('a'), prior: id }]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should leave out a finding that is new in round 2 and reopened in round 3 when another one was reopened twice', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const twice = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: twice }, { file: file('b') }]);
		const once = idOf(root, 2, file('b'));

		const result = playRound(root, 3, [
			{ file: file('a'), prior: twice },
			{ file: file('b'), prior: once },
		]);

		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${twice}`, metricsAfter: true });
	});

	test('should print Reopened twice none when the round 2 result is missing at finalize on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: id }]);
		writeProgress(root, reviewerName(3), report([finding({ severity: 'CRITICAL', file: file('a'), prior: id })]));
		succeed(run(root, roundArgs('check', 3)));
		rmSync(join(root, PROGRESS, resultName(2)));

		const result = succeed(run(root, roundArgs('finalize', 3)));

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should leave out a REFUTED finding of the chain when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: id }]);

		const result = playRound(root, 3, [{ file: file('a'), prior: id }], [{ id, verdict: 'REFUTED', reason: 'guarded at src/a.ts:4' }]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should list the round 3 finding of a reopens chain when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		playRound(root, 2, [{ file: file('b'), reopens: idOf(root, 1, file('a')) }]);
		const second = idOf(root, 2, file('b'));
		playRound(root, 3, [{ file: file('c'), reopens: second }]);
		const third = idOf(root, 3, file('c'));

		const result = succeed(run(root, roundArgs('finalize', 3)));

		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${third}`, metricsAfter: true });
	});

	test('should list a finding whose reopens names a finding kept open with prior in an earlier round', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: id }]);

		const result = playRound(root, 3, [{ file: file('b'), reopens: id }]);

		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${idOf(root, 3, file('b'))}`, metricsAfter: true });
	});

	test('should print Reopened twice none when a finding reopens a finding that carries neither prior nor reopens', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));

		const result = playRound(root, 2, [{ file: file('b'), reopens: id }]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should leave out a REFUTED finding of a reopens chain when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		playRound(root, 2, [{ file: file('b'), reopens: idOf(root, 1, file('a')) }]);
		const second = idOf(root, 2, file('b'));
		const third = `F${idNumber(second) + 1}`;

		const result = playRound(root, 3, [{ file: file('c'), reopens: second }], [{ id: third, verdict: 'REFUTED', reason: 'guarded at src/c.ts:4' }]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: none', metricsAfter: true });
	});

	test('should list chained and same-id findings together in ascending numeric order when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }, { file: file('b') }, { file: file('c') }]);
		const [a, b, c] = ['a', 'b', 'c'].map((name) => idOf(root, 1, file(name)));
		playRound(root, 2, [
			{ file: file('a'), prior: a },
			{ file: file('d'), reopens: b },
			{ file: file('e'), reopens: c },
		]);
		const d = idOf(root, 2, file('d'));
		const e = idOf(root, 2, file('e'));

		const result = playRound(root, 3, [
			{ file: file('g'), reopens: e },
			{ file: file('f'), reopens: d },
			{ file: file('a'), prior: a },
		]);

		const expected = [a, idOf(root, 3, file('f')), idOf(root, 3, file('g'))].sort((left, right) => idNumber(left) - idNumber(right));
		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${expected.join(' ')}`, metricsAfter: true });
	});

	test('should list F2 before F10 when both were reopened twice and the ids differ in digit count', () => {
		const root = createEnv();
		const names = Array.from({ length: 10 }, (_, index) => `n${index}`);
		playRound(
			root,
			1,
			names.map((name) => ({ file: file(name) })),
		);
		const ids = names.map((name) => idOf(root, 1, file(name)));
		const two = ids.find((id) => idNumber(id) === 2);
		const ten = ids.find((id) => idNumber(id) === 10);
		const nameOf = (id) => names[ids.indexOf(id)];
		playRound(root, 2, [
			{ file: file(nameOf(ten)), prior: ten },
			{ file: file(nameOf(two)), prior: two },
		]);

		const result = playRound(root, 3, [
			{ file: file(nameOf(ten)), prior: ten },
			{ file: file(nameOf(two)), prior: two },
		]);

		assert.deepEqual(reopenedLine(result), { reopened: 'Reopened twice: F2 F10', metricsAfter: true });
	});

	test('should treat a finding that sets prior and a null reopens as a same-id reopening when finalize runs on round 3', () => {
		const root = createEnv();
		playRound(root, 1, [{ file: file('a') }]);
		const id = idOf(root, 1, file('a'));
		playRound(root, 2, [{ file: file('a'), prior: id, reopens: null }]);

		const result = playRound(root, 3, [{ file: file('a'), prior: id, reopens: null }]);

		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${id}`, metricsAfter: true });
	});

	test('should list several ids in ascending numeric order when more than one finding was reopened twice', () => {
		const root = createEnv();
		const names = ['a', 'b', 'c'];
		playRound(
			root,
			1,
			names.map((name) => ({ file: file(name) })),
		);
		const ids = names.map((name) => idOf(root, 1, file(name)));
		const reopened = (order) => order.map((name) => ({ file: file(name), prior: ids[names.indexOf(name)] }));
		playRound(root, 2, reopened(names));

		const result = playRound(root, 3, reopened([...names].reverse()));

		const expected = [...ids].sort((left, right) => idNumber(left) - idNumber(right));
		assert.deepEqual(reopenedLine(result), { reopened: `Reopened twice: ${expected.join(' ')}`, metricsAfter: true });
	});
});

describe('finalize --change --round', () => {
	const CRITICAL_FILE = 'src/critical.ts';

	function playOneCritical(root, verdict, status = 'done') {
		writeProgress(root, reviewerName(1), report([finding({ severity: 'CRITICAL', category: 'Correctness', file: CRITICAL_FILE })]));
		succeed(run(root, roundArgs('check', 1)));
		const id = idOf(root, 1, CRITICAL_FILE);
		if (verdict !== null) writeVerdicts(root, 1, [{ id, verdict, reason: `${verdict.toLowerCase()} because src/guard.ts:4 returns early` }], status);
		return id;
	}

	const outcomes = [
		['CONFIRMED', 'done', 'CHANGES_REQUESTED', 'CRITICAL'],
		['UNPROVEN', 'done', 'APPROVED', 'WARNING'],
		['REFUTED', 'done', 'APPROVED', null],
		['REFUTED', 'in progress', 'CHANGES_REQUESTED', 'CRITICAL'],
		[null, 'done', 'CHANGES_REQUESTED', 'CRITICAL'],
	];

	for (const [verdict, status, expectedVerdict, expectedSeverity] of outcomes) {
		test(`should write ${expectedVerdict} to the round result and its copy when the CRITICAL gets ${verdict === null ? 'no verifier report' : `${verdict} in a verifier report whose status is ${status}`}`, () => {
			const root = createEnv();
			const id = playOneCritical(root, verdict, status);

			const result = succeed(run(root, roundArgs('finalize', 1)));

			const text = readProgress(root, resultName(1));
			assert.deepEqual(
				{
					stdoutVerdict: /Verdict: (\S+)$/.exec(lines(result.stdout).at(-3))?.[1],
					fileVerdict: text.includes(`### Verdict: ${expectedVerdict}`),
					severities: blockOf(text, 'json findings').map((entry) => [entry.id, entry.severity]),
					copy: readProgress(root, `review_${CHANGE}.md`),
				},
				{
					stdoutVerdict: expectedVerdict,
					fileVerdict: true,
					severities: expectedSeverity === null ? [] : [[id, expectedSeverity]],
					copy: text,
				},
			);
		});
	}

	test('should move a REFUTED finding to the Rejected section with its reason and never reuse its id when the verifier refutes it', () => {
		const root = createEnv();
		const id = playOneCritical(root, 'REFUTED');

		succeed(run(root, roundArgs('finalize', 1)));
		writeProgress(root, reviewerName(2), report([finding()]));
		succeed(run(root, roundArgs('check', 2)));

		const rejected = sectionOf(readProgress(root, resultName(1)), '### Rejected') ?? '';
		assert.ok(rejected.includes(id), `### Rejected does not name ${id}:\n${rejected}`);
		assert.ok(rejected.includes('refuted because src/guard.ts:4 returns early'), `### Rejected lacks the reason:\n${rejected}`);
		assert.deepEqual(
			roundFindings(root, 2).map((entry) => entry.id),
			[`F${idNumber(id) + 1}`],
		);
	});

	test('should print the refuted count and the counts of each source token as the Metrics line after the verdict', () => {
		const root = createEnv();
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({ severity: 'CRITICAL', file: 'src/m1.ts', claim: 'alpha' }),
				finding({ severity: 'CRITICAL', file: 'src/m2.ts', claim: 'beta' }),
			]),
		);
		writeProgress(root, securityName(1), report([finding({ file: 'src/m3.ts', claim: 'gamma' })]));
		succeed(run(root, roundArgs('check', 1)));
		writeVerdicts(root, 1, [
			{ id: idOf(root, 1, 'src/m1.ts'), verdict: 'CONFIRMED', reason: 'traced' },
			{ id: idOf(root, 1, 'src/m2.ts'), verdict: 'REFUTED', reason: 'guarded' },
		]);

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const [prefix, refuted, ...tokens] = lines(result.stdout).at(-1).split(' ');
		assert.deepEqual(
			{ prefix, refuted, tokens: tokens.sort() },
			{ prefix: 'Metrics:', refuted: 'refuted=1', tokens: ['reviewer_backend=critical:1,warning:0', 'security=critical:0,warning:1'] },
		);
		assert.match(lines(result.stdout).at(-3), /Verdict: CHANGES_REQUESTED$/);
	});

	test('should print a kept finding with a multi-line claim on one line when finalize runs', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ file: 'src/multi.ts', line: 3, claim: 'first part\nsecond   part' })]));
		succeed(run(root, roundArgs('check', 1)));

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const id = idOf(root, 1, 'src/multi.ts');
		assert.deepEqual(lines(result.stdout).slice(1, -3), [`${id} WARNING Style src/multi.ts:3 — first part second part`]);
	});

	test('should exit 1 naming the round result when finalize runs before check', () => {
		const result = run(createEnv(), roundArgs('finalize', 1));

		assert.equal(result.status, 1, result.stdout);
		assert.ok(result.stderr.includes(resultName(1)), result.stderr);
	});
});

describe('finalize round metric lines', () => {
	const METRICS = `metrics_${CHANGE}.md`;
	const ISO = '\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z';
	const EXISTING = ['round 1 start 2026-01-01T00:00:00Z', 'review start 2026-01-01T00:00:00Z'];

	function playRoundOne(root) {
		writeProgress(
			root,
			reviewerName(1),
			report([
				finding({ severity: 'CRITICAL', file: 'src/m1.ts', claim: 'alpha' }),
				finding({ severity: 'CRITICAL', file: 'src/m2.ts', claim: 'beta' }),
				finding({ severity: 'CRITICAL', file: 'src/m3.ts', claim: 'gamma' }),
			]),
		);
		writeProgress(root, securityName(1), report([finding({ file: 'src/m4.ts', claim: 'delta' })]));
		succeed(run(root, roundArgs('check', 1)));
		writeVerdicts(root, 1, [
			{ id: idOf(root, 1, 'src/m1.ts'), verdict: 'CONFIRMED', reason: 'traced' },
			{ id: idOf(root, 1, 'src/m2.ts'), verdict: 'REFUTED', reason: 'guarded' },
			{ id: idOf(root, 1, 'src/m3.ts'), verdict: 'UNPROVEN', reason: 'not reproducible' },
		]);
	}

	function metricsLines(root) {
		return readProgress(root, METRICS).trimEnd().split('\n');
	}

	test('should append the end, findings and one lens line per Metrics token after the existing lines when finalize runs on round 1', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		playRoundOne(root);

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const added = metricsLines(root).slice(EXISTING.length);
		assert.deepEqual(metricsLines(root).slice(0, EXISTING.length), EXISTING);
		assert.equal(added.length, 5, added.join('\n'));
		assert.match(added[0], new RegExp(`^round 1 first end ${ISO}$`));
		assert.deepEqual(added.slice(1), [
			'round 1 findings critical=1 warning=2 confirmed=1 refuted=1',
			'round 1 lens reviewer_backend critical=1 warning=1',
			'round 1 lens security critical=0 warning=1',
			'verdict CHANGES_REQUESTED',
		]);
		assert.equal(lines(result.stdout).at(-1), 'Metrics: refuted=1 reviewer_backend=critical:1,warning:1 security=critical:0,warning:1');
	});

	test('should append the fix end and the round 2 lines with confirmed 0 when finalize runs on round 2 without a verify report', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		playRoundOne(root);
		succeed(run(root, roundArgs('finalize', 1)));
		writeProgress(root, reviewerName(2), report([finding({ file: 'src/n1.ts', claim: 'epsilon' })]));
		succeed(run(root, roundArgs('check', 2)));

		succeed(run(root, roundArgs('finalize', 2)));

		const added = metricsLines(root).filter((line) => line.startsWith('round 2 '));
		assert.equal(added.length, 3, added.join('\n'));
		assert.match(added[0], new RegExp(`^round 2 fix end ${ISO}$`));
		assert.deepEqual(added.slice(1), [
			'round 2 findings critical=0 warning=1 confirmed=0 refuted=0',
			'round 2 lens reviewer_backend critical=0 warning=1',
		]);
	});

	test('should print the result path, one line per kept finding, the verdict and the Metrics line when finalize runs', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		playRoundOne(root);

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const kept = [
			[idOf(root, 1, 'src/m1.ts'), 'CRITICAL', 'src/m1.ts', 'alpha'],
			[idOf(root, 1, 'src/m3.ts'), 'WARNING', 'src/m3.ts', 'gamma'],
			[idOf(root, 1, 'src/m4.ts'), 'WARNING', 'src/m4.ts', 'delta'],
		]
			.sort((left, right) => idNumber(left[0]) - idNumber(right[0]))
			.map(([id, severity, file, claim]) => `${id} ${severity} Style ${file}:10 — ${claim}`);
		assert.deepEqual(lines(result.stdout), [
			`${PROGRESS}/${resultName(1)}`,
			...kept,
			'Verdict: CHANGES_REQUESTED',
			'Reopened twice: none',
			'Metrics: refuted=1 reviewer_backend=critical:1,warning:1 security=critical:0,warning:1',
		]);
	});

	test('should create no metrics file and succeed when none exists before finalize runs', () => {
		const root = createEnv();
		playRoundOne(root);

		const result = succeed(run(root, roundArgs('finalize', 1)));

		assert.deepEqual(
			{ created: existsSync(join(root, PROGRESS, METRICS)), verdict: lines(result.stdout).at(-3) },
			{ created: false, verdict: 'Verdict: CHANGES_REQUESTED' },
		);
	});

	test('should append the round lines again when finalize runs twice on the same round', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		writeProgress(root, reviewerName(1), report([finding({ file: 'src/m1.ts', claim: 'alpha' })]));
		succeed(run(root, roundArgs('check', 1)));

		succeed(run(root, roundArgs('finalize', 1)));
		succeed(run(root, roundArgs('finalize', 1)));

		assert.equal(metricsLines(root).filter((line) => line.startsWith('round 1 findings ')).length, 2);
	});

	test('should append the end line and a zero findings line with no lens lines when finalize runs on a round without findings', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		writeProgress(root, reviewerName(1), report([]));
		succeed(run(root, roundArgs('check', 1)));

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const added = metricsLines(root).slice(EXISTING.length);
		assert.equal(added.length, 3, added.join('\n'));
		assert.match(added[0], new RegExp(`^round 1 first end ${ISO}$`));
		assert.equal(added[1], 'round 1 findings critical=0 warning=0 confirmed=0 refuted=0');
		assert.equal(added[2], 'verdict APPROVED');
		assert.equal(lines(result.stdout).at(-1), 'Metrics: refuted=0');
	});

	test('should append verdict CHANGES_REQUESTED then verdict APPROVED when a later round finalizes without blocking findings', () => {
		const root = createEnv();
		writeProgress(root, METRICS, `${EXISTING.join('\n')}\n`);
		playRoundOne(root);
		succeed(run(root, roundArgs('finalize', 1)));
		writeProgress(root, reviewerName(2), report([]));
		succeed(run(root, roundArgs('check', 2)));

		succeed(run(root, roundArgs('finalize', 2)));

		const verdicts = metricsLines(root).filter((line) => line.startsWith('verdict '));
		assert.deepEqual(verdicts, ['verdict CHANGES_REQUESTED', 'verdict APPROVED']);
		assert.equal(metricsLines(root).at(-1), 'verdict APPROVED');
	});
});

function designName(round, env = 'web') {
	return `review_${CHANGE}_r${round}_design_${env}.md`;
}

describe('design reports', () => {
	test('should merge a design report with the reviewer reports and carry the design_web source token when check runs', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding({ file: 'src/r.ts' })]));
		writeProgress(root, securityName(1), report([finding({ file: 'src/s.ts' })]));
		writeProgress(root, designName(1), report([finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/x.png', rule: null })]));

		const result = run(root, roundArgs('check', 1));

		assert.equal(result.status, 0, `exit ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
		assert.deepEqual(Object.fromEntries(roundFindings(root, 1).map((entry) => [entry.file, [...entry.sources]])), {
			'src/r.ts': ['reviewer_backend'],
			'src/s.ts': ['security'],
			'ui-evidence/x.png': ['design_web'],
		});
	});

	test('should leave a CRITICAL finding whose every source is a design report out of Needs verification when check runs', () => {
		const root = createEnv();
		writeProgress(root, designName(1), report([finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/x.png', rule: null })]));

		const result = succeed(run(root, roundArgs('check', 1)));

		assert.equal(lines(result.stdout).at(-1), 'Needs verification: none');
	});

	test('should still need verification for a CRITICAL finding raised by a design report and a reviewer report when check runs', () => {
		const root = createEnv();
		const shared = { severity: 'CRITICAL', file: 'src/both.ts', line: 10, claim: 'button wraps at 390', evidence: 'src/both.ts:10' };
		writeProgress(root, reviewerName(1, 'web'), report([finding({ ...shared, category: 'Correctness' })]));
		writeProgress(root, designName(1), report([finding({ ...shared, category: 'Design' })]));

		const result = succeed(run(root, roundArgs('check', 1)));

		assert.equal(lines(result.stdout).at(-1), 'Needs verification: F1');
	});

	test('should keep a design CRITICAL finding and request changes without any verdict when finalize runs, with the design_web metrics token', () => {
		const root = createEnv();
		writeProgress(
			root,
			designName(1),
			report([
				finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/x.png', rule: null }),
				finding({ severity: 'WARNING', category: 'Design', file: 'ui-evidence/y.png' }),
			]),
		);
		succeed(run(root, roundArgs('check', 1)));

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const out = lines(result.stdout);
		assert.deepEqual(
			{ verdict: /Verdict: (\S+)$/.exec(out.at(-3))?.[1], metrics: out.at(-1) },
			{ verdict: 'CHANGES_REQUESTED', metrics: 'Metrics: refuted=0 design_web=critical:1,warning:1' },
		);
		assert.equal(roundFindings(root, 1).find((entry) => entry.file === 'ui-evidence/x.png').severity, 'CRITICAL');
	});

	test('should keep two different design findings on one capture as two findings when check runs', () => {
		const root = createEnv();
		const capture = 'ui-evidence/EVAL-1/web-01-list-390.png';
		const artboard = 'design/artboards/list-390.png';
		const design = { severity: 'CRITICAL', category: 'Design', file: capture, line: 1, rule: null };
		writeProgress(
			root,
			designName(1),
			report([
				finding({
					...design,
					claim: `${capture} differs from ${artboard}: the Save button wraps to a second line`,
					evidence: `${capture} shows Save on two lines, ${artboard} shows one`,
				}),
				finding({
					...design,
					claim: `${capture} differs from ${artboard}: the header background is grey instead of violet`,
					evidence: `${capture} header is #888888, ${artboard} header is #6d28d9`,
				}),
			]),
		);

		succeed(run(root, roundArgs('check', 1)));

		assert.deepEqual(
			roundFindings(root, 1)
				.map((entry) => entry.id)
				.sort(),
			['F1', 'F2'],
		);
	});

	test('should keep a design finding and a reviewer finding with different claims as two findings when check runs', () => {
		const root = createEnv();
		const base = { severity: 'CRITICAL', file: 'src/both.ts', line: 10 };
		writeProgress(
			root,
			reviewerName(1, 'web'),
			report([finding({ ...base, category: 'Correctness', claim: 'the loop never ends', evidence: 'src/both.ts:10 loops forever' })]),
		);
		writeProgress(
			root,
			designName(1),
			report([
				finding({ ...base, category: 'Design', rule: null, claim: 'header colour differs from the artboard', evidence: 'capture header is grey' }),
			]),
		);

		succeed(run(root, roundArgs('check', 1)));

		assert.deepEqual(
			roundFindings(root, 1)
				.map((entry) => entry.sources)
				.sort(),
			[['design_web'], ['reviewer_web']],
		);
	});

	test('should resolve a prior design finding in round 2 when the design report does not re-emit it even though its reviewed block lists only another capture', () => {
		const root = createEnv();
		writeProgress(
			root,
			designName(1),
			report([finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/a.png', line: 1, rule: null })]),
		);
		succeed(run(root, roundArgs('check', 1)));
		const priorId = idOf(root, 1, 'ui-evidence/a.png');
		writeProgress(root, designName(2), report([], fenced('reviewed', ['ui-evidence/b.png'])));
		succeed(run(root, roundArgs('check', 2)));
		succeed(run(root, roundArgs('finalize', 2)));

		const text = readProgress(root, resultName(2));

		assert.deepEqual(
			{
				findings: blockOf(text, 'json findings'),
				resolvedMentionsPrior: (sectionOf(text, '### Resolved') ?? '').includes(`- ${priorId} `),
				verdict: /### Verdict: (\S+)/.exec(text)?.[1],
			},
			{ findings: [], resolvedMentionsPrior: true, verdict: 'APPROVED' },
		);
	});

	test('should consolidate both group reports with their design_mobile-g<k> source tokens when check runs', () => {
		const root = createEnv();
		writeProgress(
			root,
			designName(1, 'mobile-g1'),
			report([finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/x/mobile-01-list.png', rule: null })]),
		);
		writeProgress(
			root,
			designName(1, 'mobile-g2'),
			report([finding({ severity: 'WARNING', category: 'Design', file: 'ui-evidence/x/mobile-07-detail.png' })]),
		);

		succeed(run(root, roundArgs('check', 1)));

		assert.deepEqual(Object.fromEntries(roundFindings(root, 1).map((entry) => [entry.file, [...entry.sources]])), {
			'ui-evidence/x/mobile-01-list.png': ['design_mobile-g1'],
			'ui-evidence/x/mobile-07-detail.png': ['design_mobile-g2'],
		});
	});

	test('should keep two design findings from different groups on similar captures as two findings when check runs', () => {
		const root = createEnv();
		const shared = { severity: 'CRITICAL', category: 'Design', line: 1, rule: null };
		const claim = 'the Save button wraps to a second line';
		writeProgress(
			root,
			designName(1, 'mobile-g1'),
			report([finding({ ...shared, file: 'ui-evidence/x/mobile-01-list-390.png', claim, evidence: 'group one sees Save on two lines' })]),
		);
		writeProgress(
			root,
			designName(1, 'mobile-g2'),
			report([finding({ ...shared, file: 'ui-evidence/x/mobile-01-list-390.png', claim, evidence: 'group two sees Save wrapped' })]),
		);

		succeed(run(root, roundArgs('check', 1)));

		assert.deepEqual(
			roundFindings(root, 1)
				.map((entry) => entry.sources)
				.sort(),
			[['design_mobile-g1'], ['design_mobile-g2']],
		);
	});

	test('should print one lens per group in the Metrics line and append one lens line per group when finalize runs', () => {
		const root = createEnv();
		writeProgress(root, `metrics_${CHANGE}.md`, 'round 1 start 2026-01-01T00:00:00Z\n');
		writeProgress(
			root,
			designName(1, 'mobile-g1'),
			report([
				finding({ severity: 'CRITICAL', category: 'Design', file: 'ui-evidence/x/mobile-01-list.png', rule: null }),
				finding({ severity: 'WARNING', category: 'Design', file: 'ui-evidence/x/mobile-02-list.png' }),
			]),
		);
		writeProgress(
			root,
			designName(1, 'mobile-g2'),
			report([finding({ severity: 'WARNING', category: 'Design', file: 'ui-evidence/x/mobile-07-detail.png' })]),
		);
		succeed(run(root, roundArgs('check', 1)));

		const result = succeed(run(root, roundArgs('finalize', 1)));

		const metrics = lines(result.stdout).at(-1);
		const roundLines = readProgress(root, `metrics_${CHANGE}.md`)
			.trimEnd()
			.split('\n')
			.filter((line) => line.startsWith('round 1 lens '));
		assert.deepEqual(
			{
				g1: metrics.includes('design_mobile-g1=critical:1,warning:1'),
				g2: metrics.includes('design_mobile-g2=critical:0,warning:1'),
				roundLines: [...roundLines].sort(),
			},
			{
				g1: true,
				g2: true,
				roundLines: ['round 1 lens design_mobile-g1 critical=1 warning=1', 'round 1 lens design_mobile-g2 critical=0 warning=1'],
			},
		);
	});

	test('should name the design report in the error when no report of the round exists', () => {
		const root = createEnv();

		const result = run(root, roundArgs('check', 1));

		assert.deepEqual({ status: result.status, names: result.stderr.includes('_design_') }, { status: 1, names: true });
	});
});

describe('deleted surface', () => {
	test('should reject the merge command as unknown when the round reports are valid', () => {
		const root = createEnv();
		writeProgress(root, reviewerName(1), report([finding()]));

		const result = run(root, ['merge', '--change', CHANGE]);

		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, UNKNOWN_OR_USAGE);
		assert.equal(existsSync(join(root, PROGRESS, `review_${CHANGE}_merged.md`)), false);
	});

	const deletedFlags = [
		['check', ['--polish']],
		['check', ['--previous', `${PROGRESS}/review_${CHANGE}_round1.md`]],
		['finalize', ['--polish']],
		['finalize', ['--previous', `${PROGRESS}/review_${CHANGE}_round1.md`]],
		['finalize', ['--unverified', 'F1']],
	];

	for (const [command, flag] of deletedFlags) {
		test(`should reject ${flag[0]} on ${command} as unknown while the same command without it succeeds`, () => {
			const root = createEnv();
			writeProgress(root, reviewerName(1), report([finding({ severity: 'CRITICAL' })]));
			const statuses = {};
			if (command === 'finalize') statuses.check = run(root, roundArgs('check', 1)).status;
			const flagged = run(root, [...roundArgs(command, 1), ...flag]);
			statuses.flagged = flagged.status;
			statuses.flaggedNamesUnknown = UNKNOWN_OR_USAGE.test(flagged.stderr);
			statuses.plain = run(root, roundArgs(command, 1)).status;

			assert.deepEqual(statuses, { ...(command === 'finalize' ? { check: 0 } : {}), flagged: 1, flaggedNamesUnknown: true, plain: 0 });
		});
	}
});

describe('outside an installed repository', () => {
	test('should check and finalize a round when it runs from the bundled scripts with no installed dependencies', () => {
		const root = createEnv();
		bundleEntryPoints({ coreDir: join(SCRIPT_DIR, '..'), outDir: join(root, 'bin') });
		mkdirSync(join(root, 'harness'), { recursive: true });
		copyFileSync(join(FIXTURE_ROOT, 'harness', 'project.yaml'), join(root, 'harness', 'project.yaml'));
		writeProgress(root, reviewerName(1, 'web'), report([finding()]));
		const env = { ...process.env };
		delete env.NODE_PATH;
		const copy = join(root, 'bin', 'review-consolidate.mjs');

		const statuses = ['check', 'finalize'].map(
			(command) => spawnSync(process.execPath, [copy, ...roundArgs(command, 1)], { cwd: root, env, encoding: 'utf8' }).status,
		);

		assert.deepEqual(statuses, [0, 0]);
	});
});

describe('a start from a subfolder', () => {
	test('should check a round with the reports at the repository root when it runs from a subfolder', () => {
		const root = createEnv();
		assert.equal(spawnSync('git', ['init', '--quiet'], { cwd: root }).status, 0);
		mkdirSync(join(root, 'apps', 'api'), { recursive: true });
		writeProgress(root, reviewerName(1), report([finding()]));

		const result = spawnSync(process.execPath, [SCRIPT, ...roundArgs('check', 1)], { cwd: join(root, 'apps', 'api'), encoding: 'utf8' });

		assert.equal(result.status, 0, result.stderr);
		assert.equal(existsSync(join(root, PROGRESS, resultName(1))), true);
		assert.equal(existsSync(join(root, 'apps', 'api', PROGRESS)), false);
	});
});
