import type { Lens, Rejected } from './decide.ts';
import { FINDINGS_BLOCK, oneLine, type Round, type RoundFinding } from './model.ts';

const FENCE = '```';

const cell = (value: string | null) => (value === null ? '—' : oneLine(value).replace(/\|/g, '\\|'));

function findingsTable(findings: RoundFinding[]): string[] {
	if (findings.length === 0) return ['None.'];
	return [
		'| Id | Severity | Category | Sources | Location | Claim | Rule | Repro test |',
		'|---|---|---|---|---|---|---|---|',
		...findings.map(
			(finding) =>
				`| ${[finding.id, finding.severity, finding.category, finding.sources.join(', '), `${finding.file}:${finding.line}`, finding.claim, finding.rule, finding.repro].map(cell).join(' | ')} |`,
		),
	];
}

function listOrNone<Item>(entries: Item[], line: (entry: Item) => string): string[] {
	return entries.length === 0 ? ['None.'] : entries.map(line);
}

const summaryLine = (finding: RoundFinding) => `- ${finding.id} — ${finding.file}:${finding.line} — ${oneLine(finding.claim)}`;

export function roundHeader({ change, round }: Round, findings: RoundFinding[]): string[] {
	return [
		`## Review round ${round}: ${change}`,
		'',
		'### Findings',
		...findingsTable(findings),
		'',
		`${FENCE}${FINDINGS_BLOCK}`,
		JSON.stringify(findings, null, 2),
		FENCE,
		'',
	];
}

type Result = { kept: RoundFinding[]; rejected: Rejected[]; resolved: RoundFinding[]; verdict: string };

export function resultContent(target: Round, { kept, rejected, resolved, verdict }: Result): string {
	return [
		...roundHeader(target, kept),
		'### Rejected',
		...listOrNone(rejected, ({ finding, reason }) => `${summaryLine(finding)} — reason: ${oneLine(reason)}`),
		'',
		'### Resolved',
		...listOrNone(resolved, summaryLine),
		'',
		`### Verdict: ${verdict}`,
		'',
	].join('\n');
}

export function checkOutput(result: string, needed: RoundFinding[]): string {
	const described = needed.map(
		(finding) =>
			`${finding.id} ${finding.category} ${finding.file}:${finding.line} — ${oneLine(finding.claim)} — repro: ${finding.repro === null ? 'none' : oneLine(finding.repro)}\n`,
	);
	return `${result}\n${described.join('')}Needs verification: ${needed.length === 0 ? 'none' : needed.map((finding) => finding.id).join(' ')}\n`;
}

function metricsLine(lenses: Lens[], refuted: number): string {
	const tokens = lenses.map(({ source, critical, warning }) => `${source}=critical:${critical},warning:${warning}`);
	return [`Metrics: refuted=${refuted}`, ...tokens].join(' ');
}

type Summary = { kept: RoundFinding[]; verdict: string; reopened: string[]; lenses: Lens[]; refuted: number };

export function finalizeOutput(result: string, { kept, verdict, reopened, lenses, refuted }: Summary): string {
	const described = kept.map(
		(finding) => `${finding.id} ${finding.severity} ${finding.category} ${finding.file}:${finding.line} — ${oneLine(finding.claim)}\n`,
	);
	return `${result}\n${described.join('')}Verdict: ${verdict}\nReopened twice: ${reopened.join(' ') || 'none'}\n${metricsLine(lenses, refuted)}\n`;
}
