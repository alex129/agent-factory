import { meanOf, sumOf } from './numbers.ts';

export const NO_DATA = 'no data';
export const TOO_FEW_REPS = 'inconclusive (too few reps)';
export const SAME = 'same (within ±15%)';
const SAME_MARGIN = 1.15;
const T_95 = [
	12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08,
	2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const Z_95 = 1.96;

type ByCase = Record<string, number[]>;

function logSpread(candidateByCase: ByCase, baselineByCase: ByCase) {
	const differences: number[] = [];
	const inverseCounts: number[] = [];
	let squares = 0;
	let degrees = 0;
	for (const [id, candidate] of Object.entries(candidateByCase)) {
		const baseline = baselineByCase[id];
		if (candidate.length === 0 || baseline === undefined || baseline.length === 0) continue;
		const sides: [number[], number[]] = [candidate.map(Math.log), baseline.map(Math.log)];
		differences.push(meanOf(sides[0]) - meanOf(sides[1]));
		inverseCounts.push(1 / candidate.length + 1 / baseline.length);
		for (const logs of sides) {
			const center = meanOf(logs);
			squares += sumOf(logs.map((value) => (value - center) ** 2));
			degrees += logs.length - 1;
		}
	}
	return { differences, inverseCounts, squares, degrees };
}

function intervalVerdict(low: number, high: number) {
	if (high < 1) return 'better';
	if (low > 1) return 'worse';
	return low >= 1 / SAME_MARGIN && high <= SAME_MARGIN ? SAME : 'inconclusive';
}

export function logRatioCi(candidateByCase: ByCase, baselineByCase: ByCase) {
	const { differences, inverseCounts, squares, degrees } = logSpread(candidateByCase, baselineByCase);
	if (differences.length === 0) return null;
	const estimate = meanOf(differences);
	const ratio = Math.exp(estimate);
	if (degrees < 2) return { ratio, low: null, high: null, verdict: TOO_FEW_REPS };
	const standardError = Math.sqrt((squares / degrees) * sumOf(inverseCounts)) / differences.length;
	const critical = T_95[degrees - 1] ?? Z_95;
	const low = Math.exp(estimate - critical * standardError);
	const high = Math.exp(estimate + critical * standardError);
	return { ratio, low, high, verdict: intervalVerdict(low, high) };
}

function logChoose(n: number, k: number) {
	const logFactorial = (value: number) => sumOf(Array.from({ length: Math.max(0, value - 1) }, (_, index) => Math.log(index + 2)));
	return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

export function fisherOneSided(failA: number, nA: number, failB: number, nB: number) {
	const failures = failA + failB;
	const total = nA + nB;
	let probability = 0;
	for (let x = failB; x <= Math.min(nB, failures); x++) {
		if (failures - x > nA) continue;
		probability += Math.exp(logChoose(failures, x) + logChoose(total - failures, nB - x) - logChoose(total, nB));
	}
	return Math.min(1, probability);
}
