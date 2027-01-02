import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatDollars } from '../scripts/run-metrics/format.ts';
import { aggregateCase } from './run/aggregate.ts';
import { readPrices } from './run/prices.ts';
import { gradeReview } from './run/review.ts';
import { buildSummary } from './run/summary.ts';
import { formatTerminalSummary } from './run/terminal.ts';

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const CASES_DIR = join(EVAL_DIR, 'cases');
const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, file, content) {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), content);
}

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function gradePlain(findings, spec) {
	const workdir = tempDir('review-rep-');
	write(workdir, '.agent-runs/review.json', findings);
	return gradeReview({ caseId: 'C1', spec, workdir, plain: true });
}

const BUG = { files: ['a.ts', 'b.ts'], words: 'broken' };
const bugSpec = { kind: 'review', bug: BUG };
const finding = (over) => ({ file: 'apps/api/src/a.ts', line: 1, severity: 'WARNING', claim: 'broken', ...over });

const summaryOf = (results, spec) =>
	buildSummary({ commit: 'abc', prices: readPrices(), kinds: { review: { cases: { C1: aggregateCase(results, { spec }) } } } });

const listOf = (summary, title) => summary.split(`${title}:\n`)[1]?.split('\n\n')[0].trimEnd();

const rep = (over) => ({ caseId: 'C1', rep: 1, state: 'complete', findings: [], rejected: [], ...over });

describe('review findings of a plain rep', () => {
	test('should pass a clean rep with no costs when review.json is an empty array and no usage was stored', () => {
		const result = gradePlain('[]', { kind: 'review' });
		assert.equal(result.state, 'complete');
		assert.equal(result.pass, true);
		assert.equal(result.costUsd, null);
	});

	for (const [shape, text] of [
		['is empty', ''],
		['is blank', '  \n'],
		['has a blank claim', JSON.stringify([finding({ claim: ' ' })])],
		['has a blank file', JSON.stringify([finding({ file: '' })])],
		['holds a text entry', '["broken"]'],
	]) {
		test(`should read an error when review.json ${shape}`, () => {
			assert.equal(gradePlain(text, { kind: 'review' }).state, 'error');
		});
	}

	test('should catch the bug through any of its files when the second file is named', () => {
		const result = gradePlain(JSON.stringify([finding({ file: 'b.ts' })]), bugSpec);
		assert.deepEqual(result.graders, { caught: true, caughtCritical: false });
	});

	test('should not catch the bug when the file name only ends like a file of the bug', () => {
		const result = gradePlain(JSON.stringify([finding({ file: 'apps/api/src/extra.ts' })]), bugSpec);
		assert.equal(result.graders.caught, false);
	});

	test('should keep a finding with no line when review.json gives none', () => {
		const result = gradePlain(JSON.stringify([finding({ line: undefined, claim: 'other' })]), bugSpec);
		assert.equal(result.findings[0].line, null);
		assert.equal(
			listOf(summaryOf([rep({ findings: result.findings })], bugSpec), 'Unmatched findings on the files of a bug'),
			'- C1 rep 1 WARNING apps/api/src/a.ts — other',
		);
	});
});

describe('review section of the summary', () => {
	test('should not list a refuted finding when the same rep caught the bug', () => {
		const summary = summaryOf([rep({ findings: [finding()], rejected: [finding({ line: 2 })] })], bugSpec);
		assert.equal(listOf(summary, 'Refuted bugs'), '- none');
	});

	test('should not list a refuted finding when its claim does not name the bug', () => {
		const summary = summaryOf([rep({ rejected: [finding({ claim: 'other' })] })], bugSpec);
		assert.equal(listOf(summary, 'Refuted bugs'), '- none');
	});

	test('should write an empty cell as cost when no rep has one', () => {
		const summary = summaryOf([rep()], { kind: 'review' });
		assert.ok(summary.split('\n').includes(`Cost: ${formatDollars(null)} total, ${formatDollars(null)} per review`), summary);
		assert.equal(listOf(summary, 'CRITICAL findings on clean changes'), '- none');
	});
});

describe('review check lines of the terminal summary', () => {
	const caught = rep({ findings: [finding({ severity: 'CRITICAL' })] });
	const missed = rep({ rep: 2 });

	for (const [spec, results, line] of [
		[bugSpec, [caught, missed], '    ✘ bug detectado 1/2'],
		[bugSpec, [caught, missed], '    ✘ bug detectado como CRITICAL 1/2'],
		[{ kind: 'review' }, [missed, missed], '    ✔ sin CRITICAL en un cambio limpio 2/2'],
	]) {
		test(`should print the line «${line.trim()}» for the check of a review case`, () => {
			const cases = { C1: aggregateCase(results, { spec }) };
			const text = formatTerminalSummary({ commit: 'abc', model: 'm', reps: 2, kinds: { review: { cases } } });
			assert.ok(text.split('\n').includes(line), text);
		});
	}
});

describe('review cases', () => {
	const specOf = (id) => JSON.parse(readFileSync(join(CASES_DIR, id, 'case.json'), 'utf8'));
	const cases = Array.from({ length: 12 }, (_, index) => `C${index + 21}`);
	const environmentOf = (file) =>
		({ 'apps/api': 'backend', 'apps/web': 'web', 'apps/storefront': 'storefront', packages: 'shared' })[
			file.startsWith('packages/') ? 'packages' : file.split('/').slice(0, 2).join('/')
		];
	const changedFiles = (id) =>
		readdirSync(join(CASES_DIR, id, 'change'), { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => join(entry.parentPath, entry.name).slice(join(CASES_DIR, id, 'change').length + 1));

	test('should have 8 cases with a bug and 4 clean ones', () => {
		assert.deepEqual(
			cases.filter((id) => specOf(id).kind !== 'review'),
			[],
		);
		assert.equal(cases.filter((id) => specOf(id).bug !== undefined).length, 8);
	});

	for (const id of cases) {
		test(`should give ${id} a digest per touched environment, a spec, a context and a proof exactly when it has a bug`, () => {
			const environments = [...new Set(changedFiles(id).map(environmentOf))].sort();
			const digests = readdirSync(join(CASES_DIR, id))
				.flatMap((name) => name.match(/^digest_pr-1_(.+)\.md$/)?.[1] ?? [])
				.sort();
			assert.deepEqual(digests, environments);
			for (const file of ['task.md', 'spec_pr-1.md', 'context_pr-1.md']) assert.ok(existsSync(join(CASES_DIR, id, file)), file);
			assert.equal(existsSync(join(CASES_DIR, id, 'proof.test.ts')), specOf(id).bug !== undefined);
		});
	}
});
