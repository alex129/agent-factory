import { oneLine } from '../../scripts/review-consolidate/model.ts';
import { formatDollars } from '../../scripts/run-metrics/format.ts';
import { sumOf } from './numbers.ts';
import { hasFailed, isCritical, namesBug, onBugFiles } from './review.ts';
import type { Aggregate, BugMatch, CaseSpec, RepResult, ReviewFinding, ReviewTally, Tally } from './types.ts';

function listed(result: RepResult, { severity, file, line, claim }: ReviewFinding) {
	const location = line === null ? file : `${file}:${line}`;
	return `- ${result.caseId} rep ${result.rep} ${severity} ${location} — ${oneLine(claim)}`;
}

function listedWhere(results: RepResult[], pick: (result: RepResult) => ReviewFinding[]) {
	return results.flatMap((result) => pick(result).map((finding) => listed(result, finding)));
}

function bugLists(reviewed: RepResult[], bug: BugMatch) {
	const findingsOf = (result: RepResult) => result.findings ?? [];
	const unmatched = listedWhere(reviewed, (result) => findingsOf(result).filter((finding) => onBugFiles(finding, bug) && !namesBug(finding, bug)));
	const refuted = listedWhere(reviewed, (result) =>
		findingsOf(result).some((finding) => namesBug(finding, bug)) ? [] : (result.rejected ?? []).filter((finding) => namesBug(finding, bug)),
	);
	return { unmatched, refuted, cleanCriticals: [] };
}

function cleanLists(reviewed: RepResult[]) {
	const cleanCriticals = listedWhere(reviewed, (result) => (result.findings ?? []).filter(isCritical));
	return { unmatched: [], refuted: [], cleanCriticals };
}

export function reviewTally(results: RepResult[], { bug }: Partial<CaseSpec>): ReviewTally {
	const reviewed = results.filter((result) => !hasFailed(result));
	const findings = reviewed.flatMap((result) => result.findings ?? []);
	return {
		bug: bug !== undefined,
		reviews: reviewed.length,
		failed: results.length - reviewed.length,
		withCritical: reviewed.filter((result) => (result.findings ?? []).some(isCritical)).length,
		criticals: findings.filter(isCritical).length,
		warnings: findings.filter((finding) => !isCritical(finding)).length,
		costs: results.flatMap((result) => (typeof result.costUsd === 'number' ? [result.costUsd] : [])),
		...(bug === undefined ? cleanLists(reviewed) : bugLists(reviewed, bug)),
	};
}

function sumTallies(tallies: (Tally | undefined)[]): Tally {
	return { passed: sumOf(tallies.map((tally) => tally?.passed)), total: sumOf(tallies.map((tally) => tally?.total)) };
}

export function reviewFigures(cases: Record<string, Aggregate>) {
	const aggregates = Object.values(cases);
	const tallies = aggregates.flatMap(({ review }) => (review === undefined ? [] : [review]));
	const clean = tallies.filter((tally) => !tally.bug);
	const costs = tallies.flatMap((tally) => tally.costs);
	const total = costs.length === 0 ? null : sumOf(costs);
	return {
		caught: sumTallies(aggregates.map(({ checks }) => checks?.caught)),
		caughtCritical: sumTallies(aggregates.map(({ checks }) => checks?.caughtCritical)),
		cleanWithCritical: sumOf(clean.map((tally) => tally.withCritical)),
		cleanReviews: sumOf(clean.map((tally) => tally.reviews)),
		cleanCriticals: sumOf(clean.map((tally) => tally.criticals)),
		warnings: sumOf(tallies.map((tally) => tally.warnings)),
		failed: sumOf(tallies.map((tally) => tally.failed)),
		costTotal: total,
		costPerReview: total === null ? null : total / costs.length,
		unmatched: tallies.flatMap((tally) => tally.unmatched),
		criticalList: tallies.flatMap((tally) => tally.cleanCriticals),
		refuted: tallies.flatMap((tally) => tally.refuted),
	};
}

function list(title: string, lines: string[]) {
	return [`${title}:`, ...(lines.length === 0 ? ['- none'] : lines), ''];
}

export function reviewSummaryLines(cases: Record<string, Aggregate>) {
	const figures = reviewFigures(cases);
	const { caught, caughtCritical } = figures;
	return [
		`Bugs caught: ${caught.passed}/${caught.total} at any severity, ${caughtCritical.passed}/${caughtCritical.total} as CRITICAL`,
		`Clean reviews with a CRITICAL: ${figures.cleanWithCritical}/${figures.cleanReviews} (${figures.cleanCriticals} CRITICAL)`,
		`WARNINGs: ${figures.warnings}`,
		`Failed reps: ${figures.failed}`,
		`Cost: ${formatDollars(figures.costTotal)} total, ${formatDollars(figures.costPerReview)} per review`,
		'',
		...list('Unmatched findings on the files of a bug', figures.unmatched),
		...list('CRITICAL findings on clean changes', figures.criticalList),
		...list('Refuted bugs', figures.refuted),
	];
}
