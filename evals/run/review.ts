import { basename, join } from 'node:path';
import { isPlainObject } from '../../scripts/plain-object.ts';
import { mergeFindings } from '../../scripts/review-consolidate/merge.ts';
import { CRITICAL, fail, isText, oneLine, type Round, WARNING } from '../../scripts/review-consolidate/model.ts';
import { displayPath, readRoundResult, resultName, roundReports } from '../../scripts/review-consolidate/store.ts';
import { readIfExists } from './files.ts';
import { readUsage } from './records.ts';
import type { BugMatch, CaseSpec, RepResult, ReviewFinding } from './types.ts';

const PANEL_ROUND: Round = { change: 'pr-1', round: 1 };
const PLAIN_FINDINGS = '.agent-runs/review.json';
const REJECTED_LINE = /^- (F\d+) — (.+?):(\d+) — (.+?) — reason: /gm;
const UNKNOWN_SEVERITY = '-';

export interface Review {
	caseId: string;
	workdir: string;
	spec: CaseSpec;
	plain: boolean;
}

interface Findings {
	findings: ReviewFinding[];
	rejected: ReviewFinding[];
}

export function hasFailed(result: RepResult) {
	return result.timedOut === true || result.state === 'timeout' || result.state === 'error' || result.error !== undefined;
}

export const isCritical = (finding: ReviewFinding) => finding.severity === CRITICAL;

export const onBugFiles = (finding: ReviewFinding, bug: BugMatch) => bug.files.includes(basename(finding.file));

export function namesBug(finding: ReviewFinding, bug: BugMatch) {
	return onBugFiles(finding, bug) && new RegExp(bug.words, 'i').test(`${finding.claim} ${finding.repro ?? ''}`);
}

export function reviewChecks(result: RepResult, spec: Partial<CaseSpec>): Record<string, boolean> {
	if (hasFailed(result)) return {};
	const findings = result.findings ?? [];
	const { bug } = spec;
	if (bug === undefined) return { noCritical: !findings.some(isCritical) };
	const caught = findings.filter((finding) => namesBug(finding, bug));
	return { caught: caught.length > 0, caughtCritical: caught.some(isCritical) };
}

function severitiesOf(workdir: string) {
	try {
		const reports = roundReports(workdir, PANEL_ROUND);
		const entries = reports.flatMap((report) => report.findings.map((finding) => ({ ...finding, source: report.source })));
		return new Map(mergeFindings(entries, 0).map((finding) => [finding.id, finding.severity]));
	} catch {
		return new Map<string, string>();
	}
}

function rejectedIn(workdir: string, text: string): ReviewFinding[] {
	const section = text.split(/^### Rejected$/m)[1]?.split(/^### /m)[0] ?? '';
	const severities = severitiesOf(workdir);
	return [...section.matchAll(REJECTED_LINE)].map(([, id = '', file = '', line, claim = '']) => ({
		file,
		line: Number(line),
		severity: severities.get(id) ?? UNKNOWN_SEVERITY,
		claim,
	}));
}

function panelFindings(workdir: string): Findings {
	const { text, findings } = readRoundResult(workdir, PANEL_ROUND);
	if (!/^### Verdict: /m.test(text)) fail(`${displayPath(resultName(PANEL_ROUND))}: no \`### Verdict:\` line`);
	return {
		findings: findings.map(({ file, line, severity, claim, repro }) => ({
			file,
			line,
			severity,
			claim: oneLine(claim),
			repro: repro === null ? null : oneLine(repro),
		})),
		rejected: rejectedIn(workdir, text),
	};
}

function plainFinding(entry: unknown, index: number): ReviewFinding {
	const fields = isPlainObject(entry) ? entry : {};
	const { file, line, severity, claim } = fields;
	if (!isText(file) || !isText(claim) || (severity !== CRITICAL && severity !== WARNING)) {
		fail(`${PLAIN_FINDINGS}: entry ${index + 1} needs file, claim and severity ${CRITICAL} or ${WARNING}`);
	}
	return { file: file as string, line: Number.isInteger(line) ? (line as number) : null, severity, claim: oneLine(claim) };
}

function parsedPlain(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch (error) {
		return fail(`${PLAIN_FINDINGS}: not valid JSON (${(error as Error).message})`);
	}
}

function plainFindings(workdir: string): Findings {
	const text = readIfExists(join(workdir, PLAIN_FINDINGS));
	if (text === undefined) fail(`${PLAIN_FINDINGS}: file not found`);
	const entries = parsedPlain(text);
	if (!Array.isArray(entries)) fail(`${PLAIN_FINDINGS}: must be a JSON array`);
	return { findings: entries.map(plainFinding), rejected: [] };
}

function graded({ spec, plain, workdir }: Review): RepResult {
	try {
		const found = plain ? plainFindings(workdir) : panelFindings(workdir);
		const graders = reviewChecks(found, spec);
		const pass = spec.bug === undefined ? graders.noCritical === true : graders.caught === true;
		return { pass, state: 'complete', graders, ...found };
	} catch (error) {
		return { pass: false, state: 'error', graders: {}, error: (error as Error).message };
	}
}

export function gradeReview(review: Review): RepResult {
	const { caseId, plain, workdir } = review;
	return { caseId, timedOut: false, ...graded(review), ...readUsage(workdir), ...(plain ? { plain } : {}) };
}
