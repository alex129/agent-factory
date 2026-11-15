import assert from 'node:assert/strict';
import {
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { loadProjectBinding } from './project-binding.mjs';
import { environmentsFromBinding, extractFencedBlocks } from './review-consolidate.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'review-consolidate.mjs');
const CHANGE = 'c';
const CLOSABLE_REPORT = /^review_c_(correctness|security|tests|conventions|verify_F\d+)(_(shared|backend|web|mobile|harness))?\.md$/;

const roots = [];
let counter = 0;

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function createEnv() {
	const root = mkdtempSync(join(tmpdir(), 'review-consolidate-'));
	roots.push(root);
	mkdirSync(join(root, 'openspec', 'progress'), { recursive: true });
	cpSync(join(SYNTHETIC_ROOT, 'harness'), join(root, 'harness'), { recursive: true });
	return root;
}

function progressFile(root, name) {
	return join(root, 'openspec', 'progress', name);
}

function writeProgress(root, name, content) {
	writeFileSync(progressFile(root, name), content);
}

function readProgress(root, name) {
	return readFileSync(progressFile(root, name), 'utf8');
}

function finding(overrides = {}) {
	counter += 1;
	return {
		severity: 'WARNING',
		category: 'Style',
		file: `src/unique${counter}.ts`,
		line: 10,
		endLine: 10,
		claim: `subject${counter} misbehaves`,
		evidence: `evidence ${counter}`,
		repro: null,
		deferred: false,
		...overrides,
	};
}

function lensReport(findings, resolutions) {
	const parts = ['## Review', '', '```json findings', JSON.stringify(findings, null, 2), '```', ''];
	if (resolutions !== undefined) parts.push('```json resolutions', JSON.stringify(resolutions, null, 2), '```', '');
	return parts.join('\n');
}

function verifierReport(id, verdict, proof = 'reproduced by running the code') {
	return ['## Verification', '', '```json verdict', JSON.stringify({ id, verdict, proof }, null, 2), '```', ''].join('\n');
}

function writeLens(root, label, findings, resolutions) {
	writeProgress(root, `review_${CHANGE}_${label}.md`, lensReport(findings, resolutions));
}

function writeVerifier(root, id, verdict, proof) {
	writeProgress(root, `review_${CHANGE}_verify_${id}.md`, verifierReport(id, verdict, proof));
}

function run(root, args, cwd = root) {
	const result = spawnSync(process.execPath, [SCRIPT, ...args], {
		cwd,
		env: { ...process.env, CLAUDE_PROJECT_DIR: root },
		encoding: 'utf8',
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function mergeArgs(previous) {
	return previous === undefined ? ['merge', '--change', CHANGE] : ['merge', '--change', CHANGE, '--previous', previous];
}

function finalizeArgs(previous, unverified = []) {
	const base = ['finalize', '--change', CHANGE];
	if (previous !== undefined) base.push('--previous', previous);
	for (const id of unverified) base.push('--unverified', id);
	return base;
}

function previousPath(round) {
	return `openspec/progress/review_${CHANGE}_round${round}.md`;
}

function mergedFindings(root) {
	return JSON.parse(extractFencedBlocks(readProgress(root, `review_${CHANGE}_merged.md`), 'json findings').blocks[0]);
}

function consolidatedFindings(root) {
	return JSON.parse(extractFencedBlocks(readProgress(root, `review_${CHANGE}.md`), 'json findings').blocks[0]);
}

function findingById(findings, id) {
	const match = findings.find((entry) => entry.id === id);
	assert.notEqual(match, undefined, `finding ${id} not present`);
	return match;
}

function refutedSection(root, name) {
	const lines = readProgress(root, name).split('\n');
	const start = lines.indexOf('### Refuted');
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => line.startsWith('#'));
	return (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
}

function succeed(result) {
	assert.equal(result.status, 0, result.stderr);
	return result;
}

function verdictOf(result) {
	const match = /Verdict: (\w+)/.exec(result.stdout);
	assert.notEqual(match, null, result.stdout);
	return match[1];
}

function mergeThenFinalize(root, { previous, verdicts = {}, unverified = [] } = {}) {
	const merge = succeed(run(root, mergeArgs(previous)));
	for (const [id, verdict] of Object.entries(verdicts)) writeVerifier(root, id, verdict);
	const finalize = succeed(run(root, finalizeArgs(previous, unverified)));
	return { merge, finalize };
}

function closeRound(root, round) {
	for (const name of readdirSync(join(root, 'openspec', 'progress'))) {
		if (CLOSABLE_REPORT.test(name)) renameSync(progressFile(root, name), progressFile(root, name.replace(/\.md$/, `_round${round}.md`)));
	}
	copyFileSync(progressFile(root, `review_${CHANGE}.md`), progressFile(root, `review_${CHANGE}_round${round}.md`));
}

function playTwoCriticalRoundOne(root, verdicts = { F1: 'CONFIRMED', F2: 'CONFIRMED' }) {
	writeLens(root, 'correctness', [
		finding({
			severity: 'CRITICAL',
			category: 'Correctness',
			file: 'src/a.ts',
			line: 5,
			endLine: 5,
			claim: 'alpha breaks',
			evidence: 'ev-a',
			repro: 'apps/backend/tests/a.test.ts',
		}),
	]);
	writeLens(root, 'security', [
		finding({ severity: 'CRITICAL', category: 'Security', file: 'src/b.ts', line: 7, endLine: 7, claim: 'beta leaks', evidence: 'ev-b' }),
	]);
	const result = mergeThenFinalize(root, { verdicts });
	closeRound(root, 1);
	return result;
}

describe('merge rule', () => {
	test('merges findings that share the same normalised evidence across lenses', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({
				category: 'Correctness',
				file: 'src/a.ts',
				line: 5,
				endLine: 5,
				claim: 'throws on empty list',
				evidence: '  items[0].id  reads\nundefined',
			}),
		]);
		writeLens(root, 'security', [
			finding({
				category: 'Security',
				file: 'src/b.ts',
				line: 50,
				endLine: 50,
				claim: 'completely different words',
				evidence: 'ITEMS[0].ID reads undefined',
			}),
		]);

		const result = succeed(run(root, mergeArgs()));

		const merged = mergedFindings(root);
		assert.equal(merged.length, 1);
		assert.equal(merged[0].id, 'F1');
		assert.deepEqual(merged[0].sources, ['correctness', 'security']);
		assert.equal(merged[0].lens, 'correctness');
		assert.equal(result.stdout, 'openspec/progress/review_c_merged.md\nNeeds verification: none\n');
	});

	test('merges findings within 3 lines of the same file whose claims reach Jaccard 0.2', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'missing null check on user id', evidence: 'e1' })]);
		writeLens(root, 'security', [finding({ file: 'src/a.ts', line: 13, endLine: 13, claim: 'null check missing for user id', evidence: 'e2' })]);

		succeed(run(root, mergeArgs()));

		const merged = mergedFindings(root);
		assert.equal(merged.length, 1);
		assert.deepEqual(merged[0].sources, ['correctness', 'security']);
	});

	test('keeps findings separate when they are more than 3 lines apart', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'missing null check on user id', evidence: 'e1' })]);
		writeLens(root, 'security', [finding({ file: 'src/a.ts', line: 14, endLine: 14, claim: 'missing null check on user id', evidence: 'e2' })]);

		succeed(run(root, mergeArgs()));

		assert.equal(mergedFindings(root).length, 2);
	});

	test('keeps findings separate when their claims stay under Jaccard 0.2', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'a b c d e', evidence: 'e1' })]);
		writeLens(root, 'security', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'a f g h i', evidence: 'e2' })]);

		succeed(run(root, mergeArgs()));

		assert.equal(mergedFindings(root).length, 2);
	});

	test('merges claims whose Jaccard similarity is exactly 0.2', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'a b c', evidence: 'e1' })]);
		writeLens(root, 'security', [finding({ file: 'src/a.ts', line: 13, endLine: 13, claim: 'a d e', evidence: 'e2' })]);

		succeed(run(root, mergeArgs()));

		assert.equal(mergedFindings(root).length, 1);
	});

	test('keeps claims apart when their Jaccard similarity is just under 0.2', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 10, endLine: 10, claim: 'a b c', evidence: 'e1' })]);
		writeLens(root, 'security', [finding({ file: 'src/a.ts', line: 13, endLine: 13, claim: 'a d e f', evidence: 'e2' })]);

		succeed(run(root, mergeArgs()));

		assert.equal(mergedFindings(root).length, 2);
	});

	test('merges a transitive chain whose ends share neither evidence nor file', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({ file: 'src/a.ts', line: 50, endLine: 50, claim: 'first unrelated words', evidence: 'shared evidence' }),
		]);
		writeLens(root, 'security', [
			finding({ file: 'src/b.ts', line: 10, endLine: 10, claim: 'missing null check on user id', evidence: 'shared evidence' }),
		]);
		writeLens(root, 'tests', [
			finding({ file: 'src/b.ts', line: 12, endLine: 12, claim: 'null check missing for user id', evidence: 'other evidence' }),
		]);

		succeed(run(root, mergeArgs()));

		const merged = mergedFindings(root);
		assert.equal(merged.length, 1);
		assert.deepEqual(merged[0].sources, ['correctness', 'security', 'tests']);
	});

	test('keeps a bug and a convention breach on the same line separate', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({
				category: 'Correctness',
				file: 'src/a.ts',
				line: 12,
				endLine: 12,
				claim: 'unhandled rejection swallows the error',
				evidence: 'await save()',
			}),
		]);
		writeLens(root, 'conventions', [
			finding({
				category: 'Naming',
				file: 'src/a.ts',
				line: 12,
				endLine: 12,
				claim: 'rename helper to follow the convention',
				evidence: 'const doStuff',
			}),
		]);

		succeed(run(root, mergeArgs()));

		const merged = mergedFindings(root);
		assert.equal(merged.length, 2);
		assert.deepEqual(
			merged.map((entry) => entry.lens),
			['correctness', 'conventions'],
		);
	});

	test('does not merge findings with empty evidence', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', line: 1, endLine: 1, claim: 'first thing', evidence: '' })]);
		writeLens(root, 'security', [finding({ file: 'src/b.ts', line: 1, endLine: 1, claim: 'second thing', evidence: '   ' })]);

		succeed(run(root, mergeArgs()));

		assert.equal(mergedFindings(root).length, 2);
	});
});

describe('owner tie-break', () => {
	test('the highest severity owns the merged finding', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({ severity: 'WARNING', category: 'Naming', file: 'src/a.ts', line: 3, endLine: 3, claim: 'warn claim', evidence: 'same' }),
		]);
		writeLens(root, 'conventions', [
			finding({ severity: 'CRITICAL', category: 'Naming', file: 'src/z.ts', line: 9, endLine: 9, claim: 'crit claim', evidence: 'same' }),
		]);

		succeed(run(root, mergeArgs()));

		const [merged] = mergedFindings(root);
		assert.equal(merged.severity, 'CRITICAL');
		assert.equal(merged.lens, 'conventions');
		assert.equal(merged.claim, 'crit claim');
		assert.equal(merged.file, 'src/z.ts');
		assert.deepEqual(merged.sources, ['correctness', 'conventions']);
	});

	test('on equal severity the lens rank correctness > security > tests > conventions decides', () => {
		const root = createEnv();
		writeLens(root, 'tests', [finding({ file: 'src/t.ts', claim: 'from tests', evidence: 'same' })]);
		writeLens(root, 'conventions', [finding({ file: 'src/k.ts', claim: 'from conventions', evidence: 'same' })]);
		writeLens(root, 'security', [finding({ file: 'src/s.ts', claim: 'from security', evidence: 'same' })]);

		succeed(run(root, mergeArgs()));

		const [merged] = mergedFindings(root);
		assert.equal(merged.lens, 'security');
		assert.equal(merged.claim, 'from security');
		assert.deepEqual(merged.sources, ['security', 'tests', 'conventions']);
	});

	test('on equal lens the environment rank backend before web decides', () => {
		const root = createEnv();
		writeLens(root, 'tests_web', [finding({ file: 'apps/web/a.ts', claim: 'web view', evidence: 'same' })]);
		writeLens(root, 'tests_backend', [finding({ file: 'apps/backend/a.ts', claim: 'backend view', evidence: 'same' })]);

		succeed(run(root, mergeArgs()));

		const [merged] = mergedFindings(root);
		assert.equal(merged.env, 'backend');
		assert.equal(merged.claim, 'backend view');
		assert.deepEqual(merged.sources, ['tests_backend', 'tests_web']);
	});

	test('a block-level lens owns the finding over an environment lens of the same lens', () => {
		const root = createEnv();
		writeLens(root, 'tests_backend', [finding({ file: 'apps/backend/a.ts', claim: 'backend view', evidence: 'same' })]);
		writeLens(root, 'tests', [finding({ file: 'src/block.ts', claim: 'block view', evidence: 'same' })]);

		succeed(run(root, mergeArgs()));

		const [merged] = mergedFindings(root);
		assert.equal(merged.env, null);
		assert.equal(merged.claim, 'block view');
	});

	test('a lens-written id, lens or env key has no effect on the merge', () => {
		const root = createEnv();
		writeLens(root, 'conventions', [
			{ ...finding({ file: 'src/a.ts', claim: 'only one', evidence: 'x' }), id: 'F99', lens: 'correctness', env: 'web' },
		]);

		succeed(run(root, mergeArgs()));

		const [merged] = mergedFindings(root);
		assert.equal(merged.id, 'F1');
		assert.equal(merged.lens, 'conventions');
		assert.equal(merged.env, null);
	});
});

describe('findings without a location', () => {
	test('a CRITICAL without file and line keeps its severity and blocks approval', () => {
		const root = createEnv();
		writeLens(root, 'conventions', [
			finding({
				severity: 'CRITICAL',
				category: 'Conventions',
				file: null,
				line: null,
				endLine: null,
				claim: 'spec contradicts the design',
				evidence: 'design D2 vs spec',
			}),
		]);

		const { finalize } = mergeThenFinalize(root);

		const [entry] = consolidatedFindings(root);
		assert.equal(entry.severity, 'CRITICAL');
		assert.equal(entry.file, null);
		assert.equal(entry.line, null);
		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
	});
});

describe('files the merge reads', () => {
	test('ignores _round, _verify_, _merged, consolidated and other-change files', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ file: 'src/a.ts', claim: 'the only one', evidence: 'only' })]);
		writeProgress(root, 'review_c_correctness_round1.md', 'garbage without blocks');
		writeProgress(root, 'review_c_conventions_web_round1.md', 'garbage without blocks');
		writeProgress(root, 'review_c_verify_F1.md', 'garbage without blocks');
		writeProgress(root, 'review_c_verify_F1_round1.md', 'garbage without blocks');
		writeProgress(root, 'review_c_merged.md', 'garbage without blocks');
		writeProgress(root, 'review_c.md', 'garbage without blocks');
		writeProgress(root, 'review_other_correctness.md', 'garbage without blocks');
		writeProgress(root, 'review_c_round1.md', 'garbage without blocks');

		succeed(run(root, mergeArgs()));

		const text = readProgress(root, 'review_c_merged.md');
		assert.match(text, /^- openspec\/progress\/review_c_correctness\.md$/m);
		assert.doesNotMatch(text, /round1|verify|other/);
		assert.equal(mergedFindings(root).length, 1);
	});

	test('reads a conventions report carrying a Reuse Audit prose section by its json findings block only', () => {
		const root = createEnv();
		const reuseMiss = finding({
			category: 'Duplication',
			file: 'src/new-helper.ts',
			line: 3,
			endLine: 3,
			claim: 'new helper re-implements the existing one',
			evidence: 'src/existing-helper.ts:12',
		});
		const report = [
			'## Review Report: c — conventions (web)',
			'',
			'### Reuse Audit',
			'- `src/new-helper.ts:3` — derived from the diff — graph and grep re-run — `src/existing-helper.ts:12`',
			'- `src/other.ts:8` — declared in `impl_c_batch1.md` — search re-run — none',
			'',
			lensReport([reuseMiss]),
		].join('\n');
		writeProgress(root, 'review_c_conventions_web.md', report);

		succeed(run(root, mergeArgs()));

		const merged = mergedFindings(root);
		assert.equal(merged.length, 1);
		assert.equal(merged[0].category, 'Duplication');
		assert.equal(merged[0].file, 'src/new-helper.ts');
		assert.equal(merged[0].claim, 'new helper re-implements the existing one');
		assert.deepEqual(merged[0].sources, ['conventions_web']);
	});

	test('fails naming the progress directory when no lens report exists', () => {
		const root = createEnv();
		writeProgress(root, 'review_c_correctness_round1.md', lensReport([]));

		const result = run(root, mergeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_<lens>/);
	});
});

describe('finding verification', () => {
	function threeCriticals(root) {
		writeLens(root, 'correctness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', line: 1, endLine: 1, claim: 'alpha broken', evidence: 'ea' }),
			finding({ severity: 'CRITICAL', category: 'Error Handling', file: 'src/b.ts', line: 1, endLine: 1, claim: 'beta swallowed', evidence: 'eb' }),
			finding({ severity: 'CRITICAL', category: 'Async', file: 'src/c.ts', line: 1, endLine: 1, claim: 'gamma racing', evidence: 'ec' }),
		]);
	}

	test('lists every CRITICAL in a verifiable category as needing verification', () => {
		const root = createEnv();
		threeCriticals(root);
		writeLens(root, 'conventions', [
			finding({ severity: 'CRITICAL', category: 'Naming', file: 'src/n.ts', claim: 'naming breach', evidence: 'en' }),
			finding({ severity: 'WARNING', category: 'Security', file: 'src/w.ts', claim: 'warning only', evidence: 'ew' }),
			finding({ severity: 'CRITICAL', category: 'Security', file: 'src/d.ts', claim: 'deferred critical', evidence: 'ed', deferred: true }),
		]);

		const merge = succeed(run(root, mergeArgs()));

		assert.match(merge.stdout, /Needs verification: F1 F2 F3\n$/);
		assert.match(readProgress(root, 'review_c_merged.md'), /### Needs Verification\n- F1\n- F2\n- F3\n/);
	});

	test('drops REFUTED, downgrades UNPROVEN to WARNING and keeps CONFIRMED', () => {
		const root = createEnv();
		threeCriticals(root);

		const { finalize } = mergeThenFinalize(root, { verdicts: { F1: 'REFUTED', F2: 'UNPROVEN', F3: 'CONFIRMED' } });

		const kept = consolidatedFindings(root);
		assert.deepEqual(
			kept.map((entry) => entry.id),
			['F2', 'F3'],
		);
		assert.equal(findingById(kept, 'F2').severity, 'WARNING');
		assert.equal(findingById(kept, 'F2').verification, 'UNPROVEN');
		assert.equal(findingById(kept, 'F3').severity, 'CRITICAL');
		assert.equal(findingById(kept, 'F3').verification, 'CONFIRMED');
		assert.match(
			refutedSection(root, 'review_c.md'),
			/^- F1 — CRITICAL Correctness `src\/a\.ts:1` \(owner correctness\) — alpha broken — proof: reproduced by running the code$/,
		);
		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
	});

	test('an UNPROVEN critical does not block approval', () => {
		const root = createEnv();
		writeLens(root, 'security', [finding({ severity: 'CRITICAL', category: 'Security', claim: 'maybe leaks', evidence: 'x' })]);

		const { finalize } = mergeThenFinalize(root, { verdicts: { F1: 'UNPROVEN' } });

		assert.equal(verdictOf(finalize), 'APPROVED');
		assert.equal(consolidatedFindings(root)[0].severity, 'WARNING');
	});
});

describe('panel verdict', () => {
	test('is APPROVED when every CRITICAL was refuted', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ severity: 'CRITICAL', category: 'Correctness', claim: 'wrong claim', evidence: 'x' })]);

		const { finalize } = mergeThenFinalize(root, { verdicts: { F1: 'REFUTED' } });

		assert.equal(verdictOf(finalize), 'APPROVED');
		assert.deepEqual(consolidatedFindings(root), []);
		assert.match(readProgress(root, 'review_c.md'), /### Verdict: APPROVED/);
	});

	test('is APPROVED with only warnings', () => {
		const root = createEnv();
		writeLens(root, 'conventions', [finding({ claim: 'tiny nit', evidence: 'x' })]);

		const { finalize } = mergeThenFinalize(root);

		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('is APPROVED when the only CRITICAL is deferred, and lists it under Deferred Notes with an id', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({
				severity: 'CRITICAL',
				category: 'Correctness',
				file: 'src/later.ts',
				line: 4,
				endLine: 4,
				claim: 'handled in a later task',
				evidence: 'x',
				deferred: true,
			}),
		]);

		const { merge, finalize } = mergeThenFinalize(root);

		assert.match(merge.stdout, /Needs verification: none/);
		assert.equal(verdictOf(finalize), 'APPROVED');
		const [entry] = consolidatedFindings(root);
		assert.equal(entry.id, 'F1');
		assert.equal(entry.deferred, true);
		assert.match(
			readProgress(root, 'review_c.md'),
			/### Deferred Notes[^\n]*\n- F1 — `src\/later\.ts:4` — handled in a later task \(owner correctness\)/,
		);
	});

	test('is CHANGES_REQUESTED while a CONFIRMED CRITICAL remains', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ severity: 'CRITICAL', category: 'Correctness', claim: 'real bug', evidence: 'x' })]);

		const { finalize } = mergeThenFinalize(root, { verdicts: { F1: 'CONFIRMED' } });

		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
		assert.match(readProgress(root, 'review_c.md'), /### Verdict: CHANGES_REQUESTED/);
	});
});

describe('delta round resolution join', () => {
	function playDeltaRound(root, { f1, f2 }) {
		writeLens(root, 'correctness', [], [{ id: 'F1', state: f1.state, evidence: f1.evidence }]);
		writeLens(root, 'security', [], [{ id: 'F2', state: f2.state, evidence: f2.evidence }]);
		return mergeThenFinalize(root, { previous: previousPath(1) });
	}

	test('joins the owner resolutions and approves when every prior CRITICAL is resolved', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);

		const { finalize } = playDeltaRound(root, {
			f1: { state: 'Resolved', evidence: 'guard added at src/a.ts:5' },
			f2: { state: 'Resolved', evidence: 'escaped at src/b.ts:7' },
		});

		const entries = consolidatedFindings(root);
		assert.equal(findingById(entries, 'F1').state, 'Resolved');
		assert.equal(findingById(entries, 'F1').resolutionEvidence, 'guard added at src/a.ts:5');
		assert.equal(findingById(entries, 'F2').state, 'Resolved');
		assert.equal(verdictOf(finalize), 'APPROVED');
		assert.match(readProgress(root, 'review_c.md'), /### Prior Findings Resolution/);
	});

	test('counts a prior CRITICAL whose repro passes on current code as resolved', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);

		const { finalize } = playDeltaRound(root, {
			f1: { state: 'Resolved', evidence: 'repro test apps/backend/tests/a.test.ts passes on the current code' },
			f2: { state: 'Resolved', evidence: 'escaped at src/b.ts:7' },
		});

		const entries = consolidatedFindings(root);
		assert.equal(findingById(entries, 'F1').state, 'Resolved');
		assert.equal(findingById(entries, 'F1').resolutionEvidence, 'repro test apps/backend/tests/a.test.ts passes on the current code');
		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('counts a prior CRITICAL recorded as No longer applicable as resolved', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);

		const { finalize } = playDeltaRound(root, {
			f1: { state: 'No longer applicable', evidence: 'the code path was removed' },
			f2: { state: 'Resolved', evidence: 'escaped at src/b.ts:7' },
		});

		const entries = consolidatedFindings(root);
		assert.equal(findingById(entries, 'F1').state, 'No longer applicable');
		assert.equal(findingById(entries, 'F1').resolutionEvidence, 'the code path was removed');
		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('stays CHANGES_REQUESTED while a prior CRITICAL is not resolved', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);

		const { finalize } = playDeltaRound(root, {
			f1: { state: 'Resolved', evidence: 'guard added' },
			f2: { state: 'Not resolved', evidence: 'still leaks at src/b.ts:7' },
		});

		assert.equal(findingById(consolidatedFindings(root), 'F2').state, 'Not resolved');
		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
	});

	test('ignores a resolution row written by a lens that does not own the finding', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(
			root,
			'correctness',
			[],
			[
				{ id: 'F1', state: 'Resolved', evidence: 'owner says fixed' },
				{ id: 'F2', state: 'Resolved', evidence: 'wrong lens says fixed' },
			],
		);
		writeLens(root, 'security', [], [{ id: 'F2', state: 'Not resolved', evidence: 'owner says open' }]);

		const { finalize } = mergeThenFinalize(root, { previous: previousPath(1) });

		assert.equal(findingById(consolidatedFindings(root), 'F2').state, 'Not resolved');
		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
	});

	test('fails naming the finding and its owner lens when the owner resolution row is missing', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Resolved', evidence: 'fixed' }]);
		writeLens(root, 'security', [], []);
		succeed(run(root, mergeArgs(previousPath(1))));

		const result = run(root, finalizeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /F2/);
		assert.match(result.stderr, /security/);
		assert.match(result.stderr, /resolution/);
	});

	test('fails when a resolution row names no prior finding', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(
			root,
			'correctness',
			[],
			[
				{ id: 'F1', state: 'Resolved', evidence: 'fixed' },
				{ id: 'F9', state: 'Resolved', evidence: 'invented' },
			],
		);
		writeLens(root, 'security', [], [{ id: 'F2', state: 'Resolved', evidence: 'fixed' }]);
		succeed(run(root, mergeArgs(previousPath(1))));

		const result = run(root, finalizeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /F9/);
	});
});

describe('stale reports of earlier rounds', () => {
	test('a stale lens report is not read in a delta round and its findings do not reappear as new', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', line: 5, endLine: 5, claim: 'alpha breaks', evidence: 'ev-a' }),
		]);
		writeLens(root, 'conventions_web', [finding({ category: 'Naming', file: 'apps/web/n.ts', claim: 'later nit', evidence: 'en', deferred: true })]);
		mergeThenFinalize(root, { verdicts: { F1: 'CONFIRMED' } });
		closeRound(root, 1);
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Resolved', evidence: 'fixed' }]);

		const { merge, finalize } = mergeThenFinalize(root, { previous: previousPath(1) });

		assert.deepEqual(mergedFindings(root), []);
		assert.doesNotMatch(readProgress(root, 'review_c_merged.md'), /conventions_web/);
		assert.match(merge.stdout, /Needs verification: none/);
		assert.deepEqual(
			consolidatedFindings(root).map((entry) => entry.id),
			['F1', 'F2'],
		);
		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('a stale verifier report is not applied to any current finding', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', line: 5, endLine: 5, claim: 'alpha breaks', evidence: 'ev-a' }),
		]);
		mergeThenFinalize(root, { verdicts: { F1: 'CONFIRMED' } });
		closeRound(root, 1);
		writeProgress(root, 'review_c_verify_F1_round1.md', verifierReport('F1', 'REFUTED'));
		writeLens(
			root,
			'correctness',
			[finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/b.ts', line: 9, endLine: 9, claim: 'beta breaks', evidence: 'ev-b' })],
			[{ id: 'F1', state: 'Not resolved', evidence: 'still open' }],
		);

		const { merge } = mergeThenFinalize(root, { previous: previousPath(1), verdicts: { F2: 'CONFIRMED' } });

		assert.match(merge.stdout, /Needs verification: F2/);
		const entries = consolidatedFindings(root);
		assert.equal(findingById(entries, 'F1').verification, 'CONFIRMED');
		assert.equal(findingById(entries, 'F1').severity, 'CRITICAL');
		assert.equal(refutedSection(root, 'review_c.md'), 'None.');
	});

	test('a stale verifier report never stands in for a missing current verifier report', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', line: 5, endLine: 5, claim: 'alpha breaks', evidence: 'ev-a' }),
		]);
		mergeThenFinalize(root, { verdicts: { F1: 'CONFIRMED' } });
		closeRound(root, 1);
		writeProgress(root, 'review_c_verify_F2_round1.md', verifierReport('F2', 'CONFIRMED'));
		writeLens(
			root,
			'correctness',
			[finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/b.ts', line: 9, endLine: 9, claim: 'beta breaks', evidence: 'ev-b' })],
			[{ id: 'F1', state: 'Not resolved', evidence: 'still open' }],
		);
		succeed(run(root, mergeArgs(previousPath(1))));

		const result = run(root, finalizeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_verify_F2\.md/);
	});
});

describe('stable ids across rounds', () => {
	test('prior findings keep their ids and a new finding gets an id above a refuted-only highest id', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root, { F1: 'CONFIRMED', F2: 'REFUTED' });
		const roundOneRefuted = refutedSection(root, 'review_c_round1.md');
		assert.match(roundOneRefuted, /^- F2 — CRITICAL Security `src\/b\.ts:7` \(owner security\) — beta leaks — proof: /);
		writeLens(
			root,
			'correctness',
			[finding({ file: 'src/c.ts', claim: 'fresh nit', evidence: 'ec' })],
			[{ id: 'F1', state: 'Resolved', evidence: 'fixed' }],
		);

		const { finalize } = mergeThenFinalize(root, { previous: previousPath(1) });

		assert.deepEqual(
			mergedFindings(root).map((entry) => entry.id),
			['F3'],
		);
		assert.deepEqual(
			consolidatedFindings(root).map((entry) => entry.id),
			['F1', 'F3'],
		);
		assert.equal(refutedSection(root, 'review_c.md'), roundOneRefuted);
		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('a resolved prior finding with the highest id stays in the block and round 3 starts at F3', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Not resolved', evidence: 'still open' }]);
		writeLens(root, 'security', [], [{ id: 'F2', state: 'Resolved', evidence: 'escaped' }]);
		const roundTwo = mergeThenFinalize(root, { previous: previousPath(1) });
		assert.equal(verdictOf(roundTwo.finalize), 'CHANGES_REQUESTED');
		closeRound(root, 2);
		writeLens(
			root,
			'correctness',
			[finding({ file: 'src/c.ts', claim: 'fresh nit', evidence: 'ec' })],
			[{ id: 'F1', state: 'Resolved', evidence: 'fixed now' }],
		);

		const roundThree = mergeThenFinalize(root, { previous: previousPath(2) });

		assert.deepEqual(
			mergedFindings(root).map((entry) => entry.id),
			['F3'],
		);
		const entries = consolidatedFindings(root);
		assert.deepEqual(
			entries.map((entry) => entry.id),
			['F1', 'F2', 'F3'],
		);
		assert.equal(findingById(entries, 'F2').state, 'Resolved');
		assert.equal(findingById(entries, 'F2').resolutionEvidence, 'escaped');
		assert.equal(findingById(entries, 'F1').state, 'Resolved');
		assert.equal(verdictOf(roundThree.finalize), 'APPROVED');
	});

	test('finalize fails when merge ran without the --previous that finalize receives', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Resolved', evidence: 'fixed' }]);
		writeLens(root, 'security', [], [{ id: 'F2', state: 'Resolved', evidence: 'fixed' }]);
		succeed(run(root, mergeArgs()));

		const result = run(root, finalizeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /--previous/);
	});

	test('rejects a --previous that names the current consolidated report', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Resolved', evidence: 'fixed' }]);

		const result = run(root, mergeArgs('openspec/progress/review_c.md'));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c\.md/);
	});
});

describe('determinism', () => {
	test('re-running finalize --previous after review_c.md was written gives byte-identical output', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root);
		writeLens(
			root,
			'correctness',
			[finding({ file: 'src/c.ts', claim: 'fresh nit', evidence: 'ec' })],
			[{ id: 'F1', state: 'Resolved', evidence: 'fixed' }],
		);
		writeLens(root, 'security', [], [{ id: 'F2', state: 'No longer applicable', evidence: 'repro passes' }]);
		const first = mergeThenFinalize(root, { previous: previousPath(1) });
		const firstReport = readProgress(root, 'review_c.md');

		const second = succeed(run(root, finalizeArgs(previousPath(1))));

		assert.equal(readProgress(root, 'review_c.md'), firstReport);
		assert.equal(second.stdout, first.finalize.stdout);
	});

	test('two merge and two finalize runs over the same reports give byte-identical files', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [
			finding({
				severity: 'CRITICAL',
				category: 'Correctness',
				file: 'src/a.ts',
				line: 1,
				endLine: 1,
				claim: 'alpha',
				evidence: 'ea',
				repro: 'x.test.ts',
			}),
			finding({ category: 'Correctness', file: 'src/b.ts', line: 1, endLine: 1, claim: 'beta', evidence: 'eb' }),
		]);
		writeLens(root, 'tests_web', [finding({ file: 'apps/web/w.ts', claim: 'gamma', evidence: 'ea' })]);
		succeed(run(root, mergeArgs()));
		const mergedOnce = readProgress(root, 'review_c_merged.md');
		writeVerifier(root, 'F1', 'CONFIRMED');
		const finalizeOnce = succeed(run(root, finalizeArgs()));
		const consolidatedOnce = readProgress(root, 'review_c.md');

		succeed(run(root, mergeArgs()));
		const finalizeTwice = succeed(run(root, finalizeArgs()));

		assert.equal(readProgress(root, 'review_c_merged.md'), mergedOnce);
		assert.equal(readProgress(root, 'review_c.md'), consolidatedOnce);
		assert.equal(finalizeTwice.stdout, finalizeOnce.stdout);
		assert.ok(consolidatedOnce.endsWith('\n'));
	});

	test('the order of findings inside a lens report does not change the output', () => {
		const alpha = finding({ category: 'Correctness', file: 'src/a.ts', line: 1, endLine: 1, claim: 'alpha broken', evidence: 'ea' });
		const beta = finding({ category: 'Correctness', file: 'src/b.ts', line: 1, endLine: 1, claim: 'beta broken', evidence: 'eb' });
		const gamma = finding({ category: 'Correctness', file: 'src/c.ts', line: 1, endLine: 1, claim: 'gamma broken', evidence: 'ec' });
		const forward = createEnv();
		const backward = createEnv();
		writeLens(forward, 'correctness', [alpha, beta, gamma]);
		writeLens(backward, 'correctness', [gamma, beta, alpha]);

		succeed(run(forward, mergeArgs()));
		succeed(run(backward, mergeArgs()));

		assert.equal(readProgress(forward, 'review_c_merged.md'), readProgress(backward, 'review_c_merged.md'));
	});
});

describe('--unverified', () => {
	function criticalNeedingVerification(root) {
		writeLens(root, 'correctness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', line: 3, endLine: 3, claim: 'alpha broken', evidence: 'ea' }),
		]);
		succeed(run(root, mergeArgs()));
	}

	test('accepts the missing verifier report, keeps the severity and marks the finding unverified', () => {
		const root = createEnv();
		criticalNeedingVerification(root);

		const result = succeed(run(root, finalizeArgs(undefined, ['F1'])));

		const [entry] = consolidatedFindings(root);
		assert.equal(entry.severity, 'CRITICAL');
		assert.equal(entry.verification, 'UNVERIFIED');
		assert.equal(verdictOf(result), 'CHANGES_REQUESTED');
	});

	test('rejects an id that needs no verification', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeVerifier(root, 'F1', 'CONFIRMED');

		const result = run(root, finalizeArgs(undefined, ['F1', 'F2']));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /F2/);
	});

	test('an existing verifier report wins over --unverified', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeVerifier(root, 'F1', 'REFUTED');

		const result = succeed(run(root, finalizeArgs(undefined, ['F1'])));

		assert.deepEqual(consolidatedFindings(root), []);
		assert.equal(verdictOf(result), 'APPROVED');
	});

	test('accepts the in-progress skeleton a dead verifier left, keeps the severity and marks the finding unverified', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeProgress(root, 'review_c_verify_F1.md', ['Status: in progress', '', '## Verification', '', '## Proof', ''].join('\n'));

		const result = succeed(run(root, finalizeArgs(undefined, ['F1'])));

		const [entry] = consolidatedFindings(root);
		assert.equal(entry.severity, 'CRITICAL');
		assert.equal(entry.verification, 'UNVERIFIED');
		assert.equal(verdictOf(result), 'CHANGES_REQUESTED');
	});

	test('accepts a finished verifier report without a verdict block, keeps the severity and marks the finding unverified', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeProgress(root, 'review_c_verify_F1.md', ['Status: done', '', '## Verification', '', 'no verdict block here', ''].join('\n'));

		const result = succeed(run(root, finalizeArgs(undefined, ['F1'])));

		const [entry] = consolidatedFindings(root);
		assert.equal(entry.severity, 'CRITICAL');
		assert.equal(entry.verification, 'UNVERIFIED');
		assert.equal(verdictOf(result), 'CHANGES_REQUESTED');
	});

	test('accepts a verifier report whose verdict id mismatches, keeps the severity and marks the finding unverified', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeProgress(root, 'review_c_verify_F1.md', verifierReport('F9', 'REFUTED'));

		const result = succeed(run(root, finalizeArgs(undefined, ['F1'])));

		const [entry] = consolidatedFindings(root);
		assert.equal(entry.severity, 'CRITICAL');
		assert.equal(entry.verification, 'UNVERIFIED');
		assert.equal(verdictOf(result), 'CHANGES_REQUESTED');
	});

	test('rejects an in-progress verifier skeleton without --unverified, naming the report and the id', () => {
		const root = createEnv();
		criticalNeedingVerification(root);
		writeProgress(root, 'review_c_verify_F1.md', ['Status: in progress', '', '## Verification', '', '## Proof', ''].join('\n'));

		const result = run(root, finalizeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_verify_F1\.md/);
		assert.match(result.stderr, /F1/);
		assert.match(result.stderr, /--unverified/);
	});
});

describe('delta round owner lens contract', () => {
	function playCorrectnessHarnessRoundOne(root) {
		writeLens(root, 'correctness_harness', [
			finding({
				severity: 'CRITICAL',
				category: 'Correctness',
				file: 'scripts/a.mjs',
				line: 5,
				endLine: 5,
				claim: 'alpha breaks',
				evidence: 'ev-a',
			}),
		]);
		mergeThenFinalize(root, { verdicts: { F1: 'CONFIRMED' } });
		closeRound(root, 1);
	}

	test('merge fails naming the owner lens report that omits its resolutions row', () => {
		const root = createEnv();
		playCorrectnessHarnessRoundOne(root);
		writeLens(root, 'correctness_harness', []);

		const result = run(root, mergeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_correctness_harness\.md/);
		assert.match(result.stderr, /F1/);
		assert.match(result.stderr, /resolution/);
	});

	test('merge fails naming the expected owner lens report when it is missing in the delta round', () => {
		const root = createEnv();
		playCorrectnessHarnessRoundOne(root);
		writeLens(root, 'conventions_harness', []);

		const result = run(root, mergeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_correctness_harness\.md/);
	});
});

describe('polish round reviewed by the correctness lens', () => {
	const CONVENTIONS_FILE_A = 'apps/web/src/a.tsx';
	const CONVENTIONS_FILE_B = 'apps/web/src/b.tsx';
	const WEB_TESTS_FILE = 'apps/web/src/c.test.tsx';
	const BACKEND_TESTS_FILE = 'apps/backend/tests/d.test.ts';

	function playWarningRoundOne(root, testsFile = WEB_TESTS_FILE) {
		writeLens(root, 'correctness_web', []);
		writeLens(root, 'conventions_web', [
			finding({
				category: 'Naming',
				file: CONVENTIONS_FILE_A,
				line: 4,
				endLine: 4,
				claim: 'alpha helper name breaks the convention',
				evidence: 'ev-a',
			}),
			finding({ category: 'Naming', file: CONVENTIONS_FILE_B, line: 8, endLine: 8, claim: 'beta prop name breaks the convention', evidence: 'ev-b' }),
		]);
		writeLens(root, 'tests', [
			finding({ category: 'Test coverage', file: testsFile, line: 12, endLine: 12, claim: 'gamma empty state has no test', evidence: 'ev-c' }),
		]);
		const { finalize } = mergeThenFinalize(root);
		assert.equal(verdictOf(finalize), 'APPROVED');
		closeRound(root, 1);
		return new Map(consolidatedFindings(root).map((entry) => [entry.file, entry.id]));
	}

	function polish(args) {
		return [...args, '--polish'];
	}

	function assertRejectedFlag(result) {
		assert.equal(result.status, 1);
		assert.doesNotMatch(result.stderr, /needs a value|unknown argument/);
	}

	test('should reject merge --polish when it runs without --previous', () => {
		const root = createEnv();
		writeLens(root, 'correctness_web', [], []);

		const result = run(root, polish(mergeArgs()));

		assertRejectedFlag(result);
		assert.match(result.stderr, /--polish/);
		assert.match(result.stderr, /--previous/);
	});

	test('should reject finalize --polish when it runs without --previous', () => {
		const root = createEnv();
		writeLens(root, 'correctness_web', []);
		succeed(run(root, mergeArgs()));

		const result = run(root, polish(finalizeArgs()));

		assertRejectedFlag(result);
		assert.match(result.stderr, /--polish/);
		assert.match(result.stderr, /--previous/);
	});

	test('should reject finalize --polish when merge ran without --polish', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'conventions_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);
		writeLens(root, 'tests', [], [{ id: ids.get(WEB_TESTS_FILE), state: 'Resolved', evidence: 'test added' }]);
		succeed(run(root, mergeArgs(previousPath(1))));
		const consolidatedBefore = readProgress(root, 'review_c.md');

		const result = run(root, polish(finalizeArgs(previousPath(1))));

		assertRejectedFlag(result);
		assert.match(result.stderr, /--polish/);
		assert.match(result.stderr, /merge/);
		assert.equal(readProgress(root, 'review_c.md'), consolidatedBefore);
	});

	test('should reject finalize without --polish when merge ran with --polish', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);
		succeed(run(root, polish(mergeArgs(previousPath(1)))));
		const consolidatedBefore = readProgress(root, 'review_c.md');

		const result = run(root, finalizeArgs(previousPath(1)));

		assertRejectedFlag(result);
		assert.match(result.stderr, /--polish/);
		assert.match(result.stderr, /merge/);
		assert.equal(readProgress(root, 'review_c.md'), consolidatedBefore);
	});

	test('should resolve conventions-owned and tests-owned warnings from the web correctness lens alone when merge and finalize run with --polish', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'helper renamed at apps/web/src/a.tsx:4' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Not resolved', evidence: 'prop still misnamed at apps/web/src/b.tsx:8' },
				{ id: ids.get(WEB_TESTS_FILE), state: 'Resolved', evidence: 'empty state test added' },
			],
		);

		const merge = run(root, polish(mergeArgs(previousPath(1))));
		assert.equal(merge.status, 0, merge.stderr);
		const finalize = run(root, polish(finalizeArgs(previousPath(1))));
		assert.equal(finalize.status, 0, finalize.stderr);

		const entries = consolidatedFindings(root);
		const conventionsA = findingById(entries, ids.get(CONVENTIONS_FILE_A));
		const conventionsB = findingById(entries, ids.get(CONVENTIONS_FILE_B));
		const testsOwned = findingById(entries, ids.get(WEB_TESTS_FILE));
		assert.deepEqual(
			[conventionsA, conventionsB, testsOwned].map((entry) => [entry.lens, entry.env, entry.state, entry.resolutionEvidence]),
			[
				['conventions', 'web', 'Resolved', 'helper renamed at apps/web/src/a.tsx:4'],
				['conventions', 'web', 'Not resolved', 'prop still misnamed at apps/web/src/b.tsx:8'],
				['tests', null, 'Resolved', 'empty state test added'],
			],
		);
		assert.equal(verdictOf(finalize), 'APPROVED');
		assert.match(readProgress(root, 'review_c.md'), /### Prior Findings Resolution/);
	});

	test('should fail merge --polish naming the web correctness lens report when only the owner lens reports judge the prior findings', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'conventions_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);
		writeLens(root, 'tests', [], [{ id: ids.get(WEB_TESTS_FILE), state: 'Resolved', evidence: 'test added' }]);

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assertRejectedFlag(result);
		assert.match(result.stderr, /review_c_correctness_web\.md/);
	});

	test('should fail merge --polish naming the web correctness lens report and the finding when that report has no row for a tests-owned warning', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assertRejectedFlag(result);
		assert.match(result.stderr, /review_c_correctness_web\.md/);
		assert.match(result.stderr, new RegExp(`\\b${ids.get(WEB_TESTS_FILE)}\\b`));
	});

	test('should print exactly the missing resolution row error and exit 1 when merge --polish finds a judge report with no row for an open prior finding', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assert.deepEqual(
			{ status: result.status, stderr: result.stderr },
			{
				status: 1,
				stderr: `review-consolidate: openspec/progress/review_c_correctness_web.md: no resolution row for prior finding ${ids.get(WEB_TESTS_FILE)}; under --polish this lens judges it\n`,
			},
		);
	});

	test('should fail merge --polish naming the backend correctness lens report when a block-level tests warning sits in a backend file', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root, BACKEND_TESTS_FILE);
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assertRejectedFlag(result);
		assert.match(result.stderr, /review_c_correctness_backend\.md/);
		assert.match(result.stderr, new RegExp(`\\b${ids.get(BACKEND_TESTS_FILE)}\\b`));
	});

	test('should resolve a block-level tests warning in a backend file from the backend correctness lens when merge and finalize run with --polish', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root, BACKEND_TESTS_FILE);
		writeLens(
			root,
			'correctness_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(BACKEND_TESTS_FILE), state: 'Not resolved', evidence: 'web lens is not the judge' },
			],
		);
		writeLens(root, 'correctness_backend', [], [{ id: ids.get(BACKEND_TESTS_FILE), state: 'Resolved', evidence: 'backend test added' }]);

		const merge = run(root, polish(mergeArgs(previousPath(1))));
		assert.equal(merge.status, 0, merge.stderr);
		const finalize = run(root, polish(finalizeArgs(previousPath(1))));
		assert.equal(finalize.status, 0, finalize.stderr);

		const testsOwned = findingById(consolidatedFindings(root), ids.get(BACKEND_TESTS_FILE));
		assert.deepEqual([testsOwned.state, testsOwned.resolutionEvidence], ['Resolved', 'backend test added']);
		assert.equal(verdictOf(finalize), 'APPROVED');
	});

	test('should still fail merge without --polish when only the correctness lens judges a conventions-owned prior finding', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);

		const result = run(root, mergeArgs(previousPath(1)));

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_(tests|conventions_web)\.md: not found; it is the owner lens report/);
	});

	test('should reject merge when --polish is given twice', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root);
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);

		const mergedBefore = readProgress(root, 'review_c_merged.md');

		const result = run(root, polish(polish(mergeArgs(previousPath(1)))));

		assert.deepEqual(
			{ status: result.status, stderr: result.stderr, merged: readProgress(root, 'review_c_merged.md') },
			{ status: 1, stderr: 'review-consolidate: --polish given more than once\n', merged: mergedBefore },
		);
	});

	test('should fail merge --polish with the full delta panel fall-back message when a block-level warning sits in a file under no environment', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root, 'README.md');
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);

		const mergedBefore = readProgress(root, 'review_c_merged.md');

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assert.equal(result.status, 1);
		assert.equal(
			result.stderr,
			`review-consolidate: ${ids.get('README.md')}: no environment holds README.md; run this round's merge and finalize without --polish (full delta panel)\n`,
		);
		assert.equal(readProgress(root, 'review_c_merged.md'), mergedBefore);
	});

	test('should fail merge --polish with the full delta panel fall-back message when a block-level warning has no file', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root, null);
		writeLens(
			root,
			'correctness_web',
			[],
			[...ids.values()].map((id) => ({ id, state: 'Resolved', evidence: 'fixed in the polish diff' })),
		);

		const result = run(root, polish(mergeArgs(previousPath(1))));

		assert.equal(result.status, 1);
		assert.equal(
			result.stderr,
			`review-consolidate: ${ids.get(null)}: no environment holds a finding with no file; run this round's merge and finalize without --polish (full delta panel)\n`,
		);
	});

	test('should consolidate the same polish round with the full delta panel without --polish after merge --polish failed on a file under no environment', () => {
		const root = createEnv();
		const ids = playWarningRoundOne(root, 'README.md');
		writeLens(root, 'correctness_web', [], []);
		writeLens(
			root,
			'conventions_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);
		writeLens(root, 'tests', [], [{ id: ids.get('README.md'), state: 'Resolved', evidence: 'readme test added' }]);
		assert.equal(run(root, polish(mergeArgs(previousPath(1)))).status, 1);

		const { finalize } = mergeThenFinalize(root, { previous: previousPath(1) });

		assert.equal(verdictOf(finalize), 'APPROVED');
		assert.deepEqual(
			consolidatedFindings(root).map((entry) => entry.state),
			['Resolved', 'Resolved', 'Resolved'],
		);
		assert.doesNotMatch(readProgress(root, 'review_c_merged.md'), /^### Polish Review$/m);
	});

	test('should resolve a block-level tests warning in a harness file from the harness correctness lens when merge and finalize run with --polish', () => {
		const root = createEnv();
		const harnessFile = 'scripts/harness/e.test.mjs';
		const ids = playWarningRoundOne(root, harnessFile);
		writeLens(
			root,
			'correctness_web',
			[],
			[
				{ id: ids.get(CONVENTIONS_FILE_A), state: 'Resolved', evidence: 'renamed' },
				{ id: ids.get(CONVENTIONS_FILE_B), state: 'Resolved', evidence: 'renamed' },
			],
		);
		writeLens(root, 'correctness_harness', [], [{ id: ids.get(harnessFile), state: 'Resolved', evidence: 'harness row added' }]);

		const merge = run(root, polish(mergeArgs(previousPath(1))));
		assert.equal(merge.status, 0, merge.stderr);
		assert.match(readProgress(root, 'review_c_merged.md'), /^### Polish Review\n- yes$/m);
		const finalize = run(root, polish(finalizeArgs(previousPath(1))));
		assert.equal(finalize.status, 0, finalize.stderr);

		const testsOwned = findingById(consolidatedFindings(root), ids.get(harnessFile));
		assert.deepEqual([testsOwned.state, testsOwned.resolutionEvidence], ['Resolved', 'harness row added']);
	});
});

describe('deferred note merged with a non-deferred finding', () => {
	test('a deferred CRITICAL note does not turn a merged WARNING into a blocking CRITICAL', () => {
		const root = createEnv();
		writeLens(root, 'correctness_web', [
			finding({
				severity: 'WARNING',
				category: 'Correctness',
				file: 'src/a.ts',
				line: 10,
				endLine: 10,
				claim: 'retry loop has no upper bound on attempts',
				evidence: 'e1',
			}),
		]);
		writeLens(root, 'conventions_web', [
			finding({
				severity: 'CRITICAL',
				category: 'Naming',
				file: 'src/a.ts',
				line: 12,
				endLine: 12,
				claim: 'retry loop magic number bound',
				evidence: 'e2',
				deferred: true,
			}),
		]);

		const { finalize } = mergeThenFinalize(root);

		assert.equal(verdictOf(finalize), 'APPROVED');
		const entries = consolidatedFindings(root);
		assert.ok(entries.some((entry) => entry.deferred === true && entry.severity === 'CRITICAL'));
		assert.ok(entries.some((entry) => entry.deferred === false && entry.severity === 'WARNING' && entry.claim.includes('upper bound')));
	});
});

describe('failures', () => {
	test('exits non-zero naming the lens report that misses its json findings block', () => {
		const root = createEnv();
		writeProgress(root, 'review_c_correctness.md', '## Review\n\nNo machine readable block here.\n');

		const result = run(root, mergeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_correctness\.md/);
		assert.match(result.stderr, /json findings/);
	});

	test('exits non-zero naming the lens report whose findings block is not valid JSON', () => {
		const root = createEnv();
		writeProgress(root, 'review_c_security.md', '```json findings\n[{"severity":\n```\n');

		const result = run(root, mergeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_security\.md/);
	});

	test('exits non-zero naming the lens report whose finding misses a key', () => {
		const root = createEnv();
		const { repro, ...incomplete } = finding();
		writeProgress(root, 'review_c_tests.md', lensReport([incomplete]));

		const result = run(root, mergeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_tests\.md/);
		assert.match(result.stderr, /repro/);
	});

	test('exits non-zero naming the missing verifier report and its id', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ severity: 'CRITICAL', category: 'Security', claim: 'leak', evidence: 'x' })]);
		succeed(run(root, mergeArgs()));

		const result = run(root, finalizeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /F1/);
		assert.match(result.stderr, /review_c_verify_F1\.md/);
	});

	test('exits non-zero naming a verifier report whose id does not match its file', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding({ severity: 'CRITICAL', category: 'Security', claim: 'leak', evidence: 'x' })]);
		succeed(run(root, mergeArgs()));
		writeProgress(root, 'review_c_verify_F1.md', verifierReport('F7', 'CONFIRMED'));

		const result = run(root, finalizeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_verify_F1\.md/);
	});

	test('exits non-zero naming the merged report when finalize runs before merge', () => {
		const root = createEnv();

		const result = run(root, finalizeArgs());

		assert.equal(result.status, 1);
		assert.match(result.stderr, /review_c_merged\.md/);
	});

	test('exits non-zero on an unknown subcommand and on a missing --change', () => {
		const root = createEnv();

		assert.equal(run(root, ['nonsense', '--change', CHANGE]).status, 1);
		assert.equal(run(root, ['merge']).status, 1);
	});
});

describe('finalize metrics line', () => {
	function playMetricsRound(root) {
		writeLens(root, 'correctness_harness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/a.ts', claim: 'alpha refuted claim', evidence: 'ea' }),
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/b.ts', claim: 'beta unproven claim', evidence: 'eb' }),
			finding({ severity: 'WARNING', category: 'Style', file: 'src/c.ts', claim: 'gamma warning', evidence: 'ec' }),
		]);
		writeLens(root, 'security', [finding({ severity: 'CRITICAL', category: 'Security', file: 'src/d.ts', claim: 'delta leak', evidence: 'ed' })]);
		writeLens(root, 'tests', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/g.ts', claim: 'eta refuted test', evidence: 'eg' }),
		]);
		writeLens(root, 'conventions_harness', [
			finding({ severity: 'WARNING', category: 'Naming', file: 'src/e.ts', claim: 'epsilon naming', evidence: 'ee' }),
			finding({ severity: 'WARNING', category: 'Style', file: 'src/f.ts', claim: 'zeta style', evidence: 'ef' }),
		]);
		succeed(run(root, mergeArgs()));
		const idByFile = new Map(mergedFindings(root).map((entry) => [entry.file, entry.id]));
		for (const [file, verdict] of [
			['src/a.ts', 'REFUTED'],
			['src/b.ts', 'UNPROVEN'],
			['src/d.ts', 'CONFIRMED'],
			['src/g.ts', 'REFUTED'],
		]) {
			writeVerifier(root, idByFile.get(file), verdict);
		}
		return succeed(run(root, finalizeArgs()));
	}

	test('prints after the Verdict line the refuted count and the CRITICAL and WARNING counts of each lens left with findings, lenses sorted', () => {
		const root = createEnv();

		const finalize = playMetricsRound(root);

		const lines = finalize.stdout.split('\n');
		assert.deepEqual(lines.slice(0, 2), ['openspec/progress/review_c.md', 'Verdict: CHANGES_REQUESTED']);
		assert.equal(
			lines[2],
			'Metrics: refuted=2 conventions_harness=critical:0,warning:2 correctness_harness=critical:0,warning:2 security=critical:1,warning:0',
		);
		assert.equal(
			finalize.stdout,
			'openspec/progress/review_c.md\nVerdict: CHANGES_REQUESTED\nMetrics: refuted=2 conventions_harness=critical:0,warning:2 correctness_harness=critical:0,warning:2 security=critical:1,warning:0\n',
		);
		assert.doesNotMatch(readProgress(root, 'review_c.md'), /Metrics:/);
	});

	test('prints a metrics line with no lens token when no lens reported a finding', () => {
		const root = createEnv();
		writeLens(root, 'correctness_harness', []);
		writeLens(root, 'conventions_harness', []);

		const { finalize } = mergeThenFinalize(root);

		assert.equal(finalize.stdout, 'openspec/progress/review_c.md\nVerdict: APPROVED\nMetrics: refuted=0\n');
	});

	test('prints only the refuted count when every finding of the round was refuted', () => {
		const root = createEnv();
		writeLens(root, 'security', [finding({ severity: 'CRITICAL', category: 'Security', file: 'src/s.ts', claim: 'sigma leak', evidence: 'es' })]);
		writeLens(root, 'correctness_harness', [
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/t.ts', claim: 'tau crash', evidence: 'et' }),
		]);
		succeed(run(root, mergeArgs()));
		for (const { id } of mergedFindings(root)) writeVerifier(root, id, 'REFUTED');

		const finalize = succeed(run(root, finalizeArgs()));

		assert.equal(finalize.stdout.split('\n')[2], 'Metrics: refuted=2');
	});

	test('leaves the deferred notes out of the lens counts of a first round', () => {
		const root = createEnv();
		writeLens(root, 'correctness_harness', [
			finding({ severity: 'WARNING', category: 'Style', file: 'src/k.ts', claim: 'kappa warning', evidence: 'ek' }),
			finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/l.ts', claim: 'lambda later', evidence: 'el', deferred: true }),
			finding({ severity: 'WARNING', category: 'Style', file: 'src/m.ts', claim: 'mu later', evidence: 'em', deferred: true }),
		]);
		writeLens(root, 'conventions_harness', [
			finding({ severity: 'WARNING', category: 'Naming', file: 'src/n.ts', claim: 'nu later', evidence: 'en', deferred: true }),
		]);

		const { finalize } = mergeThenFinalize(root);

		assert.equal(finalize.stdout.split('\n')[2], 'Metrics: refuted=0 correctness_harness=critical:0,warning:1');
	});

	test('counts in a fix round only the findings and the refuted entries of that round, never the prior findings nor the refuted entries carried from the previous round', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root, { F1: 'CONFIRMED', F2: 'REFUTED' });
		writeLens(
			root,
			'correctness',
			[
				finding({ severity: 'CRITICAL', category: 'Correctness', file: 'src/p.ts', claim: 'pi refuted crash', evidence: 'ep' }),
				finding({ severity: 'WARNING', category: 'Style', file: 'src/q.ts', claim: 'rho warning', evidence: 'eq' }),
				finding({ severity: 'WARNING', category: 'Style', file: 'src/r.ts', claim: 'sigma later', evidence: 'er', deferred: true }),
			],
			[{ id: 'F1', state: 'Not resolved', evidence: 'still breaks at src/a.ts:5' }],
		);
		writeLens(root, 'security', [finding({ severity: 'CRITICAL', category: 'Security', file: 'src/s.ts', claim: 'tau leak', evidence: 'es' })]);
		succeed(run(root, mergeArgs(previousPath(1))));
		const idByFile = new Map(mergedFindings(root).map((entry) => [entry.file, entry.id]));
		writeVerifier(root, idByFile.get('src/p.ts'), 'REFUTED');
		writeVerifier(root, idByFile.get('src/s.ts'), 'CONFIRMED');

		const finalize = succeed(run(root, finalizeArgs(previousPath(1))));

		assert.equal(verdictOf(finalize), 'CHANGES_REQUESTED');
		assert.equal(finalize.stdout.split('\n')[2], 'Metrics: refuted=1 correctness=critical:0,warning:1 security=critical:1,warning:0');
	});

	test('prints a metrics line with no lens token in a fix round where every prior finding is resolved and no lens reports a new one', () => {
		const root = createEnv();
		playTwoCriticalRoundOne(root, { F1: 'CONFIRMED', F2: 'REFUTED' });
		writeLens(root, 'correctness', [], [{ id: 'F1', state: 'Resolved', evidence: 'guard added at src/a.ts:5' }]);

		const { finalize } = mergeThenFinalize(root, { previous: previousPath(1) });

		assert.equal(finalize.stdout, 'openspec/progress/review_c.md\nVerdict: APPROVED\nMetrics: refuted=0\n');
	});
});

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SYNTHETIC_ENVIRONMENTS = [
	{ id: 'shared', label: 'Shared', tasks_rank: 0, paths: ['packages/shared/', 'packages/ui/'] },
	{ id: 'backend', label: 'Backend', tasks_rank: 1, paths: ['apps/backend/'] },
	{ id: 'web', label: 'Web', tasks_rank: 2, paths: ['apps/web/'] },
	{ id: 'mobile', label: 'Mobile', tasks_rank: 2, paths: ['apps/mobile/'] },
];

function syntheticBinding() {
	const text = readFileSync(join(PACKAGE_ROOT, 'harness', 'project.yaml'), 'utf8').split('environments.harness.').join('environments.backend.');
	const binding = parseYaml(text);
	const [template] = binding.environments;
	binding.environments = SYNTHETIC_ENVIRONMENTS.map((environment) => ({ ...structuredClone(template), ...environment }));
	return binding;
}

function writeProject(binding) {
	const root = mkdtempSync(join(tmpdir(), 'review-consolidate-project-'));
	roots.push(root);
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

const SYNTHETIC_ROOT = writeProject(syntheticBinding());

function outcome(action) {
	try {
		return { value: action() };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	}
}

function bindingWithIntegrations(binding) {
	const next = structuredClone(binding);
	const web = next.environments.find((environment) => environment.id === 'web');
	assert.ok(web, 'the binding has no web environment');
	const ranks = next.environments.map((environment) => environment.tasks_rank).filter((rank) => Number.isFinite(rank));
	next.environments.push({ ...structuredClone(web), id: 'integrations', label: 'Integrations', tasks_rank: Math.max(...ranks) + 1 });
	return next;
}

describe('environment list from the project binding', () => {
	test('keeps the current environment order with harness last for the repository binding', () => {
		assert.deepEqual(
			outcome(() => environmentsFromBinding(loadProjectBinding(SYNTHETIC_ROOT))),
			{ value: ['shared', 'backend', 'web', 'mobile', 'harness'] },
		);
	});

	test('lists a new binding environment before harness', () => {
		assert.deepEqual(
			outcome(() => environmentsFromBinding(bindingWithIntegrations(loadProjectBinding(SYNTHETIC_ROOT)))),
			{ value: ['shared', 'backend', 'web', 'mobile', 'integrations', 'harness'] },
		);
	});

	test('should rank the lens reports by the binding of the resolved project root when the merge runs from a directory with no binding', () => {
		const root = createEnv();
		spawnSync('git', ['init', '-q', root], { encoding: 'utf8' });
		const subdirectory = join(root, 'apps', 'web');
		mkdirSync(subdirectory, { recursive: true });
		const shared = { category: 'Correctness', file: 'src/same.ts', line: 3, endLine: 3, claim: 'same subject breaks', evidence: 'same evidence' };
		for (const env of ['web', 'harness', 'mobile', 'backend', 'shared']) writeLens(root, `correctness_${env}`, [finding(shared)]);
		const result = run(root, mergeArgs(), subdirectory);
		assert.deepEqual(
			{
				status: result.status,
				binding: existsSync(join(subdirectory, 'harness', 'project.yaml')),
				sources: mergedFindings(root).map((entry) => entry.sources),
			},
			{
				status: 0,
				binding: false,
				sources: [['correctness_shared', 'correctness_backend', 'correctness_web', 'correctness_mobile', 'correctness_harness']],
			},
		);
	});
});

const BINDING_FILE = join('harness', 'project.yaml');
const REORDERED_RANKS = { mobile: 0, web: 1, backend: 2, shared: 3, integrations: 4 };
const REORDERED_ENVIRONMENTS = ['mobile', 'web', 'backend', 'shared', 'integrations', 'harness'];
const PR_CHANGE = 'pr-1';

function repositoryBinding() {
	return syntheticBinding();
}

function reorderedBindingWithIntegrations() {
	const binding = bindingWithIntegrations(repositoryBinding());
	for (const environment of binding.environments) {
		assert.ok(Object.hasOwn(REORDERED_RANKS, environment.id), `the binding has an environment ${environment.id} this fixture does not rank`);
		environment.tasks_rank = REORDERED_RANKS[environment.id];
	}
	return binding;
}

function harnessScriptsCopy({ installed, binding = repositoryBinding() }) {
	const root = createEnv();
	cpSync(join(PACKAGE_ROOT, 'scripts'), join(root, '.agent-factory', 'scripts'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, BINDING_FILE), stringifyYaml(binding, { lineWidth: 0 }));
	if (installed) symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return root;
}

function runCopy(root, args) {
	const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
	delete env.NODE_PATH;
	const result = spawnSync(process.execPath, [join(root, '.agent-factory', 'scripts', 'review-consolidate.mjs'), ...args], {
		cwd: root,
		env,
		encoding: 'utf8',
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('review consolidation outside an installed repository', () => {
	test('should merge the lens reports of a pull request when it runs from a copy of the harness scripts with no installed dependencies', () => {
		const root = harnessScriptsCopy({ installed: false });
		writeProgress(root, `review_${PR_CHANGE}_correctness_web.md`, lensReport([finding()]));
		const result = runCopy(root, ['merge', '--change', PR_CHANGE]);
		assert.deepEqual(
			{ status: result.status, stderr: result.stderr, merged: existsSync(progressFile(root, `review_${PR_CHANGE}_merged.md`)) },
			{ status: 0, stderr: '', merged: true },
		);
	});

	test('should judge a block-level finding by the correctness lens of the environment whose binding paths hold its file when a polish merge runs from a copy with no installed dependencies', () => {
		const root = harnessScriptsCopy({ installed: false });
		writeLens(root, 'tests', [finding({ category: 'Test coverage', file: 'apps/backend/src/x.ts', claim: 'delta branch has no test' })]);
		assert.equal(runCopy(root, mergeArgs()).status, 0);
		assert.equal(runCopy(root, finalizeArgs()).status, 0);
		closeRound(root, 1);
		const [prior] = consolidatedFindings(root);
		writeLens(root, 'correctness_backend', [], [{ id: prior.id, state: 'Resolved', evidence: 'backend test added' }]);

		const merge = runCopy(root, [...mergeArgs(previousPath(1)), '--polish']);
		assert.equal(merge.status, 0, merge.stderr);
		const finalize = runCopy(root, [...finalizeArgs(previousPath(1)), '--polish']);
		assert.equal(finalize.status, 0, finalize.stderr);

		assert.deepEqual(
			consolidatedFindings(root).map((entry) => [entry.id, entry.state, entry.resolutionEvidence]),
			[[prior.id, 'Resolved', 'backend test added']],
		);
	});
});

describe('check subcommand', () => {
	const REPORT = `openspec/progress/review_${CHANGE}_correctness.md`;

	test('should print ok with the path as given and exit 0 when the lens report is valid', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()], [{ id: 'F1', state: 'Resolved', evidence: 'test added' }]);

		const result = run(root, ['check', REPORT]);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `ok ${REPORT}\n`);
		assert.equal(result.stderr, '');
	});

	test('should print ok when the lens report has no resolutions block and no finding', () => {
		const root = createEnv();
		writeLens(root, 'correctness', []);

		const result = run(root, ['check', REPORT]);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `ok ${REPORT}\n`);
	});

	test('should exit 1 naming the resolutions entry and its evidence field when a json resolutions entry carries note instead of evidence', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()], [{ id: 'F1', state: 'Resolved', note: 'test added' }]);

		const result = run(root, ['check', REPORT]);

		assert.equal(result.status, 1, result.stdout);
		assert.equal(result.stdout, '');
		assert.equal(result.stderr, `review-consolidate: ${REPORT}: json resolutions entry 1: evidence: must be a non-empty string\n`);
	});

	test('should give the same error message as merge when the lens report is invalid', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()], [{ id: 'F1', state: 'Resolved', note: 'test added' }]);

		const merge = run(root, mergeArgs());
		const check = run(root, ['check', REPORT]);

		assert.equal(merge.status, 1, merge.stdout);
		assert.equal(check.status, 1, check.stdout);
		assert.equal(check.stderr, merge.stderr);
	});

	test('should give the same error message as merge when a json findings entry lacks a key', () => {
		const root = createEnv();
		const { deferred, ...withoutDeferred } = finding();
		assert.equal(deferred, false);
		writeLens(root, 'correctness', [withoutDeferred]);

		const merge = run(root, mergeArgs());
		const check = run(root, ['check', REPORT]);

		assert.equal(check.status, 1, check.stdout);
		assert.match(check.stderr, /json findings entry 1: missing key "deferred"/);
		assert.equal(check.stderr, merge.stderr);
	});

	test('should resolve the report path against the working directory when the path is relative to a subdirectory', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()]);

		const result = spawnSync(process.execPath, [SCRIPT, 'check', `progress/review_${CHANGE}_correctness.md`], {
			cwd: join(root, 'openspec'),
			encoding: 'utf8',
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `ok progress/review_${CHANGE}_correctness.md\n`);
	});

	test('should exit 1 naming the path and not the usage when the report file does not exist', () => {
		const root = createEnv();
		const missing = `openspec/progress/review_${CHANGE}_missing.md`;

		const result = run(root, ['check', missing]);

		assert.equal(result.status, 1, result.stdout);
		assert.ok(result.stderr.includes(missing), `the error does not name ${missing}: ${result.stderr}`);
		assert.doesNotMatch(result.stderr, /usage:/);
	});

	const wrongOperands = [
		['no operand', ['check']],
		['two operands', ['check', REPORT, REPORT]],
		['a flag', ['check', REPORT, '--change', CHANGE]],
	];

	for (const [label, args] of wrongOperands) {
		test(`should exit 1 with the check usage and print nothing on stdout when given ${label}`, () => {
			const root = createEnv();
			writeLens(root, 'correctness', [finding()]);

			const result = run(root, args);

			assert.equal(result.status, 1, result.stdout);
			assert.equal(result.stdout, '');
			assert.match(result.stderr, /usage:.*\bcheck\b/s);
		});
	}

	test('should exit 1 with the check usage when the only operand is a flag', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()]);

		const result = run(root, ['check', '--change']);

		assert.equal(result.status, 1, result.stdout);
		assert.equal(result.stdout, '');
		assert.match(result.stderr, /usage:.*\bcheck\b/s);
	});

	test('should print ok with the absolute path when the lens report is given by an absolute path', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()]);
		const absolute = progressFile(root, `review_${CHANGE}_correctness.md`);

		const result = run(root, ['check', absolute]);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `ok ${absolute}\n`);
	});

	test('should write no file and leave the lens report unchanged when the report is valid', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()], [{ id: 'F1', state: 'Resolved', evidence: 'test added' }]);
		const before = readProgress(root, `review_${CHANGE}_correctness.md`);

		const result = run(root, ['check', REPORT]);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(readdirSync(join(root, 'openspec', 'progress')), [`review_${CHANGE}_correctness.md`]);
		assert.equal(readProgress(root, `review_${CHANGE}_correctness.md`), before);
	});

	test('should give the same error message as merge when the lens report has no json findings block', () => {
		const root = createEnv();
		writeProgress(root, `review_${CHANGE}_correctness.md`, '## Review\n\nNo findings.\n');

		const merge = run(root, mergeArgs());
		const check = run(root, ['check', REPORT]);

		assert.equal(check.status, 1, check.stdout);
		assert.equal(check.stdout, '');
		assert.ok(check.stderr.includes(REPORT), `the error does not name ${REPORT}: ${check.stderr}`);
		assert.equal(check.stderr, merge.stderr);
	});

	test('should check only the named report and print ok when another lens report of the change is invalid', () => {
		const root = createEnv();
		writeLens(root, 'correctness', [finding()]);
		writeLens(root, 'security', [finding()], [{ id: 'F1', state: 'Resolved', note: 'test added' }]);

		const result = run(root, ['check', REPORT]);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `ok ${REPORT}\n`);
	});
});

describe('environment list from a binding whose order differs from the repository one', () => {
	test('should list the environments in the binding tasks_rank order with harness last', () => {
		assert.deepEqual(environmentsFromBinding(reorderedBindingWithIntegrations()), REORDERED_ENVIRONMENTS);
	});

	test('should rank the lens reports by the reordered binding next to the script and read the lens report of a binding-only environment', () => {
		const root = harnessScriptsCopy({ installed: true, binding: reorderedBindingWithIntegrations() });
		const shared = { category: 'Correctness', file: 'src/same.ts', line: 3, endLine: 3, claim: 'same subject breaks', evidence: 'same evidence' };
		for (const env of ['shared', 'harness', 'integrations', 'backend', 'web', 'mobile']) writeLens(root, `correctness_${env}`, [finding(shared)]);
		const result = runCopy(root, mergeArgs());
		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(
			mergedFindings(root).map((entry) => entry.sources),
			[REORDERED_ENVIRONMENTS.map((env) => `correctness_${env}`)],
		);
	});
});
