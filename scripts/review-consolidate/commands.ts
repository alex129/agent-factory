import path from 'node:path';
import { applyOutcomes, ensureLinkedIds, lensCounts, needingVerification, reopenedTwice, roundMetricsLines, verdictFor } from './decide.ts';
import { mergeFindings } from './merge.ts';
import type { Round } from './model.ts';
import { checkOutput, finalizeOutput, resultContent, roundHeader } from './render.ts';
import {
	appendRoundMetrics,
	displayPath,
	earlierFindings,
	highestEarlierId,
	previousFindings,
	readFindingsReport,
	readOutcomes,
	readRoundResult,
	resultName,
	roundReports,
	writeResult,
} from './store.ts';

export function checkReport(cwd: string, report: string): string {
	readFindingsReport(path.resolve(cwd, report), report);
	return `ok ${report}\n`;
}

export function checkRound(cwd: string, target: Round): string {
	const reports = roundReports(cwd, target);
	const previousName = resultName({ ...target, round: target.round - 1 });
	ensureLinkedIds(reports, 'prior', previousFindings(cwd, target), previousName);
	ensureLinkedIds(reports, 'reopens', earlierFindings(cwd, target), 'an earlier round result');
	const entries = reports.flatMap((report) => report.findings.map((finding) => ({ ...finding, source: report.source })));
	const findings = mergeFindings(entries, highestEarlierId(cwd, target));
	const name = resultName(target);
	writeResult(cwd, name, roundHeader(target, findings).join('\n'));
	return checkOutput(displayPath(name), needingVerification(findings));
}

export function finalizeRound(cwd: string, target: Round): string {
	const { findings } = readRoundResult(cwd, target);
	const ids = findings.map((finding) => finding.id);
	const outcomes = readOutcomes(cwd, target, ids);
	const { kept, rejected } = applyOutcomes(findings, outcomes);
	const previous = previousFindings(cwd, target);
	const resolved = previous.filter((finding) => !ids.includes(finding.id));
	const verdict = verdictFor(kept);
	const content = resultContent(target, { kept, rejected, resolved, verdict });
	const name = resultName(target);
	writeResult(cwd, name, content);
	writeResult(cwd, `review_${target.change}.md`, content);
	const lenses = lensCounts(findings, kept);
	const endedAt = new Date().toISOString();
	const summary = { ...target, kept, lenses, outcomes, refuted: rejected.length, verdict, endedAt };
	appendRoundMetrics(cwd, target.change, roundMetricsLines(summary));
	const reopened = reopenedTwice(kept, previous, earlierFindings(cwd, target));
	return finalizeOutput(displayPath(name), { kept, verdict, reopened, lenses, refuted: rejected.length });
}
