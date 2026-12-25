import {
	APPROVED,
	CHANGES_REQUESTED,
	CONFIRMED,
	CRITICAL,
	DESIGN_SOURCE_PREFIX,
	DOUBT_CLAIM_PREFIX,
	FINDINGS_BLOCK,
	fail,
	idNumber,
	isText,
	type Outcome,
	REFUTED,
	type Report,
	type Round,
	type RoundFinding,
	UNPROVEN,
	VERDICTS_BLOCK,
	WARNING,
} from './model.ts';

const VERIFIER_VERDICTS = [CONFIRMED, REFUTED, UNPROVEN];

export type Lens = { source: string; critical: number; warning: number };

export type Rejected = { finding: RoundFinding; reason: string };

export function ensureLinkedIds(reports: Report[], key: 'prior' | 'reopens', known: RoundFinding[], target: string) {
	const ids = new Set(known.map((finding) => finding.id));
	for (const report of reports) {
		report.findings.forEach((finding, index) => {
			const id = finding[key];
			if (id !== null && !ids.has(id)) fail(`${report.display}: ${FINDINGS_BLOCK} entry ${index + 1}: ${key}: ${id} is not a finding of ${target}`);
		});
	}
}

export function needingVerification(findings: RoundFinding[]): RoundFinding[] {
	return findings.filter(
		(finding) =>
			finding.prior === null &&
			(finding.severity === CRITICAL || finding.rule === null) &&
			!finding.claim.startsWith(DOUBT_CLAIM_PREFIX) &&
			!finding.sources.every((source) => source.startsWith(DESIGN_SOURCE_PREFIX)),
	);
}

export function parseOutcomes(entries: unknown[], ids: string[], round: number, where: string): Map<string, Outcome> {
	return new Map(
		entries.map((item, index): [string, Outcome] => {
			const at = `${where}: ${VERDICTS_BLOCK} entry ${index + 1}`;
			const entry = item as Outcome;
			if (!ids.includes(entry?.id)) fail(`${at}: id: must be a finding id of round ${round}`);
			if (!VERIFIER_VERDICTS.includes(entry.verdict)) fail(`${at}: verdict: must be one of ${VERIFIER_VERDICTS.join(', ')}`);
			if (!isText(entry.reason)) fail(`${at}: reason: must be a non-empty string`);
			return [entry.id, entry];
		}),
	);
}

export function applyOutcomes(findings: RoundFinding[], outcomes: Map<string, Outcome>) {
	const kept: RoundFinding[] = [];
	const rejected: Rejected[] = [];
	for (const finding of findings) {
		const outcome = outcomes.get(finding.id);
		if (outcome?.verdict === REFUTED) rejected.push({ finding, reason: outcome.reason });
		else kept.push(outcome?.verdict === UNPROVEN ? { ...finding, severity: WARNING } : finding);
	}
	return { kept, rejected };
}

export const verdictFor = (kept: RoundFinding[]) => (kept.some((finding) => finding.severity === CRITICAL) ? CHANGES_REQUESTED : APPROVED);

export function lensCounts(all: RoundFinding[], kept: RoundFinding[]): Lens[] {
	return [...new Set(all.flatMap((finding) => finding.sources))].sort().map((source) => {
		const own = kept.filter((finding) => finding.sources.includes(source));
		const critical = own.filter((finding) => finding.severity === CRITICAL).length;
		return { source, critical, warning: own.length - critical };
	});
}

export function reopenedTwice(kept: RoundFinding[], previous: RoundFinding[], earlier: RoundFinding[]): string[] {
	const stillPrior = kept.filter((finding) => finding.prior && previous.some((item) => item.id === finding.id && item.prior));
	const reopenedAgain = kept.filter(
		(finding) => finding.reopens && earlier.some((item) => item.id === finding.reopens && (item.reopens || item.prior)),
	);
	return [...new Set([...stillPrior, ...reopenedAgain].map((finding) => finding.id))].sort((left, right) => idNumber(left) - idNumber(right));
}

type RoundSummary = Round & {
	kept: RoundFinding[];
	lenses: Lens[];
	outcomes: Map<string, Outcome>;
	refuted: number;
	verdict: string;
	endedAt: string;
};

export function roundMetricsLines({ round, kept, lenses, outcomes, refuted, verdict, endedAt }: RoundSummary): string[] {
	const critical = kept.filter((finding) => finding.severity === CRITICAL).length;
	const confirmed = [...outcomes.values()].filter((outcome) => outcome.verdict === CONFIRMED).length;
	return [
		`round ${round} ${round === 1 ? 'first' : 'fix'} end ${endedAt}`,
		`round ${round} findings critical=${critical} warning=${kept.length - critical} confirmed=${confirmed} refuted=${refuted}`,
		...lenses.map((lens) => `round ${round} lens ${lens.source} critical=${lens.critical} warning=${lens.warning}`),
		`verdict ${verdict}`,
	];
}
