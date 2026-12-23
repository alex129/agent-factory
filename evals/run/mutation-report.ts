import type { MutationReport } from './types.ts';

const KILLED_STATUSES = ['Killed', 'Timeout'];
const SURVIVED_STATUSES = ['Survived', 'NoCoverage'];

export function mutationRecord(report: MutationReport) {
	const mutants = Object.entries(report.files).flatMap(([file, { mutants }]) => mutants.map((mutant) => ({ file, ...mutant })));
	const killed = mutants.filter(({ status }) => KILLED_STATUSES.includes(status)).length;
	const survivors = mutants.filter(({ status }) => SURVIVED_STATUSES.includes(status));
	const total = killed + survivors.length;
	return {
		score: total === 0 ? null : (100 * killed) / total,
		killed,
		total,
		survivors: survivors.map(({ file, location, mutatorName }) => `${file}:${location.start.line}:${mutatorName}`),
	};
}
