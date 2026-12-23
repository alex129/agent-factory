import { reopenedTwice } from '../review-consolidate/decide.ts';
import { RUNS } from '../run-state/record.ts';
import { read } from './io.ts';
import { roundFindings } from './panel-scope.ts';
import type { Run } from './types.ts';

export function verdictOf(run: Run, change: string, round: number): string | undefined {
	return read(run, `${RUNS}/review_${change}_r${round}.md`).match(/^### Verdict: (\S+)/m)?.[1];
}

function reopened(run: Run, change: string, round: number): string[] {
	const previous = round > 1 ? roundFindings(run, change, round - 1) : [];
	const earlier = Array.from({ length: round - 1 }, (_, position) => roundFindings(run, change, position + 1)).flat();
	const twice = new Set(reopenedTwice(roundFindings(run, change, round), previous, earlier));
	return roundFindings(run, change, round)
		.filter((finding) => twice.has(finding.id))
		.map((finding) => finding.id);
}

export function describeVerdict(run: Run, change: string, round: number): string[] {
	return [
		`Result: ${RUNS}/review_${change}_r${round}.md`,
		...roundFindings(run, change, round).map((item) => `${item.id} ${item.severity} ${item.category} ${item.file}:${item.line} — ${item.claim}`),
		`Verdict: ${verdictOf(run, change, round)}`,
		`Reopened twice: ${reopened(run, change, round).join(' ') || 'none'}`,
	];
}
