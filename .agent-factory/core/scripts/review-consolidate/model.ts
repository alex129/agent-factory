export const CRITICAL = 'CRITICAL';
export const WARNING = 'WARNING';
export const CONFIRMED = 'CONFIRMED';
export const REFUTED = 'REFUTED';
export const UNPROVEN = 'UNPROVEN';
export const APPROVED = 'APPROVED';
export const CHANGES_REQUESTED = 'CHANGES_REQUESTED';
export const FINDINGS_BLOCK = 'json findings';
export const VERDICTS_BLOCK = 'json verdicts';
export const DESIGN_SOURCE_PREFIX = 'design_';
export const DOUBT_CLAIM_PREFIX = 'should be a Doubt';

export type Finding = {
	severity: string;
	category: string;
	file: string;
	line: number;
	claim: string;
	evidence: string;
	rule: string | null;
	repro: string | null;
	prior: string | null;
	reopens: string | null;
};

export type SourcedFinding = Finding & { source: string };

export type RoundFinding = Finding & { id: string; sources: string[] };

export type Report = { display: string; source: string; findings: Finding[] };

export type Outcome = { id: string; verdict: string; reason: string };

export type Round = { change: string; round: number };

export function fail(message: string): never {
	throw new Error(message);
}

export const isText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

export const oneLine = (text: unknown) => String(text).replace(/\s+/g, ' ').trim();

export const idNumber = (id: string) => Number(id.slice(1));

export const byId = (left: { id: string }, right: { id: string }) => idNumber(left.id) - idNumber(right.id);
