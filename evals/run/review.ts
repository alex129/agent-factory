import type { CaseSpec, RepResult, ReviewTally } from './types.ts';

export interface Review {
	caseId: string;
	workdir: string;
	spec: CaseSpec;
	plain: boolean;
}

export function gradeReview(_review: Review): RepResult {
	throw new Error('not implemented: gradeReview');
}

export function reviewChecks(_result: RepResult, _spec: Partial<CaseSpec>): Record<string, boolean> {
	throw new Error('not implemented: reviewChecks');
}

export function reviewTally(_results: RepResult[], _spec: Partial<CaseSpec>): ReviewTally {
	throw new Error('not implemented: reviewTally');
}
