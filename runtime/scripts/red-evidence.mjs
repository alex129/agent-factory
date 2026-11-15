import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/red-evidence.mjs
import { readFileSync } from "node:fs";
var EXIT_PASS = 0;
var EXIT_FAIL = 1;
var EXIT_USAGE = 2;
var USAGE = "Usage: red-evidence.mjs <report.md>\u2026";
var SECTION_HEADING = /^###\s+Red evidence\s*$/;
var ANY_HEADING = /^#/;
var SEPARATOR_ROW = /^\|[\s|:-]+\|?$/;
var UNESCAPED_PIPE = /(?<!\\)\|/;
var STUB_THROW = "not implemented:";
var FAIL = "fail";
var PASS_EXPECTED = "pass-expected";
var STUB_THROW_REJECTION = `fail row quotes a contract stub's "not implemented:" throw`;
var EMPTY_REASON_REJECTION = "pass-expected row states no reason";
var NO_ROWS = "no Red evidence rows";
function redEvidenceLines(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => SECTION_HEADING.test(line.trim()));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => ANY_HEADING.test(line.trim()));
  return end === -1 ? rest : rest.slice(0, end);
}
function rowCells(line) {
  const cells = line.trim().split(UNESCAPED_PIPE).map((cell) => cell.trim());
  return cells.slice(1, cells.at(-1) === "" ? -1 : void 0);
}
function dataRows(sectionLines) {
  const tableLines = sectionLines.map((line) => line.trim()).filter((line) => line.startsWith("|"));
  return tableLines.slice(1).filter((line) => !SEPARATOR_ROW.test(line)).map(rowCells);
}
function rowRejection(cells) {
  const [, , result = "", firstFailingLine = "", why = ""] = cells;
  const normalizedResult = result.toLowerCase();
  if (normalizedResult === FAIL && firstFailingLine.includes(STUB_THROW)) return STUB_THROW_REJECTION;
  if (normalizedResult === PASS_EXPECTED && why === "") return EMPTY_REASON_REJECTION;
  return null;
}
function checkReport(path, text) {
  const rows = dataRows(redEvidenceLines(text));
  if (rows.length === 0) return { rejections: [`${path}: ${NO_ROWS}`], rowCount: 0 };
  const rejections = rows.flatMap((cells, index) => {
    const reason = rowRejection(cells);
    if (reason === null) return [];
    const [file = "", test = ""] = cells;
    return [`${path}: row ${index + 1} (${file} \u203A ${test}): ${reason}`];
  });
  return { rejections, rowCount: rows.length };
}
function readReports(paths) {
  const reports = [];
  const unreadable = [];
  for (const path of paths) {
    try {
      reports.push({ path, text: readFileSync(path, "utf8") });
    } catch (error) {
      unreadable.push(`red-evidence: cannot read ${path}: ${error.message}`);
    }
  }
  return { reports, unreadable };
}
function main(argv) {
  if (argv.length === 0) {
    process.stderr.write(`${USAGE}
`);
    return EXIT_USAGE;
  }
  const { reports, unreadable } = readReports(argv);
  if (unreadable.length > 0) {
    process.stderr.write(`${unreadable.join("\n")}
${USAGE}
`);
    return EXIT_USAGE;
  }
  const outcomes = reports.map(({ path, text }) => ({ path, ...checkReport(path, text) }));
  const lines = outcomes.flatMap(
    ({ path, rejections, rowCount }) => rejections.length > 0 ? rejections : [`red-evidence ok -> ${path} (${rowCount} rows)`]
  );
  process.stdout.write(`${lines.join("\n")}
`);
  return outcomes.some(({ rejections }) => rejections.length > 0) ? EXIT_FAIL : EXIT_PASS;
}
process.exitCode = main(process.argv.slice(2));
