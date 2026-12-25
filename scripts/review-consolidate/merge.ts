import { byId, CRITICAL, DESIGN_SOURCE_PREFIX, DOUBT_CLAIM_PREFIX, oneLine, type RoundFinding, type SourcedFinding } from './model.ts';

const MAX_LINE_DISTANCE = 3;
const MIN_CLAIM_SIMILARITY = 0.2;
const WORD = /[\p{L}\p{N}]+/gu;

const claimWords = (claim: string) => new Set<string>(claim.toLowerCase().match(WORD) ?? []);

function claimSimilarity(left: string, right: string): number {
	const leftWords = claimWords(left);
	const rightWords = claimWords(right);
	const union = new Set([...leftWords, ...rightWords]);
	if (union.size === 0) return 0;
	return [...leftWords].filter((word) => rightWords.has(word)).length / union.size;
}

function isDuplicate(left: SourcedFinding, right: SourcedFinding): boolean {
	if (left.prior !== null || right.prior !== null) return left.prior === right.prior;
	if (left.claim.startsWith(DOUBT_CLAIM_PREFIX) !== right.claim.startsWith(DOUBT_CLAIM_PREFIX)) return false;
	if (left.source.startsWith(DESIGN_SOURCE_PREFIX) && right.source.startsWith(DESIGN_SOURCE_PREFIX)) return false;
	if (oneLine(left.evidence.toLowerCase()) === oneLine(right.evidence.toLowerCase())) return true;
	return (
		left.file === right.file &&
		Math.abs(left.line - right.line) <= MAX_LINE_DISTANCE &&
		claimSimilarity(left.claim, right.claim) >= MIN_CLAIM_SIMILARITY
	);
}

function groupDuplicates(entries: SourcedFinding[]): SourcedFinding[][] {
	const groups: SourcedFinding[][] = [];
	for (const entry of entries) {
		const group = groups.find((members) => members.every((member) => isDuplicate(member, entry)));
		if (group === undefined) groups.push([entry]);
		else group.push(entry);
	}
	return groups;
}

const firstSet = (members: SourcedFinding[], key: 'rule' | 'repro' | 'prior' | 'reopens') =>
	members.find((member) => member[key] !== null)?.[key] ?? null;

function mergeGroup(group: SourcedFinding[], nextId: () => string): RoundFinding {
	const lead = group.find((member) => member.severity === CRITICAL) ?? group[0];
	const prior = firstSet(group, 'prior');
	return {
		id: prior ?? nextId(),
		severity: lead.severity,
		category: lead.category,
		file: lead.file,
		line: lead.line,
		claim: lead.claim,
		evidence: lead.evidence,
		rule: firstSet(group, 'rule'),
		repro: firstSet(group, 'repro'),
		prior,
		reopens: firstSet(group, 'reopens'),
		sources: [...new Set(group.map((member) => member.source))],
	};
}

export function mergeFindings(entries: SourcedFinding[], highestId: number): RoundFinding[] {
	let lastId = highestId;
	const nextId = () => {
		lastId += 1;
		return `F${lastId}`;
	};
	return groupDuplicates(entries)
		.map((group) => mergeGroup(group, nextId))
		.sort(byId);
}
