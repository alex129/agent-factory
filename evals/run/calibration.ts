import type { Judge } from './types.ts';

export interface Labelled {
	branch: string;
	labels: Record<string, boolean>;
	runs: Judge['criteria'][];
}

export function scoreCriterion(id: string, labelled: Labelled[]) {
	const items = labelled.filter(({ labels }) => id in labels);
	const wrong = items.filter(({ labels, runs }) => runs.some((criteria) => criteria[id]?.pass !== labels[id])).map(({ branch }) => branch);
	const correct = items.reduce((sum, { labels, runs }) => sum + runs.filter((criteria) => criteria[id]?.pass === labels[id]).length, 0);
	const agreed = items.filter(({ runs }) => runs[0]?.[id]?.pass === runs[1]?.[id]?.pass).length;
	const yes = items.filter(({ labels }) => labels[id] === true).length;
	const score = {
		items: items.length,
		yes,
		no: items.length - yes,
		accuracy: items.length === 0 ? 0 : correct / (2 * items.length),
		agreement: items.length === 0 ? 0 : agreed / items.length,
	};
	const line = `${id}  items ${items.length}  accuracy ${score.accuracy.toFixed(3)}  agreement ${score.agreement.toFixed(3)}  wrong: ${wrong.join(', ') || '-'}`;
	return { score, line };
}
