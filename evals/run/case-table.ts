import { EMPTY_CELL } from '../../scripts/run-metrics-tokens.ts';
import { judgeChecks } from './checks.ts';
import { checksCell, failedChecksCell, formatDuration, formatTokens, ratioText } from './format.ts';
import type { Aggregate, CaseDiff, Comparison, HiddenTestCounts } from './types.ts';

const HEADER = [
	'case',
	'result',
	'passing reps',
	'checks',
	'hidden tests',
	'mutation',
	'failed checks',
	'code',
	'tokens',
	'time',
	'review rounds',
	'counters',
];

export function failureSuffix({ timedOut = 0, incomplete = 0 }: Aggregate) {
	if (timedOut > 0) return ' (timeout)';
	return incomplete > 0 ? ' (incomplete)' : '';
}

function measureCell(data: Aggregate, diff: CaseDiff | undefined, field: 'tokens' | 'timeMs') {
	const format = field === 'tokens' ? formatTokens : formatDuration;
	const value = format(data[field]);
	if (diff === undefined) return value;
	if (!diff.baseline) return `${value} (no baseline)`;
	const ratio = field === 'tokens' ? diff.tokensRatio : diff.timeRatio;
	return ratio === null || ratio === undefined ? value : `${value} (${ratioText(ratio)})`;
}

function hiddenTestsCell(counts: HiddenTestCounts | null | undefined) {
	return counts === null || counts === undefined ? '-' : `${counts.passed}/${counts.total}`;
}

function mutationCell({ mutationScore, mutationErrors = 0 }: Aggregate) {
	if (mutationScore !== null && mutationScore !== undefined) return String(Math.round(mutationScore));
	return mutationErrors > 0 ? 'error' : '-';
}

function countersCell({ counters }: Aggregate) {
	if (counters === undefined) return '-';
	return Object.entries(counters)
		.map(([key, value]) => `${key}=${value ?? EMPTY_CELL}`)
		.join(', ');
}

function caseRow(id: string, data: Aggregate, diff: CaseDiff | undefined) {
	const cells = [
		id,
		data.pass ? 'pass' : `fail${failureSuffix(data)}`,
		data.passing === undefined ? '-' : `${data.passing}/${data.reps}`,
		checksCell(data.checks),
		hiddenTestsCell(data.hiddenTestCounts),
		mutationCell(data),
		failedChecksCell(data.checks, diff?.checks),
		failedChecksCell(judgeChecks(data.judges ?? [])),
		measureCell(data, diff, 'tokens'),
		measureCell(data, diff, 'timeMs'),
		data.reviewRounds ?? '-',
		countersCell(data),
	];
	return `| ${cells.join(' | ')} |`;
}

export function caseTableLines(cases: Record<string, Aggregate>, comparison: Comparison | undefined) {
	const lines = [`| ${HEADER.join(' | ')} |`, `|${HEADER.map(() => '---').join('|')}|`];
	for (const [id, data] of Object.entries(cases)) lines.push(caseRow(id, data, comparison?.cases[id]));
	const stated = Object.entries(cases).filter(([, data]) => data.states !== undefined);
	if (stated.length > 0) lines.push('', 'Repetition states:', ...stated.map(([id, data]) => `- ${id}: ${data.states?.join(', ')}`));
	return lines;
}
