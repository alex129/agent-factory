import { numberOrZero } from './format.ts';
import type { Bucket, UsageEvent } from './types.ts';

export const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheCreation'] as const;
const CACHE_RATIO_FACTOR = 1000;

type TokenCounts = Pick<Bucket, (typeof TOKEN_FIELDS)[number]>;

export function isTokenBucket(value: unknown): value is object {
	return value !== null && typeof value === 'object';
}

export function contextSize(event: Partial<TokenCounts>) {
	return numberOrZero(event.input) + numberOrZero(event.cacheRead) + numberOrZero(event.cacheCreation);
}

export function bucketTotal(bucket: object) {
	const counts = bucket as Partial<TokenCounts>;
	return TOKEN_FIELDS.reduce((sum, field) => sum + numberOrZero(counts[field]), 0);
}

function cacheRatio({ input, cacheRead, cacheCreation }: TokenCounts) {
	const denominator = input + cacheRead + cacheCreation;
	return denominator === 0 ? null : Math.round((cacheRead / denominator) * CACHE_RATIO_FACTOR) / CACHE_RATIO_FACTOR;
}

export function bucketOf(events: Partial<UsageEvent>[]): Bucket {
	const sums = Object.fromEntries(
		TOKEN_FIELDS.map((field) => [field, events.reduce((sum, event) => sum + numberOrZero(event[field]), 0)]),
	) as TokenCounts;
	return { ...sums, cacheRatio: cacheRatio(sums) };
}

export function groupsBy<Item>(items: Item[], labelOf: (item: Item) => string) {
	const groups = new Map<string, Item[]>();
	for (const item of items) {
		const label = labelOf(item);
		groups.set(label, [...(groups.get(label) ?? []), item]);
	}
	return groups;
}

export function bucketsBy<Item extends object>(events: Item[], labelOf: (event: Item) => string): Record<string, Bucket> {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, bucketOf(group as Partial<UsageEvent>[])]));
}
