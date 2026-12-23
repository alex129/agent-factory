import { caseSpec } from './cases.ts';
import { formatDuration, formatTokens, THOUSAND } from './format.ts';
import { KINDS, kindOf } from './spec.ts';
import type { HistoryEntry } from './types.ts';

const HISTORY_START = '<!-- history:start -->';
const HISTORY_END = '<!-- history:end -->';
const PERCENT = 100;

function chartLabel(entry: HistoryEntry) {
	return `${entry.version} ${entry.date.slice(5, 10)} ${entry.date.slice(11, 16)}`;
}

function renderChart(title: string, labels: string[], values: number[]) {
	return [
		'```mermaid',
		'xychart-beta',
		`    title "${title}"`,
		`    x-axis [${labels.map((label) => `"${label}"`).join(', ')}]`,
		`    y-axis "${title}"`,
		`    line [${values.join(', ')}]`,
		'```',
	].join('\n');
}

function kindsCell(entry: HistoryEntry) {
	const inRun = new Set(entry.cases.map((id) => kindOf(caseSpec(id) ?? {}, id)));
	return KINDS.filter((kind) => inRun.has(kind))
		.map((kind) => `${kind} ${entry.fullKinds.includes(kind) ? 'full' : 'partial'}`)
		.join(', ');
}

function historyRow(entry: HistoryEntry) {
	const total = entry.cases.length * entry.reps;
	const cost = entry.costUsd === null ? '-' : `${entry.costUsd.toFixed(2)} (${entry.measuredReps}/${total})`;
	const models =
		Object.entries(entry.otherModels)
			.map(([model, roles]) => `${model}: ${roles.join(', ')}`)
			.join(' · ') || '-';
	const date = `[${entry.date}](results/${entry.runId}/summary.md)`;
	const checks = entry.checksTotal > 0 ? `${entry.checksPassed}/${entry.checksTotal}` : '-';
	return `| ${date} | ${entry.version} | ${entry.model} | ${entry.cases.length} x ${entry.reps} | ${entry.passingTotal}/${total} | ${checks} | ${formatTokens(entry.tokensPerRep)} | ${formatDuration(entry.timePerRep)} | ${entry.reviewRounds} | ${entry.fixRounds} | ${cost} | ${models} | ${kindsCell(entry)} |`;
}

function tokensChart(full: HistoryEntry[]) {
	const withTokens = full.flatMap((entry) => (entry.tokensPerRep === null ? [] : [{ entry, tokens: entry.tokensPerRep }]));
	if (withTokens.length === 0) return [];
	const labels = withTokens.map(({ entry }) => chartLabel(entry));
	const values = withTokens.map(({ tokens }) => Math.round(tokens / THOUSAND));
	return ['', renderChart('Tokens/rep (thousands)', labels, values)];
}

function chartLines(history: HistoryEntry[]) {
	const full = history.filter((entry) => entry.fullKinds.includes('task'));
	if (full.length === 0) return [];
	const rates = full.map((entry) => Math.round((entry.passingTotal / (entry.cases.length * entry.reps)) * PERCENT));
	return ['', renderChart('Pass rate (%)', full.map(chartLabel), rates), ...tokensChart(full)];
}

export function renderHistorySection(history: HistoryEntry[]) {
	const lines = [
		HISTORY_START,
		'## History',
		'',
		'| Date | Version | Model | Cases x reps | Passing reps | Checks passed | Tokens/rep | Time/rep | Review rounds | Fix rounds | Est. cost (USD) | Other models | Kinds |',
		'|------|---------|-------|--------------|--------------|---------------|------------|----------|---------------|------------|-----------------|--------------|-------|',
		...history.map(historyRow),
		...chartLines(history),
		HISTORY_END,
		'',
	];
	return lines.join('\n');
}

export function withHistorySection(readme: string, section: string) {
	const start = readme.indexOf(HISTORY_START);
	const end = readme.indexOf(HISTORY_END);
	if (start !== -1 && end > start) return `${readme.slice(0, start)}${section.trimEnd()}${readme.slice(end + HISTORY_END.length)}`;
	return readme === '' ? section : `${readme.trimEnd()}\n\n${section}`;
}
