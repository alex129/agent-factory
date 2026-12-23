import fs from 'node:fs';
import path from 'node:path';
import { RUNS } from '../run-state/record.ts';
import { parseFindingsReport, readArrayBlock } from './blocks.ts';
import { parseOutcomes } from './decide.ts';
import { FINDINGS_BLOCK, fail, idNumber, type Outcome, type Report, type Round, type RoundFinding, VERDICTS_BLOCK } from './model.ts';

const IN_PROGRESS_STATUS = 'Status: in progress';
const LISTED_ID = /^- F([1-9]\d*) /gm;

export const progressPath = (cwd: string, name: string) => path.join(cwd, RUNS, name);

export const displayPath = (name: string) => path.join(RUNS, name);

export const resultName = ({ change, round }: Round) => `review_${change}_r${round}.md`;

function readText(absolute: string, display: string): string {
	if (!fs.existsSync(absolute)) fail(`${display}: file not found`);
	return fs.readFileSync(absolute, 'utf8');
}

export function readFindingsReport(absolute: string, display: string) {
	return parseFindingsReport(readText(absolute, display), display);
}

export function readRoundResult(cwd: string, target: Round) {
	const name = resultName(target);
	const text = readText(progressPath(cwd, name), displayPath(name));
	return { text, findings: readArrayBlock(text, FINDINGS_BLOCK, displayPath(name)) as RoundFinding[] };
}

function earlierResults(cwd: string, { change, round }: Round) {
	return Array.from({ length: round - 1 }, (_, position) => ({ change, round: position + 1 }))
		.filter((earlier) => fs.existsSync(progressPath(cwd, resultName(earlier))))
		.map((earlier) => readRoundResult(cwd, earlier));
}

export function previousFindings(cwd: string, { change, round }: Round): RoundFinding[] {
	const previous = { change, round: round - 1 };
	const missing = round === 1 || !fs.existsSync(progressPath(cwd, resultName(previous)));
	return missing ? [] : readRoundResult(cwd, previous).findings;
}

export const earlierFindings = (cwd: string, target: Round) => earlierResults(cwd, target).flatMap((result) => result.findings);

export function highestEarlierId(cwd: string, target: Round): number {
	const ids = earlierResults(cwd, target).flatMap(({ text, findings }) => [
		...findings.map((finding) => idNumber(finding.id)),
		...[...text.matchAll(LISTED_ID)].map((match) => Number(match[1])),
	]);
	return Math.max(0, ...ids);
}

export function roundReports(cwd: string, { change, round }: Round): Report[] {
	const prefix = `review_${change}_r${round}_`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = new RegExp(`^${prefix}(reviewer_[a-z0-9-]+|design_[a-z0-9-]+|security)\\.md$`);
	const directory = path.join(cwd, RUNS);
	const names = (fs.existsSync(directory) ? fs.readdirSync(directory) : []).filter((name) => pattern.test(name)).sort();
	if (names.length === 0) {
		fail(
			`${RUNS}: no report review_${change}_r${round}_reviewer_<env>.md, review_${change}_r${round}_design_<env>.md or review_${change}_r${round}_security.md`,
		);
	}
	return names.map((name) => ({
		display: displayPath(name),
		source: name.replace(pattern, '$1'),
		findings: readFindingsReport(progressPath(cwd, name), displayPath(name)),
	}));
}

export function readOutcomes(cwd: string, { change, round }: Round, ids: string[]): Map<string, Outcome> {
	const name = `review_${change}_r${round}_verify.md`;
	const absolute = progressPath(cwd, name);
	if (!fs.existsSync(absolute)) return new Map();
	const text = fs.readFileSync(absolute, 'utf8');
	if (text.split(/\r?\n/, 1)[0].trim() === IN_PROGRESS_STATUS) return new Map();
	const where = displayPath(name);
	return parseOutcomes(readArrayBlock(text, VERDICTS_BLOCK, where), ids, round, where);
}

export function writeResult(cwd: string, name: string, content: string) {
	fs.writeFileSync(progressPath(cwd, name), content);
}

export function appendRoundMetrics(cwd: string, change: string, lines: string[]) {
	const metrics = progressPath(cwd, `metrics_${change}.md`);
	if (fs.existsSync(metrics)) fs.appendFileSync(metrics, `${lines.join('\n')}\n`);
}
