import { NO_DATA } from './statistics.ts';
import type { Expectation, PillarName, Pillars } from './types.ts';

export const PILLARS: PillarName[] = ['quality', 'tokens', 'cost', 'time', 'code'];
const EXPECTATION_ITEM = /^(quality|tokens|cost|time|code)\s+(same|lower|higher)$/i;

export function parseExpectation(text: unknown): Expectation {
	const trimmed = typeof text === 'string' ? text.trim().replace(/^Evals expect:\s*/i, '') : '';
	if (trimmed === '') return { status: 'none' };
	const items = trimmed.split(/[,;]/).map((part) => part.trim().match(EXPECTATION_ITEM));
	if (items.some((match) => match === null)) return { status: 'unreadable', text: trimmed };
	return {
		status: 'declared',
		text: trimmed,
		items: items.map((match) => {
			const [, pillar = '', direction = ''] = match ?? [];
			return { pillar: pillar.toLowerCase() as PillarName, direction: direction.toLowerCase() };
		}),
	};
}

function directionOf(pillar: PillarName, verdict: string) {
	const higherIsBetter = pillar === 'quality' || pillar === 'code';
	if (verdict === 'better') return higherIsBetter ? 'higher' : 'lower';
	if (verdict === 'worse') return higherIsBetter ? 'lower' : 'higher';
	return null;
}

function outcomesOf(expectation: Expectation, pillars: Partial<Pillars> | undefined) {
	return (expectation.items ?? []).flatMap(({ pillar, direction }) => {
		const verdict = pillars?.[pillar]?.verdict;
		if (verdict === undefined || verdict === NO_DATA) return [];
		return [direction === 'same' ? true : directionOf(pillar, verdict) === direction];
	});
}

export function overallVerdict(expectation: Expectation, pillarsByKind?: Record<string, Partial<Pillars>>) {
	if (expectation.status !== 'declared') return null;
	const judged = Object.values(pillarsByKind ?? {});
	if (judged.some((pillars) => PILLARS.some((name) => pillars?.[name]?.verdict === 'worse'))) return 'fails';
	const applicable = judged.flatMap((pillars) => outcomesOf(expectation, pillars));
	return applicable.length > 0 && applicable.every(Boolean) ? 'meets' : 'inconclusive';
}
