import { median as sortedMedian } from '../../scripts/run-metrics/aggregate.ts';

export function sumOf(values: (number | null | undefined)[]) {
	return values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

export function meanOf(values: number[]) {
	return sumOf(values) / values.length;
}

export function geometricMean(values: number[]) {
	return values.length === 0 ? null : Math.exp(meanOf(values.map(Math.log)));
}

export function isMeasure(value: unknown): value is number {
	return typeof value === 'number' && value > 0;
}

export function median(values: number[]): number {
	return sortedMedian([...values].sort((a, b) => a - b));
}

export function medianOrNull(values: unknown[]) {
	return values.length === 0 ? null : median(values as number[]);
}
