import { sumOf } from './numbers.ts';
import type { Checks, Expectation, Pillar, PillarName, Tally } from './types.ts';

export const THOUSAND = 1000;
const MILLION = 1_000_000;
const SECOND_MS = 1000;
const SECONDS_PER_MINUTE = 60;

export function formatTokens(count: number | null | undefined) {
	if (count === null || count === undefined) return '-';
	if (Math.round(count / THOUSAND) >= THOUSAND) return `${(count / MILLION).toFixed(2)}M`;
	if (Math.round(count) >= THOUSAND) return `${Math.round(count / THOUSAND)}k`;
	return String(Math.round(count));
}

export function formatDuration(ms: number | null | undefined) {
	if (ms === null || ms === undefined) return '-';
	const totalSeconds = Math.round(ms / SECOND_MS);
	const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
	const seconds = totalSeconds % SECONDS_PER_MINUTE;
	return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`;
}

function failuresText({ passed, total }: Tally) {
	return `${total - passed}/${total}`;
}

export function failedChecksCell(checks: Checks | undefined, baselineChecks?: Checks) {
	const failed = Object.entries(checks ?? {})
		.filter(([, { passed, total }]) => passed < total)
		.map(([id, tally]) => {
			const before = baselineChecks?.[id];
			const baseline = before === undefined ? '' : ` (baseline ${failuresText(before)})`;
			return `${id} ${failuresText(tally)}${baseline}`;
		});
	return failed.join(', ') || '-';
}

export function checksCell(checks: Checks | undefined) {
	const entries = Object.values(checks ?? {});
	return entries.length === 0 ? '-' : `${sumOf(entries.map(({ passed }) => passed))}/${sumOf(entries.map(({ total }) => total))}`;
}

export function ratioText(ratio: number) {
	return `×${ratio.toFixed(2)}`;
}

function detailedVerdict({ verdict, worse = [], better = [] }: Pillar) {
	const details = [...worse, ...better];
	return details.length === 0 ? verdict : `${verdict} (${details.join('; ')})`;
}

function codeText(pillar: Pillar) {
	const { notCounted = [], noJudge = 0 } = pillar;
	const parts = [detailedVerdict(pillar)];
	if (notCounted.length > 0) parts.push(`not counted: ${notCounted.join('; ')}`);
	if (noJudge > 0) parts.push(`no judge ${noJudge}`);
	return parts.join(' · ');
}

export function pillarText(name: PillarName, pillar: Pillar) {
	if (name === 'quality') return detailedVerdict(pillar);
	if (name === 'code') return codeText(pillar);
	const { ratio, low, high, verdict } = pillar;
	if (ratio === null || ratio === undefined) return verdict;
	const interval = low === null || low === undefined ? '' : ` [${low.toFixed(2)}–${high?.toFixed(2)}]`;
	return `${ratioText(ratio)}${interval} ${verdict}`;
}

export function expectationLine(expectation: Expectation, overall: string | null | undefined) {
	if (expectation.status === 'none') return 'Expectation: none declared';
	if (expectation.status === 'unreadable') return `Expectation: unreadable — ${expectation.text}`;
	return `Expectation: ${expectation.text} — ${overall}`;
}
