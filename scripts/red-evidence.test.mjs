import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'red-evidence.mjs');
const STUB_REASON = 'fail row quotes a contract stub\'s "not implemented:" throw';
const EMPTY_REASON = 'pass-expected row states no reason';
const HEADER = '| File | Test | Result (fail / pass-expected) | First failing line | Why this is the right reason |';
const SEPARATOR = '|------|------|-------------------------------|--------------------|------------------------------|';

const fixturesRoot = mkdtempSync(join(tmpdir(), 'red-evidence-'));

after(() => {
	rmSync(fixturesRoot, { recursive: true, force: true });
});

let fixtureCount = 0;

function writeReport(text) {
	fixtureCount += 1;
	const path = join(fixturesRoot, `report-${fixtureCount}.md`);
	writeFileSync(path, text);
	return path;
}

function reportWithRows(rows) {
	return [
		'Status: done',
		'',
		'## Test Writer Report: change red',
		'',
		'### Status',
		'done',
		'',
		'### Red evidence',
		HEADER,
		SEPARATOR,
		...rows,
		'',
		'### New symbols',
		'None',
		'',
	].join('\n');
}

function runScript(args) {
	return spawnSync(process.execPath, [SCRIPT_PATH, ...args], { encoding: 'utf8' });
}

function outputLines(text) {
	return (text ?? '').split('\n').filter((line) => line !== '');
}

const VALUE_FAIL_ROW = '| a.test.mjs | should count when added | fail | assert.equal(count, 3) received undefined | count is not computed yet |';
const REASONED_PASS_ROW = '| a.test.mjs | should reject when anonymous | pass-expected | — | the route already returns 401 |';

describe('red-evidence usage', () => {
	test('should exit 2 with a usage line on stderr when no report is given', () => {
		const result = runScript([]);
		assert.equal(result.status, 2);
		assert.match(result.stderr, /usage/i);
	});

	test('should exit 2 naming the operand on stderr when a report cannot be read', () => {
		const missing = join(fixturesRoot, 'missing-report.md');
		const result = runScript([missing]);
		assert.equal(result.status, 2);
		assert.ok(result.stderr.includes(missing), `stderr does not name ${missing}: ${result.stderr}`);
	});
});

describe('red-evidence accepted reports', () => {
	test('should exit 0 with the ok line and the row count when a fail row quotes a value and a pass-expected row states a reason', () => {
		const path = writeReport(reportWithRows([VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should accept a fail row when its first failing line says Not implemented: with a capital N', () => {
		const path = writeReport(
			reportWithRows([
				'| a.test.mjs | should render when mounted | fail | Error: Not implemented: HTMLCanvasElement received | canvas is missing |',
				REASONED_PASS_ROW,
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should accept a fail row when not implemented: appears only in its Test cell', () => {
		const path = writeReport(
			reportWithRows([
				'| n.test.mjs | should reject when the stub says not implemented: x | fail | assert.equal(status, 409) received 200 | the conflict is not detected |',
				REASONED_PASS_ROW,
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should accept a fail row when not implemented: appears only in its Why cell', () => {
		const path = writeReport(
			reportWithRows([
				'| o.test.mjs | should save when valid | fail | assert.equal(saved.length, 1) received 0 | the contract stub threw not implemented: before this assertion was added |',
				REASONED_PASS_ROW,
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should accept a pass-expected row with a reason when its first failing line contains not implemented:', () => {
		const path = writeReport(
			reportWithRows([
				VALUE_FAIL_ROW,
				'| p.test.mjs | should guard when anonymous | pass-expected | not implemented: is never reached | the route already returns 401 |',
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should count only the rows of the Red evidence section when a later section has its own table', () => {
		const text = [
			'### Red evidence',
			HEADER,
			SEPARATOR,
			VALUE_FAIL_ROW,
			REASONED_PASS_ROW,
			'',
			'### Coverage',
			HEADER,
			SEPARATOR,
			'| b.test.mjs | should other when x | pass-expected | — | |',
			'',
		].join('\n');
		const path = writeReport(text);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should print one ok line per report when every report is accepted', () => {
		const first = writeReport(reportWithRows([VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const second = writeReport(reportWithRows([VALUE_FAIL_ROW, VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const result = runScript([first, second]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${first} (2 rows)`, `red-evidence ok -> ${second} (3 rows)`]);
		assert.equal(result.status, 0);
	});
});

describe('red-evidence rejected rows', () => {
	test('should reject a fail row whose first failing line contains a not implemented: stub throw', () => {
		const path = writeReport(
			reportWithRows([
				VALUE_FAIL_ROW,
				'| b.test.mjs | should create when valid | fail | Error: not implemented: CreateThing.execute | the use case is a stub |',
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 2 (b.test.mjs › should create when valid): ${STUB_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should reject a fail row whose first failing line wraps the stub throw in a promise rejected instead of resolving message', () => {
		const path = writeReport(
			reportWithRows([
				"| c.test.mjs | should save when valid | fail | promise rejected 'Error: not implemented: ThingRepository.save' instead of resolving | the repository is a stub |",
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 1 (c.test.mjs › should save when valid): ${STUB_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should reject a pass-expected row whose reason cell is empty', () => {
		const path = writeReport(
			reportWithRows([REASONED_PASS_ROW, VALUE_FAIL_ROW, '| d.test.mjs | should guard when anonymous | pass-expected | — |  |']),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 3 (d.test.mjs › should guard when anonymous): ${EMPTY_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should compare the result cell case-insensitively when it is written in upper or mixed case', () => {
		const path = writeReport(
			reportWithRows([
				'| e.test.mjs | should load when found | FAIL | Error: not implemented: LoadThing.execute | stub |',
				'| e.test.mjs | should guard when forbidden | Pass-Expected | — | |',
			]),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [
			`${path}: row 1 (e.test.mjs › should load when found): ${STUB_REASON}`,
			`${path}: row 2 (e.test.mjs › should guard when forbidden): ${EMPTY_REASON}`,
		]);
		assert.equal(result.status, 1);
	});

	test('should not split a cell on an escaped pipe when a pass-expected row has an empty reason after it', () => {
		const path = writeReport(reportWithRows(['| f.test.mjs | should parse when piped | pass-expected | received a \\| b | |']));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 1 (f.test.mjs › should parse when piped): ${EMPTY_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should not split a cell on an escaped pipe when the stub throw follows it in the first failing line', () => {
		const path = writeReport(
			reportWithRows(['| g.test.mjs | should map when mixed | fail | received a \\| Error: not implemented: Mapper.map | mapper is a stub |']),
		);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 1 (g.test.mjs › should map when mixed): ${STUB_REASON}`]);
		assert.equal(result.status, 1);
	});
});

describe('red-evidence missing rows', () => {
	test('should reject a report with no Red evidence heading', () => {
		const path = writeReport(['Status: done', '', '### Status', 'done', '', '### New symbols', 'None', ''].join('\n'));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: no Red evidence rows`]);
		assert.equal(result.status, 1);
	});

	test('should reject a report whose Red evidence section has no data rows', () => {
		const path = writeReport(reportWithRows([]));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: no Red evidence rows`]);
		assert.equal(result.status, 1);
	});
});

describe('red-evidence several reports', () => {
	test('should report every rejected report and exit 1 when one of several reports is rejected', () => {
		const accepted = writeReport(reportWithRows([VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const stubbed = writeReport(
			reportWithRows(['| h.test.mjs | should send when ready | fail | Error: not implemented: Sender.send | sender is a stub |']),
		);
		const empty = writeReport(reportWithRows([]));
		const result = runScript([stubbed, accepted, empty]);
		const rejections = outputLines(result.stdout).filter((line) => !line.startsWith('red-evidence ok -> '));
		assert.deepEqual(
			rejections.sort(),
			[`${stubbed}: row 1 (h.test.mjs › should send when ready): ${STUB_REASON}`, `${empty}: no Red evidence rows`].sort(),
		);
		assert.equal(result.status, 1);
	});

	test('should print the ok line of the accepted report next to the rejection of the other when one call checks both', () => {
		const accepted = writeReport(reportWithRows([VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const rejected = writeReport(reportWithRows(['| i.test.mjs | should guard when x | pass-expected | — | |']));
		const result = runScript([accepted, rejected]);
		assert.deepEqual(outputLines(result.stdout), [
			`red-evidence ok -> ${accepted} (2 rows)`,
			`${rejected}: row 1 (i.test.mjs › should guard when x): ${EMPTY_REASON}`,
		]);
		assert.equal(result.status, 1);
	});

	test('should exit 2 naming only the unreadable operand and print no check output when the other operands are readable', () => {
		const readable = writeReport(reportWithRows([VALUE_FAIL_ROW, REASONED_PASS_ROW]));
		const missing = join(fixturesRoot, 'missing-among-readable.md');
		const result = runScript([readable, missing]);
		assert.equal(result.status, 2);
		assert.deepEqual(outputLines(result.stdout), []);
		assert.ok(result.stderr.includes(missing), `stderr does not name ${missing}: ${result.stderr}`);
		assert.ok(!result.stderr.includes(readable), `stderr names the readable report ${readable}: ${result.stderr}`);
	});
});

describe('red-evidence table shapes', () => {
	test('should reject a pass-expected row whose reason cell is missing when the row stops after the first failing line', () => {
		const path = writeReport(reportWithRows(['| j.test.mjs | should keep when unchanged | pass-expected | — |']));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 1 (j.test.mjs › should keep when unchanged): ${EMPTY_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should skip an alignment separator row with colons when the table aligns its columns', () => {
		const text = [
			'### Red evidence',
			HEADER,
			'|:-----|:----:|------------------------------:|:-------------------|------------------------------|',
			VALUE_FAIL_ROW,
			REASONED_PASS_ROW,
			'',
		].join('\n');
		const path = writeReport(text);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});

	test('should read the section and reject the stub row when the report uses CRLF line endings', () => {
		const text = reportWithRows([
			REASONED_PASS_ROW,
			'| l.test.mjs | should load when found | fail | Error: not implemented: LoadThing.execute | stub |',
		]).replace(/\n/g, '\r\n');
		const path = writeReport(text);
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`${path}: row 2 (l.test.mjs › should load when found): ${STUB_REASON}`]);
		assert.equal(result.status, 1);
	});

	test('should accept a fail row whose reason cell is empty when its first failing line quotes a value', () => {
		const path = writeReport(reportWithRows(['| m.test.mjs | should count when added | fail | expected 3, received 0 | |', REASONED_PASS_ROW]));
		const result = runScript([path]);
		assert.deepEqual(outputLines(result.stdout), [`red-evidence ok -> ${path} (2 rows)`]);
		assert.equal(result.status, 0);
	});
});
