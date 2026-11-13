import { readFileSync } from 'node:fs';

const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_USAGE = 2;
const USAGE = 'Usage: red-evidence.mjs <report.md>…';
const SECTION_HEADING = /^###\s+Red evidence\s*$/;
const ANY_HEADING = /^#/;
const SEPARATOR_ROW = /^\|[\s|:-]+\|?$/;
const UNESCAPED_PIPE = /(?<!\\)\|/;
const STUB_THROW = 'not implemented:';
const FAIL = 'fail';
const PASS_EXPECTED = 'pass-expected';
const STUB_THROW_REJECTION = 'fail row quotes a contract stub\'s "not implemented:" throw';
const EMPTY_REASON_REJECTION = 'pass-expected row states no reason';
const NO_ROWS = 'no Red evidence rows';

function redEvidenceLines(text) {
	const lines = text.split(/\r?\n/);
	const start = lines.findIndex((line) => SECTION_HEADING.test(line.trim()));
	if (start === -1) return [];
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => ANY_HEADING.test(line.trim()));
	return end === -1 ? rest : rest.slice(0, end);
}

function rowCells(line) {
	const cells = line
		.trim()
		.split(UNESCAPED_PIPE)
		.map((cell) => cell.trim());
	return cells.slice(1, cells.at(-1) === '' ? -1 : undefined);
}

function dataRows(sectionLines) {
	const tableLines = sectionLines.map((line) => line.trim()).filter((line) => line.startsWith('|'));
	return tableLines
		.slice(1)
		.filter((line) => !SEPARATOR_ROW.test(line))
		.map(rowCells);
}

function rowRejection(cells) {
	const [, , result = '', firstFailingLine = '', why = ''] = cells;
	const normalizedResult = result.toLowerCase();
	if (normalizedResult === FAIL && firstFailingLine.includes(STUB_THROW)) return STUB_THROW_REJECTION;
	if (normalizedResult === PASS_EXPECTED && why === '') return EMPTY_REASON_REJECTION;
	return null;
}

function checkReport(path, text) {
	const rows = dataRows(redEvidenceLines(text));
	if (rows.length === 0) return { rejections: [`${path}: ${NO_ROWS}`], rowCount: 0 };
	const rejections = rows.flatMap((cells, index) => {
		const reason = rowRejection(cells);
		if (reason === null) return [];
		const [file = '', test = ''] = cells;
		return [`${path}: row ${index + 1} (${file} › ${test}): ${reason}`];
	});
	return { rejections, rowCount: rows.length };
}

function readReports(paths) {
	const reports = [];
	const unreadable = [];
	for (const path of paths) {
		try {
			reports.push({ path, text: readFileSync(path, 'utf8') });
		} catch (error) {
			unreadable.push(`red-evidence: cannot read ${path}: ${error.message}`);
		}
	}
	return { reports, unreadable };
}

function main(argv) {
	if (argv.length === 0) {
		process.stderr.write(`${USAGE}\n`);
		return EXIT_USAGE;
	}
	const { reports, unreadable } = readReports(argv);
	if (unreadable.length > 0) {
		process.stderr.write(`${unreadable.join('\n')}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const outcomes = reports.map(({ path, text }) => ({ path, ...checkReport(path, text) }));
	const lines = outcomes.flatMap(({ path, rejections, rowCount }) =>
		rejections.length > 0 ? rejections : [`red-evidence ok -> ${path} (${rowCount} rows)`],
	);
	process.stdout.write(`${lines.join('\n')}\n`);
	return outcomes.some(({ rejections }) => rejections.length > 0) ? EXIT_FAIL : EXIT_PASS;
}

process.exitCode = main(process.argv.slice(2));
